/** 広場の論理座標。左上が原点で、x は右、y は下へ増える。表示サイズには依存しない。 */
export type Point = { x: number; y: number };

export const WORLD = { width: 800, height: 600 };

/** 広場でのアバターの大きさ（論理座標）。縦横比はパーツの VIEW_BOX と同じにする。 */
export const AVATAR_SIZE = { width: 100, height: 120 };

/** 移動の速さ（論理座標/秒） */
export const SPEED = 240;

/** 1フレームで進める最大秒数。タブ復帰などで間が空いても、瞬間移動に見えないようにする。 */
const MAX_FRAME_SECONDS = 0.1;

const KEY_DIRECTIONS = new Map<string, Point>([
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
]);

export function isMoveKey(key: string): boolean {
  return KEY_DIRECTIONS.has(key);
}

/** 画面上の位置（clientX / clientY）を、広場の表示領域をもとに論理座標へ変換する。 */
export function screenToWorld(
  screen: Point,
  rect: { left: number; top: number; width: number; height: number },
): Point {
  return {
    x: ((screen.x - rect.left) / rect.width) * WORLD.width,
    y: ((screen.y - rect.top) / rect.height) * WORLD.height,
  };
}

/** アバターの位置（足元の中央）を、全身が広場に収まる範囲へ丸める。 */
export function clampToWorld({ x, y }: Point): Point {
  const halfWidth = AVATAR_SIZE.width / 2;
  return {
    x: Math.min(Math.max(x, halfWidth), WORLD.width - halfWidth),
    y: Math.min(Math.max(y, AVATAR_SIZE.height), WORLD.height),
  };
}

/** from から to へ distance だけ直線で進む。届く距離なら to で止まり、行き過ぎない。 */
export function moveToward(from: Point, to: Point, distance: number): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const remaining = Math.hypot(dx, dy);
  if (remaining <= distance) return to;
  const ratio = distance / remaining;
  return { x: from.x + dx * ratio, y: from.y + dy * ratio };
}

/** 押されている矢印キーを長さ1の向きにする。キーがない、または打ち消し合う場合は null。 */
export function directionFromKeys(keys: Iterable<string>): Point | null {
  let x = 0;
  let y = 0;
  for (const key of keys) {
    const direction = KEY_DIRECTIONS.get(key);
    x += direction?.x ?? 0;
    y += direction?.y ?? 0;
  }
  const length = Math.hypot(x, y);
  return length === 0 ? null : { x: x / length, y: y / length };
}

export type Motion = { position: Point; target: Point };

/** 1フレーム分進める。矢印キーの向きがあれば、クリックした目標より優先する。 */
export function stepMotion(motion: Motion, direction: Point | null, seconds: number): Motion {
  const { position } = motion;
  const distance = SPEED * Math.min(seconds, MAX_FRAME_SECONDS);
  const target = direction
    ? clampToWorld({
        x: position.x + direction.x * distance,
        y: position.y + direction.y * distance,
      })
    : motion.target;
  return { position: moveToward(position, target, distance), target };
}

export function hasArrived({ position, target }: Motion): boolean {
  return position.x === target.x && position.y === target.y;
}
