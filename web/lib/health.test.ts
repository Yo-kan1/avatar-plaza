import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchApiStatus } from "./health.ts";

test("healthz が ok を返せば ok", async () => {
  let requested: unknown;
  const status = await fetchApiStatus("http://api:8080", async (url) => {
    requested = url;
    return Response.json({ status: "ok" });
  });
  assert.equal(status, "ok");
  assert.equal(requested, "http://api:8080/healthz");
});

test("エラー応答・想定外の本文・接続失敗は unavailable", async () => {
  const cases: (typeof fetch)[] = [
    async () => Response.json({ status: "ok" }, { status: 503 }),
    async () => Response.json({ status: "ng" }),
    async () => new Response("not json"),
    async () => {
      throw new TypeError("fetch failed");
    },
  ];
  for (const fetchFn of cases) {
    assert.equal(await fetchApiStatus("http://api:8080", fetchFn), "unavailable");
  }
});
