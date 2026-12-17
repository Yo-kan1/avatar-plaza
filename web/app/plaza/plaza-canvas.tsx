"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Avatar } from "../../lib/avatar/avatar";
import type { AvatarData } from "../../lib/avatar/model";
import {
  AVATAR_SIZE,
  WORLD,
  clampToWorld,
  directionFromKeys,
  hasArrived,
  isMoveKey,
  screenToWorld,
  stepMotion,
  type Motion,
} from "../../lib/plaza/movement";

const START = { x: WORLD.width / 2, y: WORLD.height / 2 };

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

/** 広場と自分のアバター。位置は論理座標で持ち、表示は % 指定で画面幅に追従させる。 */
export function PlazaCanvas({ avatar }: { avatar: AvatarData }) {
  const [position, setPosition] = useState(START);
  const motion = useRef<Motion>({ position: START, target: START });
  const heldKeys = useRef(new Set<string>());
  const frame = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    [],
  );

  function tick(now: number) {
    const seconds = lastTime.current === null ? 0 : (now - lastTime.current) / 1000;
    lastTime.current = now;
    const direction = directionFromKeys(heldKeys.current);
    motion.current = stepMotion(motion.current, direction, seconds);
    setPosition(motion.current.position);
    // 止まっている間は描画を回さない
    const moving = direction !== null || !hasArrived(motion.current);
    frame.current = moving ? requestAnimationFrame(tick) : null;
  }

  function startMoving() {
    if (frame.current !== null) return;
    lastTime.current = null;
    frame.current = requestAnimationFrame(tick);
  }

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    const point = screenToWorld(
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
    );
    motion.current = { ...motion.current, target: clampToWorld(point) };
    startMoving();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Alt+← などブラウザの操作は妨げない。修飾キー中は keyup が届かないことがあるので離した扱いにする
    if (event.altKey || event.ctrlKey || event.metaKey) {
      heldKeys.current.clear();
      return;
    }
    if (!isMoveKey(event.key)) return;
    event.preventDefault(); // ページのスクロールを止める
    heldKeys.current.add(event.key);
    startMoving();
  }

  function handleKeyUp(event: KeyboardEvent<HTMLDivElement>) {
    heldKeys.current.delete(event.key);
    // 反対向きのキーが打ち消し合って止まっていた場合、残ったキーの向きへ動き出す
    if (heldKeys.current.size > 0) startMoving();
  }

  return (
    <div
      role="application"
      aria-label="広場"
      aria-describedby="plaza-help"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={() => heldKeys.current.clear()}
      style={{
        position: "relative",
        overflow: "hidden",
        width: "100%",
        // 横向きのスマホでも広場全体が画面の高さに収まるようにする
        maxWidth: `min(${WORLD.width}px, ${(WORLD.width / WORLD.height) * 100}vh)`,
        aspectRatio: `${WORLD.width} / ${WORLD.height}`,
        background: "#cfe8c5", // 仮の地面
        cursor: "pointer",
        userSelect: "none",
        touchAction: "manipulation", // 連続タップで拡大させない
      }}
    >
      <div
        style={{
          position: "absolute",
          left: percent(position.x, WORLD.width),
          top: percent(position.y, WORLD.height),
          width: percent(AVATAR_SIZE.width, WORLD.width),
          aspectRatio: `${AVATAR_SIZE.width} / ${AVATAR_SIZE.height}`,
          lineHeight: 0, // inline の svg の下にできる隙間をなくし、高さを aspectRatio どおりにする
          transform: "translate(-50%, -100%)", // 足元の中央を position に合わせる
        }}
      >
        <Avatar avatar={avatar} width="100%" />
      </div>
    </div>
  );
}
