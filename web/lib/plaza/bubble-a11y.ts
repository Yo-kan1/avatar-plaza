// 吹き出しと同じ発言は、視覚的に隠した role="log" の履歴でも読み上げられる。
// 二重に読まれないよう、吹き出し側は支援技術から隠す。
export const BUBBLE_A11Y_ATTRS = { "aria-hidden": true } as const;
