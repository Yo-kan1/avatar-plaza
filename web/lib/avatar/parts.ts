import type { Slot } from "./model.ts";

/** スロットごとの「パーツID → SVG フラグメント」 */
export type PartRegistry = Record<Slot, Record<string, string>>;

/** 全パーツ共通の座標系。どのパーツもこの枠に合わせて描く。 */
export const VIEW_BOX = "0 0 200 240";

/**
 * パーツの登録場所。見た目は仮置きで、差し替える前提。
 * - 主色は currentColor と書く（アバターデータの color が入る）
 * - id 属性は使わない（1ページに複数体を並べると重複するため）
 * - 描画時にそのまま HTML へ入るので、リポジトリ内で書いた SVG だけを登録する
 */
export const PARTS: PartRegistry = {
  back: {
    "cat-tail": `
      <path d="M135 200 C185 205 188 165 168 145" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round"/>`,
    "dino-tail": `
      <path d="M120 170 C145 190 165 200 192 196 C175 222 140 226 110 218 Z" fill="currentColor"/>
      <path d="M144 184 L156 174 L160 192 Z M164 193 L176 182 L180 197 Z" fill="#f6d55c"/>`,
  },
  body: {
    suit: `
      <g fill="currentColor">
        <ellipse cx="80" cy="222" rx="18" ry="12"/>
        <ellipse cx="120" cy="222" rx="18" ry="12"/>
        <ellipse cx="58" cy="172" rx="12" ry="22" transform="rotate(25 58 172)"/>
        <ellipse cx="142" cy="172" rx="12" ry="22" transform="rotate(-25 142 172)"/>
        <rect x="62" y="135" width="76" height="86" rx="34"/>
      </g>
      <ellipse cx="100" cy="188" rx="24" ry="26" fill="#fff" fill-opacity="0.5"/>`,
  },
  head: {
    "cat-hood": `
      <path d="M46 70 L48 12 L92 38 Z M154 70 L152 12 L108 38 Z" fill="currentColor"/>
      <path d="M56 52 L57 28 L76 40 Z M144 52 L143 28 L124 40 Z" fill="#fff" fill-opacity="0.5"/>
      <ellipse cx="100" cy="88" rx="66" ry="60" fill="currentColor"/>`,
    "dino-hood": `
      <path d="M58 44 L62 18 L84 32 Z M84 32 L100 4 L116 32 Z M116 32 L138 18 L142 44 Z" fill="#f6d55c"/>
      <ellipse cx="100" cy="88" rx="66" ry="60" fill="currentColor"/>
      <g fill="#fff"><path d="M72 54 L80 54 L76 64 Z M96 50 L104 50 L100 60 Z M120 54 L128 54 L124 64 Z"/></g>
      <g fill="#4a3b35"><circle cx="76" cy="42" r="4"/><circle cx="124" cy="42" r="4"/></g>`,
    "cake-hood": `
      <rect x="36" y="44" width="128" height="104" rx="30" fill="currentColor"/>
      <path d="M36 96 H164" stroke="#fff" stroke-opacity="0.7" stroke-width="10"/>
      <path d="M32 66 C28 34 60 26 100 26 C140 26 172 34 168 66 C168 82 148 82 146 68 C144 56 124 56 122 66 C120 76 80 76 78 66 C76 56 56 56 54 68 C52 82 32 82 32 66 Z" fill="#fffaf0"/>`,
  },
  face: {
    smile: `
      <ellipse cx="100" cy="100" rx="46" ry="38" fill="currentColor"/>
      <g fill="#4a3b35"><circle cx="82" cy="98" r="5"/><circle cx="118" cy="98" r="5"/></g>
      <g fill="#f28b82" fill-opacity="0.6"><circle cx="70" cy="110" r="6"/><circle cx="130" cy="110" r="6"/></g>
      <path d="M92 110 Q100 120 108 110" fill="none" stroke="#4a3b35" stroke-width="3" stroke-linecap="round"/>`,
    wink: `
      <ellipse cx="100" cy="100" rx="46" ry="38" fill="currentColor"/>
      <circle cx="82" cy="98" r="5" fill="#4a3b35"/>
      <g fill="#f28b82" fill-opacity="0.6"><circle cx="70" cy="110" r="6"/><circle cx="130" cy="110" r="6"/></g>
      <path d="M111 100 Q118 92 125 100 M92 110 Q100 120 108 110" fill="none" stroke="#4a3b35" stroke-width="3" stroke-linecap="round"/>`,
  },
  accessory: {
    bell: `
      <path d="M70 146 Q100 160 130 146" fill="none" stroke="#d1495b" stroke-width="7" stroke-linecap="round"/>
      <circle cx="100" cy="160" r="10" fill="currentColor"/>
      <path d="M100 160 V169" stroke="#4a3b35" stroke-width="3"/>`,
    strawberry: `
      <path d="M100 38 C78 26 80 8 100 8 C120 8 122 26 100 38 Z" fill="currentColor"/>
      <path d="M88 9 L100 3 L112 9 L100 14 Z" fill="#5a9e4b"/>`,
  },
};
