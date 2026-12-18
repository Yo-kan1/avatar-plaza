import { hasArrived, stepMotion, type Motion, type Point } from "./movement.ts";

/** 広場にいる1人分の状態。id は api が入室ごとに割り当てる。 */
export type Participant = Motion & { id: number };

/** api から届くメッセージ。形式は docs/presence-protocol.md を参照。 */
export type ServerMessage =
  | { type: "welcome"; self: Participant; participants: Participant[] }
  | { type: "join"; participant: Participant }
  | { type: "move"; participant: Participant }
  | { type: "leave"; id: number }
  /** 発言。id は発言者で、自分の発言も届く。吹き出しの扱いは chat.ts */
  | { type: "chat"; id: number; text: string };

export type PresenceState = {
  /** 自分の ID。一度も接続できていなければ null */
  selfId: number | null;
  /** 自分以外の参加者 */
  others: ReadonlyMap<number, Participant>;
};

export const INITIAL_PRESENCE: PresenceState = { selfId: null, others: new Map() };

/** 表示中の位置が届いた位置からこれ以上離れていたら、歩かせずに届いた位置へ合わせる（論理座標） */
export const SNAP_DISTANCE = 120;

/** 移動中に位置を送る間隔（ミリ秒） */
export const SEND_INTERVAL = 100;

const RECONNECT_BASE = 1000;
const RECONNECT_MAX = 30_000;

/** 受信した文字列を解釈する。知らない種類や形式の違うメッセージは null。 */
export function parseServerMessage(data: unknown): ServerMessage | null {
  if (typeof data !== "string") return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(message)) return null;
  switch (message.type) {
    case "welcome": {
      const self = parseParticipant(message.self);
      if (!self || !Array.isArray(message.participants)) return null;
      const participants = message.participants.map(parseParticipant);
      if (!participants.every((p) => p !== null)) return null;
      return { type: "welcome", self, participants };
    }
    case "join":
    case "move": {
      const participant = parseParticipant(message.participant);
      return participant && { type: message.type, participant };
    }
    case "leave":
      return isId(message.id) ? { type: "leave", id: message.id } : null;
    case "chat":
      return isId(message.id) && typeof message.text === "string"
        ? { type: "chat", id: message.id, text: message.text }
        : null;
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isId(value: unknown): value is number {
  return Number.isInteger(value);
}

function parsePoint(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  if (typeof x !== "number" || typeof y !== "number") return null;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function parseParticipant(value: unknown): Participant | null {
  if (!isRecord(value) || !isId(value.id)) return null;
  const position = parsePoint(value.position);
  const target = parsePoint(value.target);
  return position && target && { id: value.id, position, target };
}

/** メッセージを反映した新しい状態を返す。元の状態は変更しない。 */
export function applyMessage(state: PresenceState, message: ServerMessage): PresenceState {
  switch (message.type) {
    case "welcome":
      return {
        selfId: message.self.id,
        others: new Map(message.participants.map((p) => [p.id, p])),
      };
    case "join":
      return withOther(state, message.participant);
    case "move": {
      const shown = state.others.get(message.participant.id);
      if (!shown) return state; // 退室済みの人を復活させない
      return withOther(state, followReported(shown, message.participant));
    }
    case "leave": {
      if (!state.others.has(message.id)) return state;
      const others = new Map(state.others);
      others.delete(message.id);
      return { ...state, others };
    }
    case "chat":
      return state;
  }
}

function withOther(state: PresenceState, participant: Participant): PresenceState {
  return { ...state, others: new Map(state.others).set(participant.id, participant) };
}

/** 通信の遅れによる小さなずれは、表示中の位置から歩いて追いつかせ、がたつきを防ぐ。 */
function followReported(shown: Participant, reported: Participant): Participant {
  const gap = Math.hypot(
    shown.position.x - reported.position.x,
    shown.position.y - reported.position.y,
  );
  return gap > SNAP_DISTANCE ? reported : { ...reported, position: shown.position };
}

/** 切断中の状態。ほかの参加者を消す。自分の見た目が変わらないよう、ID は次の接続まで残す。 */
export function disconnected(state: PresenceState): PresenceState {
  return { ...state, others: new Map() };
}

/** ほかの参加者を1フレーム分進める。全員止まっていれば同じ状態を返す。 */
export function stepOthers(state: PresenceState, seconds: number): PresenceState {
  if (!isAnyoneMoving(state)) return state;
  const others = new Map<number, Participant>();
  for (const [id, other] of state.others) {
    others.set(id, { id, ...stepMotion(other, null, seconds) });
  }
  return { ...state, others };
}

export function isAnyoneMoving({ others }: PresenceState): boolean {
  return [...others.values()].some((other) => !hasArrived(other));
}

export type SentMotion = { motion: Motion; at: number };

/** 自分の動きを今送るべきか。移動中は間隔を空け、止まったときは最後の位置をすぐ送る。 */
export function shouldSendMotion(
  last: SentMotion | null,
  motion: Motion,
  moving: boolean,
  now: number,
): boolean {
  if (!last) return true;
  if (samePoint(last.motion.position, motion.position) && samePoint(last.motion.target, motion.target)) {
    return false;
  }
  return !moving || now - last.at >= SEND_INTERVAL;
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

export function encodeMove({ position, target }: Motion): string {
  return JSON.stringify({ type: "move", position, target });
}

/**
 * 再接続までの待ち時間（ミリ秒）。失敗するたびに倍にし、30秒で頭打ちにする。
 * api の再起動時に全員が同時につなぎ直さないよう、半分の幅でばらつかせる。
 */
export function reconnectDelay(failures: number, random: () => number = Math.random): number {
  const delay = Math.min(RECONNECT_BASE * 2 ** failures, RECONNECT_MAX);
  return delay * (0.5 + random() / 2);
}
