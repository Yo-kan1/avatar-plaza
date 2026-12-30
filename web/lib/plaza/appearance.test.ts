import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_AVATARS } from "../avatar/samples.ts";
import { appearanceOf } from "./appearance.ts";

test("同じ ID なら、いつ誰の画面でも同じ見た目になる", () => {
  assert.deepEqual(appearanceOf(7), appearanceOf(7));
});

test("ID 1 から順にサンプルキャラを割り当て、サンプルの数で一巡する", () => {
  const n = SAMPLE_AVATARS.length;
  for (let id = 1; id <= n * 3; id++) {
    assert.equal(appearanceOf(id).avatar, SAMPLE_AVATARS[(id - 1) % n], `id ${id}`);
  }
  assert.equal(appearanceOf(1).avatar, SAMPLE_AVATARS[0]);
  assert.equal(appearanceOf(n + 1).avatar, SAMPLE_AVATARS[0]);
});

test("ラベルは「ゲスト＋ID」で、色は hsl 形式", () => {
  for (const id of [1, 2, 50, 12345]) {
    const { label, color } = appearanceOf(id);
    assert.equal(label, `ゲスト${id}`);
    assert.match(color, /^hsl\(\d{1,3} 60% 32%\)$/);
  }
});

test("続き番号どうしの色相は離れている（同じ色が隣り合わない）", () => {
  const hue = (id: number) => Number(/hsl\((\d+)/.exec(appearanceOf(id).color)?.[1]);
  for (let id = 1; id < 50; id++) {
    const diff = Math.abs(hue(id) - hue(id + 1));
    assert.ok(Math.min(diff, 360 - diff) >= 30, `id ${id} と ${id + 1} の色相が近い`);
  }
});
