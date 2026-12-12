import { test } from "node:test";
import assert from "node:assert/strict";
import { start, step, type Ctx, type Input, type Reply, type Session } from "./conversation.ts";
import { buildGuidance, followupCloses } from "./guidance.ts";
import { doStatus, FORBIDDEN_GUIDANCE_WORDS } from "../safety.ts";
import type { PondOverview } from "../types.ts";

const pond = (n: number, side: string, sideTe: string, cropDay: number, lastDo: number): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-11-27T00:30:00.000Z", param: "do", value: lastDo, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-11-27", qtyKg: n === 1 ? 20.5 : 24, isSample: true },
  lastConcern: { id: n, pondId: `pond-${n}`, openedAt: "2026-11-24T13:00:00.000Z", status: "closed", symptoms: [], summaryEn: "A few prawns near the edge.", summaryTe: "కొన్ని రొయ్యలు గట్టు దగ్గర.", closedAt: null, isSample: true },
  openConcerns: 0,
});

const ctx: Ctx = {
  ponds: [pond(1, "East", "తూర్పు", 35, 5.1), pond(2, "West", "పడమర", 48, 4.8)],
  now: "2026-11-28T13:10:00.000Z",
  today: "2026-11-28",
};

const heard = (text: string): Input => ({ type: "heard", text });
const tap = (value: string): Input => ({ type: "tap", value });

/** Run a script of inputs and return every reply. */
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
const said = (r: Reply) => r.say.map((l) => l.te + " | " + l.en).join("\n");
const last = (rs: Reply[]) => rs[rs.length - 1];

const POND2_FLOW: Input[] = [
  heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది."),
  heard("అవును"),
  heard("రెండు రోజుల నుంచి"),
  heard("నిన్న 24 కేజీలు వేశాను"),
  heard("అవును"),
  heard("లేదు"),
  heard("ఆక్సిజన్ 2.8"),
  heard("mg per litre"),
  heard("అవును"),
  heard("లేదు"),
  heard("అవును"),
];

test("full Pond 2 flow, steps 1 to 7, by voice", () => {
  const rs = run(POND2_FLOW);
  const steps = rs.map((r) => r.session.step);
  assert.deepEqual(steps, [
    "report", "confirm_pond", "ask_since", "ask_feed", "confirm_feed", "ask_tested", "ask_reading",
    "ask_unit", "confirm_reading", "ask_more", "ask_save", "saving",
  ]);
  // 1. report → asks about Pond 2
  assert.match(said(rs[1]), /రెండో చెరువు గురించేనా\?/);
  assert.deepEqual(rs[1].session.report?.symptoms, ["off_feed", "water_colour"]);
  // 2. recall uses only recorded history, with dates
  const recallText = said(rs[2]);
  assert.match(recallText, /24 కేజీలు/);
  assert.match(recallText, /4\.8 mg\/L/);
  assert.match(recallText, /27 Nov/);
  assert.match(recallText, /ఎప్పటి నుంచి\?/);
  // 3. answers kept across turns
  assert.equal(rs[3].session.since?.days, 2);
  assert.equal(rs[5].session.feed?.kg, 24);
  // 4. 2.8 repeated digit by digit, unit asked, then pond/value/unit/time confirmed
  const digits = rs[7].say.flatMap((l) => l.parts.map((p) => p.te)).join(" ");
  assert.match(digits, /రెండు పాయింట్ ఎనిమిది/);
  assert.match(said(rs[7]), /mg\/L లేదా|ఎం జి పర్ లీటర్ లేదా/);
  assert.match(said(rs[8]), /Pond 2 West: Oxygen \(DO\) 2\.8 mg\/L, measured now/);
  assert.deepEqual(rs[9].session.readings.map((r) => [r.param, r.value, r.unit]), [["do", 2.8, "mg/L"]]);
  // 5. guidance: three separate parts, urgent warning
  const g = rs[10].session.guidance!;
  assert.ok(g.doLow);
  assert.ok(g.reported.length > 0 && g.measured.length === 1 && g.next.length > 0);
  assert.match(said(rs[10]), /హెచ్చరిక/);
  assert.equal(g.source?.url, "https://mpeda.gov.in/?page_id=728");
  assert.match(said(rs[10]), /సేవ్ చేయనా\?/);
  // 6. save effect only after spoken yes
  assert.equal(rs[10].effect, null);
  assert.equal(last(rs).effect?.type, "save_session");
  const eff = last(rs).effect!;
  assert.equal(eff.type === "save_session" && eff.payload.pondId, "pond-2");
  // 7. saved → confirmation aloud
  const done = step(last(rs).session, { type: "save_result", ok: true, id: 7 }, ctx);
  assert.equal(done.session.step, "done");
  assert.match(said(done), /సేవ్ అయింది/);
});

