import { SLOTS, type AvatarData, type Slot } from "./model.ts";
import { PARTS, type PartRegistry } from "./parts.ts";

export type Layer = { slot: Slot; partId: string; color: string; svg: string };

/**
 * アバターのデータを、奥から手前の順に並んだレイヤーへ変換する。
 * 未登録のパーツIDは飛ばし、残りのパーツは描画できるようにする。
 */
export function composeAvatar(avatar: AvatarData, registry: PartRegistry = PARTS): Layer[] {
  return SLOTS.flatMap((slot) => {
    const choice = avatar.parts[slot];
    // "toString" のような継承プロパティ名をパーツと誤認しないよう hasOwn で調べる
    if (!choice || !Object.hasOwn(registry[slot], choice.partId)) return [];
    return [{ slot, ...choice, svg: registry[slot][choice.partId] }];
  });
}
