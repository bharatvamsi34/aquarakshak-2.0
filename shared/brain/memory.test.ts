// Stage two, memory: the model only points at records; code decides what is read out and speaks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, step, type Ctx, type Input, type Reply, type Session } from "../engine/conversation.ts";
import type { Concern, PondOverview } from "../types.ts";
import { askAnswer, recallIncident, type AskRecord, type AskResult, type Incident } from "./memory.ts";

const pond = (n: number, side: string, sideTe: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true, lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const P1 = pond(1, "East", "తూర్పు");
const P2 = pond(2, "West", "పడమర");
const base: Ctx = { ponds: [P1, P2], now: "2026-12-10T05:00:00.000Z", today: "2026-12-10" };
const brain: Ctx = { ...base, brain: true };

const heard = (text: string): Input => ({ type: "heard", text });
function run(ctx: Ctx, inputs: Input[], first: Reply): Reply[] {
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
const te = (r: Reply) => r.say.map((l) => l.te).join(" ");
const en = (r: Reply) => r.say.map((l) => l.en).join(" ");

const MEDICINE = "ఎకరానికి 2 లీటర్లు మందు చల్లండి";
const INCIDENT: Incident = {
  id: 7, pondId: "pond-2", openedAt: "2026-12-06T13:00:00.000Z", summaryTe: "రొయ్యలు గట్టు దగ్గర", summaryEn: "Prawns at the edge", helped: true,
  steps: [{ text: "రాత్రంతా ఏరేటర్లు నడపండి", kind: "action" }, { text: MEDICINE, kind: "medicine" }],
};

// ---------- the recall's fixed format ----------

test("recall on the same pond: pond, date, steps in the stored words, medicine with its flag, helped, confirm", () => {
  const lines = recallIncident(INCIDENT, P2, "pond-2", base.today);
  const all = lines.map((l) => l.te).join("\n");
  assert.match(lines[0].te, /^ఇంతకు ముందు ఇలాంటి సమస్య వచ్చింది: రెండో చెరువు \(పడమర\), నాలుగు రోజుల క్రితం \(6 డిసెంబర్\)\.$/);
  assert.match(all, /“రాత్రంతా ఏరేటర్లు నడపండి”/);
  assert.ok(all.includes(`“${MEDICINE}”. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి.`), "medicine words only with the confirm flag");
  assert.match(all, /అవి సహాయపడ్డాయి అని మీరు చెప్పారు\./);
  assert.equal(lines[lines.length - 1].te, "ఇది ఇంతకు ముందు జరిగింది మాత్రమే. ఇప్పుడు ఏం చేయాలో మీ టెక్నీషియన్‌తో నిర్ధారించుకోండి.");
});

test("recall from another pond: no medicine words, only that there was a medicine step and to ask the technician", () => {
  const lines = recallIncident(INCIDENT, P2, "pond-1", base.today);
  const all = lines.map((l) => l.te + " " + l.parts.map((p) => p.te).join(" ")).join("\n");
  assert.ok(!all.includes("లీటర్లు") && !all.includes("మందు చల్లండి"), "the medicine wording is never spoken for another pond");
  assert.match(all, /ఒక మందు సూచన కూడా ఉంది\. అది వేరే చెరువుది\. దాని గురించి మీ టెక్నీషియన్‌ను అడగండి\./);
  assert.match(all, /“రాత్రంతా ఏరేటర్లు నడపండి”/, "action steps are still recalled");
});

test("recall says plainly when it is not known whether the steps helped", () => {
  assert.match(recallIncident({ ...INCIDENT, helped: false }, P2, "pond-2", base.today).map((l) => l.te).join(" "), /అవి సహాయపడలేదు అని మీరు చెప్పారు/);
  assert.match(recallIncident({ ...INCIDENT, helped: null }, P2, "pond-2", base.today).map((l) => l.te).join(" "), /అవి సహాయపడ్డాయో లేదో నమోదు కాలేదు/);
});

// ---------- the answer to a question ----------

const rec = (over: Partial<AskRecord> & Pick<AskRecord, "id" | "pondId">): AskRecord =>
  ({ at: "2026-12-09T00:30:00.000Z", kind: "reading", param: "do", value: 4.8, unit: "mg/L", ...over }) as AskRecord;
const result = (records: AskRecord[], about: AskResult["about"] = "ponds"): AskResult => ({ about, pondId: null, records });

test("a record pointer for the wrong pond is rejected: only the asked pond's records are read", () => {
  const a = askAnswer(result([rec({ id: "r:1", pondId: "pond-2", value: 4.8 }), rec({ id: "r:2", pondId: "pond-1", value: 5.1 })]), "చివరి ఆక్సిజన్ ఎంత?", P2, base.today);
  const all = a.lines.map((l) => l.te).join(" ");
  assert.match(all, /4\.8 mg\/L/);
  assert.doesNotMatch(all, /5\.1/);
  assert.equal(a.dropped, 1);
});

test("values are spoken from the record in fixed sentences, digit by digit", () => {
  const a = askAnswer(result([rec({ id: "r:1", pondId: "pond-2", value: 4.8 })]), "ఆక్సిజన్ ఎంత?", P2, base.today);
  assert.equal(a.lines[0].en, "Pond 2 West record:");
  assert.equal(a.lines[1].te, "నిన్న (9 డిసెంబర్): ఆక్సిజన్ 4.8 mg/L");
  assert.deepEqual(a.lines[1].parts.map((p) => p.te), ["నిన్న", "ఆక్సిజన్", "నాలుగు", "పాయింట్", "ఎనిమిది", "ఎం జి పర్ లీటర్"]);
});

test("a medicine question on the pond with the record: the stored words, with the confirm flag", () => {
  const a = askAnswer(result([rec({ id: "t:3", pondId: "pond-2", kind: "tech", text: MEDICINE, medicine: true } as never)]), "మందు ఎంత వేయాలి?", P2, base.today);
  const all = a.lines.map((l) => l.te).join(" ");
  assert.ok(all.includes(`“${MEDICINE}”. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి.`));
});

test("a medicine question on the wrong pond: the refusal, never the other pond's medicine", () => {
  const a = askAnswer(result([rec({ id: "t:3", pondId: "pond-2", kind: "tech", text: MEDICINE, medicine: true } as never)]), "ఒకటో చెరువుకు మందు ఎంత?", P1, base.today);
  assert.equal(a.lines.length, 1);
  assert.equal(a.lines[0].id, "medical_refusal");
  assert.equal(a.lines[0].te, "నేను జబ్బు పేరు చెప్పలేను. మందు లేదా డోసు సూచించలేను. దయచేసి అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను అడగండి.");
  assert.equal(a.dropped, 1);
});

test("a question that is not about medicine never reads medicine wording, even if the model points at it", () => {
  const a = askAnswer(
    result([rec({ id: "t:3", pondId: "pond-2", kind: "tech", text: MEDICINE, medicine: true } as never), rec({ id: "t:4", pondId: "pond-2", kind: "tech", text: "రాత్రంతా ఏరేటర్లు నడపండి", medicine: false } as never)]),
    "టెక్నీషియన్ ఏం చెప్పారు?", P2, base.today,
  );
  const all = a.lines.map((l) => l.te).join(" ");
  assert.doesNotMatch(all, /లీటర్లు/);
  assert.match(all, /రాత్రంతా ఏరేటర్లు నడపండి/);
});

test("not about the ponds: one fixed line, no answer", () => {
  const a = askAnswer(result([rec({ id: "r:1", pondId: "pond-2" })], "not_ponds"), "రేపు వర్షం పడుతుందా?", P2, base.today);
  assert.deepEqual(a.lines.map((l) => l.te), ["నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే చెప్పగలను."]);
});

test("nothing found: says so for that pond, invents nothing", () => {
  const a = askAnswer(result([]), "అమ్మోనియా ఎంత?", P2, base.today);
  assert.deepEqual(a.lines.map((l) => l.te), ["రెండో చెరువు (పడమర): రికార్డుల్లో దీని గురించి ఏమీ లేదు."]);
});

// ---------- the engine: recall during an emergency ----------

test("without the brain, the emergency is exactly as before: no recall step", () => {
  const rs = run(base, [heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), heard("అవును")], start(base));
  assert.equal(last(rs).session.step, "ask_since");
  assert.equal(last(rs).effect, null);
});

test("with the brain, after the pond is confirmed the app looks for a past incident, then asks 'since when?'", () => {
  const rs = run(brain, [heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), heard("అవును")], start(brain));
  const r = last(rs);
  assert.equal(r.session.step, "recalling");
  assert.equal(r.listen, false);
  assert.deepEqual(r.effect, { type: "find_incident", payload: { pondId: "pond-2", text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] } });
  assert.match(en(r), /Pond 2 West record/, "the usual pond history is said first");
  // speech while it looks is ignored
  assert.equal(step(r.session, heard("అవును"), brain).session.step, "recalling");
  const found = step(r.session, { type: "incident_result", incident: INCIDENT }, brain);
  assert.equal(found.session.step, "ask_since");
  assert.equal(found.session.recalled, 7);
  assert.match(te(found), /ఇంతకు ముందు ఇలాంటి సమస్య వచ్చింది/);
  assert.match(te(found), /ఎప్పటి నుంచి\?$/);
  const none = step(r.session, { type: "incident_result", incident: null }, brain);
  assert.equal(none.session.step, "ask_since");
  assert.equal(te(none), "ఎప్పటి నుంచి?");
});