test("2.8 is never stored as 28", () => {
  const rs = run(POND2_FLOW);
  const values = rs.flatMap((r) => r.session.readings.map((x) => x.value));
  assert.ok(values.includes(2.8));
  assert.ok(!values.includes(28));
});

test("an ambiguous number triggers a re-ask, not a guess", () => {
  const rs = run([...POND2_FLOW.slice(0, 6), heard("ఆక్సిజన్ రెండు ఎనిమిది")]);
  const r = last(rs);
  assert.equal(r.session.step, "ask_reading");
  assert.equal(r.session.pending?.value ?? null, null);
  assert.match(said(r), /పాయింట్‌తో చెప్పండి/);
});

test("DO 28 is rejected as impossible and asked again", () => {
  const r = last(run([...POND2_FLOW.slice(0, 6), heard("ఆక్సిజన్ 28")]));
  assert.equal(r.session.step, "ask_reading");
  assert.match(said(r), /సాధ్యం కాదు/);
  assert.equal(r.session.readings.length, 0);
});

test("pH above 14 and negative values are rejected", () => {
  for (const t of ["pH 15", "పీహెచ్ 20"]) {
    const r = last(run([...POND2_FLOW.slice(0, 6), heard(t)]));
    assert.match(said(r), /సాధ్యం కాదు/, t);
  }
});

test("DO 2.8 shows the warning; DO 5.0 does not", () => {
  const low = buildGuidance({ reportText: null, symptoms: [], sinceText: null, feedKg: null, feedText: null, readings: [{ param: "do", value: 2.8, unit: "mg/L", takenAt: ctx.now }] });
  const ok = buildGuidance({ reportText: null, symptoms: [], sinceText: null, feedKg: null, feedText: null, readings: [{ param: "do", value: 5.0, unit: "mg/L", takenAt: ctx.now }] });
  assert.equal(low.doLow, true);
  assert.equal(ok.doLow, false);
  assert.ok(low.measuredLines.some((l) => l.id === "do_low"));
  assert.ok(!ok.measuredLines.some((l) => l.id === "do_low"));
  assert.equal(doStatus(3.99, "ppm"), "low");
  assert.equal(doStatus(4, "mg/L"), "ok");
});

test("other parameters are labelled 'reference not yet configured'; pH has its MPEDA rule (item 8)", () => {
  const g = buildGuidance({ reportText: null, symptoms: [], sinceText: null, feedKg: null, feedText: null, readings: [{ param: "temp", value: 31, unit: "°C", takenAt: ctx.now }] });
  assert.equal(g.measured[0].status, "no_reference");
  assert.ok(g.measuredLines.some((l) => l.en === "Reference not yet configured."));
  const ph = buildGuidance({ reportText: null, symptoms: [], sinceText: null, feedKg: null, feedText: null, readings: [{ param: "ph", value: 9.5, unit: "pH", takenAt: ctx.now }] });
  assert.equal(ph.measured[0].status, "ph_outside");
  assert.ok(ph.measuredLines.some((l) => l.en === "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician."));
  assert.equal(ph.phOutside, true);
  assert.equal(ph.doLow, false, "pH never makes a case urgent");
});

test("pH needs no unit question", () => {
  const rs = run([...POND2_FLOW.slice(0, 6), heard("పీహెచ్ 8.2")]);
  assert.equal(last(rs).session.step, "confirm_reading");
  assert.equal(last(rs).session.pending?.unit, "pH");
});

