package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestClampToWorldBoundaries(t *testing.T) {
	for _, tc := range []struct{ in, want point }{
		{point{50, 120}, point{50, 120}},     // 左上の境界はそのまま
		{point{750, 600}, point{750, 600}},   // 右下の境界はそのまま
		{point{49.9, 119.9}, point{50, 120}}, // 境界のすぐ外は境界へ
		{point{750.1, 600.1}, point{750, 600}},
		{point{400, 300}, point{400, 300}}, // 内側は変えない
		{point{-1e9, 1e9}, point{50, 600}},
	} {
		if got := clampToWorld(tc.in); got != tc.want {
			t.Errorf("clampToWorld(%+v) = %+v, want %+v", tc.in, got, tc.want)
		}
	}
}

func TestSpawnPointOrderAndWrapAround(t *testing.T) {
	if got, want := spawnPoint(1), (point{400, 300}); got != want {
		t.Errorf("spawnPoint(1) = %+v, want center %+v", got, want)
	}
	// 位置は5×3=15通りで一巡する（ID は増え続けるので、大きな ID でも範囲内に収まる）
	for _, id := range []int{16, 31, 1000, 1 << 30} {
		p := spawnPoint(id)
		if clampToWorld(p) != p {
			t.Errorf("spawnPoint(%d) = %+v is outside the world", id, p)
		}
	}
	if spawnPoint(16) != spawnPoint(1) {
		t.Errorf("spawnPoint(16) = %+v, want it to wrap to spawnPoint(1) = %+v", spawnPoint(16), spawnPoint(1))
	}
}

func TestParseMove(t *testing.T) {
	for _, tc := range []struct {
		name, in string
		ok       bool
	}{
		{"valid", moveText(1, 2, 3, 4), true},
		{"zero values are valid", moveText(0, 0, 0, 0), true},
		{"negative values are valid (clamped later)", moveText(-5, -6, 7, 8), true},
		{"wrong type", `{"type":"chat","position":{"x":1,"y":2},"target":{"x":3,"y":4}}`, false},
		{"missing type", `{"position":{"x":1,"y":2},"target":{"x":3,"y":4}}`, false},
		{"missing target", `{"type":"move","position":{"x":1,"y":2}}`, false},
		{"missing y", `{"type":"move","position":{"x":1},"target":{"x":3,"y":4}}`, false},
		{"null coordinate", `{"type":"move","position":{"x":null,"y":2},"target":{"x":3,"y":4}}`, false},
		{"string coordinate", `{"type":"move","position":{"x":"1","y":2},"target":{"x":3,"y":4}}`, false},
		{"not json", `move`, false},
		{"empty", ``, false},
		{"array", `[]`, false},
	} {
		position, target, ok := parseMove([]byte(tc.in))
		if ok != tc.ok {
			t.Errorf("%s: ok = %v, want %v", tc.name, ok, tc.ok)
		}
		if !ok && (position != point{} || target != point{}) {
			t.Errorf("%s: got %+v %+v with ok = false, want zero values", tc.name, position, target)
		}
	}
	position, target, _ := parseMove([]byte(moveText(1.5, 2, 3, 4.25)))
	if position != (point{1.5, 2}) || target != (point{3, 4.25}) {
		t.Errorf("parseMove = %+v %+v, want {1.5 2} {3 4.25}", position, target)
	}
}

func TestParseChat(t *testing.T) {
	for _, tc := range []struct {
		name, in, want string
		ok             bool
	}{
		{"valid", `{"type":"chat","text":"こんにちは"}`, "こんにちは", true},
		{"normalized", `{"type":"chat","text":"  hi\n"}`, "hi", true},
		{"wrong type", `{"type":"move","text":"hi"}`, "", false},
		{"missing text", `{"type":"chat"}`, "", false},
		{"non-string text", `{"type":"chat","text":123}`, "", false},
		{"null text", `{"type":"chat","text":null}`, "", false},
		{"too long", `{"type":"chat","text":"` + strings.Repeat("a", maxChatRunes+1) + `"}`, "", false},
		{"not json", `chat`, "", false},
	} {
		got, ok := parseChat([]byte(tc.in))
		if got != tc.want || ok != tc.ok {
			t.Errorf("%s: parseChat = %q, %v; want %q, %v", tc.name, got, ok, tc.want, tc.ok)
		}
	}
}

