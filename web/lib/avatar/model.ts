/**
 * パーツの種類。配列の並びがそのまま重ね順（先頭が一番奥、末尾が一番手前）になる。
 * 増やし方は docs/avatar-parts.md を参照。
 */
export const SLOTS = ["back", "body", "head", "face", "accessory"] as const;

export type Slot = (typeof SLOTS)[number];

export type PartChoice = {
  /** parts.ts に登録したパーツID。保存データ由来の値も扱えるよう string にしている */
  partId: string;
  /** パーツの主色。SVG 内の currentColor に反映される（例: "#f4a259"） */
  color: string;
};

/** アバター1体分のデータ。JSON にできる値だけで表す。使わないスロットは省略する。 */
export type AvatarData = {
  name: string;
  parts: Partial<Record<Slot, PartChoice>>;
};
