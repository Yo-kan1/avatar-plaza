package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/websocket"
)

const testOrigin = "http://localhost:3000"

// received は全種類のサーバーメッセージを受けられる形。
type received struct {
	Type         string
	Self         participant
	Participants []participant
	Participant  participant
	ID           int
	Text         string
}

func startServer(t *testing.T, s *presenceServer) string {
	t.Helper()
	srv := httptest.NewServer(newHandler(s))
	t.Cleanup(func() {
		s.hub.closeAll()
		srv.Close()
	})
	return "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"
}

func dial(t *testing.T, url string) *websocket.Conn {
	t.Helper()
	conn, err := websocket.Dial(url, "", testOrigin)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

func receive(t *testing.T, conn *websocket.Conn, wantType string) received {
	t.Helper()
	conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	var message received
	if err := websocket.JSON.Receive(conn, &message); err != nil {
		t.Fatalf("receive %s: %v", wantType, err)
	}
	if message.Type != wantType {
		t.Fatalf("type = %q, want %q (%+v)", message.Type, wantType, message)
	}
	return message
}

func send(t *testing.T, conn *websocket.Conn, text string) {
	t.Helper()
	if err := websocket.Message.Send(conn, text); err != nil {
		t.Fatalf("send: %v", err)
	}
}

func chatText(text string) string {
	return encode(map[string]string{"type": "chat", "text": text})
}

func moveText(px, py, tx, ty float64) string {
	return fmt.Sprintf(`{"type":"move","position":{"x":%g,"y":%g},"target":{"x":%g,"y":%g}}`, px, py, tx, ty)
}

// enterTwo は2人を順に入室させ、入室時のメッセージを読み終えた状態で返す。
func enterTwo(t *testing.T, url string) (a, b *websocket.Conn, aID, bID int) {
	t.Helper()
	a = dial(t, url)
	aID = receive(t, a, "welcome").Self.ID
	b = dial(t, url)
	bID = receive(t, b, "welcome").Self.ID
	receive(t, a, "join")
	return a, b, aID, bID
}

func TestWelcomeListsExistingParticipantsAndJoinIsBroadcast(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))

	a := dial(t, url)
	var raw string
	if err := websocket.Message.Receive(a, &raw); err != nil {
		t.Fatal(err)
	}
	// 形式そのものを固定する（web 側の presence.ts と docs/presence-protocol.md に対応）
	want := `{"type":"welcome","self":{"id":1,"position":{"x":400,"y":300},"target":{"x":400,"y":300}},"participants":[]}`
	if raw != want {
		t.Fatalf("welcome = %s\nwant %s", raw, want)
	}

	b := dial(t, url)
	welcome := receive(t, b, "welcome")
	if len(welcome.Participants) != 1 || welcome.Participants[0].ID != 1 ||
		welcome.Participants[0].Position != (point{400, 300}) {
		t.Errorf("participants = %+v, want participant 1 at its start", welcome.Participants)
	}
	if join := receive(t, a, "join"); join.Participant != welcome.Self {
		t.Errorf("join = %+v, want %+v", join.Participant, welcome.Self)
	}
	if welcome.Self.Position == welcome.Participants[0].Position {
		t.Error("two newcomers start at the same position and would overlap")
	}
}

func TestMoveReachesOthersAndLaterWelcome(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, aID, _ := enterTwo(t, url)

	send(t, a, moveText(410, 310, 700, 500))
	want := participant{ID: aID, Position: point{410, 310}, Target: point{700, 500}}
	if got := receive(t, b, "move").Participant; got != want {
		t.Errorf("move = %+v, want %+v", got, want)
	}

	c := dial(t, url)
	if got := receive(t, c, "welcome").Participants[0]; got != want {
		t.Errorf("welcome participant = %+v, want %+v", got, want)
	}
	// 移動は本人には返さない。次に届くのは c の入室
	receive(t, a, "join")
}

func TestMoveIsClampedToWorld(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, _, _ := enterTwo(t, url)

	send(t, a, moveText(-999, -999, 9999, 9999))
	got := receive(t, b, "move").Participant
	if got.Position != (point{50, 120}) || got.Target != (point{750, 600}) {
		t.Errorf("move = %+v, want clamped to the world", got)
	}
}

func TestDisconnectIsBroadcast(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, _, bID := enterTwo(t, url)

	b.Close()
	if got := receive(t, a, "leave").ID; got != bID {
		t.Errorf("leave id = %d, want %d", got, bID)
	}
	c := dial(t, url)
	if got := receive(t, c, "welcome").Participants; len(got) != 1 {
		t.Errorf("participants = %+v, want only the remaining one", got)
	}
}

