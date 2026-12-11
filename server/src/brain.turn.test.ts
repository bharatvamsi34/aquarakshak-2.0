// Brain v2 on the server, with a fake model: the switch, what is sent, the shape check, the time limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig, type ServerConfig } from "./config.ts";
import type { BrainClient, BrainRequest } from "./brain/client.ts";
import type { AppConfig } from "../../shared/types.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const TURN = {
  kind: "problem", pond: "pond-2", symptoms: ["off_feed"], sinceDays: null, feedKg: null, feedLeft: null, tested: null,
  readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see.",
};

function fakeModel(answer: unknown, delayMs = 1) {
  const seen: BrainRequest[] = [];
  const client: BrainClient = {
    async complete(req) {
      seen.push(req);
      await new Promise((r, rej) => {
        const t = setTimeout(r, delayMs);
        req.signal.addEventListener("abort", () => (clearTimeout(t), rej(new Error("aborted"))));
      });
      return typeof answer === "string" ? answer : JSON.stringify(answer);
    },
  };
  return { client, seen };
}

async function serve(over: Partial<ServerConfig>, brainClient?: BrainClient) {
  const db = openDb(":memory:");
  const config = { ...loadConfig({}), webDist: "does-not-exist", ...over };
  const { app, stop } = createApp({ db, config, brainClient });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, body?: unknown, v = A) =>
    fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-visitor-id": v }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { call, close: () => (stop(), server.close()) };
}

test("BRAIN_FLOW: v2 by default, v1 when set; with no key it does nothing and the route is off", async () => {
  assert.equal(loadConfig({}).brainFlow, "v2");
  assert.equal(loadConfig({ BRAIN_FLOW: "v1" }).brainFlow, "v1");
  assert.equal(loadConfig({ BRAIN_FLOW: "V1 " }).brainFlow, "v1");
  assert.equal(loadConfig({ BRAIN_FLOW: "anything" }).brainFlow, "v2");
  const none = await serve({});
  try {
    assert.equal(((await (await none.call("/api/config")).json()) as AppConfig).brainFlow, null, "no key: no brain flow at all");
    assert.equal((await none.call("/api/brain/turn", { mode: "report", text: "మేత తినడం లేదు" })).status, 503);
  } finally {
    none.close();
  }
  const m = fakeModel(TURN);
  const v1 = await serve({ brainFlow: "v1" }, m.client);
  try {
    assert.equal(((await (await v1.call("/api/config")).json()) as AppConfig).brainFlow, "v1");
    assert.equal((await v1.call("/api/brain/turn", { mode: "report", text: "మేత తినడం లేదు" })).status, 503);
    assert.equal(m.seen.length, 0, "v1: the model is never asked");
  } finally {
    v1.close();
  }
});

test("a turn: the model's facts come back in our shape; it was sent the conversation, the needs and the known pond's records only", async () => {
  const m = fakeModel(TURN);
  const s = await serve({}, m.client);
  try {
    assert.equal(((await (await s.call("/api/config")).json()) as AppConfig).brainFlow, "v2");
    const r = await s.call("/api/brain/turn", {
      mode: "report", text: "మేత తినడం లేదు", pondId: "pond-2", need: ["since", "feed", "bogus"],
      history: [{ who: "app", text: "ఏం జరిగిందో చెప్పండి." }],
    });
    assert.equal(r.status, 200);
    const out = (await r.json()) as { turn: typeof TURN; records: unknown[] };
    assert.deepEqual(out.turn, TURN);
    assert.deepEqual(out.records, []);
    const req = m.seen[0];
    assert.equal(req.fast, true);
    assert.match(req.user, /Pond already known: id "pond-2"/);
    assert.match(req.user, /still needs: since when; how much feed was given \(kg\)\./);
    assert.match(req.user, /App: ఏం జరిగిందో చెప్పండి\./);
    const records = JSON.parse(/Records: (.*)/.exec(req.user)![1]);
    assert.deepEqual(Object.keys(records), ["readings", "feed", "problems"], "one pond's records");
    assert.match(req.system, /never ask anything/);
    assert.match(req.system, /Never use a number, a pond name or side, a medicine, a dose, a disease name/);
  } finally {
    s.close();
  }
});

