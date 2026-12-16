import type { Metadata } from "next";
import { Avatar } from "../../lib/avatar/avatar";
import { SAMPLE_AVATARS } from "../../lib/avatar/samples";

export const metadata: Metadata = { title: "サンプルキャラ | avatar-plaza" };

export default function AvatarsPage() {
  return (
    <main>
      <h1>サンプルキャラ</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
        {SAMPLE_AVATARS.map((avatar) => (
          <figure key={avatar.name} style={{ margin: 0, textAlign: "center" }}>
            <Avatar avatar={avatar} />
            <figcaption>{avatar.name}</figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}