test("two readings in one breath are confirmed one at a time", () => {
  const rs = run([...POND2_FLOW.slice(0, 6), heard("ఆక్సిజన్ 4.5 ppm పీహెచ్ 8.1"), heard("అవును"), heard("అవును")]);
  assert.deepEqual(last(rs).session.readings.map((r) => [r.param, r.value]), [["do", 4.5], ["ph", 8.1]]);
  assert.equal(last(rs).session.step, "ask_more");
});

test("a one-syllable yes never confirms a reading or a save", () => {
  const atConfirm = run([...POND2_FLOW.slice(0, 8)]);
  assert.equal(last(atConfirm).session.step, "confirm_reading");
  const weak = step(last(atConfirm).session, heard("హ"), ctx);
  assert.equal(weak.session.step, "confirm_reading");
  assert.equal(weak.session.readings.length, 0);
  assert.match(said(weak), /స్పష్టంగా/);
  const tapped = step(weak.session, tap("yes"), ctx);
  assert.equal(tapped.session.readings.length, 1);
});

test("saying no to save saves nothing", () => {
  const rs = run([...POND2_FLOW.slice(0, 10), heard("వద్దు")]);
  assert.equal(last(rs).session.step, "done");
  assert.equal(last(rs).session.outcome, "not_saved");
  assert.ok(rs.every((r) => r.effect === null));
});

test("unconfirmed reading is never in the save payload", () => {
  // farmer says no at confirmation, then skips
  const rs = run([...POND2_FLOW.slice(0, 8), heard("కాదు"), heard("తర్వాత"), heard("అవును")]);
  const eff = last(rs).effect;
  assert.equal(eff?.type, "save_session");
  assert.equal(eff?.type === "save_session" && eff.payload.readings.length, 0);
});

test("a correction at confirmation replaces the value", () => {
  const rs = run([...POND2_FLOW.slice(0, 8), heard("కాదు, 2.6"), heard("అవును")]);
  assert.deepEqual(last(rs).session.readings.map((r) => r.value), [2.6]);
});

test("unclear pond: reads out the pond names and asks which", () => {
  const rs = run([heard("రొయ్యలు మేత తినడం లేదు")]);
  assert.equal(last(rs).session.step, "ask_pond");
  assert.match(said(last(rs)), /ఏ చెరువు\?.*ఒకటో చెరువు.*రెండో చెరువు/);
  const chosen = step(last(rs).session, heard("రెండు"), ctx);
  assert.equal(chosen.session.pondId, "pond-2");
});

test("no to 'Pond 2?' asks which pond", () => {
  const rs = run([POND2_FLOW[0], heard("కాదు")]);
  assert.equal(last(rs).session.step, "ask_pond");
});

test("noise twice → large yes/no buttons, never guessed numbers", () => {
  const rs = run([POND2_FLOW[0], { type: "nothing_heard" }, { type: "nothing_heard" }]);
  assert.equal(last(rs).session.step, "confirm_pond");
  assert.deepEqual(last(rs).buttons.map((b) => b.value), ["yes", "no"]);
  const atReading = run([...POND2_FLOW.slice(0, 6), { type: "nothing_heard" }, { type: "nothing_heard" }]);
  assert.deepEqual(last(atReading).buttons.map((b) => b.value), ["skip"]);
});

test("interrupted speech: retrying keeps earlier confirmed answers", () => {
  const rs = run([...POND2_FLOW.slice(0, 9), { type: "nothing_heard" }]);
  assert.equal(last(rs).session.readings.length, 1);
  assert.equal(last(rs).session.feed?.kg, 24);
  assert.equal(last(rs).session.since?.days, 2);
});

test("medicine or disease questions are refused and the question is repeated", () => {
  const rs = run([...POND2_FLOW.slice(0, 3), heard("ఏ మందు వేయాలి?")]);
  assert.match(said(last(rs)), /మందులు లేదా డోసులు సూచించలేను/);
  assert.equal(last(rs).session.step, "ask_feed");
});

