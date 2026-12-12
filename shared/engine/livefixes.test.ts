// Fixes from live testing through the tunnel (finale). Each block starts from the bug as it was seen in the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as v2 from "./brainflow.ts";
import * as old from "./conversation.ts";
import type { Ctx, Input, Reply, Session } from "./conversation.ts";
import type { PondOverview } from "../types.ts";
import { detectIntent, saysThatsAllEn } from "../nlu/understand.ts";
import { glossFarmer } from "../nlu/gloss.ts";
import { skipModel, skipTurn } from "../brain/gate.ts";

const NOW = "2026-12-11T09:00:00.000Z";
const TODAY = "2026-12-11";
const pond = (n: number, side: string, sideTe: string, doValue: number): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-12-10T00:30:00.000Z", param: "do", value: doValue, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-12-10", qtyKg: 24, isSample: true },
  lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "East", "తూర్పు", 5.1), pond(2, "West", "పడమర", 3.6)], now: NOW, today: TODAY, brain: true };
const noAi: Ctx = { ...ctx, brain: false };
const heard = (text: string, turn?: unknown): Input => ({ type: "heard", text, ...(turn ? { turn: { turn, records: [] } } : {}) } as Input);
function run(stepFn: (s: Session, i: Input, c: Ctx) => Reply, first: Reply, inputs: Input[], c: Ctx = ctx): Reply[] {
  const out = [first];
  for (const i of inputs) out.push(stepFn(out[out.length - 1].session, i, c));
  return out;
}
const last = (rs: Reply[]) => rs[rs.length - 1];
const ids = (r: Reply) => r.say.map((l) => l.id);

// ---------- fix 1: "stop", "done", "that's all" only as the whole short answer ----------

/** Longer sentences and questions that contain a steering word; each must go to the brain as a normal answer. */
const LONGER = [
  "Should I stop feeding pond 2 tonight",
  "should I stop feeding pond 2 tonight?",
  "When can I stop the aerators in pond 1",
  "Is the feeding done in pond 2 today",
  "I am done measuring, is the oxygen in pond 2 okay",
  "Is there no more oxygen problem in pond 2",
  "Can I cancel the feed for pond 2 tomorrow",
  "That's all the feed I gave, is pond 2 eating enough",
  "ఏరేటర్లు ఆపండి అని టెక్నీషియన్ చెప్పారు, ఎందుకు",
  "రెండో చెరువులో ఆక్సిజన్ అంతే ఉందా",
];

test("fix 1: a longer sentence containing stop, done, cancel, no more or that's all is not a steering word", () => {
  for (const t of LONGER) {
    assert.notEqual(detectIntent(t), "cancel", t);
    assert.equal(saysThatsAllEn(t), false, t);
    assert.notEqual(glossFarmer(t, ctx.ponds), "stop", t);
    assert.notEqual(glossFarmer(t, ctx.ponds), "that's all", t);
    // the path before the AI: these are sent to the brain
    assert.equal(skipTurn("ask_q", t, ctx.ponds), null, t);
    assert.notEqual(skipModel("ask_q", t, ctx.ponds), "intent", t);
  }
});

test("fix 1 (the bug): in Ask, 'Should I stop feeding pond 2 tonight' is a question, not 'Okay, stopped'", () => {
  for (const t of LONGER) {
    // brain v2: the question goes to the AI; nothing ends
    const first = v2.start(ctx, { mode: "ask", pondId: "pond-2" });
    const r = v2.step(first.session, heard(t), ctx);
    assert.notEqual(r.session.step, "done", t);
    assert.notEqual(r.session.outcome, "cancelled", t);
    assert.ok(!ids(r).includes("cancelled"), t);
    // the old flow (no AI key): it is looked up
    const o = old.step(old.start(noAi, { mode: "ask", pondId: "pond-2" }).session, heard(t), noAi);
    assert.notEqual(o.session.step, "done", t);
    assert.ok(!ids(o).includes("cancelled"), t);
  }
});

test("fix 1: a problem report containing 'stop' is a report, in both flows", () => {
  const t = "The prawns in pond 2 stop eating at night";
  for (const [s, c] of [[v2, ctx], [old, noAi]] as const) {
    const r = s.step(s.start(c, { mode: "emergency" }).session, heard(t), c);
    assert.notEqual(r.session.outcome, "cancelled", t);
  }
});

