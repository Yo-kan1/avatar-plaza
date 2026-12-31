import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUBBLE_DURATION,
  BUBBLE_MAX_WIDTH,
  CHAT_LOG_LIMIT,
  CHAT_SEND_INTERVAL,
  MAX_CHAT_LENGTH,
  NO_BUBBLES,
  NO_CHAT_LOG,
  appendLog,
  applyChatLog,
  applyChatMessage,
  bubbleClock,
  bubblePlacement,
  canSendChat,
  chatLength,
  cleanChat,
  draftLength,
  encodeChat,
  expireBubbles,
  expiryDelay,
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

test("書式文字（ゼロ幅など）は取り除き、見た目が空なら送らない。ZWJ・ZWNJ は残す", () => {
  for (const blank of ["\u200b", "\u200b\u2060\u00ad\u200e\u202e", "\u200d\u200c", " \u200d \u3000", "\ufeff"]) {
    assert.equal(normalizeChat(blank), null, JSON.stringify(blank));
  }
  assert.equal(normalizeChat("a\u200bb\u2060c"), "abc");
  // 絵文字の合成に使う ZWJ と、ZWNJ は残す
  for (const joined of ["👨\u200d👩\u200d👧", "🏳️\u200d🌈", "a\u200cb"]) {
    assert.equal(normalizeChat(joined), joined, JSON.stringify(joined));
  }
  // U+FEFF（BOM）は取り除く（api と同じ結果になる）
  assert.equal(normalizeChat("\ufeffhello\ufeff"), "hello");
  assert.equal(normalizeChat("\ufeff 前後 \ufeff"), "前後");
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

test("カウンタ用の文字数は送信時の整形後の文字数と一致する（Issue #19）", () => {
  const max = "あ".repeat(MAX_CHAT_LENGTH);
  // 除去される文字（ゼロ幅スペース・BOM・制御文字・前後の空白）は数えない
  for (const noisy of [max + "\u200b", "\u200b" + max, ` ${max}\n`, "\ufeff" + max + "\u2060", max.slice(1) + "\u0000あ"]) {
    assert.equal(draftLength(noisy), MAX_CHAT_LENGTH, JSON.stringify(noisy));
    assert.equal(draftLength(noisy), chatLength(cleanChat(noisy)));
    assert.equal(normalizeChat(noisy), cleanChat(noisy)); // 上限ちょうどなので送れる
  }
  // 上限超えは、カウンタが超過を示すときだけ送れない
  const over = max + "あ\u200b";
  assert.equal(draftLength(over), MAX_CHAT_LENGTH + 1);
  assert.equal(normalizeChat(over), null);
  // 残す文字（ZWJ）は数える。見た目が空なら 0
  assert.equal(draftLength("👨\u200d👩"), 3);
  assert.equal(draftLength("\u200b \n"), 0);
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

test("タイマーの待ち時間は次の期限まで。過ぎていれば 0", () => {
  assert.equal(expiryDelay(NO_BUBBLES, NOW), null);
  const bubbles = bubblesOf([1, "a", NOW + 5], [2, "b", NOW + 2]);
  assert.equal(expiryDelay(bubbles, NOW), 2);
  assert.equal(expiryDelay(bubbles, NOW + 10), 0);
});

test("タイマー発火時: 期限切れを消す。何も消えなければ別の Map を返してタイマーを置き直させる", () => {
  const bubbles = bubblesOf([1, "古い", NOW], [2, "新しい", NOW + 1]);
  assert.deepEqual(expireBubbles(bubbles, NOW), bubblesOf([2, "新しい", NOW + 1]));
  // 期限より早く発火した（時計が期限に届いていない）場合も、状態は変わったことにする
  const early = expireBubbles(bubbles, NOW - 1);
  assert.notEqual(early, bubbles);
  assert.deepEqual(early, bubbles);
  assert.equal(expiryDelay(early, NOW - 1), 1);
  // 吹き出しがなければ何もしない
  assert.equal(expireBubbles(NO_BUBBLES, NOW), NO_BUBBLES);
});

test("期限の時計は壁時計（Date.now）が戻っても戻らない", (t) => {
  let wall = Date.now();
  t.mock.method(Date, "now", () => (wall -= 60_000)); // 呼ぶたびに1分戻る
  let previous = bubbleClock();
  for (let i = 0; i < 100; i++) {
    const before = wall;
    assert.ok(Date.now() < before); // 壁時計は戻っている
    const now = bubbleClock();
    assert.ok(now >= previous, `${now} < ${previous}`);
    previous = now;
  }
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

test("読み上げ用の履歴: 「発言者: 本文」を追加順に並べ、元の配列は変えない", () => {
  const first = appendLog(NO_CHAT_LOG, "うさぎ", "こんにちは");
  const second = appendLog(first, "くま", "やあ");
  assert.deepEqual(second.map((e) => e.text), ["うさぎ: こんにちは", "くま: やあ"]);
  assert.equal(first.length, 1);
  assert.equal(NO_CHAT_LOG.length, 0);
  assert.equal(new Set(second.map((e) => e.seq)).size, 2); // key が重ならない
});

test("読み上げ用の履歴は直近の上限件数だけ残し、古い順に捨てる。seq は重ならない", () => {
  let log = NO_CHAT_LOG;
  for (let i = 1; i <= CHAT_LOG_LIMIT + 5; i++) log = appendLog(log, "a", `発言${i}`);
  assert.equal(CHAT_LOG_LIMIT, 20);
  assert.equal(log.length, CHAT_LOG_LIMIT);
  assert.equal(log[0].text, "a: 発言6");
  assert.equal(log.at(-1)?.text, `a: 発言${CHAT_LOG_LIMIT + 5}`);
  assert.equal(new Set(log.map((e) => e.seq)).size, CHAT_LOG_LIMIT);
});

test("履歴の受信: chat で足し、welcome で消し、ほかのメッセージでは変えない。本文はそのままの文字列", () => {
  const label = (id: number) => `参加者${id}`;
  const html = '<b onclick="x()">太字</b>';
  let log = applyChatLog(NO_CHAT_LOG, { type: "chat", id: 2, text: html }, label);
  assert.deepEqual(log.map((e) => e.text), [`参加者2: ${html}`]);
  assert.equal(applyChatLog(log, { type: "leave", id: 2 }, label), log);

  const me = { id: 3, position: { x: 1, y: 2 }, target: { x: 1, y: 2 } };
  log = applyChatLog(log, { type: "welcome", self: me, participants: [] }, label);
  assert.equal(log.length, 0);
  assert.equal(applyChatLog(log, { type: "welcome", self: me, participants: [] }, label), log);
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
