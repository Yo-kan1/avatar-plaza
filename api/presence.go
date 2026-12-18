package main

import (
	"bufio"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/websocket"
)

const (
	// maxMessageBytes を超えるメッセージを送ってきた接続は切断する。
	maxMessageBytes = 1024
	// minReadInterval は1接続から続けて読む最短の間隔。大量に送る接続が、ほかの参加者のバッファを
	// あふれさせないようにする。捨てずに読むのを遅らせるので、最後の位置は必ず届く。
	minReadInterval = 20 * time.Millisecond
	// maxChatRunes は1回の発言の上限（文字数＝ルーン数）。超えた発言は切り捨てずに無視する。
	// web/lib/plaza/chat.ts の MAX_CHAT_LENGTH と揃える。
	maxChatRunes = 100
)

// defaultAllowedOrigins はローカル開発の web。
var defaultAllowedOrigins = []string{"http://localhost:3000", "http://127.0.0.1:3000"}

// allowedOrigins は接続を許すページの Origin を返す。ALLOWED_ORIGINS（カンマ区切り）で変更できる。
func allowedOrigins() []string {
	var origins []string
	for origin := range strings.SplitSeq(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			origins = append(origins, origin)
		}
	}
	if len(origins) == 0 {
		return defaultAllowedOrigins
	}
	return origins
}

// presenceServer は WebSocket の接続を hub につなぐ。
type presenceServer struct {
	hub     *hub
	origins []string
	// pingInterval ごとに ping を送る。ブラウザは自動で pong を返すので、
	// idleTimeout の間なにも届かなければ、回線が切れたとみなせる。
	pingInterval time.Duration
	idleTimeout  time.Duration
	writeTimeout time.Duration
	// chatInterval より短い間隔で届いた発言は無視する（連投対策）。無視した発言は間隔の計算に含めない。
	chatInterval time.Duration
}

func newPresenceServer(origins []string) *presenceServer {
	return &presenceServer{
		hub:          newHub(),
		origins:      origins,
		pingInterval: 20 * time.Second,
		idleTimeout:  50 * time.Second,
		writeTimeout: 3 * time.Second,
		chatInterval: 300 * time.Millisecond,
	}
}

func (s *presenceServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// WebSocket には CORS の制限がかからず、どのページからでも接続できてしまうため、ここで確かめる。
	if !slices.Contains(s.origins, r.Header.Get("Origin")) {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return
	}
	websocket.Server{Handler: s.serve}.ServeHTTP(timeoutHijacker{w, s.idleTimeout, s.writeTimeout}, r)
}

// serve は1接続を、切断されるまで受け持つ。
func (s *presenceServer) serve(conn *websocket.Conn) {
	m, err := s.hub.join()
	if err != nil {
		log.Printf("refuse participant: %v", err)
		conn.Close()
		return
	}
	defer s.hub.active.Done()

	written := make(chan struct{})
	go func() {
		defer close(written)
		s.write(conn, m)
	}()

	var lastChat time.Time
	read(conn, func(position, target point) { s.hub.move(m, position, target) }, func(text string) {
		now := time.Now()
		if !lastChat.IsZero() && now.Sub(lastChat) < s.chatInterval {
			return
		}
		lastChat = now
		s.hub.chat(m, text)
	})
	s.hub.leave(m)
	<-written
}

// read は移動と発言のメッセージを読み続け、接続が切れたら戻る。発言は検証済みの文字列を渡す。
func read(conn *websocket.Conn, onMove func(position, target point), onChat func(text string)) {
	conn.MaxPayloadBytes = maxMessageBytes
	for {
		var data []byte
		if err := websocket.Message.Receive(conn, &data); err != nil {
			return
		}
		if position, target, ok := parseMove(data); ok {
			onMove(position, target)
		} else if text, ok := parseChat(data); ok {
			onChat(text)
		}
		time.Sleep(minReadInterval)
	}
}

// write は hub からのメッセージと ping を送り続ける。退室したか送信に失敗したら、接続を閉じて戻る。
func (s *presenceServer) write(conn *websocket.Conn, m *member) {
	defer conn.Close()
	ticker := time.NewTicker(s.pingInterval)
	defer ticker.Stop()
	for {
		select {
		case text, ok := <-m.send:
			if !ok {
				return
			}
			if err := websocket.Message.Send(conn, text); err != nil {
				return
			}
		case <-ticker.C:
			if err := ping.Send(conn, nil); err != nil {
				return
			}
		}
	}
}

