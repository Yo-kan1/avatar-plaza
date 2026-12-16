export type ApiStatus = "ok" | "unavailable";

/** api の /healthz を確認する。失敗してもページを表示できるよう例外は投げない。 */
export async function fetchApiStatus(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ApiStatus> {
  try {
    const res = await fetchFn(`${baseUrl}/healthz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return "unavailable";
    const body: { status?: unknown } | null = await res.json();
    return body?.status === "ok" ? "ok" : "unavailable";
  } catch {
    return "unavailable";
  }
}
