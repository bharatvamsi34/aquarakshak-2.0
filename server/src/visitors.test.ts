// Several farmers testing the live link at once: each browser's anonymous visitor id gets its own farm,
// demo clock and Reset. Two visitors act at the same time and neither affects the other.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb, type Db } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { ensureVisitor, IDLE_MS, purgeIdleVisitors } from "./visitors.ts";
import type { AppConfig, Concern, DiaryItem, PondOverview } from "../../shared/types.ts";
import { listenForTest } from "./test-visitor.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
const T0 = Date.parse("2026-11-29T05:00:00.000Z"); // 10:30 am IST
const DAY = 86_400_000;

const stops: Array<() => void> = [];
after(() => stops.forEach((s) => s()));

async function start(db: Db = openDb(":memory:"), now: () => number = () => T0) {
  const { app, stop } = createApp({ db, config: { ...loadConfig({}), webDist: "does-not-exist" }, realNow: now });
  const { server, base } = await listenForTest(app);
  stops.push(() => {
    stop();
    server.close();
  });
  const call = (visitor: string | null, path: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { "content-type": "application/json", ...(visitor !== null ? { "x-visitor-id": visitor } : {}) } });
  const get = async <T>(v: string, path: string) => (await call(v, path)).json() as Promise<T>;
  const post = async <T>(v: string, path: string, body: unknown = {}) => (await call(v, path, { method: "POST", body: JSON.stringify(body) })).json() as Promise<T>;
  return { db, call, get, post, stop: () => { stop(); server.close(); } };
}

