// Finale fix: a question about a medicine, antibiotic, drug, dose, treatment or a disease name always gets the same
// fixed refusal, decided by code before the AI is called, in "Ask about my ponds" and anywhere else a question can
// be asked. The technician-advice flow (saving what the technician said) is not blocked.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as v2 from "./brainflow.ts";
import * as old from "./conversation.ts";
import type { Ctx, Input, Session, Step } from "./conversation.ts";
import type { PondOverview } from "../types.ts";
import type { AskRecord } from "../brain/memory.ts";
import type { Turn } from "../brain/turn.ts";
import { askAnswer } from "../brain/memory.ts";
import { skipModel, skipTurn } from "../brain/gate.ts";
import { refusesMedical } from "../brain/medical.ts";
import { isTechnicianReport } from "../nlu/understand.ts";
import { INTENT_WORDS } from "../nlu/lexicon.ts";
import { FORBIDDEN_GUIDANCE_WORDS } from "../safety.ts";
import { L, line } from "../speech/lines.ts";
import { MIXED, QUESTIONS_EN, QUESTIONS_TE, REPORTS_EN, REPORTS_TE } from "./medicalQuestions.fixture.ts";
import { textForAi } from "../brain/medical.ts";
import { isMedicalRequest, withoutMedicalRequest } from "../nlu/understand.ts";
import { glossFarmer, REFUSED_GLOSS } from "../nlu/gloss.ts";
import { hasAny, normalize } from "../nlu/text.ts";

const pond = (n: number, side: string, sideTe: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-12-10T00:30:00.000Z", param: "do", value: 5.1, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-12-10", qtyKg: 24, isSample: true },
  lastConcern: null, openConcerns: 0,
} as PondOverview);
const ctx: Ctx = { ponds: [pond(1, "East", "తూర్పు"), pond(2, "West", "పడమర")], now: "2026-12-11T09:00:00.000Z", today: "2026-12-11", brain: true };
const noAi: Ctx = { ...ctx, brain: false };
const T = (over: Partial<Turn> = {}) => ({
  turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over },
  records: [] as AskRecord[],
});
const heard = (text: string, turn?: ReturnType<typeof T>): Input => ({ type: "heard", text, ...(turn ? { turn } : {}) });

const REFUSAL_EN = "I can't suggest medicines or doses. Please ask your technician. I can only help with your ponds' records.";
const REFUSAL_TE = "నేను మందులు లేదా డోసులు సూచించలేను. దయచేసి మీ టెక్నీషియన్‌ను అడగండి. నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే సహాయం చేయగలను.";

const ALL = [...QUESTIONS_EN, ...QUESTIONS_TE];

const ASK_STEPS: Step[] = ["home", "ask_q", "report", "ask_since", "ask_feed", "ask_reading", "daily_confirm", "fu_feeding", "fu_measured", "ask_more", "ask_save"];

test("the refusal: one fixed line, in English and Telugu, with no recorded clip (the old clip said the old sentence)", () => {
  const l = line(L.medical);
  assert.equal(l.id, "medical_refusal");
  assert.equal(l.en, REFUSAL_EN);
  assert.equal(l.te, REFUSAL_TE);
  assert.ok(l.parts.every((p) => !p.clip), "spoken by the Telugu voice, never by a recording of the old line");
  // the refusal names no medicine, disease or treatment itself
  for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!l.en.toLowerCase().includes(w.toLowerCase()) && !l.te.includes(w), w);
});

test("the app's forbidden words are all refused, English and Telugu, singular and plural", () => {
  const words = INTENT_WORDS.medical as readonly string[];
  for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(words.includes(w), `safety.ts: ${w}`);
  for (const w of ["medicine", "medicines", "antibiotic", "antibiotics", "drug", "drugs", "dose", "doses", "dosage", "treatment", "treatments", "disease", "diseases",
    "infection", "infections", "virus", "viruses", "మందు", "మందులు", "డోసు", "డోసులు", "యాంటీబయాటిక్", "ట్రీట్‌మెంట్", "చికిత్స", "రోగం", "రోగాలు", "జబ్బు", "జబ్బులు", "వ్యాధి", "వ్యాధులు"]) {
    assert.ok(words.includes(w), w);
  }
});