func TestIsJoiner(t *testing.T) {
	for r, want := range map[rune]bool{'\u200c': true, '\u200d': true, '\u200b': false,'\uFEFF': false, ' ': false, 'a': false} {
		if got := isJoiner(r); got != want {
			t.Errorf("isJoiner(%U) = %v, want %v", r, got, want)
		}
	}
}

func TestHubFirstWelcomeHasEmptyListNotNull(t *testing.T) {
	h := newHub()
	m, err := h.join()
	if err != nil {
		t.Fatal(err)
	}
	got := <-m.send
	if !strings.Contains(got, `"participants":[]`) {
		t.Errorf("welcome = %s, want participants to be [] rather than null", got)
	}
	if m.state.Position != m.state.Target || m.state.Position != spawnPoint(1) {
		t.Errorf("state = %+v, want it to start at rest on spawnPoint(1)", m.state)
	}
}

func TestHubWelcomeListsParticipantsInIDOrder(t *testing.T) {
	h := newHub()
	for range 8 {
		if _, err := h.join(); err != nil {
			t.Fatal(err)
		}
	}
	m, _ := h.join()
	var msg received
	if err := json.Unmarshal([]byte(<-m.send), &msg); err != nil {
		t.Fatal(err)
	}
	if len(msg.Participants) != 8 {
		t.Fatalf("participants = %d, want 8", len(msg.Participants))
	}
	for i, p := range msg.Participants {
		if p.ID != i+1 {
			t.Errorf("participants[%d].ID = %d, want %d", i, p.ID, i+1)
		}
	}
}

func TestHubIDsAreNotReused(t *testing.T) {
	h := newHub()
	a, _ := h.join()
	h.leave(a)
	b, _ := h.join()
	if b.state.ID == a.state.ID {
		t.Errorf("ID %d was reused after leave", b.state.ID)
	}
}

func TestHubMoveIgnoresMemberWhoLeft(t *testing.T) {
	h := newHub()
	gone, _ := h.join()
	stay, _ := h.join()
	<-stay.send // welcome
	h.leave(gone)
	<-stay.send // leave
	h.move(gone, point{10, 10}, point{20, 20})
	select {
	case got := <-stay.send:
		t.Errorf("received %s from a member who left", got)
	default:
	}
}

func TestHubMoveDoesNotEchoToSender(t *testing.T) {
	h := newHub()
	a, _ := h.join()
	<-a.send // welcome
	h.move(a, point{100, 200}, point{300, 400})
	select {
	case got := <-a.send:
		t.Errorf("sender received its own move: %s", got)
	default:
	}
	if a.state.Position != (point{100, 200}) || a.state.Target != (point{300, 400}) {
		t.Errorf("state = %+v, want the moved position and target", a.state)
	}
}

func TestHubCloseAllIsIdempotentAndRefusesJoin(t *testing.T) {
	h := newHub()
	m, _ := h.join()
	h.closeAll()
	h.closeAll() // 二重に閉じても panic しない
	for range m.send {
		// 閉じられているので読み切れる
	}
	if _, err := h.join(); err != errHubClosed {
		t.Errorf("join after closeAll: err = %v, want %v", err, errHubClosed)
	}
	h.leave(m) // 退室済みでも二重に閉じない
}

func TestHubWaitReturnsWhenDoneOrDeadline(t *testing.T) {
	h := newHub()
	h.wait(context.Background()) // 待つ接続がなければすぐ戻る

	m, _ := h.join() // active が1になる
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	start := time.Now()
	h.wait(ctx) // 後始末が終わらないので期限で戻る
	if time.Since(start) < 15*time.Millisecond {
		t.Error("wait returned before the deadline although a connection was still active")
	}

	h.leave(m)
	h.active.Done()
	h.wait(context.Background()) // 終わった後はすぐ戻る
}
