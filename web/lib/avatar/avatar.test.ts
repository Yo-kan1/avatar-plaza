import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "./avatar.ts";
import { composeAvatar } from "./compose.ts";
import { SLOTS, type AvatarData } from "./model.ts";
import { PARTS, type PartRegistry } from "./parts.ts";
import { SAMPLE_AVATARS } from "./samples.ts";

const registry: PartRegistry = {
  back: { a: "<path/>" },
  body: { a: '<rect fill="currentColor"/>', b: '<circle fill="currentColor"/>' },
  head: {},
  face: { a: "<ellipse/>" },
  accessory: {},
};

function render(avatar: AvatarData, parts?: PartRegistry) {
  return renderToStaticMarkup(createElement(Avatar, { avatar, registry: parts }));
}

test("重ね順は back → body → head → face → accessory", () => {
  assert.deepEqual([...SLOTS], ["back", "body", "head", "face", "accessory"]);
});

test("データの記述順に関係なく SLOTS の順で重ね、省略したスロットは描かない", () => {
  const layers = composeAvatar(
    {
      name: "x",
      parts: {
        face: { partId: "a", color: "#333333" },
        back: { partId: "a", color: "#111111" },
        body: { partId: "a", color: "#222222" },
      },
    },
    registry,
  );
  assert.deepEqual(
    layers.map(({ slot, color }) => [slot, color]),
    [["back", "#111111"], ["body", "#222222"], ["face", "#333333"]],
  );
});

test("未知のパーツIDは飛ばし、残りは描画する", () => {
  for (const partId of ["no-such-part", "", "toString", "__proto__"]) {
    const layers = composeAvatar(
      {
        name: "x",
        parts: { body: { partId: "a", color: "#222222" }, face: { partId, color: "#333333" } },
      },
      registry,
    );
    assert.deepEqual(layers.map((l) => l.slot), ["body"], `partId: ${partId}`);
  }
});

test("データのパーツIDと色だけで描画結果が変わる", () => {
  const html = (partId: string, color: string) =>
    render({ name: "x", parts: { body: { partId, color } } }, registry);

  assert.match(html("a", "#ff0000"), /<g [^>]*color="#ff0000"[^>]*><rect fill="currentColor"\/><\/g>/);
  assert.match(html("b", "#00ff00"), /<g [^>]*color="#00ff00"[^>]*><circle fill="currentColor"\/><\/g>/);
});

test("色や名前の値は HTML としてエスケープされる", () => {
  const evil = '"><script>alert(1)</script>';
  const html = render({ name: evil, parts: { body: { partId: "a", color: evil } } }, registry);
  assert.doesNotMatch(html, /<script>/);
});

test("サンプル3種は指定した全パーツが描画される", () => {
  assert.deepEqual(SAMPLE_AVATARS.map((a) => a.name), ["人×猫", "人×恐竜", "人×ケーキ"]);
  for (const avatar of SAMPLE_AVATARS) {
    const html = render(avatar);
    assert.ok(html.includes(`aria-label="${avatar.name}"`));
    for (const [slot, { partId, color }] of Object.entries(avatar.parts)) {
      assert.ok(
        html.includes(`<g data-slot="${slot}" data-part="${partId}" color="${color}">`),
        `${avatar.name} の ${slot}/${partId} が描画されていない`,
      );
    }
  }
});

test("登録パーツは currentColor を使い、id 属性を持たない", () => {
  for (const [slot, parts] of Object.entries(PARTS)) {
    for (const [partId, svg] of Object.entries(parts)) {
      assert.match(svg, /currentColor/, `${slot}/${partId}`);
      assert.doesNotMatch(svg, /\sid\s*=/, `${slot}/${partId}`);
    }
  }
});
