// Stage three, natural voice: every check on a rewording, and the lines that are never reworded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canReword, checkRewording, NEVER_REWORDED, REWORDABLE, rewordedLine } from "./reword.ts";
import { L, line } from "../speech/lines.ts";

const since = (te: string) => checkRewording(L.qSince, te);

test("a good rewording passes: an acknowledgement, then the same question", () => {
  assert.equal(since("సరే, అర్థమైంది. ఇది ఎప్పటి నుంచి జరుగుతోంది?"), null);
  assert.equal(checkRewording(L.qFuFeeding, "మంచిది. ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?"), null);
  assert.equal(checkRewording(L.qTested, "సరే. ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?"), null);
});

test("each fixed question that may be reworded passes its own checks as written", () => {
  for (const id of Object.keys(REWORDABLE)) assert.equal(checkRewording(id, line(id).te), null, id);
});

test("at most two short sentences, and about twenty words", () => {
  assert.equal(since("సరే. అర్థమైంది. ఎప్పటి నుంచి?"), "too_many_sentences");
  assert.equal(since(`${"చాలా ".repeat(20)}ఎప్పటి నుంచి?`), "too_long");
});

test("Telugu script only, plus the allowed English farm words", () => {
  assert.equal(since("సరే. Since when is this?"), "not_telugu");
  assert.equal(since("सरे. ఎప్పటి నుంచి?"), "not_telugu");
  assert.equal(since("సరే, pond లో ఇది ఎప్పటి నుంచి?"), null);
});

test("no digits and no number words", () => {
  assert.equal(since("2 రోజుల నుంచా? ఎప్పటి నుంచి?"), "number");
  assert.equal(since("౨ రోజులా? ఎప్పటి నుంచి?"), "number");
  assert.equal(since("రెండు రోజులా, ఎప్పటి నుంచి?"), "number");
  assert.equal(since("నాలుగు పాయింట్ ఎనిమిది. ఎప్పటి నుంచి?"), "number");
  assert.equal(since("రెండో రోజా? ఎప్పటి నుంచి?"), "number");
});

test("no pond names or sides", () => {
  assert.equal(since("పడమర చెరువులో ఎప్పటి నుంచి?"), "pond");
  assert.equal(since("tank లో ఇది ఎప్పటి నుంచి?"), null, "a pond word alone is not a pond name");
});

test("no medicine or dose words", () => {
  assert.equal(since("మందు వేశారా? ఎప్పటి నుంచి?"), "medicine");
  assert.equal(since("డోసు మార్చారా? ఎప్పటి నుంచి?"), "medicine");
  assert.equal(since("జబ్బు ఎప్పటి నుంచి?"), "medicine");
});

test("it must still ask the same thing: a question, with the question's key word", () => {
  assert.equal(since("సరే, ఎప్పటి నుంచి జరుగుతోందో చెప్పండి."), "not_a_question");
  assert.equal(since("సరే, ఇంకేమైనా గమనించారా?"), "missing_key");
  assert.equal(checkRewording(L.qFuFeeding, "ఇప్పుడు రొయ్యలు బాగున్నాయా?"), "missing_key");
  assert.equal(since(""), "empty");
});

test("the never-reworded lines: read-backs, confirmations, unit and time, warnings, MPEDA, save, refusals, recall, medicine", () => {
  for (const id of NEVER_REWORDED) {
    assert.equal(canReword(id), false, id);
    assert.equal(checkRewording(id, "సరే, ఎప్పటి నుంచి?"), "empty", `${id}: no rewording is ever accepted`);
  }
  // and nothing outside the short allowed list
  for (const id of Object.values(L)) assert.equal(canReword(id), Object.hasOwn(REWORDABLE, id), id);
  assert.deepEqual(Object.keys(REWORDABLE).sort(), [L.qFuFeeding, L.qFuMeasured, L.qMore, L.qSince, L.qTested].sort());
  // none of the allowed lines holds a number, a pond or medicine
  for (const id of Object.keys(REWORDABLE)) assert.doesNotMatch(line(id).te, /[0-9]|చెరువు|మందు/);
});

test("a reworded line has no recorded clip and says which fixed line it replaced", () => {
  const l = rewordedLine(L.qSince, " సరే. ఎప్పటి నుంచి? ", "Okay. Since when?");
  assert.equal(l.te, "సరే. ఎప్పటి నుంచి?");
  assert.deepEqual(l.parts, [{ te: "సరే. ఎప్పటి నుంచి?" }]);
  assert.deepEqual(l.reworded, { fromId: "q_since", fromTe: "ఎప్పటి నుంచి?", fromEn: "Since when?" });
});
