// The AI brain's server side, with a fake model client: no key and no network needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig, type ServerConfig } from "./config.ts";
import { vfetch } from "./test-visitor.ts";
import { usedToday } from "./limits.ts";
import { BrainError, openAiClient, type BrainClient, type BrainRequest } from "./brain/client.ts";

const FAKE_KEY = "sk-test-key-not-real-000000000000000";
const OTHER_VISITOR = "fedcba9876543210fedcba9876543210";
const NONE = { pond: null, symptoms: [], param: null, reading: null, unit: null, yesNo: null };

async function serve(over: Partial<ServerConfig> = {}, brainClient?: BrainClient) {
  const db = openDb(":memory:");
  const config = { ...loadConfig({}), webDist: "does-not-exist", ...over };
  const { app, stop } = createApp({ db, config, brainClient });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = (body: unknown, visitor?: string) =>
    vfetch(base + "/api/brain/understand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, visitor);
  const close = () => {
    stop();
    server.close();
  };
  return { db, base, ask, close };
}

/** A fake model that answers with fixed JSON and remembers what it was sent. */
function fake(answer: unknown = NONE) {
  const seen: BrainRequest[] = [];
  const client: BrainClient = {
    async complete(req) {
      seen.push(req);
      return typeof answer === "string" ? answer : JSON.stringify(answer);
    },
  };
  return { client, seen };
}

test("no key: the app starts, says 'key not set', and the brain answers 503 so the parser is used", async () => {
  const s = await serve();
  try {
    const c = (await (await vfetch(s.base + "/api/config")).json()) as Record<string, unknown>;
    assert.equal(c.brainKeySet, false);
    assert.equal(c.brainModel, null);
    const r = await s.ask({ text: "అవును", step: "confirm_pond" });
    assert.equal(r.status, 503);
    assert.match(((await r.json()) as { error: string }).error, /key not set/);
  } finally {
    s.close();
  }
});

test("the key is read from OPENAI_API_KEY, the model defaults to gpt-6-luna, and neither key nor key name reaches the browser", async () => {
  const cfg = loadConfig({ OPENAI_API_KEY: ` ${FAKE_KEY} ` });
  assert.equal(cfg.openaiApiKey, FAKE_KEY);
  assert.equal(cfg.openaiModel, "gpt-6-luna");
  assert.equal(loadConfig({ OPENAI_MODEL: "gpt-other" }).openaiModel, "gpt-other");
  assert.equal(cfg.brainDailyCap, 2000);
  assert.equal(cfg.brainTimeoutMs, 6000);
  const s = await serve({ openaiApiKey: FAKE_KEY }, fake().client);
  try {
    const raw = await (await vfetch(s.base + "/api/config")).text();
    assert.ok(!raw.includes(FAKE_KEY));
    assert.ok(!raw.toLowerCase().includes("api_key"));
    const c = JSON.parse(raw) as Record<string, unknown>;
    assert.equal(c.brainKeySet, true);
    assert.equal(c.brainModel, "gpt-6-luna");
  } finally {
    s.close();
  }
});

test("the model's JSON comes back in our shape, and it saw only this visitor's ponds", async () => {
  const f = fake({ ...NONE, yesNo: "no", reading: 2.6 });
  const s = await serve({}, f.client);
  try {
    // another visitor's farm exists too
    await vfetch(s.base + "/api/ponds", {}, OTHER_VISITOR);
    const r = await s.ask({ text: "కాదు, 2.6", step: "confirm_reading" });
    assert.equal(r.status, 200);
    assert.deepEqual(((await r.json()) as { understood: unknown }).understood, { ...NONE, yesNo: "no", reading: 2.6 });
    const sent = f.seen[0];
    const all = sent.system + sent.user;
    assert.match(sent.user, /Farmer said: కాదు, 2\.6/);
    assert.match(sent.user, /Is this reading right\?/);
    assert.match(sent.system, /"pond-1"/);
    assert.match(sent.system, /"pond-2"/);
    assert.ok(!all.includes(OTHER_VISITOR) && !all.includes("0123456789abcdef"), "no visitor ids");
    assert.doesNotMatch(all, /4\.8|5\.1|kg/, "no records at all for understanding: only pond numbers and sides");
    assert.doesNotMatch(all, /confidence/i);
  } finally {
    s.close();
  }
});

test("a model that takes too long is abandoned at the time limit and answers 504, so the parser is used", async () => {
  let aborted = false;
  const slow: BrainClient = {
    complete: ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(new BrainError("timeout", "AI brain timed out"));
        });
      }),
  };
  const s = await serve({ brainTimeoutMs: 50 }, slow);
  try {
    const t0 = Date.now();
    const r = await s.ask({ text: "కాదు, 2.6", step: "confirm_reading" });
    assert.equal(r.status, 504);
    assert.ok(Date.now() - t0 < 2000);
    assert.ok(aborted, "the request to the model is cancelled");
  } finally {
    s.close();
  }
});