func TestInvalidMessagesAreIgnored(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, _, _ := enterTwo(t, url)

	for _, text := range []string{
		``, `not json`, `null`, `[]`, `"move"`, `{}`,
		`{"type":"unknown"}`,
		`{"type":"move"}`,
		`{"type":"move","position":{"x":100,"y":200}}`,
		`{"type":"move","position":{"x":100},"target":{"x":100,"y":200}}`,
		`{"type":"move","position":{"x":"100","y":200},"target":{"x":100,"y":200}}`,
		`{"type":"move","position":{"x":1e999,"y":200},"target":{"x":100,"y":200}}`,
	} {
		send(t, a, text)
	}
	send(t, a, moveText(300, 400, 300, 400))
	// 不正な分は何も配信されず、最初に届くのが正しい移動になる
	if got := receive(t, b, "move").Participant.Position; got != (point{300, 400}) {
		t.Errorf("position = %+v, want the valid move", got)
	}
}

func TestOversizedMessageDisconnectsOnlyTheSender(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, aID, _ := enterTwo(t, url)

	send(t, a, strings.Repeat("x", maxMessageBytes+1))
	if got := receive(t, b, "leave").ID; got != aID {
		t.Errorf("leave id = %d, want %d", got, aID)
	}
}

func TestSilentConnectionTimesOutButPongKeepsAlive(t *testing.T) {
	s := newPresenceServer(defaultAllowedOrigins)
	s.pingInterval = 50 * time.Millisecond
	s.idleTimeout = 500 * time.Millisecond
	url := startServer(t, s)

	// alive は受信を続けるので ping に pong が返る。silent は読まないので返らない
	alive := dial(t, url)
	receive(t, alive, "welcome")
	silent := dial(t, url)
	silentID := receive(t, silent, "welcome").Self.ID
	receive(t, alive, "join")

	if got := receive(t, alive, "leave").ID; got != silentID {
		t.Fatalf("leave id = %d, want %d", got, silentID)
	}
	alive.SetReadDeadline(time.Now().Add(2 * s.idleTimeout))
	var message received
	err := websocket.JSON.Receive(alive, &message)
	if netErr, ok := err.(net.Error); !ok || !netErr.Timeout() {
		t.Errorf("alive connection: err = %v, message = %+v; want it to stay open", err, message)
	}
}