const reading = (value: number, at = new Date(T0).toISOString()) => ({
  pondId: "pond-2", report: { text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] }, since: null, feed: null, tested: true,
  readings: [{ param: "do", value, unit: "mg/L", takenAt: at }],
});
type Step = { id: number; kind: string; done: boolean };
/** Open checklist items: action steps not yet done (medicine steps are never checklist items). */
const openTasks = (steps: Step[]) => steps.filter((t) => t.kind === "action" && !t.done);
const lastDo = (ponds: PondOverview[]) => ponds.find((p) => p.id === "pond-2")?.lastDo?.value;
const rowsOf = (db: Db, v: string) =>
  ["ponds", "feed_logs", "readings", "concerns", "diary", "tech_steps"].reduce(
    (n, t) => n + Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE visitor_id = ?`).get(v) as { n: number }).n), 0);

test("saved readings: two visitors saving at the same time each see only their own", async () => {
  const s = await start();
  // first contact for both at once: each gets the sample farm (last DO 4.8)
  const [pa, pb] = await Promise.all([s.get<PondOverview[]>(A, "/api/ponds"), s.get<PondOverview[]>(B, "/api/ponds")]);
  assert.equal(lastDo(pa), 4.8);
  assert.equal(lastDo(pb), 4.8);
  const [ra, rb] = await Promise.all([s.call(A, "/api/ponds/pond-2/sessions", { method: "POST", body: JSON.stringify(reading(2.8)) }),
    s.call(B, "/api/ponds/pond-2/sessions", { method: "POST", body: JSON.stringify(reading(5.6)) })]);
  assert.equal(ra.status, 201);
  assert.equal(rb.status, 201);
  assert.equal(lastDo(await s.get<PondOverview[]>(A, "/api/ponds")), 2.8);
  assert.equal(lastDo(await s.get<PondOverview[]>(B, "/api/ponds")), 5.6);
  const da = await s.get<{ items: DiaryItem[] }>(A, "/api/ponds/pond-2/diary");
  const db_ = await s.get<{ items: DiaryItem[] }>(B, "/api/ponds/pond-2/diary");
  const farmerDo = (d: { items: DiaryItem[] }) => d.items.filter((i) => i.kind === "reading" && (i.data as { source: string }).source === "farmer").map((i) => (i.data as { value: number }).value);
  assert.deepEqual(farmerDo(da), [2.8]);
  assert.deepEqual(farmerDo(db_), [5.6]);
  assert.equal((await s.get<Concern[]>(A, "/api/followups")).length, 1);
  assert.equal((await s.get<Concern[]>(B, "/api/followups")).length, 1);
  const sa = await s.get<{ text: string; hasLowDo: boolean }>(A, "/api/ponds/pond-2/technician-summary");
  const sb = await s.get<{ text: string; hasLowDo: boolean }>(B, "/api/ponds/pond-2/technician-summary");
  assert.match(sa.text, /2\.8 mg\/L/);
  assert.doesNotMatch(sa.text, /5\.6/);
  assert.match(sb.text, /5\.6 mg\/L/);
  assert.doesNotMatch(sb.text, /2\.8 mg\/L/);
  assert.equal(sa.hasLowDo, true);
  assert.equal(sb.hasLowDo, false);
  s.stop();
});

test("Reset demo: one visitor's reset leaves the other's saved data untouched", async () => {
  const s = await start();
  await Promise.all([s.post(A, "/api/ponds/pond-2/sessions", reading(2.8)), s.post(B, "/api/ponds/pond-2/sessions", reading(3.1))]);
  await Promise.all([s.post(A, "/api/ponds/pond-2/tech-steps", { text: "ఏరేటర్ రాత్రంతా నడపండి" }), s.post(B, "/api/ponds/pond-2/tech-steps", { text: "నీళ్లు మార్చండి" })]);
  // A resets while B reads at the same moment
  const [, pb] = await Promise.all([s.post(A, "/api/demo/reset"), s.get<PondOverview[]>(B, "/api/ponds")]);
  assert.equal(lastDo(pb), 3.1);
  assert.equal(lastDo(await s.get<PondOverview[]>(A, "/api/ponds")), 4.8, "A is back to the sample");
  assert.equal((await s.get<Concern[]>(A, "/api/followups")).length, 0);
  assert.equal(openTasks(await s.get<Step[]>(A, "/api/ponds/pond-2/tech-steps")).length, 0, "a fresh farm has no open checklist items");
  assert.equal(lastDo(await s.get<PondOverview[]>(B, "/api/ponds")), 3.1, "B untouched");
  assert.equal((await s.get<Concern[]>(B, "/api/followups")).length, 1);
  assert.equal(openTasks(await s.get<Step[]>(B, "/api/ponds/pond-2/tech-steps")).length, 1);
  s.stop();
});

test("Simulate next day: one visitor's clock moves, the other's does not; reset sets back only its own", async () => {
  const s = await start();
  await Promise.all([s.get(A, "/api/config"), s.get(B, "/api/config")]);
  await Promise.all([s.post(A, "/api/demo/next-day"), s.post(A, "/api/demo/next-day").then(() => undefined)]);
  const [ca, cb] = await Promise.all([s.get<AppConfig>(A, "/api/config"), s.get<AppConfig>(B, "/api/config")]);
  assert.equal(ca.dayOffset, 2);
  assert.equal(ca.today, "2026-12-01");
  assert.equal(cb.dayOffset, 0);
  assert.equal(cb.today, "2026-11-29");
  const crop = async (v: string) => (await s.get<PondOverview[]>(v, "/api/ponds"))[0].cropDay;
  assert.equal(await crop(A), 37);
  assert.equal(await crop(B), 35);
  await s.post(B, "/api/demo/next-day");
  await s.post(A, "/api/demo/reset");
  assert.equal((await s.get<AppConfig>(A, "/api/config")).dayOffset, 0);
  assert.equal((await s.get<AppConfig>(B, "/api/config")).dayOffset, 1, "A's reset did not touch B's clock");
  s.stop();
});

test("one visitor cannot read or change another's records by guessing their numbers", async () => {
  const s = await start();
  const saved = await s.post<{ id: number; concernId: number }>(B, "/api/ponds/pond-2/sessions", reading(2.8));
  const step = await s.post<{ id: number }>(B, "/api/ponds/pond-2/tech-steps", { text: "ఏరేటర్ రాత్రంతా నడపండి" });
  await s.get(A, "/api/ponds");
  const fu = await s.call(A, `/api/concerns/${saved.concernId}/followups`, {
    method: "POST", body: JSON.stringify({ pondId: "pond-2", concernId: saved.concernId, feedingImproved: true, readings: [] }),
  });
  assert.equal(fu.status, 404);
  assert.equal((await s.call(A, `/api/tech-steps/${step.id}/done`, { method: "POST", body: JSON.stringify({ done: true }) })).status, 404);
  assert.equal((await s.call(A, `/api/ponds/pond-2/technician-summary?session=${saved.id}`)).status, 404);
  // B's records are unchanged
  assert.equal((await s.get<Concern[]>(B, "/api/followups")).length, 1);
  assert.equal((await s.get<Step[]>(B, "/api/ponds/pond-2/tech-steps")).find((t) => t.id === step.id)?.done, false);
  s.stop();
});

test("a missing or malformed visitor id is rejected, and nothing is created", async () => {
  const s = await start();
  for (const bad of [null, "", "abc", A.toUpperCase(), A + "0", A.slice(1), "g".repeat(32), `${A.slice(0, 31)}-`, "../" + A.slice(3)]) {
    for (const [path, method] of [["/api/ponds", "GET"], ["/api/config", "GET"], ["/api/demo/reset", "POST"], ["/api/ponds/pond-2/sessions", "POST"]] as const) {
      const r = await s.call(bad, path, { method, ...(method === "POST" ? { body: JSON.stringify(reading(2.8)) } : {}) });
      assert.equal(r.status, 400, `${JSON.stringify(bad)} ${path}`);
      assert.match(((await r.json()) as { error: string }).error, /visitor id missing or malformed/);
    }
  }
  assert.equal(Number((s.db.prepare("SELECT COUNT(*) AS n FROM visitors").get() as { n: number }).n), 0);
  // health and the clip list need no id
  assert.equal((await s.call(null, "/health")).status, 200);
  assert.equal((await s.call(null, "/api/clips")).status, 200);
  s.stop();
});

test("the sample farm is seeded exactly once, even when a page's first requests arrive together", async () => {
  const s = await start();
  await Promise.all([s.get(A, "/api/config"), s.get(A, "/api/ponds"), s.get(A, "/api/followups"), s.get(A, "/api/ponds/pond-1/diary")]);
  const n = (t: string) => Number((s.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE visitor_id = ?`).get(A) as { n: number }).n);
  assert.equal(n("ponds"), 2);
  assert.equal(n("concerns"), 2);
  assert.equal(n("feed_logs"), 14);
  s.stop();
});