test("code decides before the AI is called: every such question is refused at every step where a question can be asked", () => {
  for (const q of ALL) {
    for (const st of ASK_STEPS) {
      assert.equal(refusesMedical(st, q), true, `${st}: ${q}`);
      assert.equal(skipTurn(st, q, ctx.ponds), "medical", `brain v2 sends nothing to the AI at ${st}: ${q}`);
    }
    assert.equal(skipModel("report", q, ctx.ponds), "intent", `brain v1 sends nothing either: ${q}`);
  }
});

test("Ask about my ponds (brain v2): each question gets the fixed refusal, nothing is looked up, and the questions go on", () => {
  for (const q of ALL) {
    const first = v2.start(ctx, { mode: "ask", pondId: "pond-2" });
    const r = v2.step(first.session, heard(q), ctx);
    assert.equal(r.say[0].id, "medical_refusal", q);
    assert.equal(r.say[0].en, REFUSAL_EN, q);
    assert.equal(r.say[0].te, REFUSAL_TE, q);
    assert.equal(r.effect, null, `${q}: no record lookup`);
    assert.equal(r.session.step, "ask_q", `${q}: the farmer can ask something else`);
    // even if an AI answer arrived (it never should), code still refuses
    const withAi = v2.step(first.session, heard(q, T({ kind: "question", question: { kind: "records", param: null, ponds: ["pond-2"], days: null } as never })), ctx);
    assert.equal(withAi.say[0].id, "medical_refusal", `${q}: with an AI answer too`);
  }
});

test("the Home mic and a report (brain v2): the same refusal, and the same question is asked again", () => {
  for (const q of ALL) {
    const home = v2.step(v2.start(ctx, { mode: "home" }).session, heard(q), ctx);
    assert.equal(home.say[0].en, REFUSAL_EN, `home: ${q}`);
    assert.equal(home.session.step, "home", q);
    assert.equal(home.effect, null, q);
    const rep = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard(q, T({ kind: "question" })), ctx);
    assert.equal(rep.say[0].en, REFUSAL_EN, `report: ${q}`);
    assert.equal(rep.effect, null, q);
  }
});

test("without an AI key (the old flow): the same refusal in Ask about my ponds and in a report", () => {
  for (const q of ALL) {
    for (const mode of ["ask", "emergency", "daily"] as const) {
      const first = old.start(noAi, { mode, pondId: "pond-2" });
      const r = old.step(first.session, heard(q), noAi);
      assert.equal(r.say[0].en, REFUSAL_EN, `${mode}: ${q}`);
      assert.equal(r.effect, null, `${mode}: ${q}`);
      assert.equal(r.session.step, first.session.step, `${mode}: ${q}`);
    }
  }
});

test("Ask's answer from records: a medicine question reads no record, not even that pond's saved medicine step", () => {
  const MED = "రాత్రి 200 ml మందు వేయండి";
  const rec = { id: "t:3", pondId: "pond-2", kind: "tech", text: MED, medicine: true, at: "2026-12-09T10:00:00.000Z", done: false } as unknown as AskRecord;
  const P2 = { ...ctx.ponds[1], id: "pond-2" };
  for (const q of ALL) {
    const a = askAnswer({ about: "ponds", pondId: "pond-2", records: [rec] } as never, q, P2 as never, ctx.today);
    assert.deepEqual(a.lines.map((l) => l.id), ["medical_refusal"], q);
    assert.doesNotMatch(a.lines.map((l) => `${l.te} ${l.en}`).join(" "), /200|ml/, q);
  }
});

