import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SPEED,
  clampToWorld,
  directionFromKeys,
  hasArrived,
  isMoveKey,
  moveToward,
  screenToWorld,
  stepMotion,
} from "./movement.ts";

test("矢印キーだけを移動キーと判定する", () => {
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) assert.ok(isMoveKey(key), key);
  for (const key of ["a", "Enter", " ", "arrowleft", "toString", ""]) assert.ok(!isMoveKey(key), key);
});

test("移動キー以外が混ざっていても、向きは矢印キーだけで決まる", () => {
  assert.deepEqual(directionFromKeys(["a", "ArrowUp", "Shift"]), { x: 0, y: -1 });
  assert.equal(directionFromKeys(["a", "Enter"]), null);
  assert.equal(directionFromKeys(["ArrowUp", "ArrowDown"]), null);
});

test("同じキーが重複して渡されても、向きの長さは1のまま", () => {
  // 加算した後に正規化するので、重複しても長さは1になる
  assert.deepEqual(directionFromKeys(["ArrowRight", "ArrowRight"]), { x: 1, y: 0 });
});

test("目標が現在地と同じなら動かず、到着済みと判定する", () => {
  const p = { x: 123, y: 456 };
  assert.deepEqual(moveToward(p, p, 10), p);
  assert.ok(hasArrived({ position: p, target: { ...p } }));
  assert.ok(!hasArrived({ position: p, target: { x: 123, y: 457 } }));
});

test("移動距離が 0 や負でも NaN にならない（負の距離の挙動は現状の記録で、仕様ではない）", () => {
  const from = { x: 0, y: 0 };
  const to = { x: 30, y: 40 };
  assert.deepEqual(moveToward(from, to, 0), from);
  const back = moveToward(from, to, -10);
  assert.ok(Number.isFinite(back.x) && Number.isFinite(back.y));
});

test("経過時間が 0 なら位置は変わらない", () => {
  const motion = { position: { x: 100, y: 300 }, target: { x: 700, y: 300 } };
  assert.deepEqual(stepMotion(motion, null, 0), motion);
});

test("矢印キーの目標は広場の端で丸められ、端では止まったと判定される", () => {
  const motion = { position: { x: 750, y: 600 }, target: { x: 750, y: 600 } };
  const next = stepMotion(motion, { x: 1, y: 1 }, 1 / 60);
  assert.deepEqual(next.position, { x: 750, y: 600 });
  assert.ok(hasArrived(next));
});

test("矢印キーの1フレームは、クリック移動と同じ速さで進む", () => {
  const motion = { position: { x: 400, y: 300 }, target: { x: 400, y: 300 } };
  const next = stepMotion(motion, { x: 0, y: 1 }, 1 / 60);
  assert.ok(Math.abs(next.position.y - (300 + SPEED / 60)) < 1e-9);
});

test("clampToWorld は境界ちょうどの値を変えず、入力を書き換えない", () => {
  const input = { x: 50, y: 120 };
  assert.deepEqual(clampToWorld(input), { x: 50, y: 120 });
  assert.deepEqual(clampToWorld({ x: 49.9, y: 119.9 }), { x: 50, y: 120 });
  assert.deepEqual(clampToWorld({ x: 750.1, y: 600.1 }), { x: 750, y: 600 });
  assert.deepEqual(input, { x: 50, y: 120 });
});

test("表示領域の外をクリックした位置は、論理座標でも範囲外になる（丸めは呼び出し側）", () => {
  const rect = { left: 0, top: 0, width: 400, height: 300 };
  assert.deepEqual(screenToWorld({ x: -40, y: 330 }, rect), { x: -80, y: 660 });
});