test("fix 1: the short phrases on their own still work, in English and Telugu", () => {
  for (const t of ["stop", "Stop.", "stop please", "please stop", "cancel", "ఆపు", "ఆపండి", "సరే ఆపండి", "రద్దు"]) assert.equal(detectIntent(t), "cancel", t);
  for (const t of ["that's all", "done", "no more", "nothing else", "I'm done, thanks", "No more questions", "That's all for now", "ok done"]) assert.equal(saysThatsAllEn(t), true, t);
  for (const t of ["అంతే", "అంతేనండి", "సరే అంతే", "అంతే అండి", "ఇంకేం లేదు", "that's all", "done"]) {
    const r = v2.step(v2.start(ctx, { mode: "ask", pondId: "pond-2" }).session, heard(t), ctx);
    assert.deepEqual(ids(r), ["ask_done"], t);
    const o = old.step(old.start(noAi, { mode: "ask", pondId: "pond-2" }).session, heard(t), noAi);
    assert.equal(o.session.step, "done", t);
  }
  // "stop" alone, outside the questions, still cancels
  for (const [s, c] of [[v2, ctx], [old, noAi]] as const) {
    for (const t of ["stop", "ఆపు"]) assert.equal(s.step(s.start(c, { mode: "emergency" }).session, heard(t), c).session.outcome, "cancelled", t);
  }
});

test("fix 1: After the call, a technician step that contains 'stop' is saved as a step, not taken as the end", () => {
  for (const [s, c] of [[v2, ctx], [old, noAi]] as const) {
    const first = s.start(c, { mode: "aftercall", pondId: "pond-2" });
    const r = s.step(first.session, heard("stop feeding for one day and run the aerators"), c);
    assert.notEqual(r.session.step, "done");
    assert.notEqual(r.session.outcome, "cancelled");
  }
});

test("fix 1: a whole closing answer is settled by code before the AI, however it is padded", () => {
  for (const t of ["I'm done, thanks", "No more questions", "That's all for now", "సరే అంతే అండి"]) assert.equal(skipTurn("ask_q", t, ctx.ponds), "intent", t);
});

// ---------- fix 2: impossible values are said so and asked again; the next valid value is taken ----------

import { scanNumbers } from "../nlu/numbers.ts";

const IMPOSSIBLE = "That value is not possible. Please check the meter and say it again.";
const T = (over: Record<string, unknown> = {}) => ({ kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over });
const DO = (value: number) => ({ param: "do", value, unit: null, time: null, yesterday: false });
const said = (r: Reply) => r.say.map((l) => l.en).join(" ");

test("fix 2 (the bug): daily entry, English, oxygen twenty eight then five thousand kg: both are said impossible, then thirty kg is taken", () => {
  // with the AI's facts, and with our own reader alone (the AI did not answer)
  for (const ai of [true, false]) {
    const first = v2.start(ctx, { mode: "daily" });
    const rs = run(v2.step, first, [
      heard("In pond 2 the oxygen is twenty eight", ai ? T({ pond: "pond-2", readings: [DO(28)] }) : undefined),
      heard("five thousand kg", ai ? T({ feedKg: 5000 }) : undefined),
      heard("thirty kg", ai ? T({ feedKg: 30 }) : undefined),
      heard("oxygen is five", ai ? T({ readings: [DO(5)] }) : undefined),
      heard("yes"),
    ]);
    assert.ok(said(rs[1]).startsWith(IMPOSSIBLE), `oxygen 28: ${said(rs[1])}`);
    assert.equal(rs[1].session.step, "ask_reading", "oxygen is asked again");
    assert.equal(rs[1].session.pondId, "pond-2", "the pond said with it is kept");
    assert.ok(said(rs[2]).startsWith(IMPOSSIBLE), `5000 kg: ${said(rs[2])}`);
    assert.equal(rs[2].session.step, "ask_feed", "the feed is asked again");
    assert.ok(!said(rs[3]).includes("didn't understand"), `thirty kg is taken: ${said(rs[3])}`);
    assert.equal(rs[3].session.step, "ask_reading", "the oxygen still owed is asked for");
    assert.equal(rs[4].session.step, "daily_confirm");
    assert.match(said(rs[4]), /feed 30 kg; Oxygen \(DO\) 5 mg\/L/);
    const save = last(rs).effect;
    assert.equal(save?.type, "save_daily", "saved only after the clear yes");
  }
});

