import type { Motion } from "./movement.ts";
import { encodeChat } from "./chat.ts";
import { encodeMove, parseServerMessage, reconnectDelay, type ServerMessage } from "./presence.ts";

export type ConnectionStatus = "connecting" | "online" | "offline";

/** WebSocket のうち、ここで使う部分。テストで差し替えられるようにしている。 */
export type Socket = Pick<WebSocket, "send" | "close" | "onmessage" | "onclose">;

type Options = {
  url: string;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  createSocket?: (url: string) => Socket;
  delay?: (failures: number) => number;
};

export type PresenceConnection = {
  /** 自分の動きを送る。接続していなければ何もしない。 */
  sendMove: (motion: Motion) => void;
  /** 発言を送る。接続していなければ送らずに false を返す。text は normalizeChat を通したもの。 */
  sendChat: (text: string) => boolean;
  close: () => void;
};

/** api へ接続し、切れたら間隔を延ばしながら close されるまでつなぎ直す。 */
export function connectPresence({
  url,
  onMessage,
  onStatus,
  createSocket = (target) => new WebSocket(target),
  delay = reconnectDelay,
}: Options): PresenceConnection {
  let socket: Socket | null = null;
  let online = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout>;

  function open() {
    try {
      socket = createSocket(url);
    } catch {
      // URL の誤りや、https のページから ws:// へつないだ場合
      retryLater();
      return;
    }
    socket.onmessage = ({ data }) => {
      const message = parseServerMessage(data);
      if (!message) return;
      if (message.type === "welcome") {
        // 満員のときは接続できてもすぐ切られるため、入室できて初めて成功とみなす
        online = true;
        failures = 0;
        onStatus("online");
      }
      onMessage(message);
    };
    socket.onclose = retryLater; // 接続の失敗でも error に続いて close が届く
  }

  function retryLater() {
    socket = null;
    online = false;
    onStatus("offline");
    timer = setTimeout(open, delay(failures));
    failures += 1;
  }

  // 開発時の StrictMode は直後に close して作り直す。無駄な入退室を起こさないよう、1拍おいて接続する
  timer = setTimeout(open, 0);

  return {
    sendMove(motion) {
      if (online) socket?.send(encodeMove(motion));
    },
    sendChat(text) {
      if (!online || !socket) return false;
      socket.send(encodeChat(text));
      return true;
    },
    close() {
      clearTimeout(timer);
      if (!socket) return;
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
      socket = null;
      online = false;
    },
  };
}
