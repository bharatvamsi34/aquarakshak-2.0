// Finale, item 8: pH is the second verified rule. Source: MPEDA Better Management Practices, optimum pH 7.5 to 8.3.
// Accepted wherever oxygen is, with the same read-back and clear yes; 0 to 14 only; outside the range is "watch",
// never urgent (low oxygen alone decides urgent); never a treatment, medicine or dose.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as v2 from "./brainflow.ts";
import * as old from "./conversation.ts";
import type { Ctx, Input, Reply, Session } from "./conversation.ts";
import type { PondOverview } from "../types.ts";
import { buildGuidance } from "./guidance.ts";
import { PH } from "../speech/lines.ts";
import { FORBIDDEN_GUIDANCE_WORDS, PH_RANGE, phStatus } from "../safety.ts";

const NOW = "2026-12-11T09:00:00.000Z";
const pond = (n: number, side: string, sideTe: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు (${sideTe})`,
  sideEn: side, sideTe, cropDay: 40, isSample: true,
  lastDo: { id: n, pondId: `pond-${n}`, takenAt: "2026-12-10T00:30:00.000Z", param: "do", value: 5, unit: "mg/L", source: "sample", isSample: true },
  lastFeed: { id: n, pondId: `pond-${n}`, date: "2026-12-10", qtyKg: 24, isSample: true },
  lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "East", "తూర్పు"), pond(2, "West", "పడమర")], now: NOW, today: "2026-12-11", brain: true };
const noAi: Ctx = { ...ctx, brain: false };
const heard = (text: string): Input => ({ type: "heard", text });
const NO_INCIDENT: Input = { type: "incident_result", incident: null };
function run(stepFn: (s: Session, i: Input, c: Ctx) => Reply, first: Reply, inputs: Input[], c: Ctx = ctx): Reply[] {
  const out = [first];
  for (const i of inputs) out.push(stepFn(out[out.length - 1].session, i, c));
  return out;
}
const last = (rs: Reply[]) => rs[rs.length - 1];
const en = (r: Reply) => r.say.map((l) => l.en).join(" | ");
const te = (r: Reply) => r.say.map((l) => l.te).join(" | ");
const ids = (r: Reply) => r.say.map((l) => l.id);
const OUTSIDE_EN = "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician.";
const INSIDE_EN = "pH is within MPEDA's range, 7.5 to 8.3.";
const OUTSIDE_TE = "పీహెచ్ ఎంపెడా సూచించిన పరిధి, ఏడు పాయింట్ ఐదు నుంచి ఎనిమిది పాయింట్ మూడు, బయట ఉంది. మీ టెక్నీషియన్‌తో నిర్ధారించుకోండి.";
const TREATMENT = /\b(lime|molasses|dolomite|medicine|dose|treat|apply|add)\b|సున్నం|మొలాసిస్|మందు|డోసు/i;
const noTreatment = (rs: Reply[]) => {
  for (const r of rs) for (const l of r.say) {
    if (l.id === "medical_refusal") continue;
    assert.doesNotMatch(`${l.te} ${l.en}`, TREATMENT, `${l.id}: ${l.en}`);
  }
};

test("item 8: the rule, by code in safety.ts: outside below 7.5 or above 8.3, within 7.5 to 8.3 (edges included)", () => {
  assert.deepEqual(PH_RANGE, { min: 7.5, max: 8.3 });
  for (const [v, st] of [[7.4, "ph_outside"], [7.5, "ph_inside"], [8, "ph_inside"], [8.3, "ph_inside"], [8.31, "ph_outside"], [0, "ph_outside"], [14, "ph_outside"]] as const) assert.equal(phStatus(v), st, String(v));
});

test("item 8: the fixed lines: the exact English, every number in Telugu words, no treatment, never 'healthy' or 'safe'", () => {
  assert.equal(PH.outside().en, OUTSIDE_EN);
  assert.equal(PH.inside().en, INSIDE_EN);
  assert.equal(PH.outside().te, OUTSIDE_TE);
  for (const l of [PH.outside(), PH.inside()]) {
    assert.doesNotMatch(l.te, /\d/, "code speaks every number: in words in the Telugu");
    assert.match(l.en, /7\.5 to 8\.3/);
    for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!`${l.te} ${l.en}`.toLowerCase().includes(w.toLowerCase()), w);
    assert.doesNotMatch(`${l.te} ${l.en}`, /healthy|\bsafe\b|normal/i);
    assert.notEqual(l.tone, "urgent");
  }
});

test("item 8: full English conversation (brain v2), pH outside: read back, a weak yes is not enough, the line at once, watch, saved on a clear yes", () => {
  const rs = run(v2.step, v2.start(ctx, { mode: "emergency" }), [
    heard("prawns in pond 2 are not eating, pH is 9"), // 1: read back
    heard("yes I think so"), // 2: weak yes
    heard("yes"), // 3: confirmed → the pH line
    NO_INCIDENT, // 4
    heard("two days"), // 5
    heard("thirty kg"), // 6
    heard("yes"), // 7
    heard("yes"), // 8: feed left
    heard("oxygen 5"), // 9
    heard("yes"), // 10: watch verdict
    heard("yes"), // 11: save
  ]);
  assert.equal(en(rs[1]), "Pond 2 West: pH 9, measured now. Correct?", "the same read-back as oxygen; no unit after pH");
  assert.equal(rs[1].session.step, "confirm_reading");
  assert.equal(rs[2].session.step, "confirm_reading", "a weak yes never confirms");
  assert.deepEqual(rs[2].session.readings, []);
  assert.deepEqual(ids(rs[3]).slice(0, 2), ["noted", "ph_outside"]);
  assert.match(en(rs[3]), new RegExp(OUTSIDE_EN.replace(/[.()]/g, "\\$&")));
  assert.deepEqual(rs[3].session.readings.map((r) => [r.param, r.value, r.unit]), [["ph", 9, "pH"]]);
  assert.match(en(rs[10]), /Not urgent by the oxygen rule\. But you reported a problem, so keep a close watch\./, "watch: oxygen 5 is not low, and pH never makes it urgent");
  assert.equal(rs[10].session.v2?.verdict, "watch");
  assert.equal(rs[10].session.guidance?.doLow, false);
  assert.equal(rs[10].session.guidance?.phOutside, true);
  const save = last(rs).effect;
  assert.equal(save?.type, "save_session");
  assert.deepEqual((save?.payload as { readings: { param: string; value: number }[] }).readings.map((r) => [r.param, r.value]), [["ph", 9], ["do", 5]]);
  noTreatment(rs);
});

test("item 8: full Telugu conversation (brain v2), pH outside: the Telugu line, watch, saved on a clear yes", () => {
  const rs = run(v2.step, v2.start(ctx, { mode: "emergency" }), [
    heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, పీహెచ్ తొమ్మిది పాయింట్ రెండు"), // 1
    heard("హ"), // 2: weak yes
    heard("అవును"), // 3
    NO_INCIDENT, // 4
    heard("రెండు రోజుల నుంచి"), // 5
    heard("ముప్పై కేజీలు"), // 6
    heard("అవును"), // 7
    heard("లేదు"), // 8: no feed left
    heard("ఆక్సిజన్ ఐదు"), // 9
    heard("అవును"), // 10
    heard("అవును"), // 11
  ]);
  assert.match(te(rs[1]), /రెండో చెరువు \(పడమర\): పీహెచ్ 9\.2, .*సరేనా\?/);
  assert.equal(rs[2].session.step, "confirm_reading", "a weak yes never confirms");
  assert.ok(te(rs[3]).includes(OUTSIDE_TE), te(rs[3]));
  assert.match(te(rs[10]), /ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం కాదు\. కానీ మీరు సమస్య చెప్పారు, కాబట్టి జాగ్రత్తగా గమనించండి\./);
  assert.equal(rs[10].session.v2?.verdict, "watch");
  assert.equal(last(rs).effect?.type, "save_session");
  assert.deepEqual((last(rs).effect?.payload as { readings: { param: string; value: number }[] }).readings.map((r) => [r.param, r.value]), [["ph", 9.2], ["do", 5]]);
  noTreatment(rs);
});

test("item 8: pH never makes a case urgent; low oxygen still does, with pH outside too", () => {
  const rs = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("prawns in pond 2 are not eating, pH is 9"), heard("yes"), NO_INCIDENT, heard("two days"), heard("thirty kg"), heard("yes"), heard("yes"), heard("oxygen 2.8"), heard("yes")]);
  assert.equal(last(rs).session.v2?.verdict, "urgent");
  assert.equal(last(rs).session.guidance?.doLow, true);
  // pH alone, whatever its value, never: no oxygen reading means "watch", with the pH line
  for (const value of [0.5, 3, 9.9, 13.9]) {
    const g = buildGuidance({ reportText: null, symptoms: ["off_feed"], sinceText: null, feedKg: null, feedText: null, readings: [{ param: "ph", value, unit: "pH", takenAt: NOW }] });
    assert.equal(g.doLow, false);
    assert.ok(g.next.every((l) => l.tone !== "urgent"));
  }
});

test("item 8: pH within the range says so; below 0 or above 14 is 'That value is not possible', in both flows", () => {
  const ok = run(v2.step, v2.start(ctx, { mode: "emergency" }), [heard("prawns in pond 2 are not eating, pH is 8"), heard("yes")]);
  assert.deepEqual(ids(last(ok)).slice(0, 2), ["noted", "ph_inside"]);
  assert.match(en(last(ok)), /pH is within MPEDA's range, 7\.5 to 8\.3\./);
  for (const said of ["pH is 15", "pH 14.5", "పీహెచ్ పదిహేను"]) {
    const r = v2.step(v2.start(ctx, { mode: "emergency" }).session, heard(`prawns in pond 2 are not eating, ${said}`), ctx);
    assert.equal(r.say[0].en, "That value is not possible. Please check the meter and say it again.", said);
    assert.equal(r.session.step, "ask_reading");
  }
  const o = run(old.step, old.start(noAi, { mode: "emergency" }), [heard("prawns in pond 2 are not eating"), heard("yes"), heard("two days"), heard("thirty kg"), heard("yes"), heard("yes"), heard("pH 15")], noAi);
  assert.equal(last(o).say[0].id, "impossible");
});

test("item 8: today's entry: pH outside gives the watch verdict (with oxygen fine, and with no oxygen); within gives none", () => {
  const both = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("pond 2, thirty kg, pH 9.1, oxygen 5"), heard("yes")]);
  assert.equal(en(both[1]), "Pond 2 West: feed 30 kg; pH 9.1, measured now; Oxygen (DO) 5 mg/L, measured now. Shall I save this?");
  assert.deepEqual(ids(both[2]), ["v2_calm", "ph_outside", "v2_watch_ph", "saving"]);
  assert.equal(both[2].session.v2?.verdict, "watch");
  assert.equal(both[2].effect?.type, "save_daily");
  const alone = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("pond 2, thirty kg, pH 7"), heard("yes")]);
  assert.deepEqual(ids(alone[2]), ["ph_outside", "v2_watch_ph", "saving"]);
  const within = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("pond 2, thirty kg, pH 8"), heard("yes")]);
  assert.deepEqual(ids(within[2]), ["ph_inside", "saving"]);
  assert.equal(within[2].session.v2?.verdict, null, "pH within the range adds no verdict");
  const weak = run(v2.step, v2.start(ctx, { mode: "daily" }), [heard("pond 2, thirty kg, pH 9.1"), heard("maybe yes")]);
  assert.equal(last(weak).effect, null, "a weak yes saves nothing");
});

test("item 8: with no AI key (the old flow), Telugu: pH outside is read back, confirmed on a clear yes, and in the guidance; nothing urgent", () => {
  const rs = run(old.step, old.start(noAi, { mode: "emergency" }), [
    heard("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు"), heard("అవును"), heard("రెండు రోజుల నుంచి"), heard("ముప్పై కేజీలు"), heard("అవును"), heard("అవును"),
    heard("పీహెచ్ 9.2"), heard("హ"), heard("అవును"), heard("లేదు"), heard("అవును"),
  ], noAi);
  assert.equal(rs[7].session.step, "confirm_reading");
  assert.match(te(rs[7]), /పీహెచ్ 9\.2, ఇప్పుడే కొలిచారు/);
  assert.equal(rs[8].session.step, "confirm_reading", "a weak yes never confirms");
  assert.ok(te(rs[10]).includes(OUTSIDE_TE), "in the guidance");
  assert.equal(rs[10].session.guidance?.doLow, false);
  assert.equal(last(rs).effect?.type, "save_session");
  noTreatment(rs);
});

test("item 8: Ask about my ponds: the newest pH outside the range gets the same fixed line (as low oxygen gets its warning)", async () => {
  const { answerLines } = await import("../brain/answers.ts");
  const recs = [
    { id: "r:1", pondId: "pond-1", at: "2026-12-11T00:30:00.000Z", kind: "reading", param: "ph", value: 8.0, unit: "pH" },
    { id: "r:2", pondId: "pond-2", at: "2026-12-11T00:30:00.000Z", kind: "reading", param: "ph", value: 8.9, unit: "pH" },
  ] as never;
  const q = { kind: "compare", param: "ph", ponds: ["pond-1", "pond-2"], recordIds: [] } as never;
  const lines = answerLines(q, recs, "compare the pH of both ponds", ctx);
  assert.ok(lines.some((l) => l.id === "ph_outside"), lines.map((l) => l.en).join(" | "));
  const one = answerLines({ kind: "latest", param: "ph", ponds: ["pond-1"], recordIds: [] } as never, recs, "what is the pH in pond 1", ctx);
  assert.ok(!one.some((l) => l.id === "ph_outside"), "pond 1's 8.0 is within the range");
});

// ---- the pH and oxygen rule together, after a problem report (live testing): the other reading is asked once, and
// the two are said together before "shall I save?". Low oxygen is still urgent at once, with nothing asked first.
/** Answer every question in the report (since, feed, tray, "did you test?") until the reading questions, which take `readings` in turn. */
function drive(first: string, readings: string[], c: Ctx = ctx): Reply[] {
  const rs = [v2.step(v2.start(c, { mode: "emergency" }).session, heard(first), c)];
  const left = [...readings];
  for (let i = 0; i < 20; i++) {
    const r = last(rs);
    const st = r.session.step;
    if (st === "ask_save" || st === "done") break;
    const input: Input = st === "recalling" ? NO_INCIDENT
      : st === "ask_since" ? heard("two days")
      : st === "ask_feed" ? heard("thirty kg")
      : st === "ask_reading" ? heard(left.shift() ?? "later")
      : heard("yes");
    rs.push(v2.step(r.session, input, c));
  }
  return rs;
}
const PH_Q = /Did you test pH too\?/;
const DO_Q = /Did you test oxygen too\?/;
const asks = (rs: Reply[], q: RegExp) => rs.filter((r) => q.test(en(r))).length;

test("pH and oxygen: oxygen in range → pH is asked once; 'later' → 'oxygen is not low, measure pH too and tell me'", () => {
  const rs = drive("prawns in pond 2 are not eating", ["oxygen 5", "later"]);
  assert.equal(asks(rs, PH_Q), 1);
  const end = last(rs);
  assert.equal(end.session.step, "ask_save");
  assert.match(en(end), /Oxygen is not low\. There is no pH reading: measure pH too and tell me the value\./);
  assert.ok(!ids(end).includes("v2_both_in_range"));
  noTreatment(rs);
});

test("pH and oxygen: both in range → one line says so, and still 'keep watching, tell your technician' (never 'fine')", () => {
  for (const [first, readings] of [["prawns in pond 2 are not eating", ["oxygen 5", "pH 8"]], ["prawns in pond 2 are not eating, pH 8", ["oxygen 5"]], ["prawns in pond 2 are not eating, oxygen 5", ["pH 8"]]] as const) {
    const rs = drive(first, [...readings]);
    const end = last(rs);
    assert.equal(end.session.step, "ask_save", first);
    assert.equal(end.say.filter((l) => l.id === "v2_both_in_range").length, 1, first);
    assert.match(en(end), /Oxygen and pH are both within MPEDA's ranges\. But you reported a problem, so keep watching and tell your technician\./);
    assert.ok(!ids(end).includes("ph_inside"), "the pH line is not said twice in a row");
    assert.deepEqual(end.session.readings.map((r) => r.param).sort(), ["do", "ph"], first);
    assert.equal(asks(rs, PH_Q) + asks(rs, DO_Q) <= 1, true, "the other reading is asked at most once");
  }
});

test("pH and oxygen: oxygen in range, pH outside → 'oxygen is not low, but pH is outside: confirm with your technician', never urgent", () => {
  const rs = drive("prawns in pond 2 are not eating", ["oxygen 5", "pH 9"]);
  const end = last(rs);
  assert.match(en(end), /Oxygen is not low\. But pH is outside the range MPEDA recommends, 7\.5 to 8\.3\. Confirm with your technician\./);
  assert.notEqual(end.session.v2?.verdict, "urgent");
  assert.ok(!end.say.some((l) => l.tone === "urgent"));
  noTreatment(rs);
});

test("pH and oxygen: a bare number at the pH question is pH, read back with a clear yes", () => {
  const rs = drive("prawns in pond 2 are not eating", ["oxygen 5", "8"]);
  const rb = rs.find((r) => /pH 8, measured now\. Correct\?/.test(en(r)));
  assert.ok(rb, "read back as pH");
  assert.ok(ids(last(rs)).includes("v2_both_in_range"));
});

test("pH and oxygen: pH first (said, or at the reading question) → oxygen is asked; 'later' keeps the pH line and 'measure oxygen'", () => {
  for (const [first, readings] of [["prawns in pond 2 are not eating, pH 9", ["later"]], ["prawns in pond 2 are not eating", ["pH 9", "later"]]] as const) {
    const rs = drive(first, [...readings]);
    assert.equal(asks(rs, DO_Q), 1, `${first}: oxygen is asked after pH`);
    const end = last(rs);
    assert.match(en(end), /There is no oxygen reading/);
    assert.match(en(end), /pH is outside the range MPEDA recommends/);
  }
});

test("pH and oxygen: low oxygen is urgent at once; pH is not asked before the warning", () => {
  const rs = drive("prawns in pond 2 are not eating, oxygen 2.8", []);
  const end = last(rs);
  assert.equal(end.session.v2?.verdict, "urgent");
  assert.equal(end.say[0].id, "do_low");
  assert.equal(asks(rs, PH_Q), 0);
});

test("pH and oxygen: the new lines speak every number in Telugu words and never say healthy, safe, normal or fine", async () => {
  const { V } = await import("../speech/linesV2.ts");
  for (const l of [V.qPh(), V.qDo(), V.bothInRange(), V.doOkPhOutside(), V.phNotMeasured()]) {
    assert.doesNotMatch(l.te, /\d/, l.id);
    assert.doesNotMatch(`${l.te} ${l.en}`, /healthy|\bsafe\b|normal|\bfine\b/i, l.id);
    for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!`${l.te} ${l.en}`.toLowerCase().includes(w.toLowerCase()), w);
    assert.notEqual(l.tone, "urgent");
  }
});

test("pH and oxygen: the Telugu report asks for pH after oxygen too", () => {
  const rs = drive("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", ["ఆక్సిజన్ 5", "పీహెచ్ 8"]);
  assert.ok(rs.some((r) => r.say.some((l) => l.id === "v2_q_ph")), "pH asked in Telugu");
  assert.match(te(last(rs)), /ఆక్సిజన్, పీహెచ్ రెండూ ఎంపెడా సూచించిన పరిధిలో ఉన్నాయి/);
});

test("pH and oxygen: prawns dying or at the edge → oxygen asked first; oxygen in range → pH is still asked once, later", () => {
  for (const first of ["prawns in pond 2 are dying", "రెండో చెరువులో రొయ్యలు గట్టు దగ్గర ఉన్నాయి"]) {
    const rs = drive(first, ["oxygen 5", "pH 8"]);
    assert.match(en(rs[0]), /Please measure oxygen now/, `${first}: oxygen first`);
    assert.equal(asks(rs, PH_Q), 1, `${first}: pH asked once`);
    const end = last(rs);
    assert.equal(end.session.step, "ask_save");
    assert.ok(ids(end).includes("v2_both_in_range"), en(end));
    // low oxygen in the same flow: the warning, and pH is not asked
    const low = drive(first, ["oxygen 2.8"]);
    assert.equal(last(low).session.v2?.verdict, "urgent");
    assert.equal(asks(low, PH_Q), 0);
  }
});

test("pH and oxygen: with no past-incident lookup (brain: false in the context), the other reading is asked the same way", () => {
  const rs = drive("prawns in pond 2 are not eating", ["oxygen 5", "pH 8"], noAi);
  assert.equal(asks(rs, PH_Q), 1);
  assert.ok(ids(last(rs)).includes("v2_both_in_range"));
});
