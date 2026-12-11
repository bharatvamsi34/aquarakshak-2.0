// Fixes from the live next-day follow-up test on Android (29 Nov 2026): one test per finding.
// Findings 1, 2 and 3 run the real state machine against the real server; 5 checks the diary;
// 4 (device voice) is in web/src/speech/speaker.browser.test.ts.
import { vfetch } from "./test-visitor.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { AppConfig, Concern, DiaryItem, PondOverview } from "../../shared/types.ts";
import { start, step, type Ctx, type Reply } from "../../shared/engine/conversation.ts";
import { detectFeeding } from "../../shared/nlu/understand.ts";
import { glossFarmer } from "../../shared/nlu/gloss.ts";

let server: Server;
let base = "";
// a fixed real clock: 29 Nov 2026, 7:00 pm IST
const REAL_NOW = Date.parse("2026-11-29T13:30:00.000Z");

before(async () => {
  const { app } = createApp({ db: openDb(":memory:"), config: { ...loadConfig({}), webDist: "does-not-exist" }, realNow: () => REAL_NOW });
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const get = async <T>(path: string): Promise<T> => (await vfetch(base + path)).json() as Promise<T>;
const post = async <T>(path: string, body?: unknown): Promise<T> =>
  (await vfetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })).json() as Promise<T>;

/** The engine's context, built exactly as the web app builds it from /api/config and /api/ponds?asOf=demo-date. */
async function ctx(): Promise<Ctx> {
  const c = await get<AppConfig>("/api/config");
  return { ponds: await get<PondOverview[]>("/api/ponds?asOf=demo-date"), now: new Date(REAL_NOW + c.dayOffset * 86_400_000).toISOString(), today: c.today };
}
const heard = (text: string) => ({ type: "heard" as const, text });
const said = (r: Reply) => r.say.map((l) => `${l.te} | ${l.en}`).join("\n");

async function reportTodayAndAdvance(): Promise<Concern> {
  await post("/api/demo/reset");
  const c0 = await ctx();
  await post("/api/ponds/pond-2/sessions", {
    pondId: "pond-2", report: { text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] }, since: null, feed: null, tested: false,
    readings: [{ param: "do", value: 2.8, unit: "mg/L", takenAt: c0.now }],
  });
  await post("/api/demo/next-day");
  const [c] = (await get<Concern[]>("/api/followups")).filter((x) => x.pondId === "pond-2" && x.openedAt.startsWith("2026-11-29T13"));
  return c;
}

// ---- 1. natural answers to "are the prawns eating well now?" ----

test("'మేత బాగా తింటున్నాయి' and other natural answers are understood at the follow-up feeding question", async () => {
  const concern = await reportTodayAndAdvance();
  const c = await ctx();
  const first = start(c, { mode: "followup", concern });
  assert.equal(first.session.step, "fu_feeding");
  for (const [text, improved] of [
    ["మేత బాగా తింటున్నాయి", true],
    ["metha baaga tintunnayi", true],
    ["తింటున్నాయి", true],
    ["బాగుంది, మెరుగైంది", true],
    ["eating well", true],
    ["improved", true],
    ["ఇంకా తినడం లేదు", false],
    ["తినట్లేదు", false],
    ["తక్కువగా తింటున్నాయి", false],
    ["not eating", false],
    ["మెరుగుపడలేదు", false],
    ["అవును", true],
    ["లేదు", false],
  ] as const) {
    const r = step(first.session, heard(text), c);
    assert.equal(r.session.step, "fu_measured", text);
    assert.equal(r.session.feedingImproved, improved, text);
    assert.doesNotMatch(said(r), /అర్థం కాలేదు|వినబడలేదు/, text);
  }
  assert.equal(detectFeeding("రొయ్యలు బాగా తింటున్నాయండి"), "better");
  assert.match(glossFarmer("మేత బాగా తింటున్నాయి", c.ponds, "fu_feeding"), /eating well/);
  assert.equal(glossFarmer("బాగుంది", c.ponds), "not understood by the app", "only at the feeding question");
});

// ---- 2. heard but not understood: say so, with an example, at every step ----