test("fix 2: Telugu, both flows: ఆక్సిజన్ ఇరవై ఎనిమిది and ఐదు వేల కేజీలు are impossible; the valid value right after is taken", () => {
  assert.deepEqual(scanNumbers("ఐదు వేల కేజీలు").numbers.map((n) => n.value), [5000]);
  assert.deepEqual(scanNumbers("వెయ్యి కేజీలు").numbers.map((n) => n.value), [1000]);
  // daily entry (brain v2, our own reader)
  const d = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("రెండో చెరువులో ఆక్సిజన్ ఇరవై ఎనిమిది"), heard("ఆక్సిజన్ ఐదు")]);
  assert.equal(d[1].say[0].id, "impossible");
  assert.equal(d[2].session.step, "ask_feed", "oxygen 5 taken; the feed is asked next");
  const f = run(v2.step, d[2], [heard("ఐదు వేల కేజీలు"), heard("ముప్పై కేజీలు")]);
  assert.equal(f[1].say[0].id, "impossible");
  assert.equal(f[2].session.step, "daily_confirm");
  assert.match(said(f[2]), /feed 30 kg/);
  // problem flow (brain v2): the report said with the impossible value is kept
  const e = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, ఆక్సిజన్ ఇరవై ఎనిమిది"), heard("ఆక్సిజన్ నాలుగున్నర")]);
  assert.equal(e[1].say[0].id, "impossible");
  assert.equal(e[1].session.step, "ask_reading");
  assert.deepEqual(e[1].session.report?.symptoms, ["off_feed"], "the report is kept");
  assert.notEqual(e[2].say[0]?.id, "impossible");
  // problem flow without the AI (old flow): feed and oxygen
  const o = run(old.step, old.start(noAi, { mode: "emergency" }), [heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), heard("అవును"), heard("రెండు రోజులు"), heard("ఐదు వేల కేజీలు"), heard("ముప్పై కేజీలు"), heard("అవును"), heard("అవును"), heard("ఆక్సిజన్ ఇరవై ఎనిమిది"), heard("ఆక్సిజన్ ఐదు")], noAi);
  assert.equal(o[4].say[0].id, "impossible");
  assert.equal(o[5].session.step, "confirm_feed");
  assert.equal(o[8].say[0].id, "impossible");
  assert.notEqual(o[9].say[0].id, "impossible");
});

test("fix 2: problem flow, English: impossible values in a report, and in a read-back correction, are said so", () => {
  const e = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("prawns in pond 2 are not eating, oxygen is twenty eight"), heard("oxygen 4.5")]);
  assert.ok(said(e[1]).startsWith(IMPOSSIBLE));
  assert.equal(e[2].session.step, "confirm_reading");
  // "no, 28" while 4.5 is read back
  const c = v2.step(e[2].session, heard("no, twenty eight", T({ readings: [DO(28)], yesNo: "no" })), ctx);
  assert.ok(said(c).startsWith(IMPOSSIBLE), said(c));
  assert.equal(c.session.step, "ask_reading");
  // "no, five thousand kg" while a feed is read back, in both flows
  const fv = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("prawns in pond 2 are not eating, I gave thirty kg")]);
  assert.equal(last(fv).session.step, "confirm_feed");
  const fx = v2.step(last(fv).session, heard("no, five thousand kg"), ctx);
  assert.ok(said(fx).startsWith(IMPOSSIBLE), said(fx));
  assert.equal(fx.session.step, "ask_feed");
  assert.equal(v2.step(fx.session, heard("thirty kg"), ctx).session.step, "confirm_feed");
  const of = run(old.step, old.start(noAi, { mode: "emergency" }), [heard("prawns in pond 2 are not eating"), heard("yes"), heard("two days"), heard("thirty kg"), heard("no, five thousand kg"), heard("thirty kg")], noAi);
  assert.ok(said(of[5]).startsWith(IMPOSSIBLE), said(of[5]));
  assert.equal(of[6].session.step, "confirm_feed");
});

