// English for visitors who do not speak Telugu (finale preparation). Telugu stays the main language; these tests
// hold that English answers are read, checked and refused exactly as the Telugu ones are.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as v2 from "./brainflow.ts";
import * as old from "./conversation.ts";
import type { Ctx, Input, Reply, Session } from "./conversation.ts";
import type { PondOverview } from "../types.ts";
import { saysThatsAllEn } from "../nlu/understand.ts";
import { glossFarmer } from "../nlu/gloss.ts";
import { skipTurn } from "../brain/gate.ts";

const NOW = "2026-12-11T09:00:00.000Z";
const TODAY = "2026-12-11";
const pond = (n: number, side: string, sideTe: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-12-10T00:30:00.000Z", param: "do", value: 5.1, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-12-10", qtyKg: 24, isSample: true },
  lastConcern: null, openConcerns: 0,
});
export const ctx: Ctx = { ponds: [pond(1, "East", "తూర్పు"), pond(2, "West", "పడమర")], now: NOW, today: TODAY, brain: true };
const heard = (text: string, turn?: { turn: unknown; records: unknown[] }): Input => ({ type: "heard", text, ...(turn ? { turn } : {}) });
const CONCERN = { id: 9, pondId: "pond-2", openedAt: "2026-12-10T05:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };

function run(stepFn: (s: Session, i: Input, c: Ctx) => Reply, first: Reply, inputs: Input[], c: Ctx = ctx): Reply[] {
  const out = [first];
  for (const i of inputs) out.push(stepFn(out[out.length - 1].session, i, c));
  return out;
}
const last = (rs: Reply[]) => rs[rs.length - 1];

// ---------- commit one: English "that's all" ----------

export const CLOSING_EN = ["that's all", "That is all.", "done", "nothing else", "no more", "stop", "I'm done, thanks", "No more questions", "That's all for now"];

test("English closing phrases are 'that's all'; a longer question that only contains 'done' or 'stop' is not", () => {
  for (const t of CLOSING_EN) assert.equal(saysThatsAllEn(t), true, t);
  for (const t of ["", "yes", "no", "oxygen 2.8", "is the feeding done in pond 2 today", "should I stop feeding pond 2 tonight", "nothing", "abandoned"]) {
    assert.equal(saysThatsAllEn(t), false, t);
  }
});

test("Ask about my ponds (brain v2): each English closing phrase ends the questions, as అంతే does, with nothing looked up", () => {
  for (const t of ["అంతే", ...CLOSING_EN]) {
    const first = v2.start(ctx, { mode: "ask", pondId: "pond-2" });
    const r = v2.step(first.session, heard(t), ctx);
    assert.equal(r.session.step, "done", t);
    assert.equal(r.session.outcome === "cancelled", false, `${t}: ends the questions, not 'cancelled'`);
    assert.equal(r.effect, null, t);
    assert.deepEqual(r.say.map((l) => l.id), ["ask_done"], t);
  }
});

test("Ask about my ponds (old flow): the English closing phrases end the questions too", () => {
  for (const t of CLOSING_EN) {
    const first = old.start(ctx, { mode: "ask", pondId: "pond-2" });
    const r = old.step(first.session, heard(t), ctx);
    assert.equal(r.session.step, "done", t);
    assert.equal(r.effect, null, t);
  }
});

test("follow-up 'any other reading?': the English closing phrases are a no, as అంతే is", () => {
  const first = v2.start(ctx, { mode: "followup", concern: CONCERN });
  const ok = run(v2.step, first, [heard("ఇంకా సరిగా తినడం లేదు"), heard("ఆక్సిజన్ 5.2"), heard("mg per litre"), heard("అవును")]);
  assert.equal(last(ok).session.step, "ask_more");
  for (const t of CLOSING_EN) {
    const r = v2.step(last(ok).session, heard(t), ctx);
    assert.equal(r.session.step, "ask_save", t);
    assert.equal(r.effect, null, `${t}: nothing saved without a clear yes`);
  }
});

test("After the call: the English closing phrases end the technician's steps, as అంతే does; nothing more is saved", () => {
  for (const s of [old, v2]) {
    const first = s.start(ctx, { mode: "aftercall", pondId: "pond-2" });
    const rs = run(s.step, first, [heard("run the aerators all night"), heard("yes")]);
    assert.equal(last(rs).effect?.type, "save_tech_step");
    const saved = s.step(last(rs).session, { type: "save_result", ok: true, id: 1 }, ctx);
    assert.equal(saved.session.step, "ac_more");
    for (const t of CLOSING_EN) {
      const r = s.step(saved.session, heard(t), ctx);
      assert.equal(r.session.step, "done", t);
      assert.equal(r.session.outcome, "saved", `${t}: the step already saved stays saved`);
      assert.equal(r.effect, null, t);
    }
    // at "what did the technician say first?", too
    for (const t of CLOSING_EN) {
      const r = s.step(first.session, heard(t), ctx);
      assert.equal(r.session.step, "done", t);
      assert.equal(r.effect, null, t);
    }
  }
});

test("'stop' elsewhere still cancels, as ఆపు does; Judge view glosses the closing phrases as \"that's all\"", () => {
  const r = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard("stop"), ctx);
  assert.equal(r.session.outcome, "cancelled");
  for (const t of ["that's all", "done", "nothing else", "no more"]) assert.equal(glossFarmer(t, ctx.ponds), "that's all", t);
  // the AI is not asked for a plain closing phrase in Ask
  for (const t of ["that's all", "done", "no more"]) assert.equal(skipTurn("ask_q", t, ctx.ponds), "intent", t);
});

