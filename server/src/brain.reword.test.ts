// Stage three on the server, with a fake model: the switch, the allowed list, the checks, one retry, the time limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig, type ServerConfig } from "./config.ts";
import type { BrainClient, BrainRequest } from "./brain/client.ts";
import { reword } from "./brain/reword.ts";
import type { AppConfig } from "../../shared/types.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

/** A fake model that gives the queued answers in turn (then repeats the last), after `delayMs`. */
function fakeModel(answers: unknown[], delayMs = 1) {
  const seen: BrainRequest[] = [];
  const client: BrainClient = {
    async complete(req) {
      seen.push(req);
      await new Promise((r, rej) => {
        const t = setTimeout(r, delayMs);
        req.signal.addEventListener("abort", () => (clearTimeout(t), rej(new Error("aborted"))));
      });
      return JSON.stringify(answers[Math.min(seen.length - 1, answers.length - 1)]);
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
  const call = (path: string, body?: unknown) =>
    fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-visitor-id": A }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { call, close: () => (stop(), server.close()) };
}

const GOOD = { te: "సరే, అర్థమైంది. ఇది ఎప్పటి నుంచి జరుగుతోంది?", en: "Okay, I see. Since when has this been happening?" };

test("the switch: on by default with a key; BRAIN_NATURAL_VOICE=off turns only natural voice off", async () => {
  assert.equal(loadConfig({}).brainNaturalVoice, true);
  for (const off of ["off", "0", "false", "no", "OFF"]) assert.equal(loadConfig({ BRAIN_NATURAL_VOICE: off }).brainNaturalVoice, false, off);
  const m = fakeModel([GOOD]);
  const s = await serve({ brainNaturalVoice: false }, m.client);
  try {
    const cfg = (await (await s.call("/api/config")).json()) as AppConfig;
    assert.equal(cfg.brainKeySet, true, "the rest of the brain stays on");
    assert.equal(cfg.brainNaturalVoice, false);
    assert.equal((await s.call("/api/brain/reword", { id: "q_since", farmer: "అవును" })).status, 503);
    assert.equal(m.seen.length, 0);
  } finally {
    s.close();
  }
});

test("no key: natural voice is off and the endpoint answers 503", async () => {
  const s = await serve({});
  try {
    assert.equal(((await (await s.call("/api/config")).json()) as AppConfig).brainNaturalVoice, false);
    assert.equal((await s.call("/api/brain/reword", { id: "q_since", farmer: "" })).status, 503);
  } finally {
    s.close();
  }
});

test("a line that is never reworded is refused before the model", async () => {
  const m = fakeModel([GOOD]);
  const s = await serve({}, m.client);
  try {
    for (const id of ["confirm_reading", "q_unit", "q_save", "do_low", "medical_refusal", "q_helped", "ac_medicine", "nope"]) {
      assert.equal((await s.call("/api/brain/reword", { id, farmer: "" })).status, 400, id);
    }
    assert.equal(m.seen.length, 0);
  } finally {
    s.close();
  }
});

test("a good rewording comes back after one try; the model sees the fixed question and the farmer's last words only", async () => {
  const m = fakeModel([GOOD]);
  const s = await serve({}, m.client);
  try {
    const r = (await (await s.call("/api/brain/reword", { id: "q_since", farmer: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు" })).json()) as { ok: boolean; te: string; tries: number };
    assert.deepEqual([r.ok, r.te, r.tries], [true, GOOD.te, 1]);
    assert.equal(m.seen.length, 1);
    assert.match(m.seen[0].user, /^Fixed question: ఎప్పటి నుంచి\? \(Since when\?\)\nThe farmer just said: రెండో చెరువులో రొయ్యలు మేత తినడం లేదు$/);
  } finally {
    s.close();
  }
});

test("a rewording that fails a check is retried once, then the fixed line is used", async () => {
  const bad = { te: "సరే, రెండు రోజుల నుంచా?", en: "Okay, since two days?" };
  const twice = fakeModel([bad, { te: "మందు వేశారా? ఎప్పటి నుంచి?", en: "" }]);
  assert.deepEqual(await reword(twice.client, "q_since", "x"), { ok: false, tries: 2, fails: ["number", "medicine"] });
  assert.equal(twice.seen.length, 2, "one retry, never a third try");
  assert.match(twice.seen[1].user, /failed the check "number"/);
  const second = fakeModel([bad, GOOD]);
  assert.deepEqual(await reword(second.client, "q_since", "x"), { ok: true, te: GOOD.te, en: GOOD.en, tries: 2, fails: ["number"] });
  const notJson: BrainClient = { complete: async () => "not json" };
  assert.deepEqual(await reword(notJson, "q_since", "x"), { ok: false, tries: 2, fails: ["empty", "empty"] });
});

test("the time limit: a slow model gives up and says so, with no retry started too late", async () => {
  const slow = fakeModel([GOOD], 500);
  const t = Date.now();
  const r = await reword(slow.client, "q_since", "x", 100);
  assert.ok(Date.now() - t < 400, "gave up at the limit");
  assert.equal(r.ok, false);
  assert.equal(slow.seen.length, 1);
  // a first try that failed its checks close to the limit is not retried
  const nearly = fakeModel([{ te: "సరే.", en: "" }], 400);
  const r2 = await reword(nearly.client, "q_since", "x", 900);
  assert.deepEqual(r2, { ok: false, tries: 1, fails: ["not_a_question"] });
  assert.equal(nearly.seen.length, 1);
});

test("rewording asks for the fastest answer; a model that refuses that setting is asked without it from then on", async () => {
  const { openAiClient } = await import("./brain/client.ts");
  const bodies: Record<string, unknown>[] = [];
  let refuse = true;
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    bodies.push(body);
    if (refuse && "reasoning_effort" in body) return new Response("{}", { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(GOOD) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const client = openAiClient("sk-test-key-not-real-000000000000000", "m", fakeFetch);
  const req = { system: "s", user: "u", schema: { name: "reword", schema: {} }, signal: new AbortController().signal };
  assert.equal(await client.complete({ ...req, fast: true }), JSON.stringify(GOOD));
  assert.deepEqual(bodies.map((b) => b.reasoning_effort), ["none", undefined], "refused once, then sent without it");
  await client.complete({ ...req, fast: true });
  assert.equal(bodies[2].reasoning_effort, undefined, "remembered");
  // understanding the farmer's words (not fast) never sends it
  refuse = false;
  const other = openAiClient("sk-test-key-not-real-000000000000000", "m", fakeFetch);
  await other.complete(req);
  assert.equal(bodies[3].reasoning_effort, undefined);
  await other.complete({ ...req, fast: true });
  assert.equal(bodies[4].reasoning_effort, "none");
});