test("fix 2 (as seen live): at the Home mic, the first answer 'In pond 2 the oxygen is twenty eight' is said impossible too", () => {
  for (const [kind, mode] of [["daily", "daily"], ["problem", "emergency"]] as const) {
    for (const ai of [true, false]) {
      const first = v2.start(ctx, { mode: "home" });
      const r = v2.step(first.session, heard("In pond 2 the oxygen is twenty eight", ai ? T({ kind, pond: "pond-2", readings: [DO(28)] }) : undefined), ctx);
      if (!ai && mode === "daily") continue; // without the AI, the Home mic takes a report as a problem
      assert.ok(said(r).startsWith(IMPOSSIBLE), `${kind}: ${said(r)}`);
      assert.equal(r.session.step, "ask_reading");
      assert.equal(r.session.mode, mode);
      assert.equal(r.session.pondId, "pond-2");
      const f = v2.step(first.session, heard("pond 2, I gave five thousand kg", ai ? T({ kind, pond: "pond-2", feedKg: 5000 }) : undefined), ctx);
      assert.ok(said(f).startsWith(IMPOSSIBLE), `${kind} feed: ${said(f)}`);
      assert.equal(f.session.step, "ask_feed");
    }
  }
});

// ---------- fix 3: English durations are understood as the Telugu ones are ----------

import { detectSinceDays, sinceEnglish } from "../nlu/understand.ts";
import { buildGuidance } from "./guidance.ts";

const DURATIONS: Array<[string, number, string]> = [
  ["The prawns in pond one have not been eating properly for two days", 2, "Since 2 days"],
  ["not eating since two days", 2, "Since 2 days"],
  ["pond 2 prawns are weak since yesterday", 1, "Since yesterday"],
  ["they have been at the edge from this morning", 0, "Since today"],
  ["prawns in pond 1 not eating for a week", 7, "Since 1 week"],
  ["for the last three days", 3, "Since 3 days"],
  ["it started two days ago", 2, "Since 2 days"],
  ["for 3 days", 3, "Since 3 days"],
  ["since the day before yesterday", 2, "Since the day before yesterday"],
  ["for two weeks", 14, "Since 2 weeks"],
  ["for one day", 1, "Since 1 day"],
  ["I gave feed for pond 2, they are not eating for two days", 2, "Since 2 days"],
];

test("fix 3: English durations ('for two days', 'since yesterday', 'from this morning', 'for a week') are understood", () => {
  for (const [t, days, en] of DURATIONS) {
    assert.equal(detectSinceDays(t), days, t);
    assert.equal(sinceEnglish(t), en, t);
  }
  // the Telugu ones are unchanged
  for (const [t, days] of [["రెండు రోజుల నుంచి", 2], ["నిన్నటి నుంచి", 1], ["పొద్దున్నుంచి", 0], ["రెండు వారాల నుంచి", 14]] as const) assert.equal(detectSinceDays(t), days, t);
  // a number that is not a duration is not one
  for (const t of ["oxygen is two point eight", "I gave thirty kg two days ago at night in pond 2 and also 20 kg"]) assert.notEqual(detectSinceDays(t), 30, t);
});

test("fix 3 (the bug): 'not been eating properly for two days' is saved and shown as 'Since 2 days', with and without the AI", () => {
  const t = "The prawns in pond one have not been eating properly for two days";
  for (const [s, c] of [[v2, ctx], [old, noAi]] as const) {
    const r = s.step(s.start(c, { mode: "emergency" }).session, heard(t), c);
    const since = r.session.since;
    if (s === v2) assert.equal(since?.days, 2, "taken from the report itself");
    const g = buildGuidance({ reportText: t, symptoms: ["off_feed"], sinceText: since?.text ?? t, feedKg: null, feedText: null, readings: [] });
    const line = [...g.reported].find((l) => l.id === "since");
    assert.equal(line?.en, "Since 2 days");
  }
});

// ---------- fix 4: the English meaning of the demo data's technician steps ----------

