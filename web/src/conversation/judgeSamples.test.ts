// Judge view: sample responses at every step of every conversation. Each answer below is tapped from the step's own
// sample list and fed to the real engine exactly as demo mode feeds it ({ type: "heard", text }).
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, step, type Ctx, type Reply, type Step } from "../../../shared/engine/conversation.ts";
import type { Concern, PondOverview } from "../../../shared/types.ts";
import { DEMO_PHRASES } from "./demoPhrases.ts";
import { isRetry, judgeSamples } from "./judgeSamples.ts";

const pond = (n: number, te: string, en: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${en}`, nameTe: te, sideEn: en, sideTe: te, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "ఒకటో చెరువు", "East"), pond(2, "రెండో చెరువు", "West")], now: "2026-11-30T05:00:00.000Z", today: "2026-11-30" };

/** Tap the sample whose English meaning starts with `en` (it must be offered at this step in Judge view). */
function tap(r: Reply, en: string): Reply {
  const offered = judgeSamples(r.session.step, true, false);
  const ph = offered.find((p) => p.en.startsWith(en));
  assert.ok(ph, `step ${r.session.step}: no sample "${en}" among ${offered.map((p) => p.en).join(" | ")}`);
  assert.ok(ph.te && ph.en, "each shows the Telugu phrase with its English meaning");
  const next = step(r.session, { type: "heard", text: ph.te }, ctx);
  assert.ok(!isRetry(next.say), `step ${r.session.step}: "${ph.te}" was understood`);
  return next;
}

const ANSWER_STEPS: Step[] = [
  "report", "confirm_pond", "ask_pond", "ask_since", "ask_feed", "confirm_feed", "ask_tested", "ask_reading", "ask_param",
  "ask_unit", "confirm_reading", "ask_more", "ask_save", "save_retry", "fu_feeding", "fu_measured", "ac_step", "ac_confirm", "ac_more", "cl_item",
];

test("Judge view: every step that takes an answer has at least one sample response; none when off or finished", () => {
  for (const s of ANSWER_STEPS) assert.ok(judgeSamples(s, true, false).length >= 1, s);
  assert.deepEqual(judgeSamples("report", false, false), [], "Judge view off: none (demo mode keeps its own)");
  assert.deepEqual(judgeSamples("ask_save", true, true), [], "finished: none");
  assert.deepEqual(judgeSamples("done", true, false), []);
  const all = Object.values(DEMO_PHRASES).flat().map((p) => p!.en);
  for (const need of ["Oxygen 2.8", "Oxygen 5.0", "Yes", "No"]) assert.ok(all.includes(need), need);
  assert.ok(DEMO_PHRASES.ac_step!.some((p) => /medicine/i.test(p.en)), "a medicine step in After the call");
});

test("Judge view: the main flow answered only by sample responses, with a low oxygen reading, reaches the urgent warning", () => {
  let r = start(ctx, { mode: "emergency" });
  r = tap(r, "Prawns in Pond 2");
  r = tap(r, "Yes"); // confirm Pond 2
  r = tap(r, "Since two days");
  r = tap(r, "Gave 24 kg");
  if (r.session.step === "confirm_feed") r = tap(r, "Yes");
  r = tap(r, "Yes"); // tested
  r = tap(r, "Oxygen 2.8");
  if (r.session.step === "ask_unit") r = tap(r, "mg/L");
  r = tap(r, "Yes"); // confirm the reading
  r = tap(r, "No"); // no more readings
  assert.equal(r.session.step, "ask_save");
  assert.equal(r.session.guidance?.doLow, true, "low oxygen: the urgent warning");
  r = tap(r, "Yes"); // save
  assert.equal(r.effect?.type, "save_session");
});

test("Judge view: a safe reading by sample response gives no urgent warning", () => {
  let r = start(ctx, { mode: "emergency" });
  for (const en of ["Prawns in Pond 2", "Yes", "Since two days", "Gave 24 kg"]) r = tap(r, en);
  if (r.session.step === "confirm_feed") r = tap(r, "Yes");
  r = tap(r, "Yes");
  r = tap(r, "Oxygen 5.0");
  if (r.session.step === "ask_unit") r = tap(r, "mg/L");
  r = tap(r, "Yes");
  r = tap(r, "No");
  assert.equal(r.session.step, "ask_save");
  assert.equal(r.session.guidance?.doLow, false);
});

test("Judge view: the follow-up answered by sample responses", () => {
  const concern: Concern = { id: 1, pondId: "pond-2", openedAt: "2026-11-29T09:00:00.000Z", status: "open", symptoms: ["off_feed"], summaryEn: "Off-feed", summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false };
  let r = start(ctx, { mode: "followup", concern, pondId: "pond-2" });
  assert.equal(r.session.step, "fu_feeding");
  r = tap(r, "Eating well");
  assert.equal(r.session.step, "fu_measured");
  r = tap(r, "No");
  assert.ok(r.effect || r.session.step !== "fu_measured", "the step was answered");
});

test("Judge view: After the call answered by sample responses, including a medicine step (saved word for word, flagged)", () => {
  let r = start(ctx, { mode: "aftercall", pondId: "pond-2" });
  assert.equal(r.session.step, "ac_step");
  r = tap(r, "Spray 2 litres of medicine");
  assert.equal(r.session.step, "ac_confirm");
  assert.equal(r.session.tech?.kind, "medicine", "flagged as a medicine step");
  r = tap(r, "Yes");
  assert.equal(r.effect?.type, "save_tech_step");
  assert.equal((r.effect?.payload as { text: string }).text, "ఎకరానికి 2 లీటర్లు మందు చల్లండి", "the farmer's exact words");
  r = step(r.session, { type: "save_result", ok: true, id: 1 }, ctx);
  assert.equal(r.session.step, "ac_more");
  r = tap(r, "No");
  // an ordinary step too
  let a = start(ctx, { mode: "aftercall", pondId: "pond-2" });
  a = tap(a, "Run the aerators");
  assert.equal(a.session.tech?.kind, "action");
});

test("Judge view: the retry hint follows 'not understood' and 'not heard', never an ordinary reply", () => {
  const r0 = tap(start(ctx, { mode: "emergency" }), "Prawns in Pond 2"); // now asking a yes/no question
  const unclear = step(r0.session, { type: "heard", text: "hello, the prawns look fine" }, ctx);
  assert.ok(isRetry(unclear.say), "English speech: not understood");
  const silent = step(r0.session, { type: "nothing_heard" }, ctx);
  assert.ok(isRetry(silent.say));
  assert.ok(!isRetry(r0.say));
});
