import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHAT_SEND_INTERVAL, MAX_CHAT_LENGTH } from "./chat.ts";

// api/presence.go を正規表現で読み、web 側の発言ルールと揃っているか突き合わせる。
const presencePath = fileURLToPath(new URL("../../../api/presence.go", import.meta.url));
const source = readFileSync(presencePath, "utf8");

const notFound = (name: string, shape: string): string =>
  `presence.go から ${name} が読み取れませんでした（期待する書式: ${shape}）。` +
  "presence.go の書式が変わった可能性があります。定数の書式を戻すか、このテストの正規表現を更新してください。";

test("api の maxChatRunes は web の MAX_CHAT_LENGTH と等しい", () => {
  const match = /\bmaxChatRunes\s*=\s*(\d+)\b/.exec(source);
  assert.ok(match, notFound("maxChatRunes", "maxChatRunes = 100"));
  assert.equal(
    Number(match[1]),
    MAX_CHAT_LENGTH,
    `maxChatRunes(${match[1]}) と MAX_CHAT_LENGTH(${MAX_CHAT_LENGTH}) が食い違っています`,
  );
});

test("api の chatInterval(ms) は web の CHAT_SEND_INTERVAL 以下", () => {
  const match = /\bchatInterval:\s*(\d+)\s*\*\s*time\.Millisecond\b/.exec(source);
  assert.ok(match, notFound("chatInterval", "chatInterval: 300 * time.Millisecond"));
  const apiMs = Number(match[1]);
  assert.ok(
    apiMs <= CHAT_SEND_INTERVAL,
    `chatInterval(${apiMs}ms) が CHAT_SEND_INTERVAL(${CHAT_SEND_INTERVAL}ms) を超えています。` +
      "web が間隔を守って送っても api に無視されるおそれがあります",
  );
});