import { recallIncident, recordLine } from "../brain/memory.ts";
import { sampleMeaning, SAMPLE_TECH_MEANING } from "./aftercall.ts";

const STEPS = [
  { text: "రాత్రంతా ఏరేటర్లు నడపండి", kind: "action" as const, meaningEn: "Run the aerators all night" },
  { text: "రెండు రోజులు మేత సగం తగ్గించండి", kind: "action" as const, meaningEn: "Cut the feed by half for two days" },
  { text: "ఎకరానికి 2 లీటర్లు మందు చల్లండి", kind: "medicine" as const, meaningEn: "Spray 2 litres of medicine per acre" },
];
const INC = { id: 1, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "", summaryEn: "", helped: true, steps: STEPS };
const P2 = { nameEn: "Pond 2 West", nameTe: "రెండో చెరువు (పడమర)" } as never;

test("fix 4: the hand-written meanings are exactly the three asked for, and only for sample steps", () => {
  assert.deepEqual(Object.values(SAMPLE_TECH_MEANING), ["Run the aerators all night", "Cut the feed by half for two days", "Spray 2 litres of medicine per acre"]);
  assert.equal(sampleMeaning("రాత్రంతా ఏరేటర్లు నడపండి", true), "Run the aerators all night");
  assert.equal(sampleMeaning("రాత్రంతా ఏరేటర్లు నడపండి", false), null, "a step saved live is never translated");
});

test("fix 4: the recall shows each sample step's meaning; only the two non-medicine ones are spoken; the Telugu is unchanged", () => {
  const lines = recallIncident(INC, P2, "pond-2", TODAY);
  const steps = lines.filter((l) => l.id === "incident_step" || l.id === "incident_medicine");
  assert.deepEqual(steps.map((l) => l.meaning), [
    { en: "Run the aerators all night", speak: true },
    { en: "Cut the feed by half for two days", speak: true },
    { en: "Spray 2 litres of medicine per acre", speak: false },
  ]);
  assert.deepEqual(steps.map((l) => l.te), STEPS.map((s, i) => (i === 2 ? `“${s.text}”. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి.` : `“${s.text}”`)));
  assert.equal(steps[2].id, "incident_medicine", "the medicine step stays flagged");
  // for another pond, the medicine step is never read out, nor its meaning
  const other = recallIncident(INC, P2, "pond-1", TODAY);
  assert.ok(!other.some((l) => l.meaning?.en.includes("medicine") || l.te.includes("మందు చల్లండి")));
  assert.equal(other.filter((l) => l.meaning).length, 2);
  // steps saved live: no meaning
  const live = recallIncident({ ...INC, steps: STEPS.map((s) => ({ ...s, meaningEn: null })) }, P2, "pond-2", TODAY);
  assert.ok(!live.some((l) => l.meaning));
});

test("fix 4: Ask about my ponds reads a sample step with its meaning; a medicine step's meaning is never spoken", () => {
  const a = recordLine({ id: "t:1", pondId: "pond-2", at: "2026-10-30T13:30:00.000Z", kind: "tech", text: STEPS[0].text, medicine: false, meaningEn: STEPS[0].meaningEn }, TODAY);
  assert.deepEqual(a.meaning, { en: "Run the aerators all night", speak: true });
  const m = recordLine({ id: "t:3", pondId: "pond-2", at: "2026-10-30T13:30:00.000Z", kind: "tech", text: STEPS[2].text, medicine: true, meaningEn: STEPS[2].meaningEn }, TODAY);
  assert.deepEqual(m.meaning, { en: "Spray 2 litres of medicine per acre", speak: false });
  const l = recordLine({ id: "t:4", pondId: "pond-2", at: "2026-10-30T13:30:00.000Z", kind: "tech", text: "రేపు నీళ్లు మార్చండి", medicine: false }, TODAY);
  assert.equal(l.meaning, undefined);
});

// ---------- fix 5: a correction that gives only a new value keeps the time already given ----------

const DOAT = (value: number, time: string | null = null) => ({ param: "do", value, unit: null, time, yesterday: false });

