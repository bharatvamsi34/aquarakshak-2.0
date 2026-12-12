// After the demo date is moved back, a conversation reads back each pond's latest records as of the selected
// date: a record dated after it is left out (it still shows, marked later-dated, on Home and in the diary).
import { vfetch, listenForTest } from "./test-visitor.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { AppConfig, PondOverview } from "../../shared/types.ts";
import { start, step, type Ctx, type Reply } from "../../shared/engine/conversation.ts";

let server: Server;
let base = "";
// 30 Nov 2026, 10:30 am IST
const REAL_NOW = Date.parse("2026-11-30T05:00:00.000Z");
const DAY = 86_400_000;

before(async () => {
  const { app } = createApp({ db: openDb(":memory:"), config: { ...loadConfig({}), webDist: "does-not-exist" }, realNow: () => REAL_NOW });
  ({ server, base } = await listenForTest(app));
});
after(() => server.close());

const get = async <T>(path: string): Promise<T> => (await vfetch(base + path)).json() as Promise<T>;
const post = async <T>(path: string, body?: unknown): Promise<T> =>
  (await vfetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })).json() as Promise<T>;
const pond2 = (ps: PondOverview[]) => ps.find((p) => p.id === "pond-2")!;
const said = (r: Reply) => r.say.map((l) => `${l.te} | ${l.en}`).join("\n");

/** The engine's context, built exactly as the web app builds it: /api/config and /api/ponds?asOf=demo-date. */
async function ctx(): Promise<Ctx> {
  const c = await get<AppConfig>("/api/config");
  return { ponds: await get<PondOverview[]>("/api/ponds?asOf=demo-date"), now: new Date(REAL_NOW + c.dayOffset * DAY).toISOString(), today: c.today };
}

test("moved back: the conversation reads back the latest records as of the selected date, never the later-dated one", async () => {
  await post("/api/demo/reset");
  const seeded = pond2(await get<PondOverview[]>("/api/ponds"));
  // two days ahead (2 Dec): a low reading, a feed and a concern are saved
  await post("/api/demo/next-day");
  await post("/api/demo/next-day");
  const at = new Date(REAL_NOW + 2 * DAY).toISOString();
  await post("/api/ponds/pond-2/sessions", {
    pondId: "pond-2", report: { text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] }, since: null,
    feed: { text: "31 కేజీలు", kg: 31 }, tested: true, readings: [{ param: "do", value: 2.8, unit: "mg/L", takenAt: at }],
  });
  // back to the real today (30 Nov)
  await post("/api/demo/prev-day");
  await post("/api/demo/prev-day");
  assert.equal((await get<AppConfig>("/api/config")).today, "2026-11-30");

  // Home still shows the later-dated reading (marked there); nothing was changed or deleted
  assert.equal(pond2(await get<PondOverview[]>("/api/ponds")).lastDo?.value, 2.8);
  // as of 30 Nov: the records from before 2 Dec
  const asOf = pond2(await get<PondOverview[]>("/api/ponds?asOf=demo-date"));
  assert.deepEqual(asOf.lastDo, seeded.lastDo);
  assert.deepEqual(asOf.lastFeed, seeded.lastFeed);
  assert.deepEqual(asOf.lastConcern, seeded.lastConcern);

  // the spoken record at the start of a conversation: the earlier reading, never "2.8 today"
  const c = await ctx();
  const r0 = start(c, { mode: "emergency" });
  const r1 = step(r0.session, { type: "heard", text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు" }, c);
  const r2 = step(r1.session, { type: "heard", text: "అవును" }, c);
  const recall = said(r2);
  assert.match(recall, new RegExp(`Last DO: ${String(seeded.lastDo?.value).replace(".", "\\.")} `));
  assert.doesNotMatch(recall, /2\.8/, "the later-dated reading is not read back");
  assert.doesNotMatch(recall, /31 kg|31 కేజీలు/, "the later-dated feed is not read back");
  assert.doesNotMatch(recall, /2 Dec/);
});

test("the web app gives the engine the as-of list, and Home keeps the full list", () => {
  const app = readFileSync(new URL("../../web/src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /ponds: live\.current\.pondsAsOf,/);
  assert.match(app, /api\.pondsAsOf\(\)/);
  assert.match(app, /<Home\s+config=\{config\}\s+ponds=\{ponds\}/);
  const api = readFileSync(new URL("../../web/src/api.ts", import.meta.url), "utf8");
  assert.match(api, /"\/api\/ponds\?asOf=demo-date"/);
});
