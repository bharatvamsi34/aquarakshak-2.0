// The phone line (prototype), with fake Twilio requests and no network: the 503 switch, the signature check, the
// one allowed number, a whole call through the engine (read-back, warning, save only on a clear yes), nothing heard,
// the medicine refusal by code, brain v2 with a fake model and its fallback, and the technician's page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, type Db } from "./db.ts";
import { createApp, PHONE_VISITOR } from "./app.ts";
import { loadConfig, type ServerConfig } from "./config.ts";
import type { BrainClient, BrainRequest } from "./brain/client.ts";
import type { AppConfig } from "../../shared/types.ts";
import { listenForTest, vfetch } from "./test-visitor.ts";
import { phoneConfigFrom, phoneNumber, twilioSignature, validSignature, TELUGU_VOICE } from "./phone/twilio.ts";
import { PHONE_TE } from "./phone/call.ts";
import { L, line } from "../../shared/speech/lines.ts";

const PUBLIC = "https://tunnel.example.test";
const TOKEN = "test-auth-token-not-real";
const ALLOWED = "+919876543210";
const ENV = {
  TWILIO_ACCOUNT_SID: "AC00000000000000000000000000000000",
  TWILIO_AUTH_TOKEN: TOKEN,
  TWILIO_FROM_NUMBER: "+15550001111",
  PHONE_PUBLIC_URL: PUBLIC + "/",
  PHONE_ALLOWED_TO: "+91 98765-43210",
};

interface Sent { url: string; init: RequestInit }

const accepted = () => new Response(JSON.stringify({ sid: "CAfake", status: "queued" }), { status: 201, headers: { "content-type": "application/json" } });

async function serve(env: Record<string, string> = ENV, brainClient?: BrainClient, over: Partial<ServerConfig> = {}, twilioReply: () => Response = accepted) {
  const db = openDb(":memory:");
  const sent: Sent[] = [];
  // stands in for Twilio's REST API: no request leaves the machine
  const fetchImpl = (async (url: string | URL, init: RequestInit = {}) => {
    sent.push({ url: String(url), init });
    return twilioReply();
  }) as typeof fetch;
  const config = { ...loadConfig(env), webDist: "does-not-exist", ...over };
  const { app, stop } = createApp({ db, config, fetchImpl, brainClient });
  const { server, base } = await listenForTest(app);
  /** A request as Twilio sends it: form-encoded, signed for the public URL. */
  const twilio = async (path: string, params: Record<string, string>, sign: string | null = twilioSignature(TOKEN, PUBLIC + path, params)) => {
    const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
    if (sign !== null) headers["x-twilio-signature"] = sign;
    const r = await fetch(base + path, { method: "POST", headers, body: new URLSearchParams(params) });
    return { status: r.status, text: await r.text() };
  };
  return { db, base, sent, twilio, close: () => (stop(), server.close()) };
}

const CALL = { CallSid: "CA11111111111111111111111111111111", AccountSid: ENV.TWILIO_ACCOUNT_SID, Direction: "outbound-api", To: ALLOWED, From: "+15550001111" };
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]*)<\/Say>/g)].map((m) => m[1]);
const gathers = (xml: string) => /<Gather input="speech" language="te-IN" speechTimeout="auto" action="https:\/\/tunnel\.example\.test\/phone\/turn" method="POST" actionOnEmptyResult="true">/.test(xml);
const hangsUp = (xml: string) => xml.includes("<Hangup/>") && !xml.includes("<Gather");

/** One whole call: the replies, in order. */
async function talk(s: Awaited<ReturnType<typeof serve>>, answers: string[], call = CALL) {
  const out = [(await s.twilio("/phone/voice", call)).text];
  for (const a of answers) out.push((await s.twilio("/phone/turn", { ...call, SpeechResult: a })).text);
  return out;
}

const POND2 = ["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది.", "అవును", "రెండు రోజుల నుంచి", "నిన్న 24 కేజీలు వేశాను", "అవును", "లేదు", "ఆక్సిజన్ 2.8", "mg per litre", "అవును", "లేదు"];