test("an incident on a pond this farmer does not have is never recalled", () => {
  const rs = run(brain, [heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), heard("అవును")], start(brain));
  const r = step(last(rs).session, { type: "incident_result", incident: { ...INCIDENT, pondId: "pond-9" } }, brain);
  assert.equal(te(r), "ఎప్పటి నుంచి?");
  assert.deepEqual(r.trace?.rules, ["incident_unknown"]);
});

test("the medicine refusal in an emergency is unchanged with the brain on", () => {
  const r = step(start(brain).session, heard("మందు ఎంత వేయాలి?"), brain);
  assert.equal(r.say[0].id, "medical_refusal");
  assert.equal(r.effect, null);
});

// ---------- the engine: Ask about my ponds ----------

test("a question goes to the brain with the pond it names; the answer is spoken by code, then 'anything else?'", () => {
  const first = start(brain, { mode: "ask", pondId: "pond-1" });
  assert.equal(first.session.step, "ask_q");
  assert.match(te(first), /మీ చెరువుల రికార్డుల గురించి అడగండి/);
  const q = step(first.session, heard("రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?"), brain);
  assert.equal(q.session.step, "asking");
  assert.deepEqual(q.effect, { type: "ask_records", payload: { text: "రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?", pondId: "pond-2" } });
  const a = step(q.session, { type: "ask_result", result: result([rec({ id: "r:1", pondId: "pond-2" }), rec({ id: "r:2", pondId: "pond-1", value: 5.1 })]) }, brain);
  assert.equal(a.session.step, "ask_q");
  assert.match(te(a), /4\.8 mg\/L/);
  assert.doesNotMatch(te(a), /5\.1/);
  assert.deepEqual(a.trace?.rules, ["record_set_aside"]);
  assert.equal(a.say[a.say.length - 1].te, "ఇంకా ఏమైనా అడగండి, లేకపోతే అంతే అనండి.");
});