func TestOriginCheck(t *testing.T) {
	url := startServer(t, newPresenceServer([]string{"https://plaza.example"}))
	for origin, want := range map[string]int{
		"https://plaza.example": http.StatusSwitchingProtocols,
		"https://evil.example":  http.StatusForbidden,
		"null":                  http.StatusForbidden,
		"":                      http.StatusForbidden,
	} {
		req, err := http.NewRequest(http.MethodGet, "http"+strings.TrimPrefix(url, "ws"), nil)
		if err != nil {
			t.Fatal(err)
		}
		for key, value := range map[string]string{
			"Connection":            "Upgrade",
			"Upgrade":               "websocket",
			"Sec-WebSocket-Version": "13",
			"Sec-WebSocket-Key":     "dGhlIHNhbXBsZSBub25jZQ==",
		} {
			req.Header.Set(key, value)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := http.DefaultTransport.RoundTrip(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("origin %q: status = %d, want %d", origin, res.StatusCode, want)
		}
	}
}

func TestAllowedOrigins(t *testing.T) {
	t.Setenv("ALLOWED_ORIGINS", "")
	if got := allowedOrigins(); !reflect.DeepEqual(got, defaultAllowedOrigins) {
		t.Errorf("default = %v", got)
	}
	t.Setenv("ALLOWED_ORIGINS", "https://a.example, https://b.example,")
	if got, want := allowedOrigins(), []string{"https://a.example", "https://b.example"}; !reflect.DeepEqual(got, want) {
		t.Errorf("origins = %v, want %v", got, want)
	}
}

func TestCloseAllEndsConnectionsAndRefusesNewOnes(t *testing.T) {
	s := newPresenceServer(defaultAllowedOrigins)
	url := startServer(t, s)
	a, _, _, _ := enterTwo(t, url)

	s.hub.closeAll()
	var message received
	a.SetReadDeadline(time.Now().Add(5 * time.Second))
	if err := websocket.JSON.Receive(a, &message); err == nil {
		t.Errorf("received %+v, want the connection to be closed", message)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	s.hub.wait(ctx)
	if ctx.Err() != nil {
		t.Fatal("connections did not finish after closeAll")
	}
	if _, err := s.hub.join(); err != errHubClosed {
		t.Errorf("join after close: err = %v, want %v", err, errHubClosed)
	}
}

func TestHubRefusesWhenFull(t *testing.T) {
	h := newHub()
	var last *member
	for range maxParticipants {
		m, err := h.join()
		if err != nil {
			t.Fatal(err)
		}
		last = m
	}
	if _, err := h.join(); err != errHubFull {
		t.Fatalf("err = %v, want %v", err, errHubFull)
	}
	h.leave(last)
	if _, err := h.join(); err != nil {
		t.Errorf("join after a leave: %v", err)
	}
}

func TestHubDropsStuckMemberWithoutBlocking(t *testing.T) {
	h := newHub()
	stuck, _ := h.join()
	mover, _ := h.join()
	// stuck の送信待ちを誰も取り出さないまま、バッファを超える数を配信する
	for range sendBuffer + 1 {
		h.move(mover, point{400, 300}, point{400, 300})
	}
	if h.members[stuck.state.ID] != nil {
		t.Error("stuck member is still in the hub")
	}
	<-mover.send // welcome
	if got, want := <-mover.send, `{"type":"leave","id":1}`; got != want {
		t.Errorf("message = %s, want %s", got, want)
	}
	h.leave(stuck) // 退室済みでも二重に閉じない
}

// join の配信中に詰まった参加者が外れた場合、入室者にも leave が届くこと。
// （登録前に配信していた頃は、welcome に載った退室済み参加者が入室者の画面に残った）
func TestHubJoinNotifiesNewcomerWhenStuckMemberDrops(t *testing.T) {
	h := newHub()
	stuck, _ := h.join()
	// stuck の送信バッファをちょうど満杯にする（welcome と join の2件＋move で上限まで）。
	// 満杯のまま次の配信が来ると、その配信の中で外れる。
	observer, _ := h.join()
	<-observer.send // welcome
	for range sendBuffer - 2 {
		h.move(observer, point{400, 300}, point{400, 300})
	}
	// この join の配信で stuck が外れ、入室者にも leave が届くはず
	newcomer, err := h.join()
	if err != nil {
		t.Fatalf("join: %v", err)
	}
	if h.members[stuck.state.ID] != nil {
		t.Error("stuck member is still in the hub")
	}
	<-newcomer.send // welcome（stuck が載っている）
	select {
	case got := <-newcomer.send:
		if want := `{"type":"leave","id":1}`; got != want {
			t.Errorf("newcomer message = %s, want %s", got, want)
		}
	default:
		// join は同期処理なので、届いていなければ回帰（受信待ちで止まらないよう即失敗させる）
		t.Fatal("newcomer did not receive leave for the dropped participant")
	}
	// 既存の参加者にも join の後に leave が届く
	<-observer.send // join
	if got, want := <-observer.send, `{"type":"leave","id":1}`; got != want {
		t.Errorf("observer message = %s, want %s", got, want)
	}
}

func TestSpawnPointsAreInsideWorldAndDistinct(t *testing.T) {
	seen := map[point]bool{}
	for id := 1; id <= 15; id++ {
		p := spawnPoint(id)
		if clampToWorld(p) != p {
			t.Errorf("spawnPoint(%d) = %+v is outside the world", id, p)
		}
		if seen[p] {
			t.Errorf("spawnPoint(%d) = %+v is already used", id, p)
		}
		seen[p] = true
	}
}

func TestChatReachesEveryoneIncludingSender(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, aID, _ := enterTwo(t, url)

	send(t, a, chatText("こんにちは"))
	var raw string
	b.SetReadDeadline(time.Now().Add(5 * time.Second))
	if err := websocket.Message.Receive(b, &raw); err != nil {
		t.Fatal(err)
	}
	// 形式そのものを固定する（web 側の presence.ts と docs/presence-protocol.md に対応）
	if want := fmt.Sprintf(`{"type":"chat","id":%d,"text":"こんにちは"}`, aID); raw != want {
		t.Errorf("chat = %s\nwant %s", raw, want)
	}
	// 本人にも同じ発言が届く（web は受信した発言だけを吹き出しにする）
	if got := receive(t, a, "chat"); got.ID != aID || got.Text != "こんにちは" {
		t.Errorf("sender got %+v, want its own chat", got)
	}
}

func TestChatIsTrimmedAndInvalidChatsAreIgnored(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, _, _ := enterTwo(t, url)

	for _, text := range []string{
		`{"type":"chat"}`,
		`{"type":"chat","text":1}`,
		`{"type":"chat","text":null}`,
		chatText(""),
		chatText("   "),
		chatText("\u3000\n\t"),
		chatText("\u0000\u0007"),
		chatText(strings.Repeat("あ", maxChatRunes+1)),
	} {
		send(t, a, text)
	}
	// 無視された発言は連投の間隔に数えないので、次の正しい発言はすぐ届く
	send(t, a, chatText("  届く  "))
	if got := receive(t, b, "chat").Text; got != "届く" {
		t.Errorf("text = %q, want the trimmed valid chat", got)
	}
}

func TestChatTooSoonIsIgnored(t *testing.T) {
	s := newPresenceServer(defaultAllowedOrigins)
	// 本番の300msだと、CIの遅延で「2」が間隔を超えて届き間欠的に失敗する。
	// このテストが作った s だけを、サーバー起動前（goroutine が読み始める前）に長くする。
	s.chatInterval = 2 * time.Second
	url := startServer(t, s)
	a, b, _, _ := enterTwo(t, url)

	send(t, a, chatText("1"))
	send(t, a, chatText("2")) // 間隔が短いので無視される
	time.Sleep(s.chatInterval + 50*time.Millisecond)
	send(t, a, chatText("3"))
	for _, want := range []string{"1", "3"} {
		if got := receive(t, b, "chat").Text; got != want {
			t.Errorf("text = %q, want %q", got, want)
		}
	}
}

func TestChatHTMLIsDeliveredAsPlainText(t *testing.T) {
	url := startServer(t, newPresenceServer(defaultAllowedOrigins))
	a, b, _, _ := enterTwo(t, url)

	text := `<img src=x onerror="alert(1)"><b>&amp;</b>`
	send(t, a, chatText(text))
	if got := receive(t, b, "chat").Text; got != text {
		t.Errorf("text = %q, want it unchanged %q", got, text)
	}
}

func TestNormalizeChat(t *testing.T) {
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"hello", "hello", true},
		{"  前後の空白  ", "前後の空白", true},
		{"\u3000全角空白\u3000", "全角空白", true},
		{"改行\nと\tタブ", "改行とタブ", true},             // 制御文字は取り除く（吹き出しは1行の文として扱う）
		{"a\u0000b\u007fc\u0085d", "abcd", true}, // C0・DEL・C1
		{"😀👍🏽", "😀👍🏽", true},
		{strings.Repeat("あ", maxChatRunes), strings.Repeat("あ", maxChatRunes), true},
		{strings.Repeat("😀", maxChatRunes), strings.Repeat("😀", maxChatRunes), true}, // 上限はバイト数でなく文字数
		{strings.Repeat("あ", maxChatRunes) + "\n", strings.Repeat("あ", maxChatRunes), true},
		{strings.Repeat("あ", maxChatRunes+1), "", false}, // 切り捨てずに無視する
		{"", "", false},
		{" \t\n\u3000", "", false},
		{"\u0000", "", false},
		// 書式文字（Cf）は取り除く。ゼロ幅だけの発言は見た目が空なので無視する
		{"\u200b", "", false},
		{"\u200b\u2060\u00ad\u200e\u202e", "", false},
		{"\u200d\u200c", "", false}, // 残す結合子だけでも見た目は空
		{" \u200d \u3000", "", false},
		{"a\u200bb\u2060c", "abc", true},
		// 絵文字の合成に使う ZWJ・ZWNJ は残す
		{"👨\u200d👩\u200d👧", "👨\u200d👩\u200d👧", true},
		{"🏳️\u200d🌈", "🏳️\u200d🌈", true},
		{"a\u200cb", "a\u200cb", true},
		// U+FEFF（BOM）は TrimSpace では落ちないが、Cf として取り除く
		{"\ufeffhello\ufeff", "hello", true},
		{"\ufeff 前後 \ufeff", "前後", true},
		{"\ufeff", "", false},
	} {
		got, ok := normalizeChat(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("normalizeChat(%q) = %q, %v; want %q, %v", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestHubChatIgnoresMemberWhoLeft(t *testing.T) {
	h := newHub()
	gone, _ := h.join()
	stay, _ := h.join()
	<-stay.send // welcome
	h.leave(gone)
	<-stay.send // leave
	h.chat(gone, "hello")
	select {
	case got := <-stay.send:
		t.Errorf("received %s from a member who left", got)
	default:
	}
}