const phoneRows = (db: Db, sql: string) => Number((db.prepare(sql.replace("$V", "?")).get(PHONE_VISITOR) as { n: number }).n);

test("settings: all five or none; a number is compared without spaces or dashes", () => {
  assert.equal(phoneConfigFrom({}), null);
  for (const k of Object.keys(ENV)) assert.equal(phoneConfigFrom({ ...ENV, [k]: " " }), null, `${k} missing`);
  assert.equal(phoneConfigFrom({ ...ENV, PHONE_PUBLIC_URL: "tunnel.example.test" }), null, "the public URL must be http(s)");
  const c = phoneConfigFrom(ENV)!;
  assert.equal(c.publicUrl, PUBLIC, "no trailing slash");
  assert.equal(c.allowedTo, ALLOWED);
  assert.equal(phoneNumber("+91 (98765) 43-210"), ALLOWED);
});

test("without the settings every /phone route is 503 and the rest of the app is as before", async () => {
  const s = await serve({});
  try {
    assert.equal((await fetch(s.base + "/phone/call", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 503);
    assert.equal((await s.twilio("/phone/voice", CALL)).status, 503);
    assert.equal((await s.twilio("/phone/turn", { ...CALL, SpeechResult: "అవును" })).status, 503);
    assert.equal((await fetch(s.base + "/phone/summary")).status, 503);
    assert.equal((await fetch(s.base + "/health")).status, 200);
    const config = (await (await vfetch(s.base + "/api/config")).json()) as AppConfig;
    assert.equal(config.phoneLine, false, "the Call my phone button stays hidden");
    assert.equal((await vfetch(s.base + "/api/ponds")).status, 200);
    assert.equal(s.sent.length, 0);
  } finally {
    s.close();
  }
});

test("signature: Twilio's algorithm; a missing, wrong or other-URL signature is refused with 403", async () => {
  const p = { b: "2", a: "1", CallSid: "CA1" };
  // sorted by name (case-sensitive), name and value appended, HMAC-SHA1 with the auth token, base64
  const { createHmac } = await import("node:crypto");
  assert.equal(twilioSignature("k", "https://x.test/p?q=1", p), createHmac("sha1", "k").update("https://x.test/p?q=1CallSidCA1a1b2").digest("base64"));
  assert.ok(validSignature("k", "https://x.test/p", p, twilioSignature("k", "https://x.test/p", { ...p })));
  assert.ok(!validSignature("k", "https://x.test/p", { ...p, a: "9" }, twilioSignature("k", "https://x.test/p", p)), "a changed parameter");
  assert.ok(!validSignature("k", "https://x.test/p", p, undefined));

  const s = await serve();
  try {
    assert.equal((await s.twilio("/phone/voice", CALL, null)).status, 403, "no signature");
    assert.equal((await s.twilio("/phone/voice", CALL, "bm90IGEgc2lnbmF0dXJl")).status, 403, "a wrong signature");
    assert.equal((await s.twilio("/phone/voice", CALL, twilioSignature("another-token", PUBLIC + "/phone/voice", CALL))).status, 403, "signed with another token");
    assert.equal((await s.twilio("/phone/voice", CALL, twilioSignature(TOKEN, PUBLIC + "/phone/turn", CALL))).status, 403, "signed for another URL");
    assert.equal((await s.twilio("/phone/turn", { ...CALL, SpeechResult: "అవును" }, twilioSignature(TOKEN, PUBLIC + "/phone/turn", CALL))).status, 403, "the speech was changed");
    assert.equal((await s.twilio("/phone/voice", CALL)).status, 200);
  } finally {
    s.close();
  }
});

test("/phone/call: only the allowed number, through Twilio's REST API, at most one a minute; the token never comes back", async (t) => {
  const logs: string[] = [];
  t.mock.method(console, "log", (...a: unknown[]) => void logs.push(a.join(" ")));
  const s = await serve();
  try {
    const post = (body: unknown) => fetch(s.base + "/phone/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ to: "+911234567890" })).status, 403, "another number is refused");
    assert.equal(s.sent.length, 0, "and Twilio is never asked");
    const r = await post({});
    assert.equal(r.status, 201);
    const text = await r.text();
    assert.deepEqual(JSON.parse(text), { ok: true, sid: "CAfake", status: "queued" });
    assert.ok(!text.includes(TOKEN));
    assert.equal(s.sent.length, 1);
    const { url, init } = s.sent[0];
    assert.equal(url, `https://api.twilio.com/2010-04-01/Accounts/${ENV.TWILIO_ACCOUNT_SID}/Calls.json`);
    assert.equal(init.method, "POST");
    const h = init.headers as Record<string, string>;
    assert.equal(h.authorization, "Basic " + Buffer.from(`${ENV.TWILIO_ACCOUNT_SID}:${TOKEN}`).toString("base64"));
    const form = new URLSearchParams(String(init.body));
    assert.equal(form.get("To"), ALLOWED);
    assert.equal(form.get("From"), ENV.TWILIO_FROM_NUMBER);
    assert.equal(form.get("Url"), PUBLIC + "/phone/voice");
    assert.equal(form.get("Method"), "POST");
    assert.deepEqual(logs, [`[phone] starting a call: To=${ALLOWED} From=${ENV.TWILIO_FROM_NUMBER} Url=${PUBLIC}/phone/voice`]);
    assert.equal((await post({ to: ALLOWED })).status, 429, "a second call within a minute");
    assert.equal(s.sent.length, 1);
    assert.equal(((await (await vfetch(s.base + "/api/config")).json()) as AppConfig).phoneLine, true);
  } finally {
    s.close();
  }
});

test("/phone/call refused by Twilio: its code and message in the log and the reply; what we sent is logged; never the SID or token", async (t) => {
  const logs: string[] = [];
  t.mock.method(console, "log", (...a: unknown[]) => void logs.push(a.join(" ")));
  t.mock.method(console, "error", (...a: unknown[]) => void logs.push(a.join(" ")));
  // Twilio's error reply; its message may name the account, which is never passed on
  const refused = () =>
    new Response(JSON.stringify({
      code: 21219, status: 400, more_info: "https://www.twilio.com/docs/errors/21219",
      message: `The number ${ALLOWED} is unverified. Trial accounts may only make calls to verified numbers. Account ${ENV.TWILIO_ACCOUNT_SID}.`,
    }), { status: 400, headers: { "content-type": "application/json" } });
  const s = await serve(ENV, undefined, {}, refused);
  try {
    const r = await fetch(s.base + "/phone/call", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 502);
    const { error } = (await r.json()) as { error: string };
    // the line under the "Call my phone" button
    assert.equal(error, `Twilio refused the call (HTTP 400, code 21219: The number ${ALLOWED} is unverified. Trial accounts may only make calls to verified numbers. Account [account].)`);
    assert.ok(logs.includes(`[phone] starting a call: To=${ALLOWED} From=${ENV.TWILIO_FROM_NUMBER} Url=${PUBLIC}/phone/voice`), logs.join("\n"));
    assert.ok(logs.includes(`[phone] ${error}`));
    const all = logs.join("\n") + error;
    assert.ok(!all.includes(ENV.TWILIO_ACCOUNT_SID), "never the SID");
    assert.ok(!all.includes(TOKEN), "never the token");
    assert.doesNotMatch(all, /Basic |authorization|Calls\.json|Method=/i, "never the request itself");
  } finally {
    s.close();
  }
});

test("/phone/call refused with no JSON reply: the HTTP status alone", async (t) => {
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  const s = await serve(ENV, undefined, {}, () => new Response("<html>bad gateway</html>", { status: 503 }));
  try {
    const r = await fetch(s.base + "/phone/call", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 502);
    assert.equal(((await r.json()) as { error: string }).error, "Twilio refused the call (HTTP 503)");
  } finally {
    s.close();
  }
});

test("a whole call (keyword parser): Telugu greeting, every number read back, the urgent warning, saved only on a clear yes", async () => {
  const s = await serve();
  try {
    const out = await talk(s, POND2);
    assert.ok(out[0].includes(`<Say voice="${TELUGU_VOICE}" language="te-IN">`));
    assert.equal(said(out[0])[0], PHONE_TE.greeting);
    assert.ok(out.slice(0, -1).every(gathers), "every reply listens again");
    assert.ok(said(out[4]).some((l) => l.includes("ఇరవై నాలుగు కేజీలు")), "the feed is read back");
    assert.ok(said(out[8]).some((l) => l.includes("2.8 mg/L") && l.includes("సరేనా")), "the reading is read back and asked");
    const end = said(out[10]);
    assert.ok(end.some((l) => l.includes("హెచ్చరిక")), "the low-oxygen warning");
    assert.equal(phoneRows(s.db, "SELECT COUNT(*) AS n FROM readings WHERE visitor_id = $V AND value = 2.8"), 0, "nothing saved before the yes");
    const saved = (await s.twilio("/phone/turn", { ...CALL, SpeechResult: "అవును" })).text;
    assert.ok(hangsUp(saved), "the call ends");
    assert.equal(said(saved).at(-1), PHONE_TE.goodbye);
    assert.equal(phoneRows(s.db, "SELECT COUNT(*) AS n FROM readings WHERE visitor_id = $V AND value = 2.8"), 1, "saved after the clear yes");
    // the call's farm is the phone visitor's seeded demo farm, not any browser's
    assert.equal(phoneRows(s.db, "SELECT COUNT(*) AS n FROM ponds WHERE visitor_id = $V"), 2);
    const page = await (await fetch(s.base + "/phone/summary")).text();
    assert.match(page, /Pond 2 West/);
    assert.match(page, /Prawns off-feed/);
    assert.match(page, /Dissolved oxygen 2\.8 mg\/L/);
    assert.match(page, /URGENT: low oxygen/);
    assert.match(page, /Call back first/);
    assert.match(page, /<td>Saved<\/td>/);
    assert.doesNotMatch(page, /98765/, "no phone number on the page");
  } finally {
    s.close();
  }
});

test("a no to saving: nothing is saved, the page says so", async () => {
  const s = await serve();
  try {
    const out = await talk(s, [...POND2, "వద్దు"]);
    assert.ok(hangsUp(out.at(-1)!));
    assert.equal(phoneRows(s.db, "SELECT COUNT(*) AS n FROM readings WHERE visitor_id = $V AND value = 2.8"), 0);
    const page = await (await fetch(s.base + "/phone/summary")).text();
    assert.match(page, /<td>Not saved<\/td>/);
    assert.match(page, /Call back first/, "still urgent: the warning was said");
  } finally {
    s.close();
  }
});

test("nothing heard: asked once more, then goodbye and hang up", async () => {
  const s = await serve();
  try {
    await s.twilio("/phone/voice", CALL);
    const once = (await s.twilio("/phone/turn", { ...CALL })).text;
    assert.ok(gathers(once));
    assert.equal(said(once)[0], line(L.notHeard).te);
    const twice = (await s.twilio("/phone/turn", { ...CALL, SpeechResult: "" })).text;
    assert.ok(hangsUp(twice));
    assert.deepEqual(said(twice), [PHONE_TE.goodbye]);
    // anything after the end only says goodbye
    assert.ok(hangsUp((await s.twilio("/phone/turn", { ...CALL, SpeechResult: "అవును" })).text));
  } finally {
    s.close();
  }
});

test("no buttons on a call: the lines that mention them are said without that part", async () => {
  const s = await serve();
  try {
    const out = await talk(s, [...POND2.slice(0, 8), "హ", "హ", "హ"]);
    const all = out.flatMap(said).join(" ");
    assert.doesNotMatch(all, /బటన్/, "never 'tap a button'");
    assert.ok(all.includes("దయచేసి అవును లేదా కాదు అని స్పష్టంగా చెప్పండి."), "the yes-or-no request, without the button");
  } finally {
    s.close();
  }
});

test("a call from or to another number is not served", async () => {
  const s = await serve();
  try {
    const inbound = { ...CALL, Direction: "inbound", From: "+911112223334", To: ENV.TWILIO_FROM_NUMBER };
    const r = (await s.twilio("/phone/voice", inbound)).text;
    assert.ok(hangsUp(r));
    assert.deepEqual(said(r), [PHONE_TE.notAllowed]);
    // an inbound call from the allowed number is taken
    const ok = (await s.twilio("/phone/voice", { ...inbound, From: ALLOWED })).text;
    assert.ok(gathers(ok));
  } finally {
    s.close();
  }
});

// ---- brain v2 with a fake model ----

const TURN = {
  kind: "problem", pond: "pond-2", symptoms: ["off_feed"], sinceDays: null, feedKg: null, feedLeft: null, tested: null,
  readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see.",
};

function fakeModel(answer: unknown | Error) {
  const seen: BrainRequest[] = [];
  const client: BrainClient = {
    async complete(req) {
      seen.push(req);
      if (answer instanceof Error) throw answer;
      return JSON.stringify(answer);
    },
  };
  return { client, seen };
}

test("brain v2: the same turn call as the web (home mode, needs, history); its facts are checked by the engine", async () => {
  const m = fakeModel(TURN);
  const s = await serve(ENV, m.client);
  try {
    const turns = () => m.seen.filter((r) => r.system.includes("pond-diary app"));
    const out = await talk(s, ["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"]);
    assert.equal(turns().length, 1, "one turn call for the answer");
    assert.match(turns()[0].user, /రెండో చెరువులో రొయ్యలు మేత తినడం లేదు/);
    assert.ok(said(out[1]).includes(TURN.linkTe), "the AI's linking sentence, then code's own question");
    assert.ok(gathers(out[1]));
    // "stop" is decided by code, as on the web: the model is not asked, nothing is saved, the call ends
    const asked = m.seen.length;
    const stop = (await s.twilio("/phone/turn", { ...CALL, SpeechResult: "ఆపు" })).text;
    assert.equal(m.seen.length, asked);
    assert.ok(said(stop).includes(line(L.cancelled).te));
    assert.ok(hangsUp(stop));
    assert.equal(phoneRows(s.db, "SELECT COUNT(*) AS n FROM concerns WHERE visitor_id = $V AND is_sample = 0"), 0);
  } finally {
    s.close();
  }
});

test("brain v2: a medicine request is refused by code and never sent to the model", async () => {
  const m = fakeModel(TURN);
  const s = await serve(ENV, m.client);
  try {
    const out = await talk(s, ["ఏ మందు వేయాలి?"]);
    assert.equal(m.seen.length, 0, "the model never hears it");
    assert.ok(said(out[1]).some((l) => l === line(L.medical).te), "the fixed refusal");
    assert.ok(gathers(out[1]), "and the call goes on");
  } finally {
    s.close();
  }
});

test("brain v2: a failing model falls back to the keyword parser; the call goes on", async () => {
  const m = fakeModel(new Error("down"));
  const s = await serve(ENV, m.client);
  try {
    const out = await talk(s, ["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"]);
    assert.ok(m.seen.length >= 1, "the model was tried");
    assert.ok(gathers(out[1]));
    assert.ok(!said(out[1]).includes(TURN.linkTe));
    assert.ok(said(out[1]).length > 0);
  } finally {
    s.close();
  }
});

test("keyword parser: a medicine request gets the same fixed refusal", async () => {
  const s = await serve();
  try {
    const out = await talk(s, ["ఏ మందు వేయాలి?"]);
    assert.ok(said(out[1]).some((l) => l === line(L.medical).te));
    assert.ok(gathers(out[1]));
  } finally {
    s.close();
  }
});

// ---- Twilio trial: signature skip, 5-second replies, 10 hops ----

test("PHONE_SKIP_SIGNATURE=1 skips the signature check; by default it is strict", async () => {
  assert.equal(phoneConfigFrom(ENV)!.skipSignature, false);
  assert.equal(phoneConfigFrom({ ...ENV, PHONE_SKIP_SIGNATURE: "0" })!.skipSignature, false);
  assert.equal(phoneConfigFrom({ ...ENV, PHONE_SKIP_SIGNATURE: "yes please" })!.skipSignature, false);
  assert.equal(phoneConfigFrom({ ...ENV, PHONE_SKIP_SIGNATURE: "1" })!.skipSignature, true);
  const s = await serve({ ...ENV, PHONE_SKIP_SIGNATURE: "1" });
  try {
    assert.equal((await s.twilio("/phone/voice", CALL, null)).status, 200, "no signature");
    assert.equal((await s.twilio("/phone/turn", { ...CALL, SpeechResult: "అవును" }, "bm90IGEgc2lnbmF0dXJl")).status, 200, "a wrong signature");
    // the one allowed number is still the only one served
    assert.deepEqual(said((await s.twilio("/phone/voice", { ...CALL, CallSid: "CA2", To: "+911112223334" }, null)).text), [PHONE_TE.notAllowed]);
  } finally {
    s.close();
  }
});

/** A model that answers the turn call after `turnMs` and the past-incident lookup after `recallMs`, unless aborted. */
function slowModel(turnMs: number, recallMs: number) {
  const seen: BrainRequest[] = [];
  const client: BrainClient = {
    complete(req) {
      seen.push(req);
      const turn = req.system.includes("pond-diary app");
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(JSON.stringify(turn ? TURN : { incidentId: null })), turn ? turnMs : recallMs);
        req.signal.addEventListener("abort", () => (clearTimeout(t), reject(new Error("aborted"))));
      });
    },
  };
  return { client, seen };
}

