import { AVATAR_SIZE, WORLD, type Point } from "./movement.ts";
import type { ServerMessage } from "./presence.ts";

/** 1回の発言の上限（文字数。絵文字も1文字と数える）。api の maxChatRunes と揃える。 */
export const MAX_CHAT_LENGTH = 100;

/** 吹き出しを表示しておく時間（ミリ秒） */
export const BUBBLE_DURATION = 5000;

/**
 * 発言を送る最短の間隔（ミリ秒）。api は 300 ミリ秒より早い発言を無視するので、
 * 通信の揺らぎで間隔が詰まって届いても無視されないよう、少し長めにしている。
 */
export const CHAT_SEND_INTERVAL = 400;

/**
 * 吹き出しの期限に使う時計（ミリ秒）。performance.now() は単調増加で、OS の時計合わせや
 * 手動の変更で戻らない。Date.now() だと時計が戻ったときに期限が来ないまま吹き出しが残る。
 */
export function bubbleClock(): number {
  return performance.now();
}

/** 表示中の吹き出し1つ分。expiresAt は bubbleClock() と同じ基準のミリ秒。 */
export type Bubble = { text: string; expiresAt: number };

/** 発言者の参加者 ID → 吹き出し。1人につき1つで、新しい発言が前の発言を置き換える。 */
export type Bubbles = ReadonlyMap<number, Bubble>;

export const NO_BUBBLES: Bubbles = new Map();

/** 文字数。サーバーと同じく UTF-16 の長さではなくコードポイント数で数える。 */
export function chatLength(text: string): number {
  return [...text].length;
}

/** 取り除く文字: 制御文字（Cc）と書式文字（Cf）。ただし絵文字の合成に使う ZWNJ・ZWJ は残す。 */
const INVISIBLE = /(?![\u200c\u200d])[\p{Cc}\p{Cf}]/gu;

/** 空白と ZWNJ・ZWJ だけで、見た目が空の文字列 */
const BLANK = /^[\s\u200c\u200d]*$/u;

/**
 * 発言の整形だけを行う（空・上限の判定はしない）。api の normalizeChat と同じ規則。
 * 制御文字（改行・タブを含む）と書式文字（U+200B・U+FEFF など。ZWJ・ZWNJ は残す）を取り除いてから前後の空白を落とす。
 * 送信（normalizeChat）と入力欄の文字数カウンタ（draftLength）が同じ規則を共有するための関数。
 */
export function cleanChat(text: string): string {
  return text.replace(INVISIBLE, "").trim();
}

/** 入力欄の文字数カウンタ用。送信時と同じ整形（cleanChat）をした後の文字数。 */
export function draftLength(text: string): number {
  return chatLength(cleanChat(text));
}

/**
 * 送る前の発言を api（api/presence.go の normalizeChat）と同じ規則で整える（整形は cleanChat）。
 * 見た目が空か上限を超えていれば null（切り捨てはしない）。
 */
export function normalizeChat(text: string): string | null {
  const normalized = cleanChat(text);
  if (BLANK.test(normalized) || chatLength(normalized) > MAX_CHAT_LENGTH) return null;
  return normalized;
}

/** 前の発言から間隔が空いていて、今送ってよいか。 */
export function canSendChat(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= CHAT_SEND_INTERVAL;
}

export function encodeChat(text: string): string {
  return JSON.stringify({ type: "chat", text });
}

/** 発言者の吹き出しを出す。前の吹き出しがあれば置き換え、表示時間も数え直す。 */
export function showBubble(bubbles: Bubbles, id: number, text: string, now: number): Bubbles {
  return new Map(bubbles).set(id, { text, expiresAt: now + BUBBLE_DURATION });
}

export function removeBubble(bubbles: Bubbles, id: number): Bubbles {
  if (!bubbles.has(id)) return bubbles;
  const next = new Map(bubbles);
  next.delete(id);
  return next;
}

/** 期限切れの吹き出しを取り除く。何も消えなければ同じ Map を返す（再描画を起こさない）。 */
export function pruneBubbles(bubbles: Bubbles, now: number): Bubbles {
  let next: Map<number, Bubble> | null = null;
  for (const [id, bubble] of bubbles) {
    if (bubble.expiresAt > now) continue;
    next ??= new Map(bubbles);
    next.delete(id);
  }
  return next ?? bubbles;
}

