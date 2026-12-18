package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"slices"
	"sync"
)

const (
	// maxParticipants は同時に入室できる人数。移動は全員へ配るので、通信量は人数の2乗で増える。
	maxParticipants = 50
	// sendBuffer は1人あたりの未送信メッセージの上限。あふれた参加者は切断する。
	sendBuffer = 256
)

// 広場の論理座標とアバターの大きさ。web/lib/plaza/movement.ts の WORLD / AVATAR_SIZE と揃える。
const (
	worldWidth   = 800
	worldHeight  = 600
	avatarWidth  = 100
	avatarHeight = 120
)

var (
	errHubFull   = errors.New("plaza is full")
	errHubClosed = errors.New("plaza is closed")
)

type point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// clampToWorld は位置（足元の中央）を、全身が広場に収まる範囲へ丸める。
func clampToWorld(p point) point {
	return point{
		X: min(max(p.X, avatarWidth/2), worldWidth-avatarWidth/2),
		Y: min(max(p.Y, avatarHeight), worldHeight),
	}
}

// spawnPoint は入室直後の位置を返す。動く前の人どうしが重なって見えなくならないよう、中央から順にずらす。
func spawnPoint(id int) point {
	xs := []float64{400, 280, 520, 160, 640}
	ys := []float64{300, 440, 580}
	i := id - 1
	return point{X: xs[i%len(xs)], Y: ys[i/len(xs)%len(ys)]}
}

// participant は配信する参加者1人分の状態。
type participant struct {
	ID       int   `json:"id"`
	Position point `json:"position"`
	Target   point `json:"target"`
}

// メッセージ形式は docs/presence-protocol.md を参照。
type welcomeMessage struct {
	Type         string        `json:"type"`
	Self         participant   `json:"self"`
	Participants []participant `json:"participants"`
}

// participantMessage は join と move で使う。
type participantMessage struct {
	Type        string      `json:"type"`
	Participant participant `json:"participant"`
}

type leaveMessage struct {
	Type string `json:"type"`
	ID   int    `json:"id"`
}

// chatMessage の ID は発言者。本人にも届くので、web は ID が自分と一致するかで見た目を分ける。
type chatMessage struct {
	Type string `json:"type"`
	ID   int    `json:"id"`
	Text string `json:"text"`
}

// everyone を broadcast の senderID に渡すと、全員へ送る（ID は1から振るので誰とも一致しない）。
const everyone = 0

// member は入室中の1接続。state は hub.mu で保護する。
type member struct {
	state participant
	// send は hub だけが書き込み、退室時に閉じる。
	send chan string
}

// hub は参加者を ID で管理し、入退室と移動をほかの参加者へ配る。
// 配信は各参加者のバッファに積むだけなので、通信の遅い参加者がいても全体は止まらない。
type hub struct {
	mu      sync.Mutex
	members map[int]*member
	lastID  int
	closed  bool
	// active は入室処理を始めた接続の数。shutdown で終了を待つために使う。
	active sync.WaitGroup
}

func newHub() *hub {
	return &hub{members: map[int]*member{}}
}

// join は参加者を追加し、本人へ welcome を、ほかの参加者へ join を送る。
// 成功した場合、呼び出し側は接続の後始末が終わったら active.Done を呼ぶ。
func (h *hub) join() (*member, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil, errHubClosed
	}
	if len(h.members) >= maxParticipants {
		return nil, errHubFull
	}

	h.lastID++
	start := spawnPoint(h.lastID)
	m := &member{
		state: participant{ID: h.lastID, Position: start, Target: start},
		send:  make(chan string, sendBuffer),
	}

	others := make([]participant, 0, len(h.members)) // 0人でも null ではなく [] を送る
	for _, other := range h.members {
		others = append(others, other.state)
	}
	slices.SortFunc(others, func(a, b participant) int { return a.ID - b.ID })
	m.send <- encode(welcomeMessage{Type: "welcome", Self: m.state, Participants: others})

	// 先に登録してから配信する。配信中に詰まった参加者が外れた場合、その leave も
	// 入室者へ届く（登録前だと welcome に載ったまま消えない参加者が残る）。
	h.members[m.state.ID] = m
	h.broadcast(m.state.ID, participantMessage{Type: "join", Participant: m.state})
	h.active.Add(1)
	return m, nil
}

// move は位置を更新し、ほかの参加者へ配る。範囲外の位置は広場の端に丸める。
func (h *hub) move(m *member, position, target point) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.members[m.state.ID] != m {
		return
	}
	m.state.Position = clampToWorld(position)
	m.state.Target = clampToWorld(target)
	h.broadcast(m.state.ID, participantMessage{Type: "move", Participant: m.state})
}

// chat は発言を本人を含む全員へ配る。text は検証済み（normalizeChat を通したもの）であること。
// 本人にも返すのは、web が吹き出しを配信の受信だけから出すようにし、表示の出どころを1つにするため。
func (h *hub) chat(m *member, text string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.members[m.state.ID] != m {
		return
	}
	h.broadcast(everyone, chatMessage{Type: "chat", ID: m.state.ID, Text: text})
}

// leave は参加者を外し、ほかの参加者へ知らせる。退室済みなら何もしない。
func (h *hub) leave(m *member) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.remove(m)
}

// closeAll は新しい入室を断り、全員の接続を終わらせる。完了は待たない。
func (h *hub) closeAll() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for id, m := range h.members {
		delete(h.members, id)
		close(m.send)
	}
}

// wait は closeAll の後、接続の後始末が終わるか ctx の期限が来るまで待つ。
func (h *hub) wait(ctx context.Context) {
	done := make(chan struct{})
	go func() {
		h.active.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
		log.Print("some participants did not disconnect in time")
	}
}

// remove は h.mu を取得した状態で呼ぶ。
func (h *hub) remove(m *member) {
	if h.members[m.state.ID] != m {
		return
	}
	delete(h.members, m.state.ID)
	close(m.send)
	h.broadcast(m.state.ID, leaveMessage{Type: "leave", ID: m.state.ID})
}

// broadcast は senderID 以外の全員へ送る（everyone なら全員）。h.mu を取得した状態で呼ぶ。
func (h *hub) broadcast(senderID int, message any) {
	text := encode(message)
	var stuck []*member
	for id, m := range h.members {
		if id == senderID {
			continue
		}
		select {
		case m.send <- text:
		default:
			stuck = append(stuck, m)
		}
	}
	for _, m := range stuck {
		log.Printf("participant %d is too slow; disconnecting", m.state.ID)
		h.remove(m)
	}
}

func encode(message any) string {
	b, err := json.Marshal(message)
	if err != nil {
		// 数値と文字列だけの固定の型なので起こらない（位置は JSON から読んだ有限の値）
		panic(err)
	}
	return string(b)
}
