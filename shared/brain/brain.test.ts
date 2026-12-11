// The AI brain's understanding as the engine uses it: every check is in code, and no model is needed here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, step, type Ctx, type Input, type Reply, type Session } from "../engine/conversation.ts";
import type { PondOverview } from "../types.ts";
import { checkUnderstood, combineYesNo, parseUnderstood, type RuleCode, type Understood } from "./understanding.ts";
import { skipModel } from "./gate.ts";
import { explainBrain } from "./explain.ts";

const pond = (n: number, side: string, sideTe: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true, lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "East", "తూర్పు"), pond(2, "West", "పడమర")], now: "2026-11-28T13:10:00.000Z", today: "2026-11-28" };

const NONE: Understood = { pond: null, symptoms: [], param: null, reading: null, unit: null, yesNo: null };
const u = (over: Partial<Understood>): Understood => ({ ...NONE, ...over });
const heard = (text: string, understood?: Partial<Understood>): Input =>
  understood ? { type: "heard", text, understood: u(understood) } : { type: "heard", text };

function run(inputs: Input[], first = start(ctx)): Reply[] {
  const out = [first];
  let s: Session = first.session;
  for (const i of inputs) {
    const r = step(s, i, ctx);
    out.push(r);
    s = r.session;
  }
  return out;
}
const last = (rs: Reply[]) => rs[rs.length - 1];
const said = (r: Reply) => r.say.map((l) => l.en).join(" ");

/** Pond 2, up to "Pond 2: Oxygen 2.8 mg/L ... Correct?" */
const TO_CONFIRM_READING: Input[] = [
  heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"),
  heard("అవును"),
  heard("రెండు రోజుల నుంచి"),
  heard("తెలియదు"),
  heard("అవును"),
  heard("ఆక్సిజన్ 2.8 mg per litre"),
];
const atConfirm = () => {
  const rs = run(TO_CONFIRM_READING);
  const r = last(rs);
  assert.equal(r.session.step, "confirm_reading");
  assert.equal(r.session.pending?.value, 2.8);
  return r.session;
};

// ---------- the shape check ----------

test("only the exact JSON shape, with our own enums, is accepted", () => {
  assert.deepEqual(parseUnderstood(NONE), NONE);
  assert.equal(parseUnderstood({ ...NONE, confidence: 0.9 }), null, "no extra fields, and no confidence score");
  assert.equal(parseUnderstood({ ...NONE, param: "nitrite" }), null);
  assert.equal(parseUnderstood({ ...NONE, unit: "kg" }), null);
  assert.equal(parseUnderstood({ ...NONE, yesNo: "maybe" }), null);
  assert.equal(parseUnderstood({ ...NONE, reading: "2.8" }), null);
  assert.equal(parseUnderstood({ ...NONE, symptoms: ["white_spot"] }), null);
  assert.equal(parseUnderstood("yes"), null);
});

// ---------- the code checks ----------

test("a pond that is not one of this farmer's ponds is rejected", () => {
  const notes: RuleCode[] = [];
  const out = checkUnderstood(u({ pond: "pond-9" }), "తొమ్మిదో చెరువు", ctx.ponds, notes);
  assert.equal(out.pond, null);
  assert.deepEqual(notes, ["pond_unknown"]);
});

test("a number the farmer did not say is rejected", () => {
  const notes: RuleCode[] = [];
  assert.equal(checkUnderstood(u({ reading: 3.8 }), "ఆక్సిజన్ 2.8", ctx.ponds, notes).reading, null);
  assert.deepEqual(notes, ["number_not_said"]);
  assert.equal(checkUnderstood(u({ reading: 28 }), "twenty eight", ctx.ponds, []).reading, 28, "spoken words count as said");
  assert.equal(checkUnderstood(u({ reading: 2.8 }), "రెండు పాయింట్ ఎనిమిది", ctx.ponds, []).reading, 2.8);
});

test("a weak yes never confirms, whatever the model says", () => {
  for (const model of ["yes", "no", null, undefined] as const) {
    const notes: RuleCode[] = [];
    assert.equal(combineYesNo("weak_yes", model, true, notes), "weak_yes");
    assert.deepEqual(notes, ["weak_yes"]);
  }
});

