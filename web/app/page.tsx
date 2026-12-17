import Link from "next/link";
import { fetchApiStatus } from "../lib/health";

// ビルド時に固定せず、表示のたびに api の状態を確認する
export const dynamic = "force-dynamic";

export default async function Home() {
  const status = await fetchApiStatus(process.env.API_URL ?? "http://localhost:8080");

  return (
    <main>
      <h1>avatar-plaza</h1>
      <p data-api-status={status}>api: {status === "ok" ? "接続OK" : "接続できません"}</p>
      <p>
        <Link href="/plaza">広場へ行く</Link>
      </p>
      <p>
        <Link href="/avatars">サンプルキャラを見る</Link>
      </p>
    </main>
  );
}