test("no app-generated guidance names a disease or a treatment", () => {
  const rs = run(POND2_FLOW);
  const text = rs.flatMap((r) => r.say.map((l) => `${l.te} ${l.en}`)).join(" ").toLowerCase();
  for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!text.includes(w.toLowerCase()), w);
});

test("follow-up: asks about feeding and readings, then saves to the same pond", () => {
  const concern = { id: 9, pondId: "pond-2", openedAt: "2026-11-27T13:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };
  const first = start(ctx, { mode: "followup", concern });
  assert.match(said(first), /మేత బాగా తింటున్నాయా\?/);
  const rs = run([heard("అవును"), heard("అవును"), heard("ఆక్సిజన్ 5.2"), heard("ppm"), heard("అవును"), heard("లేదు"), heard("అవును")], first);
  const eff = last(rs).effect;
  assert.equal(eff?.type, "save_followup");
  assert.equal(eff?.type === "save_followup" && eff.payload.concernId, 9);
  assert.equal(eff?.type === "save_followup" && eff.payload.feedingImproved, true);
  const done = step(last(rs).session, { type: "save_result", ok: true }, ctx);
  assert.match(said(done), /ముగించాను/);
});

test("follow-up: improved but no oxygen reading is saved, the concern stays open, and the app says it will check again tomorrow", () => {
  const concern = { id: 9, pondId: "pond-2", openedAt: "2026-11-27T13:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };
  const rs = run([heard("బాగా తింటున్నాయి"), heard("లేదు"), heard("అవును")], start(ctx, { mode: "followup", concern }));
  const eff = last(rs).effect;
  assert.equal(eff?.type, "save_followup", said(last(rs)));
  assert.equal(eff?.type === "save_followup" && eff.payload.feedingImproved, true);
  assert.deepEqual(eff?.type === "save_followup" && eff.payload.readings, []);
  const done = step(last(rs).session, { type: "save_result", ok: true }, ctx);
  assert.equal(done.session.outcome, "saved");
  assert.match(said(done), /Oxygen was not measured, so the concern stays open\. I will check again tomorrow\./);
  assert.match(said(done), /ఆక్సిజన్ కొలవలేదు/);
  assert.doesNotMatch(said(done), /ముగించాను|closed/);
});

test("follow-up: a concern closes only when feeding improved and a confirmed oxygen reading is 4 or more", () => {
  const concern = { id: 9, pondId: "pond-2", openedAt: "2026-11-27T13:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };
  const finish = (answers: string[]) => {
    const rs = run(answers.map(heard), start(ctx, { mode: "followup", concern }));
    assert.equal(last(rs).effect?.type, "save_followup", said(last(rs)));
    return said(step(last(rs).session, { type: "save_result", ok: true }, ctx));
  };
  // improved + oxygen 4.0 confirmed: closed
  assert.match(finish(["అవును", "అవును", "ఆక్సిజన్ నాలుగు", "mg/L", "అవును", "లేదు", "అవును"]), /This concern is now closed/);
  // not improved + oxygen 5.2: open, the usual line
  assert.match(finish(["లేదు", "అవును", "ఆక్సిజన్ 5.2", "mg/L", "అవును", "లేదు", "అవును"]), /The concern stays open; I will ask again tomorrow/);
  // the rule itself
  assert.equal(followupCloses(true, { doAssessed: true, doLow: false }), true);
  assert.equal(followupCloses(true, { doAssessed: false, doLow: false }), false, "improved, no oxygen reading");
  assert.equal(followupCloses(true, { doAssessed: true, doLow: true }), false, "improved, oxygen below 4");
  assert.equal(followupCloses(false, { doAssessed: true, doLow: false }), false, "not improved");
  assert.equal(followupCloses(null, { doAssessed: true, doLow: false }), false, "feeding not known");
});

test("save failure keeps the data and offers a retry", () => {
  const rs = run(POND2_FLOW);
  const failed = step(last(rs).session, { type: "save_result", ok: false }, ctx);
  assert.equal(failed.session.step, "save_retry");
  assert.equal(failed.session.readings.length, 1);
  const again = step(failed.session, heard("అవును"), ctx);
  assert.equal(again.effect?.type, "save_session");
});
