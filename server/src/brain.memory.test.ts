// Stage two on the server, with a fake model: record ids only, this visitor's records only, the asked pond only.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig, type ServerConfig } from "./config.ts";
import { usedToday } from "./limits.ts";
import type { BrainClient, BrainRequest } from "./brain/client.ts";
import type { AskResult, Incident } from "../../shared/brain/memory.ts";
import type { Concern } from "../../shared/types.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

/** A fake model: answers each kind of request with whatever the test sets, and remembers what it was sent. */
function fakeModel() {
  const seen: BrainRequest[] = [];
  const answers: Record<string, unknown> = { recall: { incidentId: null }, pond_question: { about: "ponds", pondId: null, recordIds: [] } };
  const client: BrainClient = {
    async complete(req) {
      seen.push(req);
      return JSON.stringify(answers[req.schema.name]);
    },
  };
  return { client, seen, answers };
}

async function serve(over: Partial<ServerConfig> = {}, brainClient?: BrainClient) {
  const db = openDb(":memory:");
  const config = { ...loadConfig({}), webDist: "does-not-exist", ...over };
  const { app, stop } = createApp({ db, config, brainClient });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (v: string, path: string, body?: unknown) =>
    fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-visitor-id": v }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async <T>(v: string, path: string, body?: unknown) => (await (await call(v, path, body)).json()) as T;
  return { db, call, json, close: () => (stop(), server.close()) };
}

type S = Awaited<ReturnType<typeof serve>>;

/** A saved report on a pond, then the technician's steps (After the call), as the app makes them. */
async function incident(s: S, v: string, pondId: string, steps: string[]): Promise<number> {
  const saved = await s.json<{ concernId: number }>(v, `/api/ponds/${pondId}/sessions`, {
    pondId, report: { text: "రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] }, since: null, feed: null, tested: false, readings: [],
  });
  for (const text of steps) await s.call(v, `/api/ponds/${pondId}/tech-steps`, { text });
  return saved.concernId;
}

const MEDICINE = "ఎకరానికి 2 లీటర్లు మందు చల్లండి";

test("no key: recall and ask answer 503, so the app goes on as before", async () => {
  const s = await serve();
  try {
    assert.equal((await s.call(A, "/api/brain/recall", { pondId: "pond-2", text: "x", symptoms: [] })).status, 503);
    assert.equal((await s.call(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: "pond-2" })).status, 503);
  } finally {
    s.close();
  }
});

test("recall: with no past incident that has technician steps, the model is not called and nothing is spent", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await s.json(A, "/api/ponds");
    s.db.prepare("DELETE FROM tech_steps WHERE visitor_id = ?").run(A); // a farm with no technician history
    const r = await s.json<{ incident: Incident | null }>(A, "/api/brain/recall", { pondId: "pond-2", text: "రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] });
    assert.equal(r.incident, null);
    assert.equal(m.seen.length, 0);
    assert.equal(usedToday(s.db, Date.now(), "brain_usage"), 0);
  } finally {
    s.close();
  }
});

test("recall: the model's id comes back as this farmer's full incident, with the steps in the stored words", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    const id = await incident(s, A, "pond-2", ["రాత్రంతా ఏరేటర్లు నడపండి", MEDICINE]);
    m.answers.recall = { incidentId: id };
    const r = await s.json<{ incident: Incident }>(A, "/api/brain/recall", { pondId: "pond-1", text: "ఒకటో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] });
    assert.equal(r.incident.id, id);
    assert.equal(r.incident.pondId, "pond-2");
    assert.deepEqual(r.incident.steps, [{ text: "రాత్రంతా ఏరేటర్లు నడపండి", kind: "action" }, { text: MEDICINE, kind: "medicine" }]);
    assert.equal(r.incident.helped, null);
    // the model saw ids, ponds, dates and English summaries: never the technician's words
    const sent = m.seen[0].system + m.seen[0].user;
    assert.ok(!sent.includes("ఏరేటర్లు") && !sent.includes("లీటర్లు"));
    assert.ok(!sent.includes(A));
  } finally {
    s.close();
  }
});

