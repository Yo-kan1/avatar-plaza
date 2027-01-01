import type { ConnectionStatus } from "./presence-client.ts";

// role="status" の中身。接続状態だけを返し、人数は含めない（入退室のたびに読み上げさせない）。
export function connectionText(status: ConnectionStatus): string {
  switch (status) {
    case "connecting":
      return "接続しています…";
    case "online":
      return "オンライン";
    case "offline":
      return "オフライン（再接続を試しています。自分のアバターは動かせます）";
  }
}

// role="status" の外に出す人数の補足。オンライン時のみ。
export function countText(status: ConnectionStatus, count: number): string {
  return status === "online" ? `（${count}人が広場にいます）` : "";
}

// 画面上の表示文（接続状態 + 人数）。
export function displayText(status: ConnectionStatus, count: number): string {
  return connectionText(status) + countText(status, count);
}
