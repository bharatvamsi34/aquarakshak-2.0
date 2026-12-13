// Brain v2, the conversation engine: the checklist, the verdict, the read-backs, the daily entry, the open mic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { needsOf, start, step } from "./brainflow.ts";
import type { Ctx, Input, Reply, Session } from "./conversation.ts";
import type { Turn } from "../brain/turn.ts";
import type { AskRecord, Incident } from "../brain/memory.ts";
import type { PondOverview } from "../types.ts";

const NOW = "2026-12-11T09:00:00.000Z"; // 14:30 in India
const TODAY = "2026-12-11";

const pond = (n: number, side: string, sideTe: string, over: Partial<PondOverview> = {}): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-12-10T00:30:00.000Z", param: "do", value: 5.1, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-12-10", qtyKg: 24, isSample: true },
  lastConcern: null, openConcerns: 0, ...over,
});
const ctxOf = (over: Partial<Ctx> = {}, p2: Partial<PondOverview> = {}): Ctx => ({
  ponds: [pond(1, "East", "తూర్పు"), pond(2, "West", "పడమర", p2)], now: NOW, today: TODAY, brain: false, ...over,
});
const ctx = ctxOf();

const T = (over: Partial<Turn> = {}, records: AskRecord[] = []) => ({
  turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over },
  records,
});
const heard = (text: string, turn?: ReturnType<typeof T>): Input => ({ type: "heard", text, ...(turn ? { turn } : {}) });
const tap = (value: string): Input => ({ type: "tap", value });

function run(first: Reply, inputs: Input[], c: Ctx = ctx): Reply[] {
  const out = [first];
  let s: Session = first.session;
  for (const i of inputs) {
    const r = step(s, i, c);
    out.push(r);
    s = r.session;
  }
  return out;
}
const te = (r: Reply) => r.say.map((l) => l.te).join(" ");
const en = (r: Reply) => r.say.map((l) => l.en).join(" ");
const all = (rs: Reply[]) => rs.map((r) => `${te(r)} ${en(r)}`).join("\n");
const last = (rs: Reply[]) => rs[rs.length - 1];

test("urgent: the pond from the farmer's words is not confirmed; the reading is read back in mg/L; a weak yes never confirms; the warning comes first, then straight to 'shall I save?'", () => {
  const words = "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8";
  const rs = run(start(ctx, { mode: "emergency" }), [
    heard(words, T({ kind: "problem", pond: "pond-2", symptoms: ["mortality"], readings: [{ param: "do", value: 2.8, unit: null, time: null, yesterday: false }], linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see." })),
    heard("హా"),
    heard("అవును"),
  ]);
  assert.equal(rs[1].session.step, "confirm_reading", "no 'is it this pond?': the words named it");
  assert.match(te(rs[1]), /^అయ్యో, అర్థమైంది\. /, "the linking sentence first");
  assert.match(en(rs[1]), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now\. Correct\?/);
  assert.doesNotMatch(all(rs), /ppm/, "never asks mg/L or ppm");
  assert.equal(rs[2].session.step, "confirm_reading");
  assert.match(en(rs[2]), /say 'yes'/i, "a weak yes asks for a clear yes");
  assert.equal(rs[2].session.readings.length, 0);
  const u = rs[3];
  assert.equal(u.session.step, "ask_save");
  assert.equal(u.say[0].id, "do_low", "the urgent warning before anything else, and no linking sentence before it");
  assert.match(en(u), /Check right now that the aerators/);
  assert.equal(u.session.v2?.verdict, "urgent");
  assert.doesNotMatch(en(u), /Since when|feed/i, "no remaining questions after an urgent warning");
  const saved = run(u, [heard("హా")]);
  assert.equal(last(saved).session.step, "ask_save", "'హా' is a weak yes: nothing saved");
  const s2 = run(u, [heard("అవును")]);
  const eff = last(s2).effect;
  assert.equal(eff?.type, "save_session");
  if (eff?.type === "save_session") {
    assert.deepEqual(eff.payload.readings, [{ param: "do", value: 2.8, unit: "mg/L", takenAt: NOW }]);
    assert.equal(eff.payload.report?.text, words, "the farmer's words exactly as said");
  }
});

test("watch, no reading: each missing fact is asked once, in order; a feed amount is read back; the verdict never says healthy", () => {
  const rs = run(start(ctx, { mode: "emergency" }), [
    heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })),
    heard("నిన్నటి నుంచి", T({ sinceDays: 1 })),
    heard("ఇరవై కేజీలు వేశాను", T({ feedKg: 20 })),
    heard("అవును"),
    heard("అవును, మిగిలింది", T({ feedLeft: true, yesNo: "yes" })),
    heard("లేదు"),
    heard("తర్వాత"),
  ]);
  const steps = rs.map((r) => r.session.step);
  assert.deepEqual(steps, ["report", "ask_since", "ask_feed", "confirm_feed", "ask_feed_left", "ask_tested", "ask_reading", "ask_save"]);
  assert.match(en(rs[3]), /20/);
  assert.equal(rs[4].session.feed?.kg, 20);
  assert.equal(rs[2].session.since?.days, 1);
  const end = last(rs);
  assert.match(en(end), /There is no oxygen reading, so I cannot say whether it is urgent/);
  assert.doesNotMatch(all(rs), /healthy|ఆరోగ్య/i);
  assert.equal(end.session.v2?.verdict, "watch");
  const saved = step(end.session, heard("అవును"), ctx);
  assert.equal(saved.effect?.type, "save_session");
  if (saved.effect?.type === "save_session") {
    assert.deepEqual(saved.effect.payload.report?.symptoms, ["off_feed", "leftover_feed"]);
    assert.equal(saved.effect.payload.feedLeft, true);
  }
});