// ---------- commit two: wording ----------

test("a question outside prawn ponds: the English line is 'I can only help with prawn ponds for now.'; the Telugu line is unchanged", () => {
  const first = v2.start(ctx, { mode: "ask", pondId: "pond-2" });
  const turn = { turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null }, records: [] };
  const r = v2.step(first.session, { type: "heard", text: "what is the weather in Delhi", turn }, ctx);
  const l = r.say.find((x) => x.id === "ask_not_ponds");
  assert.ok(l);
  assert.equal(l.en, "I can only help with prawn ponds for now.");
  assert.equal(l.te, "నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే చెప్పగలను.", "the farmer hears and sees exactly what they did before");
  // the old lookup says the same
  const q = old.step(old.start(ctx, { mode: "ask", pondId: "pond-2" }).session, heard("what is the weather"), ctx);
  const a = old.step(q.session, { type: "ask_result", result: { about: "not_ponds", pondId: null, records: [], answer: null } as never }, ctx);
  assert.equal(a.say[0].en, "I can only help with prawn ponds for now.");
});

// ---------- commit three: the English mic ----------
// What the English mic hears goes through the same brain and the same checks as Telugu. These conversations are
// the text Sarvam (Indian English) or the browser would give.

import type { Turn } from "../brain/turn.ts";
import { yesNo, detectIntent } from "../nlu/understand.ts";
import { readValue } from "../nlu/numbers.ts";

const T = (over: Partial<Turn> = {}) => ({
  turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over },
  records: [],
});
const said = (r: Reply) => r.say.map((l) => l.en).join(" ");
const ids = (r: Reply) => r.say.map((l) => l.id);
const noAi: Ctx = { ...ctx, brain: false };

test("English yes and no are checked as the Telugu ones are: only a clear yes confirms; 'uh huh', 'maybe', 'not sure' never do", () => {
  for (const t of ["yes", "Yes.", "yeah", "yep", "sure", "okay", "correct", "that's right", "yes, save it", "yes please"]) assert.equal(yesNo(t), "yes", t);
  for (const t of ["no", "No.", "nope", "wrong", "not correct", "not right", "don't save", "no thanks", "no, it is 2.6"]) assert.equal(yesNo(t), "no", t);
  for (const t of ["hmm", "uh huh", "mhm", "yes maybe", "yeah, I think so", "probably yes", "not sure"]) assert.equal(yesNo(t), "weak_yes", t);
  for (const t of ["maybe", "I think so", "I guess"]) assert.notEqual(yesNo(t), "yes", t);
});

test("English number words are read as the Telugu ones are; anything that could be read two ways is asked again", () => {
  const one = (t: string, v: number) => assert.deepEqual(readValue(t).kind === "one" && readValue(t), { kind: "one", value: v, decimal: !Number.isInteger(v) || /point|\./.test(t) }, t);
  one("two point eight", 2.8);
  one("oxygen is 2.8", 2.8);
  one("twenty four kilos", 24);
  one("two and a half kilos", 2.5);
  one("one hundred and twenty kg", 120);
  one("five thousand kilos", 5000);
  for (const t of ["two thousand five hundred", "two eight", "two and a quarter", "2.8 or 3.2", "half past two, 2:30"]) assert.equal(readValue(t).kind, "ambiguous", t);
});