test("the model's yes alone cannot confirm a save or a number; its no can stop one", () => {
  const notes: RuleCode[] = [];
  assert.equal(combineYesNo(null, "yes", true, notes), "weak_yes");
  assert.deepEqual(notes, ["model_yes_needs_clear_yes"]);
  assert.equal(combineYesNo(null, "yes", false, []), "yes", "fine where nothing is saved, such as 'did you test?'");
  assert.equal(combineYesNo(null, "no", true, []), "no");
  assert.equal(combineYesNo("yes", "no", true, []), null, "disagreement: ask again");
  assert.equal(combineYesNo("yes", undefined, true, []), "yes", "no model: our own reading, as before");
});

// ---------- the engine with the model's understanding ----------

test("'హా అండి' with the model saying yes does not confirm the reading", () => {
  const s = atConfirm();
  const r = step(s, heard("హా అండి", { yesNo: "yes" }), ctx);
  assert.equal(r.session.step, "confirm_reading");
  assert.equal(r.session.readings.length, 0);
  assert.match(said(r), /say 'yes'.*clearly/);
  assert.deepEqual(r.trace?.rules, ["weak_yes"]);
});

test("'హా అండి' with the model saying yes does not save", () => {
  const rs = run([...TO_CONFIRM_READING, heard("అవును"), heard("లేదు")]);
  const s = last(rs).session;
  assert.equal(s.step, "ask_save");
  const r = step(s, heard("హా అండి", { yesNo: "yes" }), ctx);
  assert.equal(r.effect, null);
  assert.equal(r.session.step, "ask_save");
  // and a model yes with no yes word at all does not save either
  const r2 = step(s, heard("పెట్టేయ్", { yesNo: "yes" }), ctx);
  assert.equal(r2.effect, null);
  assert.deepEqual(r2.trace?.rules, ["model_yes_needs_clear_yes"]);
});

test("'కాదు, 2.6' is a correction: the new number is read back, nothing is confirmed", () => {
  const s = atConfirm();
  const r = step(s, heard("కాదు, 2.6", { yesNo: "no", reading: 2.6 }), ctx);
  assert.equal(r.session.step, "confirm_reading");
  assert.equal(r.session.pending?.value, 2.6);
  assert.equal(r.session.pending?.param, "do");
  assert.equal(r.session.pending?.unit, "mg/L", "the unit already confirmed is kept");
  assert.equal(r.session.readings.length, 0);
  assert.match(said(r), /2\.6/);
});

test("'అవును, రెండో చెరువే' keeps both the yes and the pond", () => {
  const rs = run([heard("రొయ్యలు మేత తినడం లేదు")], start(ctx, { pondId: "pond-2" }));
  assert.equal(last(rs).session.step, "confirm_pond");
  const r = step(last(rs).session, heard("అవును, రెండో చెరువే", { yesNo: "yes", pond: "pond-2" }), ctx);
  assert.equal(r.session.pondId, "pond-2");
  assert.equal(r.session.step, "ask_since");
});

test("a pond pointer for a pond this farmer does not have is ignored, and the parser decides", () => {
  const r = step(start(ctx).session, heard("చెరువులో రొయ్యలు మేత తినడం లేదు", { pond: "pond-7", symptoms: ["off_feed"] }), ctx);
  assert.equal(r.session.step, "ask_pond", "no pond was named, so the app asks which one");
  assert.equal(r.session.candidatePondId, null);
  assert.deepEqual(r.trace?.rules, ["pond_unknown"]);
});

test("the model's mixed-language reading of a report is used, then confirmed by the farmer", () => {
  // our parser has no "tank ... colour మారింది" variant; the model's labels fill the gap
  const r = step(start(ctx).session, heard("రెండో tank లో నీళ్ల colour మారింది", { pond: "pond-2", symptoms: ["water_colour"] }), ctx);
  assert.equal(r.session.step, "confirm_pond");
  assert.equal(r.session.candidatePondId, "pond-2");
  assert.deepEqual(r.session.report?.symptoms, ["water_colour"]);
});

test("an invented number falls back to the parser's own reading", () => {
  const rs = run(TO_CONFIRM_READING.slice(0, 5));
  const r = step(last(rs).session, heard("ఆక్సిజన్ 2.8", { param: "do", reading: 3.8 }), ctx);
  assert.equal(r.session.pending?.value, 2.8);
  assert.deepEqual(r.trace?.rules, ["number_not_said"]);
});