test("a pond that is not this visitor's is refused before the model is asked; another visitor's records are never sent", async () => {
  const m = fakeModel(TURN);
  const s = await serve({}, m.client);
  try {
    assert.equal((await s.call("/api/brain/turn", { mode: "report", text: "మేత తినడం లేదు", pondId: "pond-9" })).status, 404);
    assert.equal(m.seen.length, 0);
    // visitor B saves a reading; visitor A's question is sent only A's records
    await s.call(`/api/ponds/pond-1/sessions`, { pondId: "pond-1", report: null, since: null, feed: null, tested: true, readings: [{ param: "do", value: 9.9, unit: "mg/L", takenAt: new Date().toISOString() }] }, B);
    await s.call("/api/brain/turn", { mode: "ask", text: "ఒకటో చెరువులో ఆక్సిజన్ ఎంత" });
    assert.doesNotMatch(m.seen[0].user, /9\.9/);
  } finally {
    s.close();
  }
});

test("a question: code fetches the records for the model's pick (param and ponds), this visitor's only", async () => {
  const m = fakeModel({ ...TURN, kind: "question", pond: null, symptoms: [], linkTe: null, linkEn: null, question: { kind: "trend", param: "do", ponds: ["pond-2", "pond-9"], recordIds: [] } });
  const s = await serve({}, m.client);
  try {
    const out = (await (await s.call("/api/brain/turn", { mode: "ask", text: "రెండో చెరువులో ఆక్సిజన్ ఎలా ఉంది" })).json()) as { records: { pondId: string; kind: string; param: string }[] };
    assert.ok(out.records.length > 0, "the sample pond has oxygen readings");
    assert.ok(out.records.every((r) => r.pondId === "pond-2" && r.kind === "reading" && r.param === "do"));
  } finally {
    s.close();
  }
});

test("a wrong shape is a 502, a slow model a 504: the browser falls back to the keyword parser", async () => {
  const bad = await serve({}, fakeModel({ ...TURN, kind: "diagnosis" }).client);
  try {
    assert.equal((await bad.call("/api/brain/turn", { mode: "report", text: "మేత తినడం లేదు" })).status, 502);
  } finally {
    bad.close();
  }
  const slow = await serve({ brainTurnTimeoutMs: 30 }, fakeModel(TURN, 500).client);
  try {
    assert.equal((await slow.call("/api/brain/turn", { mode: "report", text: "మేత తినడం లేదు" })).status, 504);
  } finally {
    slow.close();
  }
});

test("bad requests: a mode we do not know, empty words", async () => {
  const s = await serve({}, fakeModel(TURN).client);
  try {
    assert.equal((await s.call("/api/brain/turn", { mode: "chat", text: "మేత" })).status, 400);
    assert.equal((await s.call("/api/brain/turn", { mode: "report", text: "  " })).status, 400);
  } finally {
    s.close();
  }
});

test("the follow-up and After the call send their turns too (testing, items 9 and 10), with the known pond's records", async () => {
  const m = fakeModel({ ...TURN, kind: "technician", steps: ["ఏరేటర్లు నడపండి", "మేత తగ్గించండి"] });
  const s = await serve({}, m.client);
  try {
    for (const mode of ["followup", "technician"]) {
      const r = await s.call("/api/brain/turn", { mode, text: "ఏరేటర్లు నడపండి, మేత తగ్గించండి", pondId: "pond-2", need: [mode === "followup" ? "feeding" : "advice"] });
      assert.equal(r.status, 200, mode);
    }
    assert.match(m.seen[0].user, /follow-up check-in/);
    assert.match(m.seen[0].user, /whether the prawns are eating well now/);
    assert.match(m.seen[1].user, /repeats what the technician advised/);
    assert.match(m.seen[1].system, /steps: only when the words repeat the technician's advice/);
    assert.equal((await s.call("/api/brain/turn", { mode: "checklist", text: "x" })).status, 400);
  } finally {
    s.close();
  }
});