test("everything in one answer: nothing already said is asked again; oxygen 4 or more gives the watch verdict at once", () => {
  const words = "రెండో చెరువులో నిన్నటి నుంచి మేత తినడం లేదు, ఇరవై కేజీలు వేశాను, ఉదయం ఆక్సిజన్ 4.6";
  const rs = run(start(ctx, { mode: "emergency" }), [
    heard(words, T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"], sinceDays: 1, feedKg: 20, feedLeft: false, readings: [{ param: "do", value: 4.6, unit: null, time: "morning", yesterday: false }] })),
    heard("అవును"),
    heard("అవును"),
    heard("తర్వాత"), // pH: later
  ]);
  assert.deepEqual(rs.map((r) => r.session.step), ["report", "confirm_feed", "confirm_reading", "ask_reading", "ask_save"]);
  assert.match(en(rs[2]), /Oxygen \(DO\) 4\.6 mg\/L, this morning\. Correct\?/);
  assert.match(te(rs[2]), /ఈ రోజు ఉదయం/);
  assert.match(en(rs[3]), /Not urgent by the oxygen rule\. But you reported a problem, so keep a close watch\./);
  assert.match(en(rs[3]), /Did you test pH too\?/, "oxygen in and not low: pH is asked once");
  assert.match(en(rs[4]), /Oxygen is not low\. There is no pH reading: measure pH too and tell me the value\./);
  assert.equal(rs[4].session.readings[0].takenAt, "2026-12-11T01:30:00.000Z", "the time of day the farmer gave, not 'now'");
  assert.equal(needsOf(rs[4].session).length, 1, "only the yes/no to saving is left");
});

test("the pond from the AI alone, or from the screen, is confirmed; the pond named by the farmer is not", () => {
  const a = step(start(ctx, { mode: "emergency" }).session, heard("పడమర వైపు మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), ctx);
  // the parser reads the side word too: sure
  assert.notEqual(a.session.step, "confirm_pond");
  const b = step(start(ctx, { mode: "emergency" }).session, heard("మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), ctx);
  assert.equal(b.session.step, "confirm_pond", "the AI's pond, not in the words: asked");
  const c = step(start(ctx, { mode: "emergency", pondId: "pond-1" }).session, heard("మేత తినడం లేదు"), ctx);
  assert.equal(c.session.step, "confirm_pond");
  assert.match(en(c), /Pond 1/);
});

test("today's records: feed already logged today and a recent oxygen reading are said, not asked", () => {
  const c = ctxOf({}, {
    lastFeed: { id: 9, pondId: "pond-2", date: TODAY, qtyKg: 30, isSample: false },
    lastDo: { id: 9, pondId: "pond-2", takenAt: "2026-12-11T07:30:00.000Z", param: "do", value: 4.8, unit: "mg/L", source: "farmer", isSample: false },
  });
  const rs = run(start(c, { mode: "emergency" }), [heard("రెండో చెరువులో ఈ రోజు నుంచి రొయ్యలు గట్టు దగ్గర ఉన్నాయి", T({ kind: "problem", pond: "pond-2", symptoms: ["at_edge"], sinceDays: 0 }))], c);
  const r = last(rs);
  assert.match(en(r), /Today's feed is already in the records: 30 kg/);
  assert.match(en(r), /Today's oxygen is already in the records: 4\.8 mg\/L/);
  assert.equal(r.session.step, "ask_reading", "since said, feed and oxygen in the records: only pH is left to ask");
  assert.match(en(r), /Did you test pH too\?/);
  const done = step(r.session, heard("తర్వాత"), c);
  assert.equal(done.session.step, "ask_save");
  assert.match(en(done), /Not urgent by the oxygen rule/);
  assert.match(en(done), /There is no pH reading/);
  // an older reading is not used: the farmer is asked
  const old = run(start(ctx, { mode: "emergency" }), [heard("రెండో చెరువులో ఈ రోజు నుంచి రొయ్యలు గట్టు దగ్గర ఉన్నాయి", T({ kind: "problem", pond: "pond-2", symptoms: ["at_edge"], sinceDays: 0 }))]);
  // prawns at the edge and no oxygen today: the oxygen reading is asked first (round 4, item 2)
  assert.equal(last(old).session.step, "ask_reading", "yesterday's oxygen is not today's: asked, first");
  assert.match(en(last(old)), /Please measure oxygen now/);
});

test("the short history: one line, then the full recall only on a clear yes", () => {
  const c = ctxOf({ brain: true });
  const inc: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "మేత తినడం లేదు", summaryEn: "Off-feed", helped: true, steps: [{ text: "రెండు రోజులు మేత సగం తగ్గించండి", kind: "action" }] };
  const r1 = step(start(c, { mode: "emergency" }).session, heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), c);
  assert.equal(r1.effect?.type, "find_incident");
  assert.equal(r1.session.step, "recalling");
  const r2 = step(r1.session, { type: "incident_result", incident: inc }, c);
  assert.equal(r2.session.step, "v2_history");
  assert.match(en(r2), /This also happened in this pond 42 days ago \(30 Oct\)\. Shall I read what the technician said then\?/);
  assert.doesNotMatch(te(r2), /సగం/, "not the technician's words yet");
  const weak = step(r2.session, heard("హా"), c);
  assert.equal(weak.session.step, "v2_history", "a weak yes does not read the recall");
  const yes = step(r2.session, heard("అవును"), c);
  assert.match(te(yes), /రెండు రోజులు మేత సగం తగ్గించండి/);
  assert.equal(yes.session.step, "ask_since");
  const no = step(r2.session, heard("వద్దు"), c);
  assert.doesNotMatch(te(no), /సగం/);
  assert.equal(no.session.step, "ask_since");
  // nothing similar: straight on, no history line
  const none = step(r1.session, { type: "incident_result", incident: null }, c);
  assert.equal(none.session.step, "ask_since");
});

test("daily entry: read back once with every number and the time of day; a clear yes saves; oxygen fine is 'nothing urgent by the oxygen rule'", () => {
  const words = "రెండో చెరువులో ముప్పై కేజీల మేత వేశాను, ఉదయం ఆక్సిజన్ 5.2";
  const rs = run(start(ctx, { mode: "daily" }), [
    heard(words, T({ kind: "daily", pond: "pond-2", feedKg: 30, readings: [{ param: "do", value: 5.2, unit: null, time: "morning", yesterday: false }] })),
    heard("హా"),
    heard("అవును"),
  ]);
  assert.equal(rs[1].session.step, "daily_confirm");
  assert.match(en(rs[1]), /Pond 2 West: feed 30 kg; Oxygen \(DO\) 5\.2 mg\/L, this morning\. Shall I save this\?/);
  assert.equal(rs[2].session.step, "daily_confirm", "a weak yes never saves");
  const r = rs[3];
  assert.equal(r.effect?.type, "save_daily");
  assert.match(en(r), /^Oxygen is fine, nothing urgent by the oxygen rule\./);
  if (r.effect?.type === "save_daily") {
    assert.deepEqual(r.effect.payload, { pondId: "pond-2", feed: { text: words, kg: 30 }, readings: [{ param: "do", value: 5.2, unit: "mg/L", takenAt: "2026-12-11T01:30:00.000Z" }] });
  }
  const done = step(r.session, { type: "save_result", ok: true, id: 1 }, ctx);
  assert.equal(done.session.step, "done");
  assert.doesNotMatch(all([...rs, done]), /healthy|ఆరోగ్య/i);
});

test("daily entry: what is missing is asked once; a correction is read back again; oxygen below 4 is urgent", () => {
  const rs = run(start(ctx, { mode: "daily" }), [
    heard("రెండో చెరువు", T({ kind: "daily", pond: "pond-2" })),
    heard("ముప్పై కేజీలు", T({ feedKg: 30 })),
    heard("ఆక్సిజన్ 3.5", T({ readings: [{ param: "do", value: 3.5, unit: null, time: null, yesterday: false }] })),
    heard("కాదు, 25 కేజీలు", T({ yesNo: "no", feedKg: 25 })),
    heard("అవును"),
  ]);
  assert.deepEqual(rs.map((r) => r.session.step), ["report", "ask_feed", "ask_reading", "daily_confirm", "daily_confirm", "saving"]);
  assert.match(en(rs[4]), /feed 25 kg/);
  assert.equal(last(rs).say[0].id, "do_low");
});

test("the Home mic takes anything: a question, a daily entry, a problem, the technician's words; with no AI answer it is a problem report", () => {
  const home = start(ctx, { mode: "home" });
  assert.equal(home.session.step, "home");
  assert.match(en(home), /a problem at a pond, today's entry, or any question/);
  const recs: AskRecord[] = [
    { id: "r:1", pondId: "pond-2", at: "2026-12-09T01:00:00.000Z", kind: "reading", param: "do", value: 5.4, unit: "mg/L" },
    { id: "r:2", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "reading", param: "do", value: 4.9, unit: "mg/L" },
    { id: "r:3", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 4.2, unit: "mg/L" },
  ];
  const q = step(home.session, heard("రెండో చెరువులో ఆక్సిజన్ ఎలా ఉంది", T({ kind: "question", question: { kind: "trend", param: "do", ponds: ["pond-2"], recordIds: [] } }, recs)), ctx);
  assert.equal(q.session.mode, "ask");
  assert.match(en(q), /Pond 2 West, Oxygen \(DO\), last 3 readings: 5\.4 mg\/L 2 days ago, 4\.2 mg\/L today; it went down\./);
  assert.match(en(q), /The lowest was 4\.2 mg\/L, today/);
  const d = step(home.session, heard("రెండో చెరువులో ముప్పై కేజీల మేత వేశాను", T({ kind: "daily", pond: "pond-2", feedKg: 30 })), ctx);
  assert.equal(d.session.mode, "daily");
  const p = step(home.session, heard("రెండో చెరువులో మేత తినడం లేదు"), ctx);
  assert.equal(p.session.mode, "emergency", "no AI answer: a problem report, as before");
  const words = "రెండో చెరువులో రేపు ఉదయం నీళ్లు మార్చమన్నారు";
  const t = step(home.session, heard(words, T({ kind: "technician", pond: "pond-2" })), ctx);
  assert.equal(t.session.mode, "aftercall");
  assert.equal(t.session.step, "ac_confirm");
  assert.equal(t.session.tech?.text, words, "the technician's words exactly as said");
});

test("questions: latest and comparison computed by code; a pond that is not the farmer's is ignored", () => {
  const recs: AskRecord[] = [
    { id: "r:1", pondId: "pond-1", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 5.1, unit: "mg/L" },
    { id: "r:2", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "reading", param: "do", value: 4.9, unit: "mg/L" },
    { id: "r:3", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 4.2, unit: "mg/L" },
    { id: "r:9", pondId: "pond-9", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 1.1, unit: "mg/L" },
  ];
  const ask = start(ctx, { mode: "ask" });
  const latest = step(ask.session, heard("రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత", T({ kind: "question", question: { kind: "latest", param: "do", ponds: ["pond-2"], recordIds: [] } }, recs)), ctx);
  assert.match(en(latest), /Pond 2 West: the last Oxygen \(DO\) was 4\.2 mg\/L, today/);
  const cmp = step(ask.session, heard("రెండు చెరువుల్లో ఆక్సిజన్ పోల్చండి", T({ kind: "question", question: { kind: "compare", param: "do", ponds: ["pond-1", "pond-2", "pond-9"], recordIds: [] } }, recs)), ctx);
  assert.match(en(cmp), /Pond 1 East: the last Oxygen \(DO\) was 5\.1/);
  assert.match(en(cmp), /Pond 2 West: the last Oxygen \(DO\) was 4\.2/);
  assert.doesNotMatch(en(cmp), /1\.1/);
  const not = step(ask.session, heard("రేపు వర్షం పడుతుందా", T({ kind: "none" })), ctx);
  assert.match(en(not), /I can only help with prawn ponds for now/);
});

test("a failed AI answer: the keyword parser reads the words for the question asked; numbers it did not find are not taken", () => {
  const rs = run(start(ctx, { mode: "emergency" }), [heard("రెండో చెరువులో మేత తినడం లేదు"), heard("నిన్నటి నుంచి"), heard("ఇరవై కేజీలు")]);
  assert.deepEqual(rs.map((r) => r.session.step), ["report", "ask_since", "ask_feed", "confirm_feed"]);
  assert.equal(rs[1].turnTrace?.by, "parser");
  // a number the farmer did not say is dropped by code, with a note
  const r = step(rs[2].session, heard("కొంచెం వేశాను", T({ feedKg: 25 })), ctx);
  assert.equal(r.session.feed?.kg, null);
  assert.equal(r.session.feed?.text, "కొంచెం వేశాను");
  assert.deepEqual(r.turnTrace?.rules, ["number_not_said"]);
});

test("a linking sentence that fails a check is not spoken; the fixed question still is", () => {
  const r = step(start(ctx, { mode: "emergency" }).session, heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"], linkTe: "చెరువు ఆరోగ్యంగానే ఉంది.", linkEn: "The pond is healthy." })), ctx);
  assert.doesNotMatch(te(r), /ఆరోగ్య/);
  assert.match(en(r), /Since when\?/);
  assert.deepEqual(r.turnTrace?.rules, ["link_failed"]);
});

test("ambiguous numbers are never guessed, even when the AI gives one", () => {
  const r = step(start(ctx, { mode: "emergency" }).session, heard("రెండో చెరువులో ఆక్సిజన్ రెండు ఎనిమిది", T({ kind: "problem", pond: "pond-2", readings: [{ param: "do", value: 28, unit: null, time: null, yesterday: false }] })), ctx);
  assert.match(en(r), /The number was not clear/);
  assert.equal(r.session.v2?.confirms.length ?? 0, 0);
});

test("a medicine question is refused in a report and at the Home mic, unless it asks about the records or repeats the technician", () => {
  const r = step(start(ctx, { mode: "emergency" }).session, heard("ఏ మందు వేయాలి"), ctx);
  assert.equal(r.say[0].id, "medical_refusal");
  const h = step(start(ctx, { mode: "home" }).session, heard("ఏ మందు వేయాలి", T({ kind: "problem" })), ctx);
  assert.equal(h.say[0].id, "medical_refusal");
  assert.equal(h.session.step, "home");
});

test("without an AI answer, the new steps' sample responses are still understood (the parser's fallback)", async () => {
  const { DEMO_PHRASES } = await import("../../web/src/conversation/demoPhrases.ts");
  const c = ctxOf({ brain: true });
  const at = (texts: string[], mode: "emergency" | "daily" | "home", cx: Ctx = ctx) => {
    let s = start(cx, { mode }).session;
    for (const t of texts) s = step(s, heard(t), cx).session;
    return s;
  };
  const inc: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "x", summaryEn: "x", helped: null, steps: [{ text: "ఏరేటర్లు నడపండి", kind: "action" }] };
  const reached: Record<string, Session> = {
    home: start(c, { mode: "home" }).session,
    ask_feed_left: at(["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", "నిన్నటి నుంచి", "ఇరవై కేజీలు", "అవును"], "emergency"),
    v2_history: step(at(["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"], "emergency", c), { type: "incident_result", incident: inc }, c).session,
    daily_confirm: at(["రెండో చెరువు", "ముప్పై కేజీలు", "లేదు"], "daily"),
  };
  for (const [name, s] of Object.entries(reached)) {
    assert.equal(s.step, name, `reached ${name}`);
    for (const ph of DEMO_PHRASES[name as keyof typeof DEMO_PHRASES] ?? []) {
      const r = step(s, heard(ph.te), name === "v2_history" ? c : ctx);
      assert.ok(!r.say.some((l) => l.id === "not_heard" || l.id === "not_understood"), `“${ph.te}” not understood at ${name}`);
    }
  }
});

test("the linking sentence is not spoken before asking again, nor after a bare yes or no", () => {
  const r1 = step(start(ctx, { mode: "emergency" }).session, heard("రెండో చెరువులో ఆక్సిజన్ 2.8", T({ kind: "problem", pond: "pond-2", readings: [{ param: "do", value: 2.8, unit: null, time: null, yesterday: false }] })), ctx);
  assert.equal(r1.session.step, "confirm_reading");
  const weak = step(r1.session, heard("హా", T({ linkTe: "సరే, అర్థమైంది.", linkEn: "Okay, I understand." })), ctx);
  assert.equal(weak.say[0].id, "need_clear_yes", "no 'okay, I understand' before 'please say yes clearly'");
  const fed = run(start(ctx, { mode: "emergency" }), [heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), heard("నిన్నటి నుంచి", T({ sinceDays: 1 })), heard("ఇరవై కేజీలు", T({ feedKg: 20 }))]);
  const yes = step(last(fed).session, heard("అవును, సరిగ్గా", T({ yesNo: "yes", linkTe: "సరే.", linkEn: "Okay." })), ctx);
  assert.notEqual(yes.say[0].id, "v2_link");
});

test("live finding: an optional question answered with something else is taken in, never as a yes; tray words are not kept as the feed", () => {
  const c = ctxOf({ brain: true });
  const inc: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "x", summaryEn: "x", helped: null, steps: [{ text: "ఏరేటర్లు నడపండి", kind: "action" }] };
  const r1 = step(start(c, { mode: "emergency" }).session, heard("రెండో చెరువులో నిన్నటి నుంచి మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"], sinceDays: 1 })), c);
  const h = step(r1.session, { type: "incident_result", incident: inc }, c);
  assert.equal(h.session.step, "v2_history");
  const r2 = step(h.session, heard("నిన్న సాయంత్రం ఇరవై కేజీలు వేశాను", T({ feedKg: 20 })), c);
  assert.equal(r2.session.step, "confirm_feed", "the amount is read back, not 'not understood'");
  assert.doesNotMatch(te(r2), /ఏరేటర్లు/, "the recall was not read: that needs a clear yes");
  const atFeed = run(start(ctx, { mode: "emergency" }), [heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), heard("నిన్నటి నుంచి", T({ sinceDays: 1 }))]);
  assert.equal(last(atFeed).session.step, "ask_feed");
  const tray = step(last(atFeed).session, heard("ట్రేలో మేత మిగిలింది", T({ feedLeft: true })), ctx);
  assert.equal(tray.session.feed, null, "the tray words are not the feed amount");
  assert.equal(tray.session.v2?.feedLeft, true);
  assert.equal(tray.session.step, "ask_tested", "and the tray is not asked again");
});