test("fix 5 (the bug): daily entry: 'no, the oxygen was four point six' keeps 'this morning', with and without the AI", () => {
  for (const ai of [true, false]) {
    const rs = run(v2.step, v2.start(ctx, { mode: "daily" }), [
      heard("pond 2, feed 30 kg, oxygen was five point four this morning", ai ? T({ pond: "pond-2", feedKg: 30, readings: [DOAT(5.4, "morning")] }) : undefined),
      heard("no, the oxygen was four point six", ai ? T({ yesNo: "no", readings: [DOAT(4.6)] }) : undefined),
      heard("yes"),
    ]);
    assert.match(said(rs[1]), /Oxygen \(DO\) 5\.4 mg\/L, this morning/);
    assert.match(said(rs[2]), /Oxygen \(DO\) 4\.6 mg\/L, this morning/, said(rs[2]));
    const eff = last(rs).effect as { type: string; payload: { readings: Array<{ value: number; takenAt: string }> } };
    assert.equal(eff.type, "save_daily");
    assert.equal(eff.payload.readings[0].value, 4.6);
    assert.notEqual(eff.payload.readings[0].takenAt, NOW, "saved with the morning time, not now");
  }
});

test("fix 5: a correction that gives a new time takes it; the problem flow keeps the time too", () => {
  const rs = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("pond 2, feed 30 kg, oxygen was five point four this morning"), heard("no, oxygen was four point six yesterday evening")]);
  assert.match(said(rs[2]), /4\.6 mg\/L, yesterday evening/, said(rs[2]));
  const e = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("prawns in pond 2 not eating, oxygen was five point four this morning"), heard("no, the oxygen was four point six")]);
  assert.match(said(e[2]), /4\.6 mg\/L, this morning/);
});

// ---------- fix 6: "compare both ponds" compares the latest oxygen ----------

import { answerLines } from "../brain/answers.ts";
import type { AskRecord } from "../brain/memory.ts";

const RECS: AskRecord[] = [
  { id: "r:1", pondId: "pond-1", at: "2026-12-11T00:30:00.000Z", kind: "reading", param: "do", value: 5.1, unit: "mg/L" },
  { id: "r:2", pondId: "pond-2", at: "2026-12-11T00:30:00.000Z", kind: "reading", param: "do", value: 3.6, unit: "mg/L" },
  { id: "r:3", pondId: "pond-2", at: "2026-12-10T00:30:00.000Z", kind: "reading", param: "do", value: 4.4, unit: "mg/L" },
];
const Q = (over: Record<string, unknown> = {}) => ({ kind: "compare", param: null, ponds: ["pond-1", "pond-2"], recordIds: [], ...over }) as never;

test("fix 6 (the bug): 'Compare both ponds' compares the latest oxygen, as 'which pond has lower oxygen' does", () => {
  const ref = answerLines(Q({ param: "do" }), RECS, "which pond has lower oxygen", ctx).map((l) => l.en);
  for (const [text, q] of [
    ["Compare both ponds", Q()],
    ["compare the ponds", Q({ ponds: [] })],
    ["రెండు చెరువులను పోల్చండి", Q()],
  ] as const) {
    const lines = answerLines(q, RECS, text, ctx);
    assert.deepEqual(lines.map((l) => l.en), ref, text);
    assert.ok(!lines.some((l) => l.id === "ask_no_record"), text);
    assert.ok(lines.some((l) => l.id === "v2_compare_lower"), text);
  }
  assert.match(ref.join(" "), /Pond 2 West/);
});

test("fix 6: in the conversation, 'Compare both ponds' answers with both ponds' oxygen", () => {
  const first = v2.start(ctx, { mode: "ask", pondId: null } as never);
  const r = v2.step(first.session, { type: "heard", text: "Compare both ponds", turn: { turn: T({ kind: "question", question: Q() }), records: RECS } } as Input, ctx);
  const en = said(r);
  assert.match(en, /Pond 1 East/);
  assert.match(en, /Pond 2 West/);
  assert.match(en, /lower in Pond 2 West/);
  assert.ok(!en.includes("the records have nothing on this"), en);
  // a comparison that names what to compare is unchanged; feed is not turned into oxygen
  assert.ok(!answerLines(Q(), RECS, "compare the feed in both ponds", ctx).some((l) => l.id === "v2_compare_lower"));
});
