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
const heard = (text: string): Input => ({ type: "heard", text });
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
