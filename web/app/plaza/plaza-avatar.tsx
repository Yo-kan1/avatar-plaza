import { Avatar } from "../../lib/avatar/avatar";
import type { AvatarData } from "../../lib/avatar/model";
import { AVATAR_SIZE, WORLD, type Point } from "../../lib/plaza/movement";

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

type Props = { avatar: AvatarData; position: Point; label: string; color?: string };

/** 広場に立つ1人分のアバターと名前。表示は % 指定で画面幅に追従させる。 */
export function PlazaAvatar({ avatar, position, label, color = "#4a3b35" }: Props) {
  return (
    <div
      style={{
        position: "absolute",
        left: percent(position.x, WORLD.width),
        top: percent(position.y, WORLD.height),
        zIndex: Math.round(position.y), // 下にいる人ほど手前に描く
        width: percent(AVATAR_SIZE.width, WORLD.width),
        aspectRatio: `${AVATAR_SIZE.width} / ${AVATAR_SIZE.height}`,
        lineHeight: 0, // inline の svg の下にできる隙間をなくし、高さを aspectRatio どおりにする
        transform: "translate(-50%, -100%)", // 足元の中央を position に合わせる
      }}
    >
      <Avatar avatar={avatar} width="100%" />
      <span
        style={{
          position: "absolute",
          bottom: 0, // 広場の端でも切れないよう、アバターの枠の中に重ねる
          left: "50%",
          transform: "translateX(-50%)",
          padding: "0 6px",
          borderRadius: 8,
          background: color,
          color: "#fff",
          fontSize: "clamp(9px, 1.5vw, 12px)",
          lineHeight: 1.5,
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
    </div>
  );
}