// ---------- fixes from testing, group 1 ----------

const ITEM1 = "రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.";

test("item 1: two numbers for different facts are not 'unclear': what the AI found is used, then the pond is asked", () => {
  const r = step(start(ctx, { mode: "home" }).session, heard(ITEM1, T({ kind: "problem", symptoms: ["off_feed", "leftover_feed"], sinceDays: 2, feedKg: 25, feedLeft: true })), ctx);
  assert.notEqual(r.say[0].id, "ambiguous", "not 'the number was not clear'");
  assert.equal(r.session.step, "ask_pond", "then which pond");
  assert.equal(r.session.mode, "emergency");
  assert.equal(r.session.since?.days, 2);
  assert.equal(r.session.v2?.feedLeft, true);
  assert.deepEqual(r.session.v2?.confirms, [{ kind: "feed", kg: 25, text: ITEM1 }], "25 kg waits to be read back once the pond is known");
});

test("item 2: with no AI answer (a timeout), the same sentence is not 'unclear' either: the keyword reader starts the report", () => {
  const r = step(start(ctx, { mode: "home" }).session, heard(ITEM1), ctx);
  assert.notEqual(r.say[0].id, "ambiguous");
  assert.equal(r.session.mode, "emergency");
  assert.equal(r.session.step, "ask_pond");
});

