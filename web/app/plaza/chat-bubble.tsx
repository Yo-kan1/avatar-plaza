import { BUBBLE_A11Y_ATTRS } from "../../lib/plaza/bubble-a11y";
import { BUBBLE_MAX_WIDTH, bubblePlacement } from "../../lib/plaza/chat";
import { WORLD, type Point } from "../../lib/plaza/movement";

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

// 見た目はここだけで決める。差し替えるときはこの2つと下の style を変える。
const OTHERS_STYLE = { background: "#fff", borderColor: "#8a7f7a", color: "#2b2321" };
const MINE_STYLE = { background: "#fff4d6", borderColor: "#e08a2e", color: "#2b2321" };

const TRANSLATE_X = { start: "0%", center: "-50%", end: "-100%" } as const;

type Props = { text: string; position: Point; mine: boolean };

/**
 * アバターの頭の上（広場の上端では足元の下）に出す吹き出し。
 * text は React のテキストとして描くので、HTML を含んでいても文字のまま表示される。
 */
export function ChatBubble({ text, position, mine }: Props) {
  const { anchor, align, below } = bubblePlacement(position);
  const colors = mine ? MINE_STYLE : OTHERS_STYLE;
  return (
    <div
      {...BUBBLE_A11Y_ATTRS}
      data-mine={mine}
      style={{
        position: "absolute",
        left: percent(anchor.x, WORLD.width),
        top: percent(anchor.y, WORLD.height),
        // アバター（zIndex は足元の y 座標で最大 600）より常に手前に出す
        zIndex: WORLD.height + 1,
        transform: `translate(${TRANSLATE_X[align]}, ${below ? "4px" : "calc(-100% - 4px)"})`,
        width: "max-content",
        maxWidth: percent(BUBBLE_MAX_WIDTH, WORLD.width),
        padding: "4px 8px",
        border: `2px solid ${colors.borderColor}`,
        borderRadius: 10,
        background: colors.background,
        color: colors.color,
        fontSize: "clamp(10px, 1.6vw, 13px)",
        fontWeight: mine ? 600 : 400,
        lineHeight: 1.4,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere", // 空白のない長い英数字も折り返す
        pointerEvents: "none", // 吹き出しの上をクリックしても、その下へ移動できるようにする
      }}
    >
      {text}
    </div>
  );
}