/** いちばん早く期限が来る時刻。吹き出しがなければ null。 */
export function nextExpiry(bubbles: Bubbles): number | null {
  let earliest: number | null = null;
  for (const { expiresAt } of bubbles.values()) {
    if (earliest === null || expiresAt < earliest) earliest = expiresAt;
  }
  return earliest;
}

/** 次の期限までタイマーを待つ時間（ミリ秒）。期限を過ぎていれば 0、吹き出しがなければ null。 */
export function expiryDelay(bubbles: Bubbles, now: number): number | null {
  const expiry = nextExpiry(bubbles);
  return expiry === null ? null : Math.max(0, expiry - now);
}

/**
 * 期限タイマーが発火したときの次の状態。期限切れを消す。タイマーが期限より早く発火して
 * 何も消えなかった場合は、中身が同じ別の Map を返す（状態が変わったことにしてタイマーを置き直させる）。
 */
export function expireBubbles(bubbles: Bubbles, now: number): Bubbles {
  const next = pruneBubbles(bubbles, now);
  return next === bubbles && bubbles.size > 0 ? new Map(bubbles) : next;
}

/**
 * 受信したメッセージを吹き出しに反映する。
 * welcome（入室・再接続）で全て消し、leave でその人の吹き出しを消し、chat で出す。
 */
export function applyChatMessage(bubbles: Bubbles, message: ServerMessage, now: number): Bubbles {
  switch (message.type) {
    case "welcome":
      return bubbles.size === 0 ? bubbles : NO_BUBBLES;
    case "leave":
      return removeBubble(bubbles, message.id);
    case "chat":
      return showBubble(bubbles, message.id, message.text, now);
    default:
      return bubbles;
  }
}

/** 読み上げ用の発言履歴に残す件数の上限 */
export const CHAT_LOG_LIMIT = 20;

/** 読み上げ用の履歴1件。seq は通し番号（React の key 用）。 */
export type ChatLogEntry = { seq: number; text: string };

export type ChatLog = readonly ChatLogEntry[];

export const NO_CHAT_LOG: ChatLog = [];

/** 履歴の末尾に「{発言者}: {本文}」を足し、直近 CHAT_LOG_LIMIT 件だけ残す。元の配列は変えない。 */
export function appendLog(log: ChatLog, speaker: string, text: string): ChatLog {
  const seq = (log.at(-1)?.seq ?? 0) + 1;
  return [...log, { seq, text: `${speaker}: ${text}` }].slice(-CHAT_LOG_LIMIT);
}

/** 受信したメッセージを読み上げ用の履歴に反映する。welcome（入室・再接続）で消し、chat で足す。 */
export function applyChatLog(
  log: ChatLog,
  message: ServerMessage,
  labelOf: (id: number) => string,
): ChatLog {
  switch (message.type) {
    case "welcome":
      return log.length === 0 ? log : NO_CHAT_LOG;
    case "chat":
      return appendLog(log, labelOf(message.id), message.text);
    default:
      return log;
  }
}

/** 吹き出しの最大幅（論理座標）。長い文は折り返す。 */
export const BUBBLE_MAX_WIDTH = 240;

/** アバターの頭の上にこれだけの余白がなければ、吹き出しを足元の下に出す（論理座標） */
const BUBBLE_ROOM_ABOVE = 100;

export type BubblePlacement = {
  /** 吹き出しを付ける点（論理座標）。below なら足元、そうでなければ頭の上 */
  anchor: Point;
  /** 吹き出しの横方向の基準。start なら anchor.x が左端、end なら右端、center なら中央 */
  align: "start" | "center" | "end";
  below: boolean;
};

/**
 * アバターの足元の位置から、吹き出しを置く場所を決める。広場の端で切れないよう、
 * 左右の端ではアバターの端に揃え、上の端では足元の下に出す。
 */
export function bubblePlacement(position: Point): BubblePlacement {
  const halfBubble = BUBBLE_MAX_WIDTH / 2;
  const halfAvatar = AVATAR_SIZE.width / 2;
  const top = position.y - AVATAR_SIZE.height;
  const below = top < BUBBLE_ROOM_ABOVE;
  let align: BubblePlacement["align"] = "center";
  let x = position.x;
  if (position.x - halfBubble < 0) {
    align = "start";
    x = position.x - halfAvatar;
  } else if (position.x + halfBubble > WORLD.width) {
    align = "end";
    x = position.x + halfAvatar;
  }
  return { anchor: { x, y: below ? position.y : top }, align, below };
}
