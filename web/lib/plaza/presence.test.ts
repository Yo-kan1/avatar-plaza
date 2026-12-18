import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_AVATARS } from "../avatar/samples.ts";
import { appearanceOf } from "./appearance.ts";
import { SPEED, type Point } from "./movement.ts";
import {
  INITIAL_PRESENCE,
  SEND_INTERVAL,
  SNAP_DISTANCE,
  applyMessage,
  disconnected,
  encodeMove,
  isAnyoneMoving,
  parseServerMessage,
  reconnectDelay,
  shouldSendMotion,
  stepOthers,
  type Participant,
  type PresenceState,
} from "./presence.ts";

const at = (id: number, position: Point, target: Point = position): Participant => ({
  id,
  position,
  target,
});

const A = at(1, { x: 400, y: 300 });
const B = at(2, { x: 280, y: 300 });
const ME = at(3, { x: 520, y: 300 });

const stateWith = (...others: Participant[]): PresenceState => ({
  selfId: ME.id,
  others: new Map(others.map((p) => [p.id, p])),
});

test("welcome で自分の ID と、すでにいる人の一覧に置き換わる", () => {
  const state = applyMessage(stateWith(at(9, { x: 100, y: 200 })), {
    type: "welcome",
    self: ME,
    participants: [A, B],
  });
  assert.deepEqual(state, stateWith(A, B));
});

test("join で増え、leave で消える。元の状態は変わらない", () => {
  const before = stateWith(A);
  const joined = applyMessage(before, { type: "join", participant: B });
  assert.deepEqual(joined, stateWith(A, B));
  assert.deepEqual(applyMessage(joined, { type: "leave", id: A.id }), stateWith(B));
  assert.deepEqual(before, stateWith(A));
});

test("知らない ID の move と leave では何も変わらない", () => {
  const state = stateWith(A);
  assert.equal(applyMessage(state, { type: "move", participant: B }), state);
  assert.equal(applyMessage(state, { type: "leave", id: B.id }), state);
});

test("move の小さなずれは、表示中の位置から歩いて新しい目標へ向かう", () => {
  const target = { x: 700, y: 300 };
  const moved = applyMessage(stateWith(A), {
    type: "move",
    participant: at(A.id, { x: 400 + SNAP_DISTANCE, y: 300 }, target),
  });
  assert.deepEqual(moved.others.get(A.id), at(A.id, A.position, target));

  const stepped = stepOthers(moved, 0.05);
  assert.equal(stepped.others.get(A.id)?.position.x, 400 + SPEED * 0.05);
  assert.ok(isAnyoneMoving(stepped));
});

test("move の位置が大きく離れていれば、届いた位置へ合わせる", () => {
  const reported = at(A.id, { x: 401 + SNAP_DISTANCE, y: 300 });
  const moved = applyMessage(stateWith(A), { type: "move", participant: reported });
  assert.deepEqual(moved.others.get(A.id), reported);
});

test("全員が止まっていれば stepOthers は同じ状態を返す", () => {
  const state = stateWith(A, B);
  assert.equal(stepOthers(state, 0.05), state);
  assert.equal(isAnyoneMoving(state), false);
});

test("chat では参加者の状態は変わらない", () => {
  const state = stateWith(A);
  assert.equal(applyMessage(state, { type: "chat", id: A.id, text: "hi" }), state);
});

test("切断中は他の参加者を消し、自分の ID は残す", () => {
  assert.deepEqual(disconnected(stateWith(A, B)), stateWith());
  assert.deepEqual(disconnected(INITIAL_PRESENCE), INITIAL_PRESENCE);
});

test("api のメッセージを解釈する", () => {
  const messages = [
    { type: "welcome", self: ME, participants: [A, B] },
    { type: "welcome", self: ME, participants: [] },
    { type: "join", participant: A },
    { type: "move", participant: A },
    { type: "leave", id: 1 },
    { type: "chat", id: 1, text: "<b>こんにちは</b>" },
  ];
  for (const message of messages) {
    assert.deepEqual(parseServerMessage(JSON.stringify(message)), message);
  }
});

test("形式の違うメッセージは null にする", () => {
  const invalid = [
    "not json",
    "null",
    "[]",
    '{"type":"unknown"}',
    '{"type":"welcome","participants":[]}',
    JSON.stringify({ type: "welcome", self: ME, participants: null }),
    JSON.stringify({ type: "welcome", self: ME, participants: [A, { id: 2 }] }),
    '{"type":"join"}',
    '{"type":"move","participant":{"id":1,"position":{"x":"1","y":2},"target":{"x":1,"y":2}}}',
    '{"type":"move","participant":{"id":1,"position":{"x":1e999,"y":2},"target":{"x":1,"y":2}}}',
    '{"type":"leave","id":"1"}',
    '{"type":"chat","id":1}',
    '{"type":"chat","id":1,"text":2}',
    '{"type":"chat","id":"1","text":"hi"}',
    new ArrayBuffer(1),
  ];
  for (const data of invalid) assert.equal(parseServerMessage(data), null, String(data));
});

test("送るメッセージは位置と目標だけを持つ", () => {
  assert.equal(
    encodeMove(at(1, { x: 1, y: 2 }, { x: 3, y: 4 })),
    '{"type":"move","position":{"x":1,"y":2},"target":{"x":3,"y":4}}',
  );
});

test("移動中は間隔を空けて送り、止まったら最後の位置をすぐ送る", () => {
  const last = { motion: A, at: 1000 };
  const moved = at(A.id, { x: 410, y: 300 });
  assert.equal(shouldSendMotion(null, A, false, 0), true);
  assert.equal(shouldSendMotion(last, moved, true, 1000 + SEND_INTERVAL - 1), false);
  assert.equal(shouldSendMotion(last, moved, true, 1000 + SEND_INTERVAL), true);
  assert.equal(shouldSendMotion(last, moved, false, 1001), true);
  // 壁に向かってキーを押し続けているときなど、変化がなければ送らない
  assert.equal(shouldSendMotion(last, { ...A }, true, 99_999), false);
});

test("再接続の待ち時間は倍々に延び、30秒を超えない", () => {
  const longest = [0, 1, 2, 3, 4, 5, 100].map((n) => reconnectDelay(n, () => 1));
  assert.deepEqual(longest, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(reconnectDelay(0, () => 0), 500);
});

test("見た目は ID だけで決まり、続き番号の人とは区別できる", () => {
  assert.equal(appearanceOf(1).avatar, SAMPLE_AVATARS[0]);
  assert.equal(appearanceOf(4).avatar, SAMPLE_AVATARS[0]);
  const looks = Array.from({ length: 50 }, (_, i) => appearanceOf(i + 1));
  assert.equal(new Set(looks.map((l) => l.label)).size, 50);
  assert.equal(new Set(looks.map((l) => l.color)).size, 50);
});
