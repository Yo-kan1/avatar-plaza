import type { AvatarData } from "./model.ts";

/** サンプルキャラ。パーツIDや色を書き換えるだけで見た目が変わる（見た目は仮置き）。 */
export const SAMPLE_AVATARS: AvatarData[] = [
  {
    name: "人×猫",
    parts: {
      back: { partId: "cat-tail", color: "#f4a259" },
      body: { partId: "suit", color: "#f4a259" },
      head: { partId: "cat-hood", color: "#f4a259" },
      face: { partId: "smile", color: "#ffe0c7" },
      accessory: { partId: "bell", color: "#f6c945" },
    },
  },
  {
    name: "人×恐竜",
    parts: {
      back: { partId: "dino-tail", color: "#6bbf7a" },
      body: { partId: "suit", color: "#6bbf7a" },
      head: { partId: "dino-hood", color: "#6bbf7a" },
      face: { partId: "wink", color: "#f3c9a5" },
    },
  },
  {
    name: "人×ケーキ",
    parts: {
      body: { partId: "suit", color: "#f2a7b8" },
      head: { partId: "cake-hood", color: "#e8b878" },
      face: { partId: "smile", color: "#ffe0c7" },
      accessory: { partId: "strawberry", color: "#e0394b" },
    },
  },
];
