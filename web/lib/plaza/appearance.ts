import type { AvatarData } from "../avatar/model.ts";
import { SAMPLE_AVATARS } from "../avatar/samples.ts";

export type Appearance = { avatar: AvatarData; label: string; color: string };

/**
 * 参加者の見た目（仮）。全員の画面で同じになるよう、ID だけから決める。
 * キャラを選べるようにするときは、ここを差し替える。
 */
export function appearanceOf(id: number): Appearance {
  return {
    avatar: SAMPLE_AVATARS[(id - 1) % SAMPLE_AVATARS.length],
    label: `ゲスト${id}`,
    // 137度ずつ回すと、続き番号でも色相が離れる
    color: `hsl(${(id * 137) % 360} 60% 32%)`,
  };
}