test("recall: an incident id that is another visitor's, or made up, is dropped", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await incident(s, A, "pond-2", ["రాత్రంతా ఏరేటర్లు నడపండి"]);
    const theirs = await incident(s, B, "pond-2", ["నీళ్లు మార్చండి"]);
    for (const incidentId of [theirs, 99999]) {
      m.answers.recall = { incidentId };
      const r = await s.json<{ incident: Incident | null; rejected: boolean }>(A, "/api/brain/recall", { pondId: "pond-2", text: "x", symptoms: [] });
      assert.equal(r.incident, null);
      assert.equal(r.rejected, true);
    }
  } finally {
    s.close();
  }
});

test("ask: ids on another pond, of another visitor, or made up are dropped; only the asked pond's records come back", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await s.json(A, "/api/ponds");
    const mine = (pond: string) => (s.db.prepare("SELECT id FROM readings WHERE visitor_id = ? AND pond_id = ? AND param = 'do' ORDER BY taken_at DESC LIMIT 1").get(A, pond) as { id: number }).id;
    await s.json(B, "/api/ponds");
    const theirs = (s.db.prepare("SELECT id FROM readings WHERE visitor_id = ? AND pond_id = 'pond-2' LIMIT 1").get(B) as { id: number }).id;
    m.answers.pond_question = { about: "ponds", pondId: "pond-2", recordIds: [`r:${mine("pond-2")}`, `r:${mine("pond-1")}`, `r:${theirs}`, "r:999999", "x:1"] };
    const r = await s.json<{ result: AskResult; dropped: number }>(A, "/api/brain/ask", { text: "రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?", pondId: "pond-2" });
    assert.deepEqual(r.result.records.map((x) => x.id), [`r:${mine("pond-2")}`]);
    assert.equal(r.result.records[0].kind, "reading");
    assert.equal(r.dropped, 4);
    // the records offered to the model were this visitor's only
    assert.ok(!m.seen[0].user.includes(`"r:${theirs}"`));
  } finally {
    s.close();
  }
});

test("ask: with no pond named or on screen, the model's pond counts only if it is one of this farmer's", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await s.json(A, "/api/ponds");
    const id = (s.db.prepare("SELECT id FROM readings WHERE visitor_id = ? AND pond_id = 'pond-1' LIMIT 1").get(A) as { id: number }).id;
    m.answers.pond_question = { about: "ponds", pondId: "pond-1", recordIds: [`r:${id}`] };
    assert.equal((await s.json<{ result: AskResult }>(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: null })).result.records.length, 1);
    m.answers.pond_question = { about: "ponds", pondId: "pond-7", recordIds: [`r:${id}`] };
    const r = await s.json<{ result: AskResult }>(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: null });
    assert.equal(r.result.pondId, null);
    assert.equal(r.result.records.length, 0);
  } finally {
    s.close();
  }
});

test("ask: a question not about the ponds returns no records at all", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await s.json(A, "/api/ponds");
    const id = (s.db.prepare("SELECT id FROM readings WHERE visitor_id = ? AND pond_id = 'pond-2' LIMIT 1").get(A) as { id: number }).id;
    m.answers.pond_question = { about: "not_ponds", pondId: "pond-2", recordIds: [`r:${id}`] };
    const r = await s.json<{ result: AskResult }>(A, "/api/brain/ask", { text: "రేపు వర్షం పడుతుందా?", pondId: "pond-2" });
    assert.equal(r.result.about, "not_ponds");
    assert.deepEqual(r.result.records, []);
  } finally {
    s.close();
  }
});

test("ask: a pond that is not this visitor's is a 404; empty or long text is refused before the model", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    assert.equal((await s.call(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: "pond-9" })).status, 404);
    assert.equal((await s.call(A, "/api/brain/ask", { text: "", pondId: "pond-2" })).status, 400);
    assert.equal((await s.call(A, "/api/brain/ask", { text: "x".repeat(301), pondId: "pond-2" })).status, 400);
    assert.equal(m.seen.length, 0);
  } finally {
    s.close();
  }
});

test("recall and ask count against the brain's own daily cap", async () => {
  const m = fakeModel();
  const s = await serve({ brainDailyCap: 1 }, m.client);
  try {
    await s.json(A, "/api/ponds");
    assert.equal((await s.call(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: "pond-2" })).status, 200);
    assert.equal((await s.call(A, "/api/brain/ask", { text: "ఆక్సిజన్ ఎంత?", pondId: "pond-2" })).status, 429);
  } finally {
    s.close();
  }
});

