import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionText, countText, displayText } from "./status-text.ts";

test("接続状態文（role=status 用）に人数が含まれない", () => {
  for (const status of ["connecting", "online", "offline"] as const) {
    assert.doesNotMatch(connectionText(status), /\d|人/);
  }
  assert.equal(connectionText("online"), "オンライン");
});

test("オンラインの表示文に人数が含まれ、従来の文面になる", () => {
  assert.equal(displayText("online", 3), "オンライン（3人が広場にいます）");
  assert.equal(countText("online", 1), "（1人が広場にいます）");
});

test("connecting / offline は従来の文面で人数なし", () => {
  assert.equal(displayText("connecting", 5), "接続しています…");
  assert.equal(
    displayText("offline", 5),
    "オフライン（再接続を試しています。自分のアバターは動かせます）",
  );
  assert.equal(countText("connecting", 5), "");
  assert.equal(countText("offline", 5), "");
});