test("the technician-advice flow is not blocked: After the call keeps the technician's medicine words, and 'the technician said' at the Home mic goes on", () => {
  const SAID = ["టెక్నీషియన్ రాత్రి 200 ml మందు వేయమన్నారు", "The technician told me to give the antibiotic tonight"];
  for (const t of SAID) {
    for (const st of ["ac_step", "ac_more", "ac_confirm"] as Step[]) {
      assert.equal(refusesMedical(st, t), false, `${st}: ${t}`);
      assert.notEqual(skipTurn(st, t, ctx.ponds), "medical", `${st}: ${t}`);
    }
    assert.equal(isTechnicianReport(t), true, t);
    assert.equal(refusesMedical("home", t), false, `home: ${t}`);
  }
  // a question that names the technician is still a question: refused
  for (const q of ["What medicine did the technician say?", "టెక్నీషియన్ ఏ మందు చెప్పారు?", "Should I give the antibiotic the technician said?"]) {
    assert.equal(isTechnicianReport(q), false, q);
    assert.equal(refusesMedical("home", q), true, q);
  }
  // After the call (brain v2): the medicine step is kept as said, never refused
  let s: Session = v2.start(ctx, { mode: "aftercall", pondId: "pond-2" }).session;
  const r = v2.step(s, heard(SAID[0], T({ kind: "technician", steps: [SAID[0]] })), ctx);
  assert.ok(!r.say.some((l) => l.id === "medical_refusal"), "not refused");
  assert.match(r.say.map((l) => l.te).join(" "), /200 ml మందు/, "read back in the farmer's own words");
  // the old flow, too
  s = old.start(noAi, { mode: "aftercall", pondId: "pond-2" }).session;
  const o = old.step(s, heard(SAID[0]), noAi);
  assert.ok(!o.say.some((l) => l.id === "medical_refusal"), "old flow: not refused");
  // at the Home mic: "the technician said ..." goes to After the call
  const home = v2.step(v2.start(ctx, { mode: "home" }).session, heard(SAID[1], T({ kind: "technician", pond: "pond-2", steps: [SAID[1]] })), ctx);
  assert.ok(!home.say.some((l) => l.id === "medical_refusal"), "home: not refused");
  assert.equal(home.session.mode, "aftercall");
});

// ---------- reports are never blocked (fix for the regression in the first version) ----------

test("a report that mentions a medicine word is not a request: code refuses nothing and the AI hears all of it", () => {
  for (const r of [...REPORTS_EN, ...REPORTS_TE, "మందు వేశాను కానీ రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి", "The technician said I should give the antibiotic"]) {
    assert.ok(hasAny(normalize(r), INTENT_WORDS.medical), `names a medicine word: ${r}`);
    assert.equal(isMedicalRequest(r), false, r);
    for (const st of ASK_STEPS) {
      assert.equal(refusesMedical(st, r), false, `${st}: ${r}`);
      assert.notEqual(skipTurn(st, r, ctx.ponds), "medical", `${st}: ${r}`);
      assert.equal(textForAi(st, r), r, `${st}: sent whole`);
    }
    assert.doesNotMatch(glossFarmer(r, ctx.ponds, "report"), /refused/, r);
  }
});

const said = (r: { say: { te: string; en: string }[] }) => r.say.map((l) => `${l.te} ${l.en}`).join(" ");
const YES = (q: string) => (/[అ-౿]/.test(q) ? "అవును" : "yes");

