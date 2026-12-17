import assert from "node:assert/strict";
import { test } from "node:test";
import { VIEW_BOX } from "../avatar/parts.ts";
import {
  AVATAR_SIZE,
  SPEED,
  WORLD,
  clampToWorld,
  directionFromKeys,
  hasArrived,
  moveToward,
  screenToWorld,
  stepMotion,
  type Motion,
  type Point,
} from "./movement.ts";

const FRAME = 1 / 60;
const distanceBetween = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function assertClose(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} !== ${expected}`);
}

test("画面上の位置を、表示サイズとずれに関係なく論理座標へ変換する", () => {
  const pc = { left: 100, top: 50, width: 800, height: 600 };
  const phone = { left: 8, top: -30, width: 320, height: 240 };
  for (const rect of [pc, phone]) {
    const at = (rx: number, ry: number) =>
      screenToWorld({ x: rect.left + rect.width * rx, y: rect.top + rect.height * ry }, rect);
    assert.deepEqual(at(0, 0), { x: 0, y: 0 });
    assert.deepEqual(at(0.25, 0.5), { x: 200, y: 300 });
    assert.deepEqual(at(1, 1), { x: WORLD.width, y: WORLD.height });
  }
});

test("範囲外の位置は、全身が収まる境界に丸める", () => {
  assert.deepEqual(clampToWorld({ x: -999, y: -999 }), { x: 50, y: 120 });
  assert.deepEqual(clampToWorld({ x: 9999, y: 9999 }), { x: 750, y: 600 });
  assert.deepEqual(clampToWorld({ x: 300, y: 400 }), { x: 300, y: 400 });
});

test("アバターの縦横比はパーツの座標系と一致する", () => {
  const [, , width, height] = VIEW_BOX.split(" ").map(Number);
  assert.equal(AVATAR_SIZE.width / AVATAR_SIZE.height, width / height);
});

test("目標へ直線で近づき、行き過ぎずに止まる", () => {
  const to = { x: 30, y: 40 };
  assert.deepEqual(moveToward({ x: 0, y: 0 }, to, 25), { x: 15, y: 20 });
  assert.deepEqual(moveToward({ x: 0, y: 0 }, to, 999), to);
  assert.deepEqual(moveToward(to, to, 0), to);
});

test("一定の速さで目標に近づき、到着したら止まる", () => {
  const target = { x: 700, y: 200 };
  let motion: Motion = { position: { x: 100, y: 500 }, target };
  const expectedFrames = Math.ceil(distanceBetween(motion.position, target) / (SPEED * FRAME));
  let frames = 0;
  while (!hasArrived(motion)) {
    const next = stepMotion(motion, null, FRAME);
    frames += 1;
    assert.ok(frames <= expectedFrames, "到着が遅い");
    assert.ok(distanceBetween(next.position, target) < distanceBetween(motion.position, target));
    if (!hasArrived(next)) {
      assertClose(distanceBetween(motion.position, next.position), SPEED * FRAME);
    }
    motion = next;
  }
  assert.equal(frames, expectedFrames);
  assert.deepEqual(stepMotion(motion, null, FRAME).position, target);
});

test("進む距離はフレームレートによらない", () => {
  const run = (fps: number) => {
    let motion: Motion = { position: { x: 100, y: 300 }, target: { x: 700, y: 300 } };
    for (let i = 0; i < fps; i++) motion = stepMotion(motion, null, 1 / fps);
    return motion.position.x;
  };
  assertClose(run(30), 100 + SPEED);
  assertClose(run(120), 100 + SPEED);
});

test("フレームの間が長く空いても瞬間移動しない", () => {
  const motion = { position: { x: 100, y: 300 }, target: { x: 700, y: 300 } };
  assertClose(stepMotion(motion, null, 60).position.x, 100 + SPEED * 0.1);
});

test("矢印キーは斜めでも同じ速さになり、打ち消し合うと向きなしになる", () => {
  assert.deepEqual(directionFromKeys(["ArrowLeft"]), { x: -1, y: 0 });
  const diagonal = directionFromKeys(["ArrowRight", "ArrowDown"]);
  assert.ok(diagonal);
  assertClose(Math.hypot(diagonal.x, diagonal.y), 1);
  assert.equal(directionFromKeys(["ArrowLeft", "ArrowRight"]), null);
  assert.equal(directionFromKeys([]), null);
});

test("矢印キーはクリックの目標より優先され、離すとその場で止まる", () => {
  const start = { position: { x: 400, y: 300 }, target: { x: 700, y: 300 } };
  const moved = stepMotion(start, { x: -1, y: 0 }, FRAME);
  assertClose(moved.position.x, 400 - SPEED * FRAME);
  assert.ok(hasArrived(moved));
});

test("矢印キーを押し続けても広場の外へ出ない", () => {
  let motion: Motion = { position: { x: 60, y: 130 }, target: { x: 60, y: 130 } };
  const direction = directionFromKeys(["ArrowLeft", "ArrowUp"]);
  for (let i = 0; i < 60; i++) motion = stepMotion(motion, direction, FRAME);
  assert.deepEqual(motion.position, { x: 50, y: 120 });
});