var ping = websocket.Codec{
	Marshal: func(any) ([]byte, byte, error) { return nil, websocket.PingFrame, nil },
}

// parseMove はクライアントからの移動メッセージを読む。形式が違えば ok = false を返す。
func parseMove(data []byte) (position, target point, ok bool) {
	type optionalPoint struct{ X, Y *float64 }
	var message struct {
		Type     string
		Position optionalPoint
		Target   optionalPoint
	}
	if err := json.Unmarshal(data, &message); err != nil || message.Type != "move" {
		return point{}, point{}, false
	}
	p, t := message.Position, message.Target
	if p.X == nil || p.Y == nil || t.X == nil || t.Y == nil {
		return point{}, point{}, false
	}
	return point{*p.X, *p.Y}, point{*t.X, *t.Y}, true
}

// parseChat はクライアントからの発言を読み、normalizeChat で整える。形式が違うか、配信しない発言なら ok = false。
func parseChat(data []byte) (text string, ok bool) {
	var message struct {
		Type string
		Text string
	}
	if err := json.Unmarshal(data, &message); err != nil || message.Type != "chat" {
		return "", false
	}
	return normalizeChat(message.Text)
}

// normalizeChat は制御文字（Cc。改行・タブを含む）と書式文字（Cf。U+200B や U+FEFF など）を
// 取り除いてから前後の空白を落とす。ただし絵文字の合成に使う ZWJ（U+200D）と ZWNJ（U+200C）は残す。
// 空になった発言（空白と ZWJ・ZWNJ だけが残った場合を含む）と、maxChatRunes を超える発言は ok = false（切り捨てて配信はしない）。
// HTML のタグなどはそのまま文字列として残す。エスケープは表示する側（React のテキスト表示）が行う。
// web の normalizeChat（web/lib/plaza/chat.ts）と同じ規則にしておくこと。
func normalizeChat(text string) (string, bool) {
	text = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || (unicode.Is(unicode.Cf, r) && !isJoiner(r)) {
			return -1
		}
		return r
	}, text))
	visible := strings.ContainsFunc(text, func(r rune) bool { return !isJoiner(r) && !unicode.IsSpace(r) })
	if !visible || utf8.RuneCountInString(text) > maxChatRunes {
		return "", false
	}
	return text, true
}

// isJoiner は絵文字や文字の合成に使うゼロ幅の結合子（ZWNJ・ZWJ）か。
func isJoiner(r rune) bool {
	return r == '\u200c' || r == '\u200d'
}

// timeoutHijacker は、WebSocket に切り替えた後の接続に timeoutConn を使わせる。
type timeoutHijacker struct {
	http.ResponseWriter
	read, write time.Duration
}

func (h timeoutHijacker) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	raw, buf, err := http.NewResponseController(h.ResponseWriter).Hijack()
	if err != nil {
		return nil, nil, err
	}
	conn := timeoutConn{raw, h.read, h.write}
	// net/http が先に読み込んでいた分があれば、それを渡してから接続の続きを読む
	buffered := io.LimitReader(buf.Reader, int64(buf.Reader.Buffered()))
	reader := bufio.NewReader(io.MultiReader(buffered, conn))
	return conn, bufio.NewReadWriter(reader, bufio.NewWriter(conn)), nil
}

// timeoutConn は読み書きのたびに期限を延ばす。x/net/websocket は pong の受信を呼び出し側へ知らせず、
// pong の返信も内部で書くため、WebSocket の層ではなく接続の層で期限を管理する。
type timeoutConn struct {
	net.Conn
	read, write time.Duration
}

func (c timeoutConn) Read(b []byte) (int, error) {
	if err := c.SetReadDeadline(time.Now().Add(c.read)); err != nil {
		return 0, err
	}
	return c.Conn.Read(b)
}

func (c timeoutConn) Write(b []byte) (int, error) {
	if err := c.SetWriteDeadline(time.Now().Add(c.write)); err != nil {
		return 0, err
	}
	return c.Conn.Write(b)
}
