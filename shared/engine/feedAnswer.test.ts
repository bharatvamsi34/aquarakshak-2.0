// Live testing: the answer to "How much feed did you give?". A bare amount ("8", "ఎనిమిది") is read back as kg for a
// clear yes, also when the AI answered but missed the number. A number that belongs to something else (a named
// reading, "since when") is never taken as feed: the reading is read back as a reading.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start, step } from "./brainflow.ts";
import type { Ctx, Input, Reply } from "./conversation.ts";
import type { PondOverview } from "../types.ts";

const pond = (n: number): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n}`, nameTe: `${n === 1 ? "ఒకటో" : "రెండో"} చెరువు`, sideEn: "E", sideTe: "E", cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1), pond(2)], now: "2026-12-11T09:00:00.000Z", today: "2026-12-11", brain: true };
const MISSED = { turn: { kind: "none", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null }, records: [] };
const en = (r: Reply) => r.say.map((l) => l.en).join(" | ");

/** Walk to "How much feed?", then say `answer`; `ai` sends an AI answer that missed every fact. */
function atFeed(answer: string, ai: boolean): Reply {
  const H = (text: string): Input => (ai ? ({ type: "heard", text, turn: MISSED } as Input) : { type: "heard", text });
  let r = step(start(ctx, { mode: "emergency" }).session, H("రెండో చెరువులో నీళ్ల రంగు మారింది"), ctx);
  for (const t of ["", "రెండు రోజుల నుంచి"]) {
    if (t) r = step(r.session, H(t), ctx);
    while (r.session.step === "recalling") r = step(r.session, { type: "incident_result", incident: null }, ctx);
  }
  assert.equal(r.session.step, "ask_feed");
  return step(r.session, H(answer), ctx);
}

for (const ai of [false, true]) {
  const run = ai ? "AI missed the number" : "no AI answer";
  test(`feed (${run}): a bare amount is read back as kg, never kept as words`, () => {
    for (const [said, kg] of [["8", 8], ["ఎనిమిది", 8], ["8 కేజీలు", 8], ["ఇరవై రెండు కేజీలు", 22], ["నిన్న 24 కేజీలు వేశాను", 24]] as const) {
      const r = atFeed(said, ai);
      assert.equal(r.session.step, "confirm_feed", `${said}: ${en(r)}`);
      assert.match(en(r), new RegExp(`${kg} kg\\. Correct\\?`));
      const y = step(r.session, { type: "heard", text: "అవును" }, ctx);
      assert.equal(y.session.feed?.kg, kg, said);
    }
  });
  test(`feed (${run}): a named reading is read back as that reading, never as feed`, () => {
    const r = atFeed("ఆక్సిజన్ 5", ai);
    assert.equal(r.session.step, "confirm_reading", en(r));
    assert.match(en(r), /Oxygen \(DO\) 5 mg\/L/);
    assert.equal(r.session.feed, null, "the oxygen words are not kept as the feed");
  });
  test(`feed (${run}): "since when" words are not a feed amount`, () => {
    const r = atFeed("రెండు రోజుల నుంచి", ai);
    assert.notEqual(r.session.step, "confirm_feed", en(r));
    assert.ok(!(r.session.v2?.confirms ?? []).some((c) => c.kind === "feed"));
  });
}