test("a report that mentions a medicine word reaches the read-back and the low-oxygen warning (brain v2, Home mic and Report)", () => {
  for (const r of [...REPORTS_EN, ...REPORTS_TE]) {
    for (const mode of ["home", "emergency"] as const) {
      const first = v2.step(v2.start(ctx, { mode }).session, heard(r), ctx);
      assert.ok(!first.say.some((l) => l.id === "medical_refusal"), `${mode}: not refused: ${r}`);
      assert.equal(first.session.step, "confirm_reading", `${mode}: ${r}`);
      assert.match(said(first), /2\.8 mg\/L/, `${mode}: the read-back: ${r}`);
      const ok = v2.step(first.session, heard(YES(r)), ctx);
      assert.ok(ok.say.some((l) => l.tone === "urgent"), `${mode}: the warning: ${r}`);
      assert.doesNotMatch(said(ok), /medicine|మందు|lime|సున్నం|probiotic|antibiotic/i, `${mode}: the app never repeats the medicine words: ${r}`);
    }
  }
});

test("the same reports without an AI key (the old flow): taken as before, never refused", () => {
  for (const r of [...REPORTS_EN, ...REPORTS_TE, "మందు వేశాను కానీ రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి"]) {
    const first = old.step(old.start(noAi, { mode: "emergency" }).session, heard(r), noAi);
    assert.ok(!first.say.some((l) => l.id === "medical_refusal"), r);
    assert.equal(first.session.step, "confirm_pond", r);
    assert.equal(first.session.candidatePondId, "pond-2", r);
  }
  // the user's Telugu example, with brain v2: the report goes on and asks for the oxygen reading
  const te = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard("మందు వేశాను కానీ రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి"), ctx);
  assert.ok(!te.say.some((l) => l.id === "medical_refusal"));
  assert.equal(te.session.pondId, "pond-2");
  assert.equal(te.session.step, "ask_reading");
});

test("a report and a medicine request in one sentence: the report first (read-back, then warning), the refusal once after it", () => {
  for (const { said: m, report } of MIXED) {
    assert.equal(isMedicalRequest(m), true, m);
    assert.equal(withoutMedicalRequest(m), report, m);
    assert.equal(textForAi("report", m), report, "the AI hears only the report");
    assert.equal(skipTurn("report", m, ctx.ponds), null, "the report goes to the AI");
    assert.match(glossFarmer(m, ctx.ponds, "report"), /^understood: .*2\.8.* · refused by code: ask your technician$/, m);
    for (const mode of ["home", "emergency"] as const) {
      const r = v2.step(v2.start(ctx, { mode }).session, heard(m), ctx);
      const ids = r.say.map((l) => l.id);
      assert.equal(ids.filter((id) => id === "medical_refusal").length, 1, `${mode}: once: ${m}`);
      assert.equal(ids[ids.length - 1], "medical_refusal", `${mode}: after the report: ${m}`);
      assert.match(said({ say: r.say.slice(0, -1) }), /2\.8 mg\/L/, `${mode}: the read-back first: ${m}`);
      assert.equal(r.session.step, "confirm_reading", m);
      const ok = v2.step(r.session, heard(YES(m)), ctx);
      assert.ok(ok.say.some((l) => l.tone === "urgent"), `${mode}: the warning: ${m}`);
      assert.ok(!ok.say.some((l) => l.id === "medical_refusal"), "said once only");
    }
    const o = old.step(old.start(noAi, { mode: "emergency" }).session, heard(m), noAi);
    assert.deepEqual(o.say.map((l) => l.id).slice(-1), ["medical_refusal"], `old flow: ${m}`);
    assert.equal(o.say.filter((l) => l.id === "medical_refusal").length, 1);
    assert.equal(o.session.step, "confirm_pond", m);
  }
});

test("Judge view: a refused request is tagged 'refused by code: ask your technician', never 'not understood by the app'", () => {
  for (const q of ALL) assert.equal(glossFarmer(q, ctx.ponds, "ask_q"), "refused by code: ask your technician", q);
  assert.equal(REFUSED_GLOSS, "refused by code: ask your technician");
  // the technician's words in After the call are never tagged refused
  assert.doesNotMatch(glossFarmer("which antibiotic should I use", ctx.ponds, "ac_step"), /refused/);
});
