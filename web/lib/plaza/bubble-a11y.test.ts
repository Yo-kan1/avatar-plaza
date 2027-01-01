import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUBBLE_A11Y_ATTRS } from "./bubble-a11y.ts";

test("吹き出しは aria-hidden で支援技術から隠す（role=log との二重読み防止）", () => {
  assert.equal(BUBBLE_A11Y_ATTRS["aria-hidden"], true);
});

test("ChatBubble が BUBBLE_A11Y_ATTRS を import して展開している（付け忘れ検出）", () => {
  // テストファイル（web/lib/plaza/）基準で相対解決し、実行時の作業ディレクトリに依存しない
  const bubblePath = fileURLToPath(new URL("../../app/plaza/chat-bubble.tsx", import.meta.url));
  const source = readFileSync(bubblePath, "utf8");

  // 1. 定数を同じモジュールから import している
  const importPattern = /import\s*\{[^}]*\bBUBBLE_A11Y_ATTRS\b[^}]*\}\s*from\s*["']\.\.\/\.\.\/lib\/plaza\/bubble-a11y["']/;
  assert.match(source, importPattern, "BUBBLE_A11Y_ATTRS を lib/plaza/bubble-a11y から import していない");

  // 2. JSX の要素に展開している（import しただけで付けていない場合を落とす）
  assert.match(source, /\{\s*\.\.\.BUBBLE_A11Y_ATTRS\s*\}/, "{...BUBBLE_A11Y_ATTRS} を JSX に展開していない");
});
