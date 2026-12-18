import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUBBLE_DURATION,
  BUBBLE_MAX_WIDTH,
  CHAT_SEND_INTERVAL,
  MAX_CHAT_LENGTH,
  NO_BUBBLES,
  applyChatMessage,
  bubblePlacement,
  canSendChat,
  chatLength,
  encodeChat,
  nextExpiry,
  normalizeChat,
  pruneBubbles,
  removeBubble,
  showBubble,
  type Bubbles,
} from "./chat.ts";
import { AVATAR_SIZE, WORLD } from "./movement.ts";

const NOW = 1_000_000;

const bubblesOf = (...entries: [number, string, number][]): Bubbles =>
  new Map(entries.map(([id, text, expiresAt]) => [id, { text, expiresAt }]));

test("発言は前後の空白と制御文字を落とし、空なら送らない", () => {
  assert.equal(normalizeChat("  こんにちは  "), "こんにちは");
  assert.equal(normalizeChat("　全角　"), "全角");
  assert.equal(normalizeChat("改行\nと\tタブ"), "改行とタブ");
  assert.equal(normalizeChat("a\u0000b\u007fc\u0085d"), "abcd");
  for (const empty of ["", "   ", "\n\t　", "\u0000"]) {
    assert.equal(normalizeChat(empty), null, JSON.stringify(empty));
  }
});

test("上限は文字数で数え、超えたら切り捨てずに送らない", () => {
  const max = "あ".repeat(MAX_CHAT_LENGTH);
  assert.equal(normalizeChat(max), max);
  assert.equal(normalizeChat(max + "あ"), null);
  // 絵文字は UTF-16 では2単位だが1文字と数える（api のルーン数と同じ）
  const emoji = "😀".repeat(MAX_CHAT_LENGTH);
  assert.equal(chatLength(emoji), MAX_CHAT_LENGTH);
  assert.equal(normalizeChat(emoji), emoji);
  // 前後の空白は数えない
  assert.equal(normalizeChat(` ${max} `), max);
});

test("HTML を含む発言もそのままの文字列として送る", () => {
  const text = '<img src=x onerror="alert(1)">';
  assert.equal(normalizeChat(text), text);
  assert.deepEqual(JSON.parse(encodeChat(text)), { type: "chat", text });
});

test("前の発言から間隔が空くまで送らない", () => {
  assert.equal(canSendChat(null, NOW), true);
  assert.equal(canSendChat(NOW, NOW + CHAT_SEND_INTERVAL - 1), false);
  assert.equal(canSendChat(NOW, NOW + CHAT_SEND_INTERVAL), true);
});

test("新しい発言は前の吹き出しを置き換え、表示時間を数え直す。元の状態は変えない", () => {
  const first = showBubble(NO_BUBBLES, 1, "1つめ", NOW);
  const second = showBubble(first, 1, "2つめ", NOW + 1000);
  assert.deepEqual(second, bubblesOf([1, "2つめ", NOW + 1000 + BUBBLE_DURATION]));
  assert.deepEqual(first, bubblesOf([1, "1つめ", NOW + BUBBLE_DURATION]));
  assert.equal(NO_BUBBLES.size, 0);
});

test("期限が来た吹き出しだけを消し、何も消えなければ同じ状態を返す", () => {
  const bubbles = bubblesOf([1, "古い", NOW], [2, "新しい", NOW + 1]);
  assert.deepEqual(pruneBubbles(bubbles, NOW), bubblesOf([2, "新しい", NOW + 1]));
  assert.equal(pruneBubbles(bubbles, NOW - 1), bubbles);
  assert.deepEqual(pruneBubbles(bubbles, NOW + 1), NO_BUBBLES);
  assert.equal(bubbles.size, 2);
});

test("次に消える時刻は、いちばん早い期限", () => {
  assert.equal(nextExpiry(NO_BUBBLES), null);
  assert.equal(nextExpiry(bubblesOf([1, "a", NOW + 5], [2, "b", NOW + 2])), NOW + 2);
});

test("受信: chat で出し、leave でその人の分を消し、welcome で全て消す", () => {
  let bubbles = applyChatMessage(NO_BUBBLES, { type: "chat", id: 1, text: "やあ" }, NOW);
  bubbles = applyChatMessage(bubbles, { type: "chat", id: 2, text: "どうも" }, NOW);
  assert.deepEqual([...bubbles.keys()], [1, 2]);

  const left = applyChatMessage(bubbles, { type: "leave", id: 1 }, NOW);
  assert.deepEqual(left, bubblesOf([2, "どうも", NOW + BUBBLE_DURATION]));
  assert.equal(removeBubble(left, 1), left); // 吹き出しのない人の退室では変わらない

  const moved = applyChatMessage(bubbles, {
    type: "move",
    participant: { id: 1, position: { x: 1, y: 2 }, target: { x: 1, y: 2 } },
  }, NOW);
  assert.equal(moved, bubbles);

  const me = { id: 3, position: { x: 400, y: 300 }, target: { x: 400, y: 300 } };
  assert.equal(applyChatMessage(bubbles, { type: "welcome", self: me, participants: [] }, NOW).size, 0);
});

test("吹き出しは頭の上の中央に出し、広場の端では切れない側へ寄せる", () => {
  const middle = { x: 400, y: 300 };
  assert.deepEqual(bubblePlacement(middle), {
    anchor: { x: 400, y: 300 - AVATAR_SIZE.height },
    align: "center",
    below: false,
  });

  const left = bubblePlacement({ x: AVATAR_SIZE.width / 2, y: 300 });
  assert.equal(left.align, "start");
  assert.equal(left.anchor.x, 0);

  const right = bubblePlacement({ x: WORLD.width - AVATAR_SIZE.width / 2, y: 300 });
  assert.equal(right.align, "end");
  assert.equal(right.anchor.x, WORLD.width);
  assert.ok(right.anchor.x - BUBBLE_MAX_WIDTH >= 0);

  // 上の端では頭の上に余白がないので足元の下に出す
  const top = bubblePlacement({ x: 400, y: AVATAR_SIZE.height });
  assert.deepEqual(top, { anchor: { x: 400, y: AVATAR_SIZE.height }, align: "center", below: true });
});