test("visitors idle for 7 days are deleted with all their data; the count runs from the last visit", async () => {
  let now = T0;
  const s = await start(openDb(":memory:"), () => now);
  await s.post(A, "/api/ponds/pond-2/sessions", reading(2.8)); // A first seen at T0
  await s.get(B, "/api/ponds"); // B first seen at T0
  now = T0 + 3 * DAY;
  await s.get(B, "/api/ponds"); // B visits again on day 3
  now = T0 + 7 * DAY + 60_000;
  assert.equal(purgeIdleVisitors(s.db, now), 1);
  assert.equal(rowsOf(s.db, A), 0, "every row of A is gone");
  assert.ok(rowsOf(s.db, B) > 0, "B, seen 4 days ago, is kept");
  assert.equal(Number((s.db.prepare("SELECT COUNT(*) AS n FROM visitors").get() as { n: number }).n), 1);
  // A coming back later simply gets a fresh sample farm
  assert.equal(lastDo(await s.get<PondOverview[]>(A, "/api/ponds")), 4.8);
  now = T0 + 3 * DAY + IDLE_MS - 1;
  assert.equal(purgeIdleVisitors(s.db, now), 0, "6 days 23 hours idle is not yet 7 days");
  s.stop();
});

test("at most 2,000 farms: a new visitor past the cap replaces the longest-idle one", () => {
  const db = openDb(":memory:");
  let now = T0;
  const ids = ["1", "2", "3"].map((d) => d.repeat(32));
  for (const id of ids) {
    ensureVisitor(db, id, () => now, 3);
    now += 60_000;
  }
  ensureVisitor(db, ids[0], () => (now += 120_000), 3); // visitor 1 comes back: now visitor 2 is the longest idle
  ensureVisitor(db, "4".repeat(32), () => now, 3);
  const left = (db.prepare("SELECT id FROM visitors ORDER BY id").all() as Array<{ id: string }>).map((r) => r.id[0]);
  assert.deepEqual(left, ["1", "3", "4"]);
  assert.equal(rowsOf(db, ids[1]), 0);
});

