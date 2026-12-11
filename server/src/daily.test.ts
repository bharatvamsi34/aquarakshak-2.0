// Brain v2: the daily entry on the server. Re-checked like every other save; it lands in the feed log and readings.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { DiaryItem } from "../../shared/types.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

async function serve() {
  const db = openDb(":memory:");
  const { app, stop } = createApp({ db, config: { ...loadConfig({}), webDist: "does-not-exist" } });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, body?: unknown) =>
    fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-visitor-id": A }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { call, close: () => (stop(), server.close()) };
}

test("a daily entry: feed in the feed log for the demo date, readings at the time the farmer gave; no problem is opened", async () => {
  const s = await serve();
  try {
    const cfg = (await (await s.call("/api/config")).json()) as { today: string };
    const takenAt = new Date(Date.now() - 3 * 3600_000).toISOString();
    const r = await s.call("/api/ponds/pond-2/daily", { pondId: "pond-2", feed: { text: "ముప్పై కేజీలు", kg: 30 }, readings: [{ param: "do", value: 5.2, unit: "mg/L", takenAt }] });
    assert.equal(r.status, 201);
    const diary = ((await (await s.call("/api/ponds/pond-2/diary")).json()) as { items: DiaryItem[] }).items;
    assert.ok(diary.some((d) => d.kind === "feed" && d.data.qtyKg === 30 && d.data.date === cfg.today && !d.isSample));
    assert.ok(diary.some((d) => d.kind === "reading" && d.data.value === 5.2 && d.at === takenAt && !d.isSample));
    assert.ok(!diary.some((d) => (d.kind === "concern" || d.kind === "session") && !d.isSample), "no problem opened");
  } finally {
    s.close();
  }
});

test("a daily entry is re-checked: an impossible value, an empty entry, a bad amount, another pond", async () => {
  const s = await serve();
  try {
    const now = new Date().toISOString();
    const bad = [
      { pondId: "pond-2", feed: null, readings: [{ param: "do", value: 99, unit: "mg/L", takenAt: now }] },
      { pondId: "pond-2", feed: null, readings: [] },
      { pondId: "pond-2", feed: { text: "x", kg: 0 }, readings: [] },
      { pondId: "pond-1", feed: { text: "x", kg: 20 }, readings: [] },
    ];
    for (const b of bad) assert.equal((await s.call("/api/ponds/pond-2/daily", b)).status, 400, JSON.stringify(b));
    assert.equal((await s.call("/api/ponds/pond-9/daily", { pondId: "pond-9", feed: { text: "x", kg: 20 }, readings: [] })).status, 404);
  } finally {
    s.close();
  }
});