test("item 1: a reading said as two bare digits is still unclear, with or without other numbers", () => {
  for (const words of ["ఆక్సిజన్ రెండు ఎనిమిది", "రెండో చెరువులో రెండు రోజుల నుంచి, ఆక్సిజన్ రెండు ఎనిమిది"]) {
    const r = step(start(ctx, { mode: "home" }).session, heard(words, T({ kind: "problem", pond: "pond-2" })), ctx);
    assert.equal(r.say[0].id, "ambiguous", words);
  }
});

function atHistory() {
  const c = ctxOf({ brain: true });
  const inc: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "x", summaryEn: "x", helped: null, steps: [{ text: "ఏరేటర్లు నడపండి", kind: "action" }] };
  const r1 = step(start(c, { mode: "emergency" }).session, heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), c);
  const h = step(r1.session, { type: "incident_result", incident: inc }, c);
  assert.equal(h.session.step, "v2_history");
  return { c, s: h.session };
}

test("item 3: facts given while answering another question are kept: 'no; like this since yesterday, oxygen not measured yet'", () => {
  const { c, s } = atHistory();
  const words = "వద్దు. నిన్నటి నుంచి ఇలా ఉంది, ఆక్సిజన్ ఇంకా కొలవలేదు";
  const rs = run({ session: s, say: [], buttons: [], listen: true, effect: null }, [heard(words, T({ sinceDays: 1, tested: false, yesNo: "no" })), heard("ఇరవై కేజీలు", T({ feedKg: 20 })), heard("అవును"), heard("లేదు")], c);
  assert.equal(rs[1].session.since?.days, 1);
  assert.equal(rs[1].session.tested, false);
  assert.equal(rs[1].session.recalled, null, "the recall is not read");
  assert.equal(rs[1].session.step, "ask_feed", "not 'since when'");
  const said = all(rs);
  assert.doesNotMatch(said, /Since when|Did you test/i, "neither question is asked again");
  assert.equal(last(rs).session.step, "ask_save");
  assert.match(said, /no oxygen reading, so I cannot say/);
});

test("item 3: the same with no AI answer: a plain no to the history question moves on", () => {
  const { c, s } = atHistory();
  const r = step(s, heard("వద్దు"), c);
  assert.equal(r.session.step, "ask_since");
});

test("item 4: 'the meter is broken, I cannot measure' skips the reading and goes to the no-reading verdict, never 'measure now'", () => {
  for (const turn of [T({ cannotMeasure: true, linkTe: "సరే, అర్థమైంది.", linkEn: "Okay." }), undefined]) {
    const rs = run(start(ctx, { mode: "emergency" }), [
      // a sign that does not ask for oxygen first (dying or at the edge does: round 4, item 2)
      heard("రెండో చెరువులో నీళ్ల రంగు మారింది", T({ kind: "problem", pond: "pond-2", symptoms: ["water_colour"] })),
      heard("ఈ రోజు నుంచి", T({ sinceDays: 0 })),
      heard("ఇరవై కేజీలు", T({ feedKg: 20 })),
      heard("అవును"),
    ], ctxOf({}, { lastDo: null }));
    assert.equal(last(rs).session.step, "ask_tested");
    const r = step(last(rs).session, heard("మీటర్ పాడైంది, కొలవలేను", turn), ctx);
    assert.doesNotMatch(en(r), /measure oxygen now|Please measure/i);
    assert.match(en(r), /no oxygen reading, so I cannot say/);
    assert.equal(r.session.step, "ask_save");
  }
});

// ---------- fixes from testing, group 2 ----------

test("item 5: a comparison concludes which pond is lower, and adds the low-oxygen warning when a value is below 4", () => {
  const recs = (v2: number): AskRecord[] => [
    { id: "r:1", pondId: "pond-1", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 5.1, unit: "mg/L" },
    { id: "r:3", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: v2, unit: "ppm" },
  ];
  const q = { kind: "compare" as const, param: "do" as const, ponds: ["pond-1", "pond-2"], recordIds: [] };
  const ask = start(ctx, { mode: "ask" });
  const ok = step(ask.session, heard("రెండు చెరువుల్లో ఆక్సిజన్ పోల్చండి", T({ kind: "question", question: q }, recs(4.2))), ctx);
  assert.match(en(ok), /Oxygen \(DO\) is lower in Pond 2 West\./);
  assert.doesNotMatch(en(ok), /Warning/);
  const low = step(ask.session, heard("రెండు చెరువుల్లో ఆక్సిజన్ పోల్చండి", T({ kind: "question", question: q }, recs(3.6))), ctx);
  assert.match(en(low), /lower in Pond 2 West\. Warning: oxygen is below 4 mg\/L/);
  const same = step(ask.session, heard("రెండు చెరువుల్లో ఆక్సిజన్ పోల్చండి", T({ kind: "question", question: q }, recs(5.1))), ctx);
  assert.match(en(same), /The value is the same in every pond\./);
});