test("a model that never answers at all is still cut off at the limit", async () => {
  const s = await serve({ brainTimeoutMs: 50 }, { complete: () => new Promise(() => {}) });
  try {
    assert.equal((await s.ask({ text: "కాదు, 2.6", step: "confirm_reading" })).status, 504);
  } finally {
    s.close();
  }
});

test("a wrong answer from the model (not JSON, wrong shape, a confidence score) is a 502, so the parser is used", async () => {
  for (const answer of ["not json", { yesNo: "yes" }, { ...NONE, confidence: 0.99 }, { ...NONE, param: "nitrite" }]) {
    const s = await serve({}, fake(answer).client);
    try {
      assert.equal((await s.ask({ text: "అవును", step: "confirm_pond" })).status, 502, JSON.stringify(answer));
    } finally {
      s.close();
    }
  }
});

test("bad requests are refused before the model is called", async () => {
  const f = fake();
  const s = await serve({}, f.client);
  try {
    assert.equal((await s.ask({ text: "", step: "report" })).status, 400);
    assert.equal((await s.ask({ text: "x".repeat(301), step: "report" })).status, 400);
    assert.equal((await s.ask({ text: "రాత్రి ఏరేటర్లు", step: "ac_step" })).status, 400, "not a step the brain is used for");
    assert.equal((await s.ask({ text: "hi", step: "toString" })).status, 400);
    assert.equal(f.seen.length, 0);
  } finally {
    s.close();
  }
});

test("the brain has its own daily cap, separate from Sarvam's", async () => {
  const f = fake();
  const s = await serve({ brainDailyCap: 2 }, f.client);
  try {
    assert.equal((await s.ask({ text: "అవును", step: "confirm_pond" })).status, 200);
    assert.equal((await s.ask({ text: "అవును", step: "confirm_pond" })).status, 200);
    const third = await s.ask({ text: "అవును", step: "confirm_pond" });
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get("retry-after")) > 0);
    assert.equal(f.seen.length, 2);
    assert.equal(usedToday(s.db, Date.now(), "brain_usage"), 2);
    assert.equal(usedToday(s.db, Date.now(), "sarvam_usage"), 0, "Sarvam's budget is untouched");
  } finally {
    s.close();
  }
});

test("BRAIN_DAILY_CAP=0 turns the brain off without breaking anything", async () => {
  assert.equal(loadConfig({ BRAIN_DAILY_CAP: "0" }).brainDailyCap, 0);
  const s = await serve({ brainDailyCap: 0 }, fake().client);
  try {
    assert.equal((await s.ask({ text: "అవును", step: "confirm_pond" })).status, 429);
  } finally {
    s.close();
  }
});

test("the per-visitor limit applies to the brain", async () => {
  const s = await serve({}, fake().client);
  try {
    const codes: number[] = [];
    for (let i = 0; i < 17; i++) codes.push((await s.ask({ text: "అవును", step: "confirm_pond" })).status);
    assert.deepEqual(codes.slice(0, 15), Array(15).fill(200));
    assert.equal(codes[15], 429);
    // another visitor is not held back
    assert.equal((await s.ask({ text: "అవును", step: "confirm_pond" }, OTHER_VISITOR)).status, 200);
  } finally {
    s.close();
  }
});

test("the OpenAI client sends the key only in the Authorization header, and errors never carry it or the farmer's words", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const ok = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(NONE) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const ctl = new AbortController();
  const req = { system: "s", user: "Farmer said: రహస్యం", schema: { name: "x", schema: {} }, signal: ctl.signal };
  assert.equal(await openAiClient(FAKE_KEY, "gpt-6-luna", ok).complete(req), JSON.stringify(NONE));
  assert.equal(calls[0].url, "https://api.openai.com/v1/chat/completions");
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, `Bearer ${FAKE_KEY}`);
  const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
  assert.equal(body.model, "gpt-6-luna");
  assert.ok(!String(calls[0].init.body).includes(FAKE_KEY));

  const failing = (async () => new Response(JSON.stringify({ error: { message: `bad key ${FAKE_KEY} for రహస్యం` } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(openAiClient(FAKE_KEY, "m", failing).complete(req), (e: Error) => {
    assert.equal(e.message, "AI brain failed (401)");
    return true;
  });
});

test("brain failures write nothing to the server log", async () => {
  const logged: unknown[] = [];
  const orig = { error: console.error, log: console.log, warn: console.warn };
  console.error = console.log = console.warn = (...a: unknown[]) => void logged.push(a);
  const boom: BrainClient = {
    complete: async () => {
      throw new Error(`upstream said ${FAKE_KEY}`);
    },
  };
  const s = await serve({ openaiApiKey: FAKE_KEY }, boom);
  try {
    const r = await s.ask({ text: "రహస్యం 2.6", step: "confirm_reading" });
    assert.equal(r.status, 502);
    const text = await r.text();
    assert.ok(!text.includes(FAKE_KEY) && !text.includes("రహస్యం"));
  } finally {
    Object.assign(console, orig);
    s.close();
  }
  assert.deepEqual(logged, []);
});
