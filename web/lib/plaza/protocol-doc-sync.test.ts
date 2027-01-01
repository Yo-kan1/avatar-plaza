import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUBBLE_DURATION } from "./chat.ts";
import { SEND_INTERVAL } from "./presence.ts";

// docs/presence-protocol.md の数値が、api（Go）と web の定数と揃っているかを突き合わせる。
// 発言の100文字と300/400ms は chat-rules-sync.test.ts が守るので、ここでは重複させない。
const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

const DOC = "docs/presence-protocol.md";
const doc = read("../../../docs/presence-protocol.md");
const presenceGo = read("../../../api/presence.go");
const hubGo = read("../../../api/hub.go");
const presenceTs = read("./presence.ts");

// source から re の1つ目のキャプチャを数値（_ 区切り可）で取り出す。
// 読めなければ、どのファイルのどの数値か分かるよう失敗させる。
const pick = (source: string, re: RegExp, file: string, what: string): number => {
  const match = re.exec(source);
  assert.ok(
    match,
    `${file} から「${what}」が読み取れませんでした（正規表現 ${re}）。` +
      "書式が変わった可能性があります。書式を戻すか、このテストの正規表現を更新してください。",
  );
  return Number(match[1].replaceAll("_", ""));
};

const check = (what: string, docValue: number, codeValue: number, codeName: string): void => {
  assert.equal(
    docValue,
    codeValue,
    `${DOC} の「${what}」(${docValue}) と ${codeName}(${codeValue}) が食い違っています。どちらかを直してください`,
  );
};

const goSeconds = (name: string): number =>
  pick(presenceGo, new RegExp(`\\b${name}:\\s*(\\d+)\\s*\\*\\s*time\\.Second\\b`), "api/presence.go", name);

const tsConst = (name: string): number =>
  pick(presenceTs, new RegExp(`\\b${name}\\s*=\\s*([\\d_]+)\\b`), "web/lib/plaza/presence.ts", name);

test("位置送信の間隔は web の SEND_INTERVAL と等しい", () => {
  const d = pick(doc, /移動中は約(\d+)ミリ秒ごと/, DOC, "位置送信の間隔");
  check("位置送信の間隔(ms)", d, SEND_INTERVAL, "SEND_INTERVAL");
});

test("吹き出しの表示秒数は web の BUBBLE_DURATION と等しい", () => {
  const d = pick(doc, /新しい発言が前の吹き出しを置き換え、(\d+)秒で消える/, DOC, "吹き出しの表示秒数");
  check("吹き出しの表示秒数(ms)", d * 1000, BUBBLE_DURATION, "BUBBLE_DURATION");
});

test("メッセージの上限は api の maxMessageBytes と等しい", () => {
  // 文書内の「◯バイトを超え」は複数箇所にあるので、全部が定数と一致することを確認する。
  const found = [...doc.matchAll(/(\d+)バイトを超え/g)].map((m) => Number(m[1]));
  assert.ok(found.length > 0, `${DOC} から「メッセージ上限」が読み取れませんでした。書式が変わった可能性があります。`);
  const c = pick(presenceGo, /\bmaxMessageBytes\s*=\s*(\d+)\b/, "api/presence.go", "maxMessageBytes");
  for (const d of found) check("メッセージ上限(バイト)", d, c, "maxMessageBytes");
});

test("ping・無通信・書き込みの秒数は api の設定と等しい", () => {
  const ping = pick(doc, /(\d+)秒ごとに ping を送り/, DOC, "ping の間隔");
  const idle = pick(doc, /(\d+)秒間なにも届かない接続/, DOC, "無通信で切る秒数");
  const write = pick(doc, /書き込み(\d+)秒/, DOC, "書き込みの秒数");
  check("ping の間隔(秒)", ping, goSeconds("pingInterval"), "pingInterval");
  check("無通信で切る秒数", idle, goSeconds("idleTimeout"), "idleTimeout");
  check("書き込みの秒数", write, goSeconds("writeTimeout"), "writeTimeout");
});

test("未送信の上限は api の sendBuffer と等しい", () => {
  const d = pick(doc, /未送信(\d+)件/, DOC, "未送信の上限");
  const c = pick(hubGo, /\bsendBuffer\s*=\s*(\d+)\b/, "api/hub.go", "sendBuffer");
  check("未送信の上限(件)", d, c, "sendBuffer");
});

test("同時入室の上限は api の maxParticipants と等しい", () => {
  const d = pick(doc, /同時に入室できるのは(\d+)人まで/, DOC, "同時入室の上限");
  const c = pick(hubGo, /\bmaxParticipants\s*=\s*(\d+)\b/, "api/hub.go", "maxParticipants");
  check("同時入室の上限(人)", d, c, "maxParticipants");
});

test("再接続の間隔は web の RECONNECT_BASE / RECONNECT_MAX と等しい", () => {
  const base = pick(doc, /約(\d+)秒後から間隔を倍々/, DOC, "再接続の最初の間隔");
  const max = pick(doc, /最長(\d+)秒/, DOC, "再接続の最長間隔");
  check("再接続の最初の間隔(ms)", base * 1000, tsConst("RECONNECT_BASE"), "RECONNECT_BASE");
  check("再接続の最長間隔(ms)", max * 1000, tsConst("RECONNECT_MAX"), "RECONNECT_MAX");
});
