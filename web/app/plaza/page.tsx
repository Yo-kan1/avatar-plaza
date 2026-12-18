import type { Metadata } from "next";
import { SAMPLE_AVATARS } from "../../lib/avatar/samples";
import { PlazaCanvas } from "./plaza-canvas";

export const metadata: Metadata = { title: "広場 | avatar-plaza" };

export default function PlazaPage() {
  return (
    <main>
      <h1>広場</h1>
      <p id="plaza-help">
        クリック／タップした場所へ移動します。広場を選択中は矢印キーでも動かせます。
        下の欄から発言すると、アバターの上に吹き出しが出ます。
      </p>
      <PlazaCanvas avatar={SAMPLE_AVATARS[0]} />
    </main>
  );
}
