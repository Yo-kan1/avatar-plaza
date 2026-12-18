import assert from "node:assert/strict";
import { test } from "node:test";
import { connectPresence, type ConnectionStatus, type Socket } from "./presence-client.ts";
import type { ServerMessage } from "./presence.ts";

const ME = { id: 1, position: { x: 400, y: 300 }, target: { x: 400, y: 300 } };
const WELCOME: ServerMessage = { type: "welcome", self: ME, participants: [] };

const nextTimers = () => new Promise((resolve) => setTimeout(resolve, 10));

function setup(createSocket?: () => Socket) {
  const sockets: (Socket & { sent: string[]; closed: boolean })[] = [];
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const failures: number[] = [];
  const connection = connectPresence({
    url: "ws://test/ws",
    onMessage: (message) => messages.push(message),
    onStatus: (status) => statuses.push(status),
    createSocket:
      createSocket ??
      (() => {
        const socket = {
          sent: [] as string[],
          closed: false,
          onmessage: null,
          onclose: null,
          send: (data: unknown) => void socket.sent.push(String(data)),
          close: () => void (socket.closed = true),
        };
        sockets.push(socket);
        return socket;
      }),
    delay: (n) => {
      failures.push(n);
      return 0;
    },
  });
  const receive = (data: string) =>
    sockets.at(-1)?.onmessage?.call({} as WebSocket, { data } as MessageEvent);
  const drop = () => sockets.at(-1)?.onclose?.call({} as WebSocket, {} as CloseEvent);
  return { connection, sockets, statuses, messages, failures, receive, drop };
}

test("welcome で接続済みになり、それまでは移動を送らない", async () => {
  const { connection, sockets, statuses, messages, receive } = setup();
  await nextTimers();
  connection.sendMove(ME);
  receive("not json");
  assert.deepEqual([sockets[0].sent, statuses, messages], [[], [], []]);

  receive(JSON.stringify(WELCOME));
  connection.sendMove(ME);
  assert.deepEqual(statuses, ["online"]);
  assert.deepEqual(messages, [WELCOME]);
  assert.equal(sockets[0].sent.length, 1);
  connection.close();
});

test("発言は入室中だけ送り、送れたかを返す", async () => {
  const { connection, sockets, receive, drop } = setup();
  assert.equal(connection.sendChat("早すぎる"), false); // まだソケットもない
  await nextTimers();
  assert.equal(connection.sendChat("入室前"), false);
  receive(JSON.stringify(WELCOME));
  assert.equal(connection.sendChat("こんにちは"), true);
  drop();
  assert.equal(connection.sendChat("切断中"), false);
  assert.deepEqual(sockets[0].sent, ['{"type":"chat","text":"こんにちは"}']);
  connection.close();
});

test("chat メッセージも受信として渡す", async () => {
  const { connection, messages, receive } = setup();
  await nextTimers();
  receive(JSON.stringify(WELCOME));
  receive('{"type":"chat","id":2,"text":"やあ"}');
  assert.deepEqual(messages.at(-1), { type: "chat", id: 2, text: "やあ" });
  connection.close();
});

test("切れたらつなぎ直し、入室できるまで失敗回数を増やす", async () => {
  const { connection, sockets, statuses, failures, receive, drop } = setup();
  await nextTimers();
  drop();
  await nextTimers();
  drop();
  await nextTimers();
  receive(JSON.stringify(WELCOME));
  drop();
  connection.sendMove(ME); // 切断中は何も起きない
  await nextTimers();
  assert.equal(sockets.length, 4);
  assert.deepEqual(failures, [0, 1, 0]);
  assert.deepEqual(statuses, ["offline", "offline", "online", "offline"]);
  connection.close();
});

test("close した後はつなぎ直さない", async () => {
  const early = setup();
  early.connection.close();
  const opened = setup();
  await nextTimers();
  opened.connection.close();
  const waiting = setup();
  await nextTimers();
  waiting.drop();
  waiting.connection.close();
  await nextTimers();
  assert.equal(early.sockets.length, 0);
  assert.equal(opened.sockets[0].closed, true);
  assert.equal(opened.sockets[0].onclose, null);
  assert.equal(waiting.sockets.length, 1);
});

test("WebSocket を作れなくても例外を外へ出さず、未接続として扱う", async () => {
  const { connection, statuses } = setup(() => {
    throw new SyntaxError("invalid url");
  });
  await nextTimers();
  connection.close();
  assert.equal(statuses[0], "offline");
});