test("item 6: a daily entry with no reading is just saved, with no 'I cannot say whether it is urgent'", () => {
  const rs = run(start(ctx, { mode: "home" }), [
    heard("రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను", T({ kind: "daily", pond: "pond-2", feedKg: 30 })),
    heard("లేదు"),
    heard("అవును"),
  ]);
  assert.equal(rs[2].session.step, "daily_confirm");
  const r = last(rs);
  assert.equal(r.effect?.type, "save_daily");
  assert.doesNotMatch(en(r), /cannot say|urgent|watch/i);
  assert.equal(r.session.v2?.verdict, null);
});

test("item 7: a linking sentence that names something the farmer did not say is dropped", () => {
  const rs = run(start(ctx, { mode: "emergency" }), [
    heard("రెండో చెరువులో రొయ్యలు నీరసంగా ఉన్నాయి", T({ kind: "problem", pond: "pond-2", symptoms: ["slow"] })),
  ]);
  const r = step(last(rs).session, heard("అంతా బాగానే ఉంది", T({ linkTe: "సరే, మేత మొత్తం తిన్నాయి.", linkEn: "Okay, they ate all the feed." })), ctx);
  assert.doesNotMatch(en(r), /ate all the feed/);
  assert.ok(r.turnTrace?.rules.includes("link_not_said"));
  const ok = step(last(rs).session, heard("నిన్నటి నుంచి", T({ sinceDays: 1, linkTe: "సరే, నిన్నటి నుంచి అన్నమాట.", linkEn: "Okay, since yesterday." })), ctx);
  assert.match(en(ok), /^Okay, since yesterday\./);
});

test("item 8: never two acknowledgements in a row", () => {
  const rs = run(start(ctx, { mode: "emergency" }), [
    heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })),
    heard("నిన్నటి నుంచి", T({ sinceDays: 1 })),
    heard("ఇరవై కేజీలు", T({ feedKg: 20 })),
    heard("అవును"),
  ]);
  assert.equal(last(rs).session.step, "ask_feed_left");
  const r = step(last(rs).session, heard("లేదు, ట్రే ఖాళీగా ఉంది", T({ feedLeft: false, yesNo: "no", linkTe: "సరే, ట్రే ఖాళీగా ఉంది.", linkEn: "Okay, the tray was empty." })), ctx);
  assert.equal(r.say[0].id, "v2_link");
  assert.notEqual(r.say[1]?.id, "ok", "no 'Okay.' right after the linking sentence");
  for (const x of [...rs, r]) for (let i = 1; i < x.say.length; i++) assert.ok(!(["v2_link", "ok", "noted"].includes(x.say[i].id) && ["v2_link", "ok", "noted"].includes(x.say[i - 1].id)), te(x));
});

test("item 11: a past incident in a different pond is 'your other pond', with its name", () => {
  const c = ctxOf({ brain: true });
  const inc: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "x", summaryEn: "x", helped: null, steps: [] };
  const r1 = step(start(c, { mode: "emergency" }).session, heard("ఒకటో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-1", symptoms: ["off_feed"] })), c);
  const h = step(r1.session, { type: "incident_result", incident: inc }, c);
  assert.match(en(h), /This also happened in your other pond, Pond 2 West, 42 days ago/);
  assert.match(te(h), /^మీ మరో చెరువు, రెండో చెరువు \(పడమర\)లో/);
});

// ---------- fixes from testing, group 3 ----------