test("English medicine and disease questions are refused, as the Telugu ones are", () => {
  for (const t of ["what medicine should I give", "which antibiotic is good", "what is the dose", "is it white spot", "what disease do they have", "give me a cure", "which chemical should I add"]) {
    assert.equal(detectIntent(t), "medical", t);
  }
  assert.equal(detectIntent("the prawns are dying, oxygen 2.8"), null);
});

test("a full English conversation, no AI key: urgent low oxygen. Every number is read back; a weak yes never confirms; nothing is saved without a clear yes", () => {
  const rs = run(old.step, old.start(noAi, { mode: "emergency" }), [
    heard("Prawns in pond two are dying"), heard("yes"), heard("since yesterday"), heard("twenty four kilos"), heard("yes"), heard("yes"),
    heard("oxygen is two point eight"), heard("mg per litre"), heard("uh huh"), heard("yes"), heard("no"), heard("yeah maybe"), heard("yes"),
  ], noAi);
  const steps = rs.map((r) => r.session.step);
  assert.deepEqual(steps, ["report", "confirm_pond", "ask_since", "ask_feed", "confirm_feed", "ask_tested", "ask_reading", "ask_unit", "confirm_reading", "confirm_reading", "ask_more", "ask_save", "ask_save", "saving"]);
  assert.match(said(rs[4]), /24 kg\. Correct\?/, "the feed amount is read back");
  assert.match(said(rs[8]), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now .*Correct\?/, "the reading is read back");
  assert.deepEqual(ids(rs[9]).slice(0, 1), ["need_clear_yes"], "'uh huh' never confirms");
  assert.equal(rs[9].session.readings.length, 0);
  assert.ok(ids(rs[11]).includes("do_low"), "the urgent warning");
  assert.match(said(rs[11]), /Warning: oxygen is below 4 mg\/L/);
  assert.match(said(rs[11]), /Call a qualified aquaculture technician now/);
  assert.equal(rs[12].effect, null, "'yeah maybe' saves nothing");
  assert.deepEqual(ids(rs[12]).slice(0, 1), ["need_clear_yes"]);
  for (const r of rs.slice(0, -1)) assert.equal(r.effect, null, "nothing saved before the clear yes");
  const eff = last(rs).effect;
  assert.equal(eff?.type, "save_session");
  if (eff?.type === "save_session") assert.deepEqual(eff.payload.readings.map((x) => [x.param, x.value, x.unit]), [["do", 2.8, "mg/L"]]);
});