test("a number that could be read two ways is asked again, even if the model picks one", () => {
  const rs = run(TO_CONFIRM_READING.slice(0, 5));
  const r = step(last(rs).session, heard("ఆక్సిజన్ రెండు ఎనిమిది", { param: "do", reading: 2 }), ctx);
  assert.notEqual(r.session.step, "confirm_reading");
  assert.equal(r.session.pending?.value ?? null, null);
  assert.deepEqual(r.trace?.rules, ["ambiguous_number"]);
});

test("a badly shaped understanding is ignored, and the reply is the parser's", () => {
  const s = atConfirm();
  const bad = step(s, { type: "heard", text: "అవును", understood: { yesNo: "yes", confidence: 1 } }, ctx);
  const plain = step(s, heard("అవును"), ctx);
  assert.equal(bad.session.step, plain.session.step);
  assert.deepEqual(bad.session.readings, plain.session.readings);
  assert.deepEqual(bad.trace?.rules, ["bad_shape"]);
});

test("after the call, the model's understanding is never used: the technician's words are kept as said", () => {
  const first = start(ctx, { mode: "aftercall", pondId: "pond-2" });
  const r = step(first.session, heard("రాత్రి ఏరేటర్లు నడపండి", { yesNo: "no" }), ctx);
  assert.equal(r.session.step, "ac_confirm");
  assert.equal(r.session.tech?.text, "రాత్రి ఏరేటర్లు నడపండి");
  assert.equal(r.trace, undefined);
});

test("with no understanding, replies are exactly the parser's", () => {
  const plainRun = run(TO_CONFIRM_READING);
  assert.ok(plainRun.every((r) => r.trace === undefined));
});

// ---------- when the model is asked at all ----------

test("a plain, clear yes or no at a yes-or-no step goes straight on, with no model call", () => {
  for (const t of ["అవును", "అవునండి", "కాదు", "లేదు", "yes", "no"]) assert.equal(skipModel("confirm_reading", t, ctx.ponds), "clear_yes_no", t);
  assert.equal(skipModel("ask_save", "సరే", ctx.ponds), "clear_yes_no");
});

test("an answer with more in it, or an unclear one, goes to the model", () => {
  assert.equal(skipModel("confirm_reading", "కాదు, 2.6", ctx.ponds), null);
  assert.equal(skipModel("confirm_pond", "అవును, రెండో చెరువే", ctx.ponds), null);
  assert.equal(skipModel("confirm_reading", "హా అండి", ctx.ponds), null, "a weak yes is unclear: asked, and still never confirms");
  assert.equal(skipModel("ask_tested", "అవును ఆక్సిజన్ చూశాను", ctx.ponds), null);
  assert.equal(skipModel("report", "రొయ్యలు మేత తినడం లేదు", ctx.ponds), null);
});

test("intents, After the call and empty answers never go to the model", () => {
  assert.equal(skipModel("report", "మళ్ళీ చెప్పండి", ctx.ponds), "intent");
  assert.equal(skipModel("ac_step", "రాత్రి ఏరేటర్లు నడపండి", ctx.ponds), "step_not_used");
  assert.equal(skipModel("ask_since", "రెండు రోజుల నుంచి", ctx.ponds), "step_not_used");
  assert.equal(skipModel("report", "  ", ctx.ponds), "empty");
});

// ---------- the panel's words ----------

test("the panel says who read the answer and which rule decided", () => {
  const s = atConfirm();
  const r = step(s, heard("హా అండి", { yesNo: "yes" }), ctx);
  const e = explainBrain({ by: "model", trace: r.trace }, ctx.ponds, "gpt-6-luna");
  assert.equal(e.how, "AI brain (gpt-6-luna), then checked by code");
  assert.equal(e.understood, "Yes / no: yes");
  assert.match(e.decided, /weak yes .* never confirms/);
  const off = explainBrain({ by: "parser", why: "no_key", trace: undefined }, ctx.ponds, null);
  assert.equal(off.how, "keyword parser (AI brain: key not set)");
  assert.equal(off.understood, null);
});

test("Judge view, brain v2: the AI's answer has no per-step trace, so 'nothing it could use' is never shown (testing, item 12)", () => {
  const e = explainBrain({ by: "model", trace: undefined }, [], "gpt-6-luna");
  assert.equal(e.understood, null);
  assert.match(e.how, /AI brain \(gpt-6-luna\), then checked by code/);
});