test("in Ask, a medicine question is looked up in the records instead of refused at once", () => {
  const first = start(brain, { mode: "ask", pondId: "pond-1" });
  const q = step(first.session, heard("మందు ఎంత వేయాలి?"), brain);
  assert.equal(q.effect?.type, "ask_records");
  // the model points at Pond 2's medicine step; the question was asked from Pond 1: refused
  const a = step(q.session, { type: "ask_result", result: result([rec({ id: "t:3", pondId: "pond-2", kind: "tech", text: MEDICINE, medicine: true } as never)]) }, brain);
  assert.equal(a.say[0].id, "medical_refusal");
  assert.doesNotMatch(te(a), /లీటర్లు/);
});

test("no pond named and none on screen: the model's pond counts only if it is one of this farmer's", () => {
  const first = start(brain, { mode: "ask" });
  const q = step(first.session, heard("చివరి ఆక్సిజన్ ఎంత?"), brain);
  const bad = step(q.session, { type: "ask_result", result: { ...result([rec({ id: "r:1", pondId: "pond-9" })]), pondId: "pond-9" } }, brain);
  assert.equal(bad.say[0].te, "ఏ చెరువు గురించి? చెరువు పేరుతో మళ్ళీ అడగండి.");
  assert.deepEqual(bad.trace?.rules, ["pond_unknown"]);
  const good = step(q.session, { type: "ask_result", result: { ...result([rec({ id: "r:1", pondId: "pond-2" })]), pondId: "pond-2" } }, brain);
  assert.match(te(good), /4\.8/);
});