test("a full English conversation with the AI brain: urgent low oxygen, the AI's facts checked against the English words", () => {
  const words = "Prawns in pond two are dying and the oxygen is two point eight";
  const rs = run(v2.step, v2.start(ctx, { mode: "emergency" }), [
    heard(words, T({ kind: "problem", pond: "pond-2", symptoms: ["mortality"], readings: [{ param: "do", value: 2.8, unit: null, time: null, yesterday: false }], linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see." })),
    heard("hmm"),
    heard("yes"),
    heard("I think so"),
    heard("yes, save it"),
  ]);
  assert.equal(rs[1].session.step, "confirm_reading");
  assert.match(said(rs[1]), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now\. Correct\?/, "read back before anything is kept");
  assert.equal(rs[2].session.step, "confirm_reading", "'hmm' never confirms");
  assert.equal(rs[2].session.readings.length, 0);
  assert.equal(rs[3].session.step, "ask_save");
  assert.equal(rs[3].say[0].id, "do_low", "the urgent warning first");
  assert.equal(rs[3].session.v2?.verdict, "urgent");
  assert.equal(rs[4].session.step, "ask_save");
  assert.equal(rs[4].effect, null, "'I think so' saves nothing");
  const eff = last(rs).effect;
  assert.equal(eff?.type, "save_session");
  if (eff?.type === "save_session") {
    assert.deepEqual(eff.payload.readings, [{ param: "do", value: 2.8, unit: "mg/L", takenAt: NOW }]);
    assert.equal(eff.payload.report?.text, words, "the visitor's words exactly as said");
  }
});

test("English: a number the AI gives that was not said is dropped; an impossible value is refused, never kept", () => {
  // the AI says 8.2, the words say 2.8: code keeps what was said
  const r = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard("pond two, oxygen two point eight", T({ kind: "problem", pond: "pond-2", readings: [{ param: "do", value: 8.2, unit: null, time: null, yesterday: false }] })), ctx);
  assert.match(said(r), /Oxygen \(DO\) 2\.8 mg\/L/);
  assert.doesNotMatch(said(r), /8\.2/);
  // impossible values, in both flows
  const bad = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard("pond two, oxygen is forty five", T({ kind: "problem", pond: "pond-2", readings: [{ param: "do", value: 45, unit: null, time: null, yesterday: false }] })), ctx);
  assert.ok(ids(bad).includes("impossible"), ids(bad).join());
  assert.equal(bad.session.readings.length, 0);
  const atReading = run(old.step, old.start(noAi, { mode: "emergency" }), [heard("Prawns in pond two are dying"), heard("yes"), heard("since yesterday"), heard("skip"), heard("yes")], noAi);
  assert.equal(last(atReading).session.step, "ask_reading");
  const oldBad = old.step(last(atReading).session, heard("oxygen is forty five"), noAi);
  assert.ok(ids(oldBad).includes("impossible"), ids(oldBad).join());
  const feedBad = old.step(run(old.step, old.start(noAi, { mode: "emergency" }), [heard("Prawns in pond two are dying"), heard("yes"), heard("since yesterday")], noAi)[3].session, heard("five thousand kilos"), noAi);
  assert.ok(ids(feedBad).includes("impossible"), ids(feedBad).join());
});

test("a full English conversation: a medicine question is refused, nothing is named, and the conversation goes on", () => {
  for (const [flow, c] of [[v2, ctx], [old, noAi]] as const) {
    const first = flow.start(c, { mode: "emergency" });
    const rs = run(flow.step, first, [
      heard("Prawns in pond two are not eating", c.brain ? T({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] }) : undefined),
    ], c);
    // brain v2 looks up past incidents first; none found
    const at = last(rs).session.step === "recalling" ? flow.step(last(rs).session, { type: "incident_result", incident: null }, c).session : last(rs).session;
    assert.notEqual(at.step, "recalling");
    for (const q of ["What medicine should I give them?", "Is it white spot disease?", "Which antibiotic, and what dose?"]) {
      const r = flow.step(at, heard(q, c.brain ? T({ kind: "question" }) : undefined), c);
      assert.equal(r.say[0].id, "medical_refusal", q);
      assert.equal(r.say[0].en, "I can't suggest medicines or doses. Please ask your technician. I can only help with your ponds' records.");
      assert.equal(r.effect, null, q);
      assert.equal(r.session.step, at.step, `${q}: the same question is asked again`);
      assert.doesNotMatch(said(r), /white spot|antibiotic|\d+\s*(ml|g|gram)/i, "nothing named");
    }
  }
});

// ---------- commit four: English spoken replies ----------

import { checkLinkEn, checkTurn, LINK_EN_FALLBACK, type TurnRule } from "../brain/turn.ts";

test("the AI's English linking sentence passes the same checks as its Telugu one, or a plain acknowledgement is used", () => {
  for (const ok of ["Oh, I see.", "Okay, you said the prawns are dying.", "I understand, the feed was left over."]) assert.equal(checkLinkEn(ok), null, ok);
  for (const [bad, why] of [
    ["Oxygen is 2.8, that is low.", "number"], ["You gave twenty kilos.", "number"], ["Okay, the west pond.", "pond"],
    ["Give them some antibiotics.", "medicine"], ["It may be white spot.", "medicine"], ["Is it bad?", "question"],
    ["The pond looks healthy.", "health"], ["This is urgent.", "health"], ["Use a probiotic dose.", "medicine"],
  ] as const) assert.equal(checkLinkEn(bad), why, bad);
  const notes: TurnRule[] = [];
  const t = { kind: "problem", pond: "pond-2", symptoms: ["mortality"], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh no, it may be white spot." } as const;
  const c = checkTurn(t as never, "pond two prawns are dying", ctx.ponds, ctx, notes);
  assert.deepEqual(c.link, { te: "అయ్యో, అర్థమైంది.", en: LINK_EN_FALLBACK }, "the Telugu line is kept; the English one is replaced");
  assert.ok(notes.includes("link_en_failed"));
  const good = checkTurn({ ...t, linkEn: "Oh, I see." } as never, "pond two prawns are dying", ctx.ponds, ctx, []);
  assert.deepEqual(good.link, { te: "అయ్యో, అర్థమైంది.", en: "Oh, I see." });
});