const timed = async <T>(fn: () => Promise<T>) => {
  const t0 = performance.now();
  const out = await fn();
  return { out, ms: performance.now() - t0 };
};

test("a slow model: the turn call is given 3.5 seconds, then the keyword parser answers, all in under 4.5 seconds", async () => {
  const m = slowModel(20_000, 20_000);
  const s = await serve(ENV, m.client);
  try {
    await s.twilio("/phone/voice", CALL);
    const { out, ms } = await timed(() => s.twilio("/phone/turn", { ...CALL, SpeechResult: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు" }));
    assert.equal(out.status, 200);
    assert.ok(ms >= 3_400 && ms < 4_500, `took ${Math.round(ms)} ms`);
    assert.ok(gathers(out.text));
    assert.ok(!said(out.text).includes(TURN.linkTe), "the parser's reply, not the model's");
    assert.ok(said(out.text).length > 0);
  } finally {
    s.close();
  }
});

test("a fast turn but a slow past-incident lookup: the lookup gets only what is left of the 4 seconds", async () => {
  const m = slowModel(5, 20_000);
  const s = await serve(ENV, m.client);
  try {
    await s.twilio("/phone/voice", CALL);
    const { out, ms } = await timed(() => s.twilio("/phone/turn", { ...CALL, SpeechResult: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు" }));
    assert.equal(m.seen.length, 2, "the turn call, then the lookup");
    assert.ok(ms < 4_500, `took ${Math.round(ms)} ms`);
    assert.ok(said(out.text).includes(TURN.linkTe), "the model's turn was used");
    assert.ok(gathers(out.text));
  } finally {
    s.close();
  }
});

test("hops: every reply is one TwiML document with at most one Gather and no Redirect", async () => {
  const s = await serve();
  try {
    const out = await talk(s, [...POND2, "అవును"]);
    for (const xml of out) {
      assert.ok((xml.match(/<Gather/g) ?? []).length <= 1, xml);
      assert.doesNotMatch(xml, /<Redirect|<Play|<Pause/);
    }
    assert.ok(out.slice(0, -1).every((x) => (x.match(/<Gather/g) ?? []).length === 1), "one Gather per reply while the call goes on");
    assert.ok(hangsUp(out.at(-1)!), "the last reply hangs up without a Gather");
  } finally {
    s.close();
  }
});