const CONCERN = { id: 9, pondId: "pond-2", openedAt: "2026-12-10T05:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };

test("item 9: the follow-up takes a reading said with the feeding answer, and does not ask 'have you measured again?'", () => {
  const words = "ఇప్పుడు బాగానే తింటున్నాయి, ఉదయం ఆక్సిజన్ ఐదు పాయింట్ రెండు వచ్చింది";
  const first = start(ctx, { mode: "followup", concern: CONCERN });
  assert.equal(first.session.step, "fu_feeding");
  const rs = run(first, [heard(words, T({ readings: [{ param: "do", value: 5.2, unit: null, time: "morning", yesterday: false }], yesNo: "yes" })), heard("అవును"), heard("లేదు"), heard("అవును")]);
  assert.equal(rs[1].session.step, "confirm_reading");
  assert.doesNotMatch(all(rs), /Have you measured oxygen or pH again/);
  assert.match(en(rs[1]), /Pond 2 West: Oxygen \(DO\) 5\.2 mg\/L, this morning\. Correct\?/, "with the time of day the farmer gave");
  const eff = rs.map((r) => r.effect).find((e) => e?.type === "save_followup");
  assert.ok(eff && eff.type === "save_followup");
  assert.equal(eff.payload.feedingImproved, true);
  assert.equal(eff.payload.readings[0].value, 5.2);
  assert.equal(eff.payload.readings[0].takenAt, "2026-12-11T01:30:00.000Z", "the morning, as said");
});

test("item 9: 'not measured' or 'the meter is broken' said with the feeding answer skips the measuring question", () => {
  const first = start(ctx, { mode: "followup", concern: CONCERN });
  const r = step(first.session, heard("ఇంకా సరిగా తినడం లేదు, మీటర్ పాడైంది", T({ symptoms: ["off_feed"], cannotMeasure: true })), ctx);
  assert.doesNotMatch(en(r), /Have you measured/);
  assert.equal(r.session.feedingImproved, false);
  assert.equal(r.session.step, "ask_save");
  // with no AI answer the follow-up is the old one, unchanged
  const old = step(first.session, heard("బాగా తింటున్నాయి"), ctx);
  assert.equal(old.session.step, "fu_measured");
});

const ADVICE = "రాత్రంతా ఏరేటర్లు నడపండి, రెండు రోజులు మేత సగం తగ్గించండి, ఎకరానికి రెండు లీటర్ల మందు చల్లండి";

test("item 10: advice in several steps is saved step by step, each an exact piece of the farmer's words; only the medicine step is flagged", () => {
  const first = start(ctx, { mode: "aftercall", pondId: "pond-2" });
  assert.equal(first.session.step, "ac_step");
  const steps = ["రాత్రంతా ఏరేటర్లు నడపండి", "రెండు రోజులు మేత సగం తగ్గించండి", "ఎకరానికి రెండు లీటర్ల మందు చల్లండి"];
  const r1 = step(first.session, heard(ADVICE, T({ kind: "technician", steps })), ctx);
  assert.match(en(r1), /^I heard 3 steps\./);
  assert.equal(r1.session.tech?.text, steps[0]);
  assert.equal(r1.session.tech?.kind, "action", "the first step is not a medicine");
  assert.doesNotMatch(en(r1), /medicine, quantity or dose/);
  const saved: string[] = [];
  let r = r1;
  for (let i = 0; i < 3; i++) {
    assert.equal(r.session.step, "ac_confirm", `step ${i + 1}`);
    if (i === 2) assert.match(en(r), /medicine, quantity or dose/, "only the third is flagged");
    else assert.doesNotMatch(en(r), /medicine, quantity or dose/);
    r = step(r.session, heard("అవును"), ctx);
    assert.equal(r.effect?.type, "save_tech_step");
    if (r.effect?.type === "save_tech_step") saved.push(r.effect.payload.text);
    r = step(r.session, { type: "save_result", ok: true, id: i + 1 }, ctx);
  }
  assert.deepEqual(saved, steps, "each piece exactly as said");
  assert.equal(r.session.step, "ac_more", "then 'anything else?'");
});

test("item 10: pieces that are not exact words of the farmer are not used: the advice is one step, as before", () => {
  const first = start(ctx, { mode: "aftercall", pondId: "pond-2" });
  const r = step(first.session, heard(ADVICE, T({ kind: "technician", steps: ["రాత్రి మొత్తం ఏరేటర్లు నడపండి", "మేత తగ్గించండి"] })), ctx);
  assert.equal(r.session.tech?.text, ADVICE);
  assert.ok(r.turnTrace?.rules.includes("steps_not_exact"));
});

test("item 10: the technician's words at the Home mic are split the same way once the pond is known", () => {
  const steps = ["రాత్రంతా ఏరేటర్లు నడపండి", "రెండు రోజులు మేత సగం తగ్గించండి"];
  const words = "టెక్నీషియన్ చెప్పారు, రెండో చెరువులో రాత్రంతా ఏరేటర్లు నడపండి, రెండు రోజులు మేత సగం తగ్గించండి";
  const r = step(start(ctx, { mode: "home" }).session, heard(words, T({ kind: "technician", pond: "pond-2", steps })), ctx);
  assert.equal(r.session.mode, "aftercall");
  assert.equal(r.session.tech?.text, steps[0]);
  assert.deepEqual(r.session.v2?.techQueue, [steps[1]]);
});

// ---------- fixes from testing, group 4 ----------

test("item 13: old oxygen readings saved as ppm are said and shown as mg/L (the same number)", () => {
  const recs: AskRecord[] = [
    { id: "r:1", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "reading", param: "do", value: 4.9, unit: "ppm" },
    { id: "r:2", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 4.2, unit: "ppm" },
  ];
  const ask = start(ctx, { mode: "ask" });
  for (const kind of ["latest", "trend"] as const) {
    const r = step(ask.session, heard("రెండో చెరువులో ఆక్సిజన్", T({ kind: "question", question: { kind, param: "do", ponds: ["pond-2"], recordIds: [] } }, recs)), ctx);
    assert.doesNotMatch(`${te(r)} ${en(r)}`, /ppm/, kind);
    assert.match(en(r), /4\.2 mg\/L/, kind);
  }
});

// ---------- fixes from testing, third round ----------

const R1 = "ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, కొన్ని చనిపోయాయి. ఇప్పుడే ఆక్సిజన్ రెండు ఎనిమిది వచ్చింది";

test("round 3, item 1: an unclear reading in a longer sentence keeps the pond and the signs; only the reading is asked again, then read back", () => {
  const c = ctxOf({ brain: true });
  const rs = run(start(c, { mode: "home" }), [
    heard(R1, T({ kind: "problem", pond: "pond-1", symptoms: ["at_edge", "mortality"], tested: true, readings: [{ param: "do", value: 28, unit: null, time: null, yesterday: false }] })),
    heard("రెండు పాయింట్ ఎనిమిది", T({ readings: [{ param: null as never, value: 2.8, unit: null, time: null, yesterday: false }] })),
  ], c);
  const r = rs[1];
  assert.equal(r.say[0].id, "ambiguous", "the 'say it with point' line");
  assert.equal(r.say.length, 1, "only the reading is asked again");
  assert.equal(r.session.step, "ask_reading");
  assert.equal(r.session.mode, "emergency", "not reset to the opening question");
  assert.equal(r.session.pondId, "pond-1", "the pond is kept");
  for (const sign of ["at_edge", "mortality"]) assert.ok(r.session.report?.symptoms.includes(sign), `the sign ${sign} is kept`);
  assert.equal(r.session.report?.text, R1, "the farmer's words, exactly as said");
  assert.equal(r.effect, null, "the history line waits for the reading");
  const b = rs[2];
  assert.equal(b.session.step, "confirm_reading", "'two point eight' is that oxygen reading, read back");
  assert.match(en(b), /Pond 1 East: Oxygen \(DO\) 2\.8 mg\/L/);
  // confirmed below 4: the urgent warning
  const u = step(b.session, heard("అవును"), c);
  assert.equal(u.say[0].id, "do_low");
});

test("round 3, item 1: the same with no AI answer; a bare number then is the oxygen reading; still unclear asks once more", () => {
  const rs = run(start(ctx, { mode: "home" }), [heard(R1), heard("రెండు ఎనిమిది"), heard("రెండు పాయింట్ ఎనిమిది")]);
  assert.equal(rs[1].session.pondId, "pond-1");
  assert.ok(rs[1].session.report?.symptoms.includes("at_edge"));
  assert.equal(rs[1].session.step, "ask_reading");
  assert.equal(rs[2].session.step, "ask_reading", "still unclear: asked again");
  assert.equal(rs[2].say.filter((l) => l.id === "ambiguous").length, 1, "the line once, not twice");
  assert.equal(rs[3].session.step, "confirm_reading");
  assert.match(en(rs[3]), /Oxygen \(DO\) 2\.8 mg\/L/);
});

test("round 3, item 1: 'later' instead of the reading moves on; nothing is guessed", () => {
  const rs = run(start(ctx, { mode: "home" }), [heard(R1), tap("skip")]);
  assert.equal(rs[2].session.readings.length, 0);
  assert.notEqual(rs[2].session.step, "ask_reading");
});

const R2 = "రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.";

test("round 3, item 2: 'since when' comes from the since phrase: two days, not yesterday", async () => {
  const { detectSinceDays, detectSincePhrase } = await import("../nlu/understand.ts");
  assert.equal(detectSincePhrase(R2), 2);
  assert.equal(detectSinceDays(R2), 2);
  assert.equal(detectSinceDays("నిన్నటి నుంచి"), 1, "a since phrase with yesterday");
  assert.equal(detectSinceDays("మొన్న"), 2, "no since phrase: as before");
  // the AI said yesterday: the since phrase wins
  const r = step(start(ctx, { mode: "home" }).session, heard(R2, T({ kind: "problem", symptoms: ["off_feed", "leftover_feed"], sinceDays: 1, feedKg: 25, feedLeft: true })), ctx);
  assert.equal(r.session.since?.days, 2);
  assert.ok(r.turnTrace?.rules.includes("since_from_phrase"));
  // no AI answer: code reads the since phrase too
  const p = step(start(ctx, { mode: "home" }).session, heard(R2), ctx);
  assert.equal(p.session.since?.days, 2);
});

test("round 3, item 3: in the daily entry, 'oxygen not measured' said along the way is not asked again", () => {
  const words = "ఒకటో చెరువులో ఈ రోజు ముప్పై కేజీలు మేత వేశాను, ఆక్సిజన్ ఇంకా కొలవలేదు";
  const withAi = step(start(ctx, { mode: "home" }).session, heard(words, T({ kind: "daily", pond: "pond-1", feedKg: 30, tested: false })), ctx);
  assert.equal(withAi.session.mode, "daily");
  assert.equal(withAi.session.step, "daily_confirm", "straight to the read-back");
  assert.doesNotMatch(en(withAi), /measure|oxygen today/i);
  // no AI answer: the keyword reader asks the feed (as before), and then not the reading
  const rs = run(start(ctx, { mode: "daily" }), [heard(words), heard("ముప్పై కేజీలు")]);
  assert.equal(last(rs).session.step, "daily_confirm");
  assert.doesNotMatch(all(rs), /oxygen today/i);
});

test("round 3, item 6: latest and trend answers add the low-oxygen warning when the newest value is below 4", () => {
  const recs: AskRecord[] = [
    { id: "r:1", pondId: "pond-2", at: "2026-12-09T01:00:00.000Z", kind: "reading", param: "do", value: 3.2, unit: "mg/L" },
    { id: "r:2", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "reading", param: "do", value: 4.6, unit: "mg/L" },
    { id: "r:3", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 3.8, unit: "ppm" },
  ];
  const ask = start(ctx, { mode: "ask" }).session;
  const q = (kind: "latest" | "trend") => T({ kind: "question", question: { kind, param: "do", ponds: ["pond-2"], recordIds: [] } }, recs);
  for (const kind of ["latest", "trend"] as const) {
    const r = step(ask, heard("రెండో చెరువు ఆక్సిజన్ ఎంత?", q(kind)), ctx);
    assert.equal(r.say.filter((l) => l.id === "do_low").length, 1, kind);
  }
  // the newest is fine (an older value was low): no warning
  const fine = recs.slice(0, 2);
  for (const kind of ["latest", "trend"] as const) {
    const r = step(ask, heard("రెండో చెరువు ఆక్సిజన్ ఎంత?", T({ kind: "question", question: { kind, param: "do", ponds: ["pond-2"], recordIds: [] } }, fine)), ctx);
    assert.ok(!r.say.some((l) => l.id === "do_low"), kind);
  }
});

test("round 3, item 7: a question is answered directly, with no linking sentence (at the Home mic and in Ask)", () => {
  const recs: AskRecord[] = [{ id: "r:1", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 5.2, unit: "mg/L" }];
  const t = T({ kind: "question", question: { kind: "latest", param: "do", ponds: ["pond-2"], recordIds: [] }, linkTe: "ఆక్సిజన్ గురించి అడిగారు.", linkEn: "You asked about oxygen." }, recs);
  for (const mode of ["home", "ask"] as const) {
    const r = step(start(ctx, { mode }).session, heard("రెండో చెరువు ఆక్సిజన్ ఎంత?", t), ctx);
    assert.equal(r.say[0].id, "v2_ans_latest", mode);
    assert.ok(!r.say.some((l) => l.id === "v2_link"), mode);
  }
});

test("round 3, item 8: in the follow-up, the linking sentence and a fixed acknowledgement are never spoken together", () => {
  const first = start(ctx, { mode: "followup", concern: CONCERN });
  const r = step(first.session, heard("ఇప్పుడు బాగానే తింటున్నాయి", T({ yesNo: "yes", linkTe: "సరే, బాగానే తింటున్నాయి.", linkEn: "Okay, they are eating well." })), ctx);
  assert.ok(r.say.some((l) => l.id === "fu_improved"), "code's own acknowledgement");
  assert.ok(!r.say.some((l) => l.id === "v2_link"), "not the linking sentence too");
});

test("round 3, item 9: the Judge tag of 'ఆపు' is 'stop', and of the other steering words their meaning", async () => {
  const { glossFarmer } = await import("../nlu/gloss.ts");
  const ponds = ctx.ponds;
  assert.equal(glossFarmer("ఆపు", ponds), "stop");
  assert.equal(glossFarmer("ఆపండి", ponds), "stop");
  assert.equal(glossFarmer("తర్వాత", ponds), "later / skip");
  assert.equal(glossFarmer("అంతే", ponds), "that's all");
  assert.equal(glossFarmer("మళ్ళీ చెప్పండి", ponds).includes("not understood"), false);
});

test("round 3, item 5: 'ఆపు' while the app looks up a past incident stops the conversation; nothing is saved", () => {
  const c = ctxOf({ brain: true });
  const r1 = step(start(c, { mode: "emergency" }).session, heard("రెండో చెరువులో మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), c);
  assert.equal(r1.session.step, "recalling");
  const r2 = step(r1.session, heard("ఆపు"), c);
  assert.equal(r2.session.step, "done");
  assert.equal(r2.session.outcome, "cancelled");
  assert.equal(r2.effect, null);
  // the lookup's answer arriving later changes nothing
  const r3 = step(r2.session, { type: "incident_result", incident: null }, c);
  assert.equal(r3.session.step, "done");
  assert.equal(r3.say.length, 0);
});

// ---------- fixes from testing, round 4 ----------

test("round 4, item 1: the Judge sample 'prawns dying, oxygen 2.8' gives the urgent path even when the AI leaves the reading out", () => {
  const words = "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8";
  // what the live model returned: the kind, the pond and the sign, and no reading
  const missed = T({ kind: "problem", pond: "pond-2", symptoms: ["mortality"], linkTe: "అయ్యో, రొయ్యలు చనిపోతున్నాయని చెప్పారు.", linkEn: "I'm sorry to hear the prawns are dying." });
  const rs = run(start(ctxOf({ brain: true }), { mode: "home" }), [heard(words, missed), heard("అవును")], ctxOf({ brain: true }));
  assert.equal(rs[1].session.step, "confirm_reading", "the reading is read back, never 'since when?'");
  assert.match(en(rs[1]), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now\. Correct\?/);
  assert.ok(rs[1].turnTrace?.rules.includes("reading_from_words"), "the Judge trace says code took the reading");
  assert.doesNotMatch(all(rs), /Since when/);
  assert.equal(rs[2].say[0].id, "do_low", "the urgent warning first");
  assert.equal(rs[2].session.step, "ask_save");
  assert.equal(rs[2].session.v2?.verdict, "urgent");
  // the AI's own reading is kept as it was (no second copy); a reading said as two bare digits is still never taken
  const both = step(start(ctx, { mode: "home" }).session, heard(words, T({ kind: "problem", pond: "pond-2", symptoms: ["mortality"], readings: [{ param: "do", value: 2.8, unit: null, time: null, yesterday: false }] })), ctx);
  assert.equal(both.session.v2?.confirms.length, 1);
  assert.ok(!both.turnTrace?.rules.includes("reading_from_words"));
  const unclear = step(start(ctx, { mode: "home" }).session, heard("రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ రెండు ఎనిమిది", missed), ctx);
  assert.equal(unclear.say[0].id, "ambiguous");
  // a number with no reading word next to it is not made a reading
  const kg = step(start(ctx, { mode: "home" }).session, heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నిన్న 25 కేజీలు వేశాను", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), ctx);
  assert.equal(kg.session.v2?.confirms.filter((c) => c.kind === "reading").length, 0);
});

test("round 4, item 2: prawns dying or at the edge with no oxygen reading: oxygen is asked first, before the history line, since when and feed", () => {
  const c = ctxOf({ brain: true }, { lastDo: null });
  for (const [words, sign] of [["రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి", "mortality"], ["రెండో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి", "at_edge"]] as const) {
    const r1 = step(start(c, { mode: "home" }).session, heard(words, T({ kind: "problem", pond: "pond-2", symptoms: [sign] })), c);
    assert.equal(r1.session.step, "ask_reading", sign);
    assert.equal(r1.effect, null, "the history lookup waits");
    assert.match(en(r1), /Please measure oxygen now and tell me the value, or say 'later'/);
    assert.doesNotMatch(en(r1), /Since when|feed/i);
    // the reading: read back, then urgent
    const r2 = step(r1.session, heard("ఆక్సిజన్ 3.1", T({ readings: [{ param: "do", value: 3.1, unit: null, time: null, yesterday: false }] })), c);
    assert.equal(r2.session.step, "confirm_reading");
    const r3 = step(r2.session, heard("అవును"), c);
    assert.equal(r3.say[0].id, "do_low");
    assert.equal(r3.session.step, "ask_save");
    // "not measured" or "later": the rest is asked as before, and the oxygen question is never asked again
    for (const a of ["కొలవలేదు", "తర్వాత"]) {
      const r = step(r1.session, heard(a), c);
      assert.equal(r.effect?.type, "find_incident", `${a}: the history line comes next`);
      const after = step(r.session, { type: "incident_result", incident: null }, c);
      assert.equal(after.session.step, "ask_since", a);
      const rest = run(after, [heard("ఈ రోజు నుంచి"), heard("తెలియదు")], c);
      assert.doesNotMatch(all(rest.slice(1)), /Did you test|measure oxygen/i, `${a}: not asked again`);
    }
  }
  // other signs keep the old order
  const off = step(start(ctxOf({}, { lastDo: null }), { mode: "home" }).session, heard("రెండో చెరువులో నీళ్ల రంగు మారింది", T({ kind: "problem", pond: "pond-2", symptoms: ["water_colour"] })), ctxOf({}, { lastDo: null }));
  assert.equal(off.session.step, "ask_since");
  // the farmer already said it was not measured: not asked
  const said = step(start(ctxOf({}, { lastDo: null }), { mode: "home" }).session, heard("రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ ఇంకా కొలవలేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["mortality"], tested: false })), ctxOf({}, { lastDo: null }));
  assert.equal(said.session.step, "ask_since");
});

test("round 4, item 3: the follow-up gives the urgent warning as soon as oxygen below 4 is confirmed; 'ఇంకేమీ లేదు', 'ఇంకేం లేదు', 'అంతే' are a no", () => {
  const first = start(ctx, { mode: "followup", concern: CONCERN });
  const rs = run(first, [
    heard("ఇంకా సరిగా తినడం లేదు", T({ symptoms: ["off_feed"], yesNo: "no" })),
    heard("ఆక్సిజన్ 3.2", T({ readings: [{ param: "do", value: 3.2, unit: null, time: null, yesterday: false }] })),
    heard("అవును"),
  ]);
  assert.equal(rs[2].session.step, "confirm_reading");
  const u = last(rs);
  assert.equal(u.say[0].id, "do_low", "the warning at once, never 'any other reading?'");
  assert.equal(u.session.step, "ask_save");
  assert.match(en(u), /Shall I save this follow-up/);
  assert.doesNotMatch(en(u), /any other reading/i);
  const saved = step(u.session, heard("అవును"), ctx);
  assert.equal(saved.effect?.type, "save_followup");
  if (saved.effect?.type === "save_followup") assert.equal(saved.effect.payload.readings[0].value, 3.2);
  // the same through "yes, I measured", the reading and its unit (the follow-up's own questions)
  const viaUnit = run(first, [
    heard("ఇంకా సరిగా తినడం లేదు", T({ symptoms: ["off_feed"], yesNo: "no" })),
    heard("అవును", T({ yesNo: "yes" })),
    heard("ఆక్సిజన్ 3.2", T({ readings: [{ param: "do", value: 3.2, unit: null, time: null, yesterday: false }] })),
    tap("unit:mg/L"),
    heard("అవును"),
  ]);
  assert.equal(last(viaUnit).say[0].id, "do_low");
  assert.equal(last(viaUnit).session.step, "ask_save");
  // oxygen 4 or more: "any other reading?" as before, and the three ways of saying no
  const ok = run(first, [
    heard("ఇంకా సరిగా తినడం లేదు", T({ symptoms: ["off_feed"], yesNo: "no" })),
    heard("ఆక్సిజన్ 5.2", T({ readings: [{ param: "do", value: 5.2, unit: null, time: null, yesterday: false }] })),
    heard("అవును"),
  ]);
  assert.equal(last(ok).session.step, "ask_more");
  for (const no of ["ఇంకేమీ లేదు", "ఇంకేం లేదు", "అంతే"]) {
    for (const turn of [T({ yesNo: "no" }), T(), undefined]) {
      const r = step(last(ok).session, heard(no, turn), ctx);
      assert.equal(r.session.step, "ask_save", no);
    }
  }
});

test("round 4, item 4: a greeting or 'what can you do?' at the Home mic gets the one fixed line, then the opening question; never 'which pond?'", () => {
  for (const [words, turn] of [
    ["నమస్కారం", T({ kind: "none", linkTe: "నమస్కారం.", linkEn: "Hello." })],
    ["నమస్కారం", undefined],
    ["హలో, నువ్వు ఏం చేయగలవు?", T({ kind: "question" })],
    ["నువ్వు ఏం చేయగలవు", undefined],
    ["what can you do", T({ kind: "none" })],
  ] as const) {
    const r = step(start(ctx, { mode: "home" }).session, heard(words, turn), ctx);
    assert.deepEqual(r.say.map((l) => l.id), ["v2_home_help", "v2_home_open"], words);
    assert.match(en(r), /^I can note a problem at a pond, save today's entry, or answer questions about your ponds\. Go ahead/);
    assert.equal(r.session.step, "home");
    assert.doesNotMatch(en(r), /Which pond/);
    // and the next thing said is taken as usual
    const next = step(r.session, heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), ctx);
    assert.equal(next.session.mode, "emergency");
  }
  // a greeting with a report in it is the report; a real question is answered
  const rep = step(start(ctx, { mode: "home" }).session, heard("నమస్కారం, రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] })), ctx);
  assert.equal(rep.session.mode, "emergency");
  const q = step(start(ctx, { mode: "home" }).session, heard("హలో, ఈ వారం ఆక్సిజన్ ఎలా ఉంది?", T({ kind: "question", question: { kind: "trend", param: "do", ponds: [], recordIds: [] } })), ctx);
  assert.equal(q.session.mode, "ask");
});

test("round 4, item 5: an urgent verdict from a reading saved today says 'today's oxygen is already in the records' with the value, then the warning", () => {
  const c = ctxOf({}, { lastDo: { id: 9, pondId: "pond-2", takenAt: "2026-12-11T07:30:00.000Z", param: "do", value: 3.2, unit: "mg/L", source: "farmer", isSample: false } });
  const r = step(start(c, { mode: "home" }).session, heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"], linkTe: "సరే, అర్థమైంది.", linkEn: "Okay." })), c);
  assert.equal(r.say[0].id, "v2_record_do");
  assert.match(en(r), /^Today's oxygen is already in the records: 3\.2 mg\/L/);
  assert.equal(r.say[1].id, "do_low", "then the warning");
  assert.equal(r.session.step, "ask_save");
  assert.equal(r.session.v2?.verdict, "urgent");
});

test("final fix: in the brain v2 follow-up, 'improved' with no oxygen reading stays open; improved with oxygen 4 or more closes", () => {
  const first = start(ctx, { mode: "followup", concern: CONCERN });
  // eating well, not measured, save
  const open = run(first, [
    heard("బాగా తింటున్నాయి", T({ yesNo: "yes" })),
    heard("లేదు, కొలవలేదు", T({ yesNo: "no" })),
    heard("అవును"),
  ]);
  const eff = last(open).effect;
  assert.equal(eff?.type, "save_followup", en(last(open)));
  if (eff?.type === "save_followup") {
    assert.equal(eff.payload.feedingImproved, true);
    assert.deepEqual(eff.payload.readings, []);
  }
  const openDone = step(last(open).session, { type: "save_result", ok: true }, ctx);
  assert.match(en(openDone), /Oxygen was not measured, so the concern stays open\. I will check again tomorrow\./);
  assert.doesNotMatch(en(openDone), /closed/);
  // eating well and oxygen 5.2 confirmed: closed
  const closed = run(first, [
    heard("బాగా తింటున్నాయి", T({ yesNo: "yes" })),
    heard("ఆక్సిజన్ 5.2", T({ readings: [{ param: "do", value: 5.2, unit: null, time: null, yesterday: false }] })),
    heard("అవును"),
    heard("లేదు", T({ yesNo: "no" })),
    heard("అవును"),
  ]);
  assert.equal(last(closed).effect?.type, "save_followup", en(last(closed)));
  assert.match(en(step(last(closed).session, { type: "save_result", ok: true }, ctx)), /This concern is now closed/);
});
