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