test("'did that help?' is saved with the incident, and the next recall says so", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    const id = await incident(s, A, "pond-2", ["రాత్రంతా ఏరేటర్లు నడపండి"]);
    // open follow-ups say how many technician steps each concern has
    const open = await s.json<Concern[]>(A, "/api/followups");
    assert.equal(open.find((c) => c.id === id)?.techSteps, 1);
    const bad = await s.call(A, `/api/concerns/${id}/followups`, { pondId: "pond-2", concernId: id, feedingImproved: false, readings: [], helped: "yes" });
    assert.equal(bad.status, 400);
    const ok = await s.call(A, `/api/concerns/${id}/followups`, { pondId: "pond-2", concernId: id, feedingImproved: false, readings: [], helped: true });
    assert.equal(ok.status, 201);
    m.answers.recall = { incidentId: id };
    const r = await s.json<{ incident: Incident }>(A, "/api/brain/recall", { pondId: "pond-2", text: "x", symptoms: [] });
    assert.equal(r.incident.helped, true);
    // a follow-up that did not ask leaves the answer as it was
    await s.call(A, `/api/concerns/${id}/followups`, { pondId: "pond-2", concernId: id, feedingImproved: false, readings: [] });
    assert.equal((await s.json<{ incident: Incident }>(A, "/api/brain/recall", { pondId: "pond-2", text: "x", symptoms: [] })).incident.helped, true);
  } finally {
    s.close();
  }
});

test("an older database file gains the new columns in place", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "aq-"));
  const path = join(dir, "old.sqlite");
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE visitors (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, day_offset INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE ponds (visitor_id TEXT NOT NULL, id TEXT NOT NULL, number INTEGER NOT NULL, name_en TEXT NOT NULL, name_te TEXT NOT NULL, side_en TEXT NOT NULL, side_te TEXT NOT NULL, stocking_date TEXT NOT NULL, is_sample INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (visitor_id, id));
    CREATE TABLE concerns (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT NOT NULL, pond_id TEXT NOT NULL, opened_at TEXT NOT NULL, status TEXT NOT NULL, symptoms TEXT NOT NULL, summary_en TEXT NOT NULL, summary_te TEXT NOT NULL, closed_at TEXT, is_sample INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE tech_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT NOT NULL, pond_id TEXT NOT NULL, concern_id INTEGER, at TEXT NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, done_at TEXT);`);
  old.close();
  const db = openDb(path);
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  assert.ok(cols("concerns").includes("helped"));
  assert.ok(cols("tech_steps").includes("is_sample"));
  db.close();
  openDb(path).close(); // and opening it again changes nothing
  rmSync(dir, { recursive: true, force: true });
});

test("a fresh sample farm: the Pond 2 past incident is history, not an open item", async () => {
  const m = fakeModel();
  const s = await serve({}, m.client);
  try {
    await s.json(A, "/api/ponds");
    assert.deepEqual(await s.json<Concern[]>(A, "/api/followups"), [], "nothing in Needs attention");
    for (const p of ["pond-1", "pond-2"]) {
      const steps = await s.json<Array<{ kind: string; done: boolean }>>(A, `/api/ponds/${p}/tech-steps`);
      assert.equal(steps.filter((t) => t.kind === "action" && !t.done).length, 0, "an empty checklist");
    }
    const row = s.db.prepare("SELECT id, status, helped, opened_at FROM concerns WHERE visitor_id = ? AND pond_id = 'pond-2'").get(A) as { id: number; status: string; helped: number; opened_at: string };
    assert.equal(row.status, "closed");
    assert.equal(row.helped, 1);
    const today = (await s.json<{ today: string }>(A, "/api/config")).today;
    const days = Math.round((Date.parse(today) - Date.parse(row.opened_at.slice(0, 10))) / 86_400_000);
    assert.ok(days >= 40 && days <= 44, `about six weeks before the demo date (${days} days)`);
    m.answers.recall = { incidentId: row.id };
    const r = await s.json<{ incident: Incident }>(A, "/api/brain/recall", { pondId: "pond-2", text: "రొయ్యలు గట్టు దగ్గర ఉన్నాయి", symptoms: ["prawns_at_edge"] });
    assert.deepEqual(r.incident.steps.map((t) => t.kind), ["action", "action", "medicine"]);
    assert.equal(r.incident.helped, true);
  } finally {
    s.close();
  }
});
