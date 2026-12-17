"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { AvatarData } from "../../lib/avatar/model";
import { appearanceOf } from "../../lib/plaza/appearance";
import {
  WORLD,
  clampToWorld,
  directionFromKeys,
  hasArrived,
  isMoveKey,
  screenToWorld,
  stepMotion,
  type Motion,
  type Point,
} from "../../lib/plaza/movement";
import {
  INITIAL_PRESENCE,
  applyMessage,
  disconnected,
  isAnyoneMoving,
  shouldSendMotion,
  stepOthers,
  type SentMotion,
  type ServerMessage,
} from "../../lib/plaza/presence";
import {
  connectPresence,
  type ConnectionStatus,
  type PresenceConnection,
} from "../../lib/plaza/presence-client";
import { PlazaAvatar } from "./plaza-avatar";

// NEXT_PUBLIC_ の値はビルド時に埋め込まれる
const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8080/ws";

const START = { x: WORLD.width / 2, y: WORLD.height / 2 };

/**
 * 広場と、自分・ほかの参加者のアバター。位置は論理座標で持つ。
 * api につながらない間は、自分のアバターだけで動かせる（avatar は一度もつながっていないときの見た目）。
 */
export function PlazaCanvas({ avatar }: { avatar: AvatarData }) {
  const [position, setPosition] = useState<Point>(START);
  const [presence, setPresence] = useState(INITIAL_PRESENCE);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const motion = useRef<Motion>({ position: START, target: START });
  const heldKeys = useRef(new Set<string>());
  const frame = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);
  const latestPresence = useRef(INITIAL_PRESENCE);
  const connection = useRef<PresenceConnection | null>(null);
  const lastSent = useRef<SentMotion | null>(null);
  // 位置が決まったか。決まる前（入室直後で未操作）だけ、api が割り当てた位置を使う
  const placed = useRef(false);
  const onMessage = useRef(handleMessage);
  useEffect(() => {
    onMessage.current = handleMessage;
  });

  useEffect(() => {
    const opened = connectPresence({
      url: WS_URL,
      onMessage: (message) => onMessage.current(message),
      onStatus: (next) => {
        setStatus(next);
        if (next !== "offline") return;
        latestPresence.current = disconnected(latestPresence.current);
        setPresence(latestPresence.current);
      },
    });
    connection.current = opened;
    return () => opened.close();
  }, []);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    [],
  );

  function handleMessage(message: ServerMessage) {
    latestPresence.current = applyMessage(latestPresence.current, message);
    setPresence(latestPresence.current);
    if (message.type === "welcome") {
      if (placed.current) {
        // 接続前に動いた場合や再接続では、今いる位置を api に伝える
        sendMotion(performance.now());
      } else {
        placed.current = true;
        motion.current = { position: message.self.position, target: message.self.position };
        setPosition(message.self.position);
      }
    }
    startLoop();
  }

  function sendMotion(now: number) {
    connection.current?.sendMove(motion.current);
    lastSent.current = { motion: motion.current, at: now };
  }

  function tick(now: number) {
    const seconds = lastTime.current === null ? 0 : (now - lastTime.current) / 1000;
    lastTime.current = now;
    const direction = directionFromKeys(heldKeys.current);
    motion.current = stepMotion(motion.current, direction, seconds);
    setPosition(motion.current.position);
    latestPresence.current = stepOthers(latestPresence.current, seconds);
    setPresence(latestPresence.current);

    const moving = direction !== null || !hasArrived(motion.current);
    if (placed.current && shouldSendMotion(lastSent.current, motion.current, moving, now)) {
      sendMotion(now);
    }
    // 全員が止まっている間は描画を回さない
    const active = moving || isAnyoneMoving(latestPresence.current);
    frame.current = active ? requestAnimationFrame(tick) : null;
  }

  function startMoving() {
    placed.current = true;
    startLoop();
  }

  function startLoop() {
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
    sendMotion(performance.now()); // 目標が変わったことは間隔を待たずに伝える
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

  const self = presence.selfId === null ? null : appearanceOf(presence.selfId);

  return (
    <>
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
          isolation: "isolate", // アバターの前後関係（zIndex）を広場の中に閉じ込める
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
        {[...presence.others.values()].map((other) => (
          <PlazaAvatar key={other.id} position={other.position} {...appearanceOf(other.id)} />
        ))}
        <PlazaAvatar
          position={position}
          avatar={self?.avatar ?? avatar}
          label={self ? `${self.label}（あなた）` : "あなた"}
          color={self?.color}
        />
      </div>
      <p role="status" data-connection={status} style={{ fontSize: 12, margin: "4px 0" }}>
        {statusText(status, presence.others.size + 1)}
      </p>
    </>
  );
}

function statusText(status: ConnectionStatus, count: number): string {
  switch (status) {
    case "connecting":
      return "接続しています…";
    case "online":
      return `オンライン（${count}人が広場にいます）`;
    case "offline":
      return "オフライン（再接続を試しています。自分のアバターは動かせます）";
  }
}
