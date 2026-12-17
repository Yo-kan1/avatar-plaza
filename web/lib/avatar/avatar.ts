import { createElement } from "react";
import { composeAvatar } from "./compose.ts";
import type { AvatarData } from "./model.ts";
import { PARTS, VIEW_BOX, type PartRegistry } from "./parts.ts";

type Props = { avatar: AvatarData; width?: number | string; registry?: PartRegistry };

/**
 * アバター1体を1つの SVG として描画する。
 * Node 標準テストは JSX を読めないため、テストから直接描画できるよう createElement で書く。
 */
export function Avatar({ avatar, width = 200, registry = PARTS }: Props) {
  return createElement(
    "svg",
    { viewBox: VIEW_BOX, width, role: "img", "aria-label": avatar.name },
    composeAvatar(avatar, registry).map(({ slot, partId, color, svg }) =>
      createElement("g", {
        key: slot,
        "data-slot": slot,
        "data-part": partId,
        color, // svg 内の currentColor がこの色になる
        dangerouslySetInnerHTML: { __html: svg },
      }),
    ),
  );
}