test("restart: each visitor's data and demo clock survive", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aquarakshak-visitors-"));
  const file = join(dir, "data.sqlite");
  try {
    let s = await start(openDb(file));
    await s.post(A, "/api/ponds/pond-2/sessions", reading(2.8));
    await s.post(A, "/api/demo/next-day");
    await s.get(B, "/api/ponds");
    s.stop();
    s.db.close();
    s = await start(openDb(file));
    assert.equal(lastDo(await s.get<PondOverview[]>(A, "/api/ponds")), 2.8);
    assert.equal((await s.get<AppConfig>(A, "/api/config")).dayOffset, 1);
    assert.equal(lastDo(await s.get<PondOverview[]>(B, "/api/ponds")), 4.8);
    assert.equal((await s.get<AppConfig>(B, "/api/config")).dayOffset, 0);
    s.stop();
    s.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("first start after the change: the old shared tables are dropped and visitors work", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aquarakshak-old-"));
  const file = join(dir, "data.sqlite");
  try {
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE ponds (id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, name_en TEXT, name_te TEXT, side_en TEXT, side_te TEXT, stocking_date TEXT, is_sample INTEGER);
      CREATE TABLE readings (id INTEGER PRIMARY KEY, pond_id TEXT, taken_at TEXT, param TEXT, value REAL, unit TEXT, source TEXT, is_sample INTEGER);
      INSERT INTO ponds VALUES ('pond-1', 1, 'Old', 'Old', 'East', 'E', '2026-10-01', 1);
      INSERT INTO meta VALUES ('day_offset', '3');`);
    old.close();
    const s = await start(openDb(file));
    const cols = (s.db.prepare("PRAGMA table_info(ponds)").all() as Array<{ name: string }>).map((c) => c.name);
    assert.ok(cols.includes("visitor_id"));
    const ponds = await s.get<PondOverview[]>(A, "/api/ponds");
    assert.deepEqual(ponds.map((p) => p.nameEn), ["Pond 1 East", "Pond 2 West"]);
    assert.equal((await s.get<AppConfig>(A, "/api/config")).dayOffset, 0);
    s.stop();
    s.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the technician summary is shared as plain text, never as a link (a link would open another visitor's farm)", async () => {
  const s = await start();
  await s.post(A, "/api/ponds/pond-2/sessions", reading(2.8));
  const sum = await s.get<{ text: string; te: { text: string } }>(A, "/api/ponds/pond-2/technician-summary");
  assert.match(sum.text, /Oxygen \(DO\): 2\.8 mg\/L/, "the facts are in the text itself");
  assert.doesNotMatch(sum.text, /localhost|onrender|\/api\/|visitor|#\//i, "no link back into the app");
  assert.doesNotMatch(sum.te.text, /localhost|onrender|\/api\/|visitor|#\//i, "nor in the Telugu text the farmer shares");
  const screen = readFileSync(join(import.meta.dirname, "..", "..", "web", "src", "screens", "Summary.tsx"), "utf8");
  assert.match(screen, /navigator\.share\(\{ title: shown!\.title, text: shown!\.text \}\)/);
  assert.doesNotMatch(screen, /url\s*:/, "no url passed to the share sheet");
  assert.match(screen, /clipboard\.writeText\(shown!\.text\)/);
  s.stop();
});

// ---- Date arrows: back one day, never before the real today ----

const snapshot = (db: Db, v: string) =>
  ["ponds", "feed_logs", "readings", "concerns", "diary", "tech_steps"].map((t) =>
    JSON.stringify(db.prepare(`SELECT * FROM ${t} WHERE visitor_id = ? ORDER BY rowid`).all(v)));

test("back arrow: refused at the real today, moves one day back otherwise, only for this visitor", async () => {
  const s = await start();
  await Promise.all([s.get(A, "/api/config"), s.get(B, "/api/config")]);
  const atToday = await s.call(A, "/api/demo/prev-day", { method: "POST", body: "{}" });
  assert.equal(atToday.status, 409, "never earlier than the real today");
  assert.equal((await s.get<AppConfig>(A, "/api/config")).dayOffset, 0);
  await s.post(A, "/api/demo/next-day");
  await s.post(A, "/api/demo/next-day");
  await s.post(B, "/api/demo/next-day");
  const back = await s.post<{ ok: boolean; today: string; dayOffset: number }>(A, "/api/demo/prev-day");
  assert.deepEqual(back, { ok: true, today: "2026-11-30", dayOffset: 1 });
  assert.equal((await s.get<AppConfig>(B, "/api/config")).dayOffset, 1, "B's date is its own");
  await s.post(A, "/api/demo/prev-day");
  assert.equal((await s.call(A, "/api/demo/prev-day", { method: "POST", body: "{}" })).status, 409);
  assert.equal((await s.get<AppConfig>(A, "/api/config")).today, "2026-11-29");
  s.stop();
});

test("forward, back and forward again: saved records and their times never change, no follow-up is created twice", async () => {
  const s = await start();
  const saved = await s.post<{ id: number; concernId: number }>(A, "/api/ponds/pond-2/sessions", reading(2.8));
  await s.post(A, "/api/demo/next-day");
  await s.post(A, `/api/concerns/${saved.concernId}/followups`, { pondId: "pond-2", concernId: saved.concernId, feedingImproved: false, readings: [] });
  const before = snapshot(s.db, A);
  const followupsBefore = await s.get<Concern[]>(A, "/api/followups");
  for (const step of ["prev-day", "next-day", "next-day", "prev-day", "prev-day", "next-day"]) await s.post(A, `/api/demo/${step}`);
  assert.deepEqual(snapshot(s.db, A), before, "moving the date changes no saved record or time");
  assert.deepEqual(await s.get<Concern[]>(A, "/api/followups"), followupsBefore, "the same follow-ups, none duplicated");
  assert.equal((await s.get<AppConfig>(A, "/api/config")).dayOffset, 1);
  s.stop();
});