test("heard but not understood says 'I didn't understand' with an example, never 'I couldn't hear', at every step", async () => {
  const c = await ctx();
  const NONSENSE = "బస్సు ఎప్పుడు వస్తుంది";
  // walk the emergency flow to each step that needs a specific answer
  let r = start(c);
  const atStep: Record<string, Reply> = {};
  atStep.report = r;
  r = step(r.session, heard("రొయ్యలు మేత తినడం లేదు"), c); // no pond named
  atStep.ask_pond = r;
  r = step(r.session, heard("రెండో చెరువు"), c);
  r = step(r.session, heard("రెండు రోజుల నుంచి"), c);
  r = step(r.session, heard("24 కేజీలు"), c);
  atStep.confirm_feed = r;
  r = step(r.session, heard("అవును"), c);
  atStep.ask_tested = r;
  r = step(r.session, heard("అవును"), c);
  atStep.ask_reading = r;
  r = step(r.session, heard("2.8"), c);
  atStep.ask_param = r;
  r = step(r.session, heard("ఆక్సిజన్"), c);
  atStep.ask_unit = r;
  r = step(r.session, heard("ppm"), c);
  atStep.confirm_reading = r;
  r = step(r.session, heard("అవును"), c);
  atStep.ask_more = r;
  r = step(r.session, heard("లేదు"), c);
  atStep.ask_save = r;
  const concern = (await get<Concern[]>("/api/followups"))[0];
  atStep.fu_feeding = start(c, { mode: "followup", concern });

  const EXAMPLE: Record<string, RegExp> = {
    report: /For example, say: 'Prawns in Pond 2 are off-feed/,
    ask_pond: /For example, say: 'Pond 2/,
    confirm_feed: /Say 'yes'/,
    ask_tested: /Say 'yes'/,
    ask_reading: /for example 'oxygen two point eight'/,
    ask_param: /Say 'oxygen' or 'pH'/,
    ask_unit: /Say 'mg per litre' or 'ppm'/,
    confirm_reading: /Say 'yes'/,
    ask_more: /Say 'yes'/,
    ask_save: /Say 'yes'/,
    fu_feeding: /'eating well'/,
  };
  for (const [stepName, at] of Object.entries(atStep)) {
    assert.equal(at.session.step, stepName);
    if (stepName === "report") continue; // any report is taken as the farmer's words
    const u = step(at.session, heard(NONSENSE), c);
    const text = said(u);
    assert.match(text, /I heard you, but I didn't understand/, stepName);
    assert.doesNotMatch(text, /couldn't hear/, stepName);
    assert.match(text, EXAMPLE[stepName], stepName);
    assert.equal(u.session.step, stepName, "asked again, nothing changed");
  }
  // real silence or noise still says "I couldn't hear"
  const silent = step(atStep.ask_save.session, { type: "nothing_heard" }, c);
  assert.match(said(silent), /couldn't hear/);
  assert.doesNotMatch(said(silent), /didn't understand/);
});

// ---- 3. after Simulate next day, the follow-up says "yesterday" ----

test("after Simulate next day the demo date moves on and the follow-up says 'yesterday', with the date", async () => {
  await post("/api/demo/reset");
  assert.equal((await get<AppConfig>("/api/config")).today, "2026-11-29");
  const concern = await reportTodayAndAdvance();
  const c = await ctx();
  assert.equal(c.today, "2026-11-30");
  assert.equal((await get<AppConfig>("/api/config")).dayOffset, 1);
  const intro = start(c, { mode: "followup", concern }).say[0];
  assert.match(intro.en, /yesterday \(29 Nov\) you reported/);
  assert.match(intro.te, /నిన్న/);
  assert.ok(intro.parts.some((p) => p.clip === "rel_yesterday"), "spoken as 'yesterday'");
  assert.doesNotMatch(intro.en, /today/);
});

// ---- 5. the diary shows the follow-up attached to the original concern, with both dates ----

test("the diary links the follow-up and its concern both ways, with both dates", async () => {
  const concern = await reportTodayAndAdvance();
  const c = await ctx();
  await post(`/api/concerns/${concern.id}/followups`, {
    pondId: "pond-2", concernId: concern.id, feedingImproved: true, readings: [{ param: "do", value: 5.1, unit: "mg/L", takenAt: c.now }],
  });
  const { items } = await get<{ items: DiaryItem[] }>("/api/ponds/pond-2/diary");
  const fu = items.find((i) => i.kind === "followup")!;
  const fd = fu.data as { concern: { id: number; openedAt: string; summaryEn: string } };
  assert.equal(fd.concern.id, concern.id);
  assert.equal(fd.concern.openedAt, concern.openedAt);
  assert.match(fd.concern.summaryEn, /off-feed/);
  assert.ok(fu.at.startsWith("2026-11-30"), "follow-up date");
  assert.ok(fd.concern.openedAt.startsWith("2026-11-29"), "concern date");
  const co = items.find((i) => i.kind === "concern" && (i.data as { id: number }).id === concern.id)!;
  const links = (co.data as { followups: Array<{ at: string; feedingImproved: boolean; closed: boolean }> }).followups;
  assert.equal(links.length, 1);
  assert.equal(links[0].at, fu.at);
  assert.equal(links[0].feedingImproved, true);
  assert.equal(links[0].closed, true);
  // a sample concern with no follow-up has none listed
  const other = items.find((i) => i.kind === "concern" && (i.data as { id: number }).id !== concern.id);
  if (other) assert.equal((other.data as { followups?: unknown[] }).followups, undefined);
});

// ---- improved, but no oxygen reading: the concern stays open until a confirmed reading of 4 or more ----

test("follow-up: improved with no oxygen reading is saved but keeps the concern open and under Needs attention the next day", async () => {
  const concern = await reportTodayAndAdvance();
  const c = await ctx();
  // the whole conversation: eating well, not measured, save
  let r = start(c, { mode: "followup", concern });
  for (const t of ["మేత బాగా తింటున్నాయి", "లేదు", "అవును"]) r = step(r.session, heard(t), c);
  assert.equal(r.effect?.type, "save_followup", said(r));
  const payload = r.effect?.type === "save_followup" ? r.effect.payload : null;
  assert.equal(payload?.feedingImproved, true);
  assert.deepEqual(payload?.readings, []);
  const saved = await post<{ id: number; closed: boolean }>(`/api/concerns/${concern.id}/followups`, payload);
  assert.equal(saved.closed, false, "not closed without an oxygen reading");
  const done = step(r.session, { type: "save_result", ok: true, id: saved.id }, c);
  assert.match(said(done), /Oxygen was not measured, so the concern stays open\. I will check again tomorrow\./);
  assert.doesNotMatch(said(done), /closed/);
  // saved in the diary as a follow-up that left the concern open
  const { items } = await get<{ items: DiaryItem[] }>("/api/ponds/pond-2/diary");
  assert.ok(items.some((i) => i.kind === "followup"), "the follow-up is saved");
  const co = items.find((i) => i.kind === "concern" && (i.data as { id: number }).id === concern.id)!;
  assert.equal((co.data as { followups: Array<{ closed: boolean }> }).followups[0].closed, false);
  // still under Needs attention today, so Home does not show "all clear", and again the next day
  assert.ok((await get<Concern[]>("/api/followups")).some((x) => x.id === concern.id && x.status === "open"));
  await post("/api/demo/next-day");
  assert.ok((await get<Concern[]>("/api/followups")).some((x) => x.id === concern.id), "asked again the next day");
});

test("follow-up: the concern closes only when feeding improved and a confirmed oxygen reading is 4 or more", async () => {
  const concern = await reportTodayAndAdvance();
  const c = await ctx();
  const send = (feedingImproved: boolean | null, readings: unknown[]) =>
    post<{ closed: boolean }>(`/api/concerns/${concern.id}/followups`, { pondId: "pond-2", concernId: concern.id, feedingImproved, readings });
  const doAt = (value: number) => [{ param: "do", value, unit: "mg/L", takenAt: c.now }];
  assert.equal((await send(true, [])).closed, false, "improved, no reading");
  assert.equal((await send(true, [{ param: "ph", value: 7.8, unit: "pH", takenAt: c.now }])).closed, false, "improved, pH only");
  assert.equal((await send(true, doAt(3.2))).closed, false, "improved, oxygen below 4");
  assert.equal((await send(false, doAt(5.2))).closed, false, "not improved, oxygen fine");
  assert.equal((await send(null, doAt(5.2))).closed, false, "feeding not known");
  assert.ok((await get<Concern[]>("/api/followups")).some((x) => x.id === concern.id), "still open after all of these");
  // improved + oxygen 4.0 confirmed: closed, and gone from Needs attention
  assert.equal((await send(true, doAt(4))).closed, true);
  assert.ok(!(await get<Concern[]>("/api/followups")).some((x) => x.id === concern.id));
});
