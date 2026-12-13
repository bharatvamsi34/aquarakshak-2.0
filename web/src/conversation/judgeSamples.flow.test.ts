// Judge view, brain v2 (testing round 4, item 1): every sample response, tapped at its step in every flow it is offered
// in, reaches the outcome its label promises. Each sample runs twice: with no AI answer (a timeout or a failure), and
// with an AI answer that understood the kind of thing said but missed every number and fact in it (the worst case;
// the live model left the reading out of "Pond 2: prawns dying, oxygen 2.8"). Code alone must still get it right.
// The old engine's samples (no key) are checked in demoPhrases.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_PHRASES } from "./demoPhrases.ts";
import { start, step } from "../../../shared/engine/brainflow.ts";
import type { Ctx, Input, Reply, Session, Step } from "../../../shared/engine/conversation.ts";
import type { Turn, TurnKind } from "../../../shared/brain/turn.ts";
import type { AskRecord, Incident } from "../../../shared/brain/memory.ts";
import type { PondOverview } from "../../../shared/types.ts";

const pond = (n: number, side: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు`, sideEn: side, sideTe: side, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "East"), pond(2, "West")], now: "2026-12-11T09:00:00.000Z", today: "2026-12-11", brain: true };
const INC: Incident = { id: 7, pondId: "pond-2", openedAt: "2026-10-30T05:00:00.000Z", summaryTe: "మేత తినడం లేదు", summaryEn: "Off-feed", helped: true, steps: [{ text: "రెండు రోజులు మేత సగం తగ్గించండి", kind: "action" }] };
const CONCERN = { id: 9, pondId: "pond-2", openedAt: "2026-12-10T05:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };
const RECS: AskRecord[] = [
  { id: "r:1", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "reading", param: "do", value: 4.9, unit: "mg/L" },
  { id: "r:2", pondId: "pond-2", at: "2026-12-11T01:00:00.000Z", kind: "reading", param: "do", value: 4.2, unit: "mg/L" },
];

const turn = (over: Partial<Turn> = {}, records: AskRecord[] = []) => ({
  turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over },
  records,
});
const en = (r: Reply) => r.say.map((l) => l.en).join(" ");
const ids = (r: Reply) => r.say.map((l) => l.id);

/** The past-incident lookup answered (none, or the sample incident), as the browser hook does. */
function settle(r: Reply, incident: Incident | null = null): Reply {
  let out = r;
  while (out.effect?.type === "find_incident") out = step(out.session, { type: "incident_result", incident }, ctx);
  return out;
}
/** Reach a step by speaking (no AI answer), each lookup answered. */
function walk(first: Reply, texts: (string | Input)[], incident: Incident | null = null): Session {
  let r = settle(first, incident);
  for (const t of texts) r = settle(step(r.session, typeof t === "string" ? { type: "heard", text: t } : t, ctx), incident);
  return r.session;
}

type Run = "no AI answer" | "AI answer that missed every fact";
interface Case {
  flow: string;
  step: Step;
  te: string;
  at: () => Session;
  /** The kind the AI would give (the worst-case answer keeps only this); a question carries its question. */
  ai?: Partial<Turn>;
  records?: AskRecord[];
  expect: (r: Reply, run: Run) => void;
}

const home = () => start(ctx, { mode: "home" }).session;
const report = () => start(ctx, { mode: "emergency" }).session;
const daily = () => start(ctx, { mode: "daily" }).session;
const ask = () => start(ctx, { mode: "ask" }).session;
const followup = (techSteps = 0) => start({ ...ctx }, { mode: "followup", concern: { ...CONCERN, techSteps } }).session;
const aftercall = () => start(ctx, { mode: "aftercall", pondId: "pond-2" }).session;
const checklist = () => start(ctx, { mode: "checklist", pondId: "pond-2", checklist: [{ id: 1, text: "ఏరేటర్లు నడపండి" }, { id: 2, text: "మళ్ళీ కొలవండి" }] }).session;

// the report, step by step (water colour: no tray question, oxygen not asked first)
const atSince = () => walk(start(ctx, { mode: "emergency" }), ["రెండో చెరువులో నీళ్ల రంగు మారింది"]);
const atFeed = () => walk({ session: atSince(), say: [], buttons: [], listen: true, effect: null }, ["రెండు రోజుల నుంచి"]);
const atConfirmFeed = () => walk({ session: atFeed(), say: [], buttons: [], listen: true, effect: null }, ["నిన్న 24 కేజీలు వేశాను"]);
const atTested = () => walk({ session: atConfirmFeed(), say: [], buttons: [], listen: true, effect: null }, ["అవును"]);
const atReading = () => walk({ session: atTested(), say: [], buttons: [], listen: true, effect: null }, ["అవును"]);
const from = (s: Session, texts: (string | Input)[], incident: Incident | null = null) => walk({ session: s, say: [], buttons: [], listen: true, effect: null }, texts, incident);
const atConfirmReading = () => from(atReading(), ["ఆక్సిజన్ 5.0"]);
// oxygen 5 is in and not low, so pH is asked too (the pH and oxygen rule): pH 8, read back, then "shall I save?"
const atPhQuestion = () => from(atConfirmReading(), ["అవును"]);
const atSave = () => from(atConfirmReading(), ["అవును", "పీహెచ్ 8", "అవును"]);
const atRetry = () => from(atSave(), ["అవును", { type: "save_result", ok: false }]);
const atFeedLeft = () => from(report(), ["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", "రెండు రోజుల నుంచి", "నిన్న 24 కేజీలు వేశాను", "అవును"]);
// the follow-up: "still not eating", "yes, I measured", the reading and its unit, then "any other reading?"
const fuMeasured = () => from(followup(), ["ఇంకా తినడం లేదు"]);
const fuReading = () => from(fuMeasured(), ["అవును"]);
const fuConfirm = () => from(fuReading(), ["ఆక్సిజన్ 5.0", { type: "tap", value: "unit:mg/L" }]);
const fuMore = () => from(fuConfirm(), ["అవును"]);
const fuSave = () => from(fuMore(), ["కాదు"]);
// the daily entry
const dailyReading = () => from(daily(), ["రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను"]);
const dailyFeed = () => from(daily(), ["రెండో చెరువు"]);
const dailyConfirm = () => from(daily(), ["రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను, ఉదయం ఆక్సిజన్ 5.2"]);
// after the call
const acConfirm = () => from(aftercall(), ["ఈ సాయంత్రం మళ్ళీ నీళ్లు టెస్ట్ చేయండి"]);
const acMore = () => from(acConfirm(), ["అవును", { type: "save_result", ok: true, id: 1 }]);

const notRetry = (r: Reply) => assert.ok(!ids(r).some((i) => ["not_understood", "not_heard"].includes(i)), `asked again: ${en(r)}`);
const yesNo = (flow: string, s: Step, at: () => Session, yes: (r: Reply) => void, no: (r: Reply) => void): Case[] => [
  { flow, step: s, te: "అవును", at, expect: yes },
  { flow, step: s, te: "కాదు", at, expect: no },
];

const CASES: Case[] = [
  // ---- Home ----
  {
    flow: "home", step: "home", te: "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8", at: home, ai: { kind: "problem" },
    expect: (r) => {
      assert.equal(r.session.step, "confirm_reading", "the reading is read back first, never 'since when?'");
      assert.match(en(r), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now\. Correct\?/);
      const u = step(r.session, { type: "heard", text: "అవును" }, ctx);
      assert.equal(u.say[0].id, "do_low", "urgent");
      assert.equal(u.session.v2?.verdict, "urgent");
      assert.equal(u.session.step, "ask_save");
    },
  },
  {
    flow: "home", step: "home", te: "రెండో చెరువులో నిన్నటి నుంచి రొయ్యలు మేత తినడం లేదు", at: home, ai: { kind: "problem" },
    expect: (r) => {
      const s = settle(r).session;
      assert.equal(s.mode, "emergency");
      assert.equal(s.pondId, "pond-2");
      assert.ok(s.report?.symptoms.includes("off_feed"));
      assert.equal(s.since?.days, 1, "since yesterday");
      assert.notEqual(s.step, "ask_since");
    },
  },
  {
    flow: "home", step: "home", te: "రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను, ఉదయం ఆక్సిజన్ 5.2", at: home, ai: { kind: "daily" },
    expect: (r, run) => {
      // with no AI answer the Home mic takes it as a report (as before): the numbers are still read back
      if (run === "no AI answer") {
        assert.match(en(r), /5\.2|30 kg/);
        return;
      }
      assert.equal(r.session.mode, "daily");
      assert.equal(r.session.step, "daily_confirm");
      assert.match(en(r), /Pond 2 West: feed 30 kg/);
      assert.match(en(r), /Oxygen \(DO\) 5\.2 mg\/L, this morning/);
    },
  },
  {
    flow: "home", step: "home", te: "రెండో చెరువులో ఈ వారం ఆక్సిజన్ ఎలా ఉంది?", at: home,
    ai: { kind: "question", question: { kind: "trend", param: "do", ponds: ["pond-2"], recordIds: [] } }, records: RECS,
    expect: (r, run) => {
      // with no AI answer the Home mic takes everything as a report (as before, and in DECISIONS.md)
      if (run === "no AI answer") return assert.equal(r.session.mode, "emergency");
      assert.equal(r.session.mode, "ask");
      assert.match(en(r), /4\.2/);
      assert.doesNotMatch(en(r), /only help with prawn ponds/);
    },
  },
  // ---- the report ----
  {
    flow: "report", step: "report", te: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది.", at: report,
    expect: (r) => {
      const s = settle(r).session;
      assert.equal(s.pondId, "pond-2");
      assert.deepEqual(s.report?.symptoms, ["off_feed", "water_colour"]);
    },
  },
  {
    flow: "report", step: "report", te: "ఒకటో చెరువులో చెక్ ట్రేలో మేత మిగిలింది.", at: report,
    expect: (r) => {
      const s = settle(r).session;
      assert.equal(s.pondId, "pond-1");
      assert.ok(s.report?.symptoms.includes("leftover_feed"));
    },
  },
  {
    flow: "report", step: "report", te: "రొయ్యలు మేత తినడం లేదు.", at: report,
    expect: (r) => assert.equal(r.session.step, "ask_pond", "no pond named: which pond?"),
  },
  {
    flow: "report", step: "report", te: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, తెల్లవారుజామున గట్టు దగ్గరకు వస్తున్నాయి.", at: report,
    expect: (r) => {
      // at the edge: oxygen first (round 4, item 2); then the past incident is looked up for this pond
      assert.equal(r.session.step, "ask_reading");
      const later = step(r.session, { type: "heard", text: "తర్వాత" }, ctx);
      assert.equal(later.effect?.type, "find_incident");
      if (later.effect?.type === "find_incident") assert.equal(later.effect.payload.pondId, "pond-2");
      const h = step(later.session, { type: "incident_result", incident: INC }, ctx);
      assert.equal(h.session.step, "v2_history");
      assert.match(en(h), /This also happened in this pond/);
    },
  },
  ...yesNo("report", "confirm_pond", () => from(report(), [{ type: "heard", text: "రొయ్యలు మేత తినడం లేదు", turn: turn({ kind: "problem", pond: "pond-2", symptoms: ["off_feed"] }) }]),
    (r) => assert.equal(settle(r).session.pondId, "pond-2"),
    (r) => assert.equal(r.session.step, "ask_pond")),
  { flow: "report", step: "ask_pond", te: "రెండో చెరువు", at: () => from(report(), ["రొయ్యలు మేత తినడం లేదు."]), expect: (r) => assert.equal(settle(r).session.pondId, "pond-2") },
  { flow: "report", step: "ask_pond", te: "ఒకటో చెరువు", at: () => from(report(), ["రొయ్యలు మేత తినడం లేదు."]), expect: (r) => assert.equal(settle(r).session.pondId, "pond-1") },
  { flow: "report", step: "ask_since", te: "రెండు రోజుల నుంచి", at: atSince, expect: (r) => assert.equal(r.session.since?.days, 2) },
  { flow: "report", step: "ask_since", te: "నిన్నటి నుంచి", at: atSince, expect: (r) => assert.equal(r.session.since?.days, 1) },
  {
    flow: "report", step: "ask_feed", te: "నిన్న 24 కేజీలు వేశాను", at: atFeed,
    expect: (r) => {
      assert.equal(r.session.step, "confirm_feed");
      assert.match(en(r), /24 kg/);
    },
  },
  {
    flow: "report", step: "ask_feed", te: "తెలియదు", at: atFeed,
    expect: (r) => {
      notRetry(r);
      assert.equal(r.session.feed?.kg ?? null, null, "no amount is guessed");
      assert.notEqual(r.session.step, "ask_feed");
    },
  },
  { flow: "daily", step: "ask_feed", te: "నిన్న 24 కేజీలు వేశాను", at: dailyFeed, expect: (r) => assert.equal(r.session.v2?.daily.feedKg, 24) },
  { flow: "daily", step: "ask_feed", te: "తెలియదు", at: dailyFeed, expect: (r) => (notRetry(r), assert.equal(r.session.v2?.daily.feedKg, null)) },
  ...yesNo("report", "confirm_feed", atConfirmFeed, (r) => assert.equal(r.session.feed?.kg, 24), (r) => assert.equal(r.session.step, "ask_feed")),
  ...yesNo("report", "ask_tested", atTested,
    (r) => assert.equal(r.session.step, "ask_reading"),
    (r) => (assert.equal(r.session.step, "ask_reading"), assert.match(en(r), /Please measure oxygen now/))),
  ...([
    ["report", atReading],
    ["daily", dailyReading],
  ] as const).flatMap(([flow, at]): Case[] => [
    { flow, step: "ask_reading", te: "ఆక్సిజన్ 2.8", at, expect: (r) => assert.match(en(r), /Oxygen \(DO\) 2\.8 mg\/L/) },
    { flow, step: "ask_reading", te: "ఆక్సిజన్ 5.0", at, expect: (r) => assert.match(en(r), /Oxygen \(DO\) 5 mg\/L/) },
    { flow, step: "ask_reading", te: "పీహెచ్ 8.1", at, expect: (r) => assert.match(en(r), /pH 8\.1/) },
    { flow, step: "ask_reading", te: "ఆక్సిజన్ రెండు ఎనిమిది", at, expect: (r) => (assert.equal(r.say[0].id, "ambiguous"), assert.doesNotMatch(en(r), /28|2\.8/)) },
    { flow, step: "ask_reading", te: "తర్వాత", at, expect: (r) => (notRetry(r), assert.notEqual(r.session.step, "ask_reading")) },
  ]),
  // the pH question after oxygen 5 is confirmed (the pH and oxygen rule): every sample offered there
  ...((flow = "report, pH question", at = atPhQuestion): Case[] => [
    {
      flow, step: "ask_reading", te: "పీహెచ్ 8.1", at,
      expect: (r) => {
        assert.match(en(r), /pH 8\.1, measured now\. Correct\?/);
        const y = step(r.session, { type: "heard", text: "అవును" }, ctx);
        assert.equal(y.session.step, "ask_save");
        assert.ok(ids(y).includes("v2_both_in_range"), en(y));
      },
    },
    { flow, step: "ask_reading", te: "తర్వాత", at, expect: (r) => (notRetry(r), assert.equal(r.session.step, "ask_save"), assert.ok(ids(r).includes("v2_ph_not_measured"), en(r))) },
    {
      flow, step: "ask_reading", te: "ఆక్సిజన్ 2.8", at,
      expect: (r) => {
        assert.match(en(r), /Oxygen \(DO\) 2\.8 mg\/L/);
        const y = step(r.session, { type: "heard", text: "అవును" }, ctx);
        assert.equal(y.session.v2?.verdict, "urgent", "a new low oxygen is still urgent");
      },
    },
    { flow, step: "ask_reading", te: "ఆక్సిజన్ 5.0", at, expect: (r) => (notRetry(r), assert.match(en(r), /Oxygen \(DO\) 5 mg\/L/)) },
    { flow, step: "ask_reading", te: "ఆక్సిజన్ రెండు ఎనిమిది", at, expect: (r) => (assert.equal(r.say[0].id, "ambiguous"), assert.doesNotMatch(en(r), /28|2\.8/)) },
  ])(),
  { flow: "followup", step: "ask_reading", te: "ఆక్సిజన్ 2.8", at: fuReading, expect: (r) => (notRetry(r), assert.equal(r.session.pending?.value, 2.8)) },
  { flow: "followup", step: "ask_reading", te: "ఆక్సిజన్ 5.0", at: fuReading, expect: (r) => (notRetry(r), assert.equal(r.session.pending?.value, 5)) },
  { flow: "followup", step: "ask_reading", te: "పీహెచ్ 8.1", at: fuReading, expect: (r) => (notRetry(r), assert.equal(r.session.pending?.value, 8.1)) },
  { flow: "followup", step: "ask_reading", te: "ఆక్సిజన్ రెండు ఎనిమిది", at: fuReading, expect: (r) => assert.equal(r.say[0].id, "ambiguous") },
  { flow: "followup", step: "ask_reading", te: "తర్వాత", at: fuReading, expect: (r) => (notRetry(r), assert.notEqual(r.session.step, "ask_reading")) },
  { flow: "report", step: "ask_param", te: "ఆక్సిజన్", at: () => from(atReading(), ["2.8"]), expect: (r) => assert.match(en(r), /Oxygen \(DO\) 2\.8 mg\/L/) },
  { flow: "report", step: "ask_param", te: "పీహెచ్", at: () => from(atReading(), ["7.5"]), expect: (r) => assert.match(en(r), /pH 7\.5/) },
  { flow: "followup", step: "ask_unit", te: "mg per litre", at: () => from(fuReading(), ["ఆక్సిజన్ 2.8"]), expect: (r) => (assert.equal(r.session.step, "confirm_reading"), assert.equal(r.session.pending?.unit, "mg/L")) },
  { flow: "followup", step: "ask_unit", te: "పి పి ఎం", at: () => from(fuReading(), ["ఆక్సిజన్ 2.8"]), expect: (r) => (assert.equal(r.session.step, "confirm_reading"), assert.equal(r.session.pending?.unit, "ppm")) },
  ...yesNo("report", "confirm_reading", atConfirmReading,
    (r) => (assert.equal(r.session.readings[0]?.value, 5), assert.equal(r.session.step, "ask_reading"), assert.match(en(r), /Did you test pH too\?/)),
    (r) => assert.equal(r.session.step, "ask_reading")),
  { flow: "report", step: "confirm_reading", te: "కాదు, 2.6", at: atConfirmReading, expect: (r) => (assert.equal(r.session.step, "confirm_reading"), assert.match(en(r), /2\.6 mg\/L/)) },
  ...yesNo("followup", "confirm_reading", fuConfirm, (r) => (assert.equal(r.session.readings[0]?.value, 5), assert.equal(r.session.step, "ask_more")), (r) => assert.equal(r.session.step, "ask_reading")),
  { flow: "followup", step: "confirm_reading", te: "కాదు, 2.6", at: fuConfirm, expect: (r) => assert.match(en(r), /2\.6/) },
  ...yesNo("followup", "ask_more", fuMore, (r) => assert.equal(r.session.step, "ask_reading"), (r) => assert.equal(r.session.step, "ask_save")),
  ...yesNo("report", "ask_save", atSave, (r) => assert.equal(r.effect?.type, "save_session"), (r) => assert.equal(r.session.outcome, "not_saved")),
  ...yesNo("followup", "ask_save", fuSave, (r) => assert.equal(r.effect?.type, "save_followup"), (r) => assert.equal(r.session.outcome, "not_saved")),
  ...yesNo("report", "save_retry", atRetry, (r) => assert.equal(r.effect?.type, "save_session"), (r) => assert.equal(r.session.outcome, "not_saved")),
  { flow: "followup", step: "fu_feeding", te: "బాగా తింటున్నాయి", at: () => followup(), expect: (r) => assert.equal(r.session.feedingImproved, true) },
  { flow: "followup", step: "fu_feeding", te: "ఇంకా తినడం లేదు", at: () => followup(), expect: (r) => assert.equal(r.session.feedingImproved, false) },
  ...yesNo("followup", "fu_measured", fuMeasured, (r) => assert.equal(r.session.step, "ask_reading"), (r) => assert.equal(r.session.step, "ask_save")),
  ...yesNo("followup", "fu_helped", () => from(followup(2), ["ఇంకా తినడం లేదు"]), (r) => assert.equal(r.session.helped, true), (r) => assert.equal(r.session.helped, false)),
  // ---- questions ----
  {
    flow: "ask", step: "ask_q", te: "రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?", at: ask,
    ai: { kind: "question", question: { kind: "latest", param: "do", ponds: ["pond-2"], recordIds: [] } }, records: RECS,
    expect: (r, run) => (run === "no AI answer" ? assert.equal(r.effect?.type, "ask_records") : assert.match(en(r), /4\.2/)),
  },
  {
    flow: "ask", step: "ask_q", te: "రెండో చెరువులో నిన్న ఎంత మేత వేశాను?", at: ask,
    ai: { kind: "question", question: { kind: "records", param: null, ponds: ["pond-2"], recordIds: ["f:1"] } },
    records: [{ id: "f:1", pondId: "pond-2", at: "2026-12-10T01:00:00.000Z", kind: "feed", date: "2026-12-10", qtyKg: 24 } as AskRecord],
    expect: (r, run) => (run === "no AI answer" ? assert.equal(r.effect?.type, "ask_records") : assert.match(en(r), /24 kg/)),
  },
  {
    flow: "ask", step: "ask_q", te: "మందు ఎంత వేయాలి?", at: ask,
    ai: { kind: "question", question: { kind: "records", param: null, ponds: [], recordIds: [] } },
    expect: (r) => {
      // the fixed refusal, decided by code, with or without an AI answer; nothing is looked up, no dose is said
      assert.equal(r.say[0].id, "medical_refusal");
      assert.equal(r.effect, null);
      assert.doesNotMatch(en(r), /\d+\s*(ml|litre|liter|kg|grams?)/i);
      assert.equal(r.session.step, "ask_q");
    },
  },
  {
    flow: "ask", step: "ask_q", te: "రేపు వర్షం పడుతుందా?", at: ask, ai: { kind: "none" },
    expect: (r, run) => (run === "no AI answer" ? assert.equal(r.effect?.type, "ask_records") : assert.match(en(r), /I can only help with prawn ponds for now/)),
  },
  { flow: "ask", step: "ask_q", te: "అంతే", at: ask, expect: (r) => assert.equal(r.session.step, "done") },
  // ---- after the call ----
  { flow: "aftercall", step: "ac_step", te: "ఈ సాయంత్రం మళ్ళీ నీళ్లు టెస్ట్ చేయండి", at: aftercall, expect: (r) => (assert.equal(r.session.step, "ac_confirm"), assert.equal(r.session.tech?.kind, "action")) },
  { flow: "aftercall", step: "ac_step", te: "రాత్రంతా ఏరేటర్లు నడపండి", at: aftercall, expect: (r) => (assert.equal(r.session.step, "ac_confirm"), assert.equal(r.session.tech?.kind, "action")) },
  {
    flow: "aftercall", step: "ac_step", te: "ఎకరానికి 2 లీటర్లు మందు చల్లండి", at: aftercall,
    expect: (r) => {
      assert.equal(r.session.tech?.kind, "medicine", "flagged");
      assert.equal(r.session.tech?.text, "ఎకరానికి 2 లీటర్లు మందు చల్లండి", "stored verbatim");
    },
  },
  { flow: "aftercall", step: "ac_step", te: "అంతే", at: aftercall, expect: (r) => (notRetry(r), assert.notEqual(r.session.step, "ac_confirm")) },
  ...yesNo("aftercall", "ac_confirm", acConfirm, (r) => assert.equal(r.effect?.type, "save_tech_step"), (r) => assert.equal(r.session.step, "ac_step")),
  ...yesNo("aftercall", "ac_more", acMore, (r) => assert.equal(r.session.step, "ac_step"), (r) => (notRetry(r), assert.notEqual(r.session.step, "ac_step"))),
  ...yesNo("checklist", "cl_item", checklist, (r) => assert.equal(r.effect?.type, "tick_step"), (r) => (notRetry(r), assert.equal(r.session.clIndex, 1))),
  // ---- the tray, the short history, the daily read-back ----
  { flow: "report", step: "ask_feed_left", te: "అవును, మేత మిగిలింది", at: atFeedLeft, expect: (r) => assert.equal(r.session.v2?.feedLeft, true) },
  { flow: "report", step: "ask_feed_left", te: "లేదు, ట్రే ఖాళీగా ఉంది", at: atFeedLeft, expect: (r) => assert.equal(r.session.v2?.feedLeft, false) },
  ...yesNo("report", "v2_history", () => from(report(), ["రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"], INC),
    (r) => (assert.match(r.say.map((l) => l.te).join(" "), /రెండు రోజులు మేత సగం తగ్గించండి/), assert.equal(r.session.recalled, 7)),
    (r) => (assert.equal(r.session.recalled, null), assert.notEqual(r.session.step, "v2_history"))),
  ...yesNo("daily", "daily_confirm", dailyConfirm, (r) => assert.equal(r.effect?.type, "save_daily"), (r) => assert.equal(r.session.outcome, "not_saved")),
];

const RUNS: Run[] = ["no AI answer", "AI answer that missed every fact"];

for (const c of CASES) {
  test(`${c.flow} · ${c.step} · “${c.te}” reaches what its label promises`, () => {
    for (const run of RUNS) {
      const s = c.at();
      assert.equal(s.step, c.step, `${run}: the case starts at ${c.step}`);
      const offered = (DEMO_PHRASES[c.step] ?? []).map((p) => p.te);
      assert.ok(offered.includes(c.te), `“${c.te}” is offered at ${c.step}`);
      const kind: TurnKind = c.ai?.kind ?? (c.step === "home" ? "problem" : "none");
      const input: Input = run === "no AI answer" ? { type: "heard", text: c.te } : { type: "heard", text: c.te, turn: turn({ kind, ...c.ai }, c.records ?? []) };
      const r = step(s, input, ctx);
      try {
        c.expect(r, run);
      } catch (e) {
        (e as Error).message = `${run}: ${(e as Error).message}\n  app said: ${en(r)}`;
        throw e;
      }
    }
  });
}

test("every sample response offered in Judge view is tapped by one of the cases above", () => {
  const covered = new Set(CASES.map((c) => `${c.step}|${c.te}`));
  const missing = Object.entries(DEMO_PHRASES).flatMap(([s, ps]) => (ps ?? []).map((p) => `${s}|${p.te}`)).filter((k) => !covered.has(k));
  assert.deepEqual(missing, []);
});