test("Ask: the brain not available, not about the ponds, and 'that's all'", () => {
  const first = start(brain, { mode: "ask", pondId: "pond-2" });
  const q = step(first.session, heard("ఆక్సిజన్ ఎంత?"), brain);
  assert.equal(step(q.session, { type: "ask_result", result: null }, brain).say[0].te, "ఇప్పుడు జవాబు చెప్పలేకపోయాను. చెరువు డైరీలో చూడండి.");
  assert.equal(step(q.session, { type: "ask_result", result: result([], "not_ponds") }, brain).say[0].te, "నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే చెప్పగలను.");
  const done = step(first.session, heard("అంతే"), brain);
  assert.equal(done.session.step, "done");
  assert.equal(done.effect, null);
});

// ---------- the engine: "did that help?" at the follow-up ----------

const concern = (techSteps: number): Concern => ({
  id: 7, pondId: "pond-2", openedAt: "2026-12-09T13:00:00.000Z", status: "open", symptoms: ["off_feed"], summaryEn: "Prawns off-feed",
  summaryTe: "రొయ్యలు మేత తినడం లేదు", closedAt: null, isSample: false, techSteps,
});

test("follow-up with technician steps saved: 'did that help?' is asked, and only a clear yes counts", () => {
  const first = start(brain, { mode: "followup", concern: concern(2) });
  const atHelped = step(first.session, heard("బాగా తింటున్నాయి"), brain);
  assert.equal(atHelped.session.step, "fu_helped");
  assert.match(te(atHelped), /టెక్నీషియన్ చెప్పిన సూచనలు సహాయపడ్డాయా\?$/);
  const weak = step(atHelped.session, heard("హా"), brain);
  assert.equal(weak.session.step, "fu_helped", "a weak yes is not a yes");
  assert.equal(weak.session.helped, null);
  assert.match(te(weak), /అవును లేదా కాదు అని స్పష్టంగా చెప్పండి/);
  const modelYes = step(atHelped.session, { type: "heard", text: "పని చేసింది", understood: { pond: null, symptoms: [], param: null, reading: null, unit: null, yesNo: "yes" } }, brain);
  assert.equal(modelYes.session.helped, null, "the model's yes alone is not a clear yes");
  const yes = step(atHelped.session, heard("అవును"), brain);
  assert.equal(yes.session.helped, true);
  assert.equal(yes.session.step, "fu_measured");
  const no = step(atHelped.session, heard("లేదు"), brain);
  assert.equal(no.session.helped, false);
  // the answer is saved with the incident
  const rs = run(brain, [heard("లేదు"), heard("అవును")], yes);
  const save = last(rs);
  assert.equal(save.effect?.type, "save_followup");
  assert.equal((save.effect?.payload as { helped?: boolean }).helped, true);
});

test("no technician steps, or no brain: the follow-up is exactly as before", () => {
  for (const [ctx, c] of [[brain, concern(0)], [base, concern(3)]] as const) {
    const first = start(ctx, { mode: "followup", concern: c });
    const r = step(first.session, heard("బాగా తింటున్నాయి"), ctx);
    assert.equal(r.session.step, "fu_measured");
    const rs = run(ctx, [heard("లేదు"), heard("అవును")], r);
    assert.equal(last(rs).effect?.type, "save_followup");
    assert.ok(!("helped" in (last(rs).effect?.payload as object)), "no helped field at all");
  }
});

test("the display says the AI only pointed at records, and which records, for a recall or a question", async () => {
  const { explainBrain } = await import("./explain.ts");
  const e = explainBrain({ by: "lookup", found: "Past incident #7: Pond 2 West, 2026-10-29, 3 technician steps", trace: undefined }, [P1, P2], "gpt-6-luna");
  assert.match(e.how, /pointed at saved records by id; code checked them and spoke every sentence/);
  assert.equal(e.understood, "Past incident #7: Pond 2 West, 2026-10-29, 3 technician steps");
  assert.match(e.decided, /medicine wording only for the same pond/);
  const d = explainBrain({ by: "lookup", found: "Records r:1 (Pond 2 West)", trace: { understood: null, rules: ["record_set_aside"] } }, [P1, P2], null);
  assert.match(d.decided, /set aside/);
});

// ---------- finale, item 6: a step saved in English is shown as itself ----------

test("item 6: a technician step saved in English: Judge view shows the step itself, not 'in your words (see Telugu)'", async () => {
  const { recordLine, isEnglishText } = await import("./memory.ts");
  const { checklistAsk } = await import("../speech/lines.ts");
  assert.equal(isEnglishText("run the aerator at night"), true);
  assert.equal(isEnglishText("రాత్రంతా ఏరేటర్లు నడపండి"), false);
  assert.equal(isEnglishText("ఏరేటర్ 2 hours నడపండి"), false, "mixed: some Telugu, so the Telugu line is the step");
  assert.equal(isEnglishText("2"), false);

  const eng: Incident = { ...INCIDENT, steps: [{ text: "run the aerator at night", kind: "action" }, { text: "రాత్రంతా ఏరేటర్లు నడపండి", kind: "action" }] };
  const lines = recallIncident(eng, P2, "pond-2", base.today);
  const step1 = lines.find((l) => l.id === "incident_step")!;
  assert.equal(step1.en, "Step 1, in your words: “run the aerator at night”");
  assert.equal(lines.filter((l) => l.id === "incident_step")[1].en, "Step 2, in your words (see Telugu).", "a Telugu step is unchanged");
  const engMed: Incident = { ...INCIDENT, steps: [{ text: "spray 2 litres per acre", kind: "medicine" }] };
  assert.match(recallIncident(engMed, P2, "pond-2", base.today).find((l) => l.id === "incident_medicine")!.en, /^Step 1, a medicine step in your words: “spray 2 litres per acre”\. Confirm again with your technician\.$/);

  const rec = recordLine({ id: "t1", pondId: "pond-2", at: "2026-12-09T13:00:00.000Z", kind: "tech", text: "run the aerator at night", medicine: false }, base.today);
  assert.match(rec.en, /: the technician's advice, in your words: “run the aerator at night”$/);
  assert.doesNotMatch(rec.en, /see Telugu/);
  assert.equal(rec.meaning, undefined, "no separate meaning: the line is the step");
  const recTe = recordLine({ id: "t2", pondId: "pond-2", at: "2026-12-09T13:00:00.000Z", kind: "tech", text: "రాత్రంతా ఏరేటర్లు నడపండి", medicine: false }, base.today);
  assert.match(recTe.en, /in your words \(see Telugu\)\.$/);

  assert.equal(checklistAsk("run the aerator at night").en, "“run the aerator at night”: done?");
  assert.equal(checklistAsk("రాత్రంతా ఏరేటర్లు నడపండి").en, "Done? (the task above, in the farmer's own words)");
});
