// Brain v2, the turn contract: the strict shape, and every check code makes before a fact may be used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLink, checkSteps, checkTurn, linkGrounded, parseTurn, timeToIso, type Turn, type TurnRule } from "./turn.ts";

const PONDS = [
  { id: "pond-1", number: 1, sideEn: "East", sideTe: "తూర్పు" },
  { id: "pond-2", number: 2, sideEn: "West", sideTe: "పడమర" },
] as never;
const CTX = { now: "2026-12-11T09:00:00.000Z", today: "2026-12-11" };

const base = (over: Partial<Turn> = {}): Turn => ({
  kind: "problem", pond: null, symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null,
  readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null, ...over,
});

test("parseTurn: the exact shape and our own enums only; anything else is null", () => {
  assert.deepEqual(parseTurn(base()), base());
  assert.equal(parseTurn({ ...base(), extra: 1 }), null);
  assert.equal(parseTurn({ ...base(), kind: "advice" }), null);
  assert.equal(parseTurn({ ...base(), symptoms: ["white_spot"] }), null, "no disease codes");
  assert.equal(parseTurn({ ...base(), readings: [{ param: "do", value: "2.8", unit: null, time: null, yesterday: false }] }), null);
  assert.equal(parseTurn({ ...base(), readings: [{ param: "do", value: 2.8, unit: null, time: "dusk", yesterday: false }] }), null);
  assert.equal(parseTurn({ ...base(), yesNo: "maybe" }), null);
  assert.equal(parseTurn({ ...base(), cannotMeasure: "yes" }), null, "cannot measure: true, false or null");
  assert.equal(parseTurn({ ...base(), steps: "aerate" }), null, "the technician's steps: a list");
  assert.equal(parseTurn({ ...base(), steps: [1] }), null);
  assert.equal(parseTurn(null), null);
  assert.equal(parseTurn("{}"), null);
});

test("checkTurn: a pond that is not the farmer's, and numbers the farmer did not say, are dropped", () => {
  const notes: TurnRule[] = [];
  const t = checkTurn(
    base({ pond: "pond-9", feedKg: 25, sinceDays: 3, readings: [{ param: "do", value: 2.8, unit: "mg/L", time: null, yesterday: false }] }),
    "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", PONDS, CTX, notes,
  );
  assert.equal(t.pond, null);
  assert.equal(t.feedKg, null);
  assert.equal(t.sinceDays, null);
  assert.deepEqual(t.readings, []);
  assert.deepEqual(notes.sort(), ["number_not_said", "number_not_said", "pond_unknown", "since_not_said"].sort());
});

test("checkTurn: numbers the farmer said are kept; since from 'yesterday'; the unit must fit", () => {
  const notes: TurnRule[] = [];
  const t = checkTurn(
    base({ pond: "pond-2", feedKg: 25, sinceDays: 1, readings: [{ param: "do", value: 2.8, unit: "ppt", time: null, yesterday: false }] }),
    "నిన్నటి నుంచి, ఇరవై ఐదు కేజీల మేత వేశాను, ఆక్సిజన్ 2.8", PONDS, CTX, notes,
  );
  assert.equal(t.pond, "pond-2");
  assert.equal(t.feedKg, 25);
  assert.equal(t.sinceDays, 1);
  assert.equal(t.readings[0].value, 2.8);
  assert.equal(t.readings[0].unit, null);
  assert.equal(t.readings[0].takenAt, null, "no time said: measured now");
  assert.deepEqual(notes, ["unit_not_valid"]);
});

test("checkTurn: the time of day is kept only when the farmer said it, and never later than now (item 9)", () => {
  let notes: TurnRule[] = [];
  let t = checkTurn(base({ readings: [{ param: "do", value: 3.5, unit: null, time: "morning", yesterday: false }] }), "ఉదయం ఆక్సిజన్ 3.5", PONDS, CTX, notes);
  assert.equal(t.readings[0].takenAt, timeToIso("morning", false, CTX.today));
  assert.equal(t.readings[0].takenAt, "2026-12-11T01:30:00.000Z", "7 in the morning, India time");
  notes = [];
  t = checkTurn(base({ readings: [{ param: "do", value: 3.5, unit: null, time: "morning", yesterday: false }] }), "ఆక్సిజన్ 3.5", PONDS, CTX, notes);
  assert.equal(t.readings[0].takenAt, null);
  assert.deepEqual(notes, ["time_not_said"]);
  notes = [];
  t = checkTurn(base({ readings: [{ param: "do", value: 3.5, unit: null, time: "evening", yesterday: false }] }), "సాయంత్రం ఆక్సిజన్ 3.5", PONDS, CTX, notes);
  assert.equal(t.readings[0].takenAt, null, "this evening is later than now");
  assert.deepEqual(notes, ["time_in_future"]);
  notes = [];
  t = checkTurn(base({ readings: [{ param: "do", value: 3.5, unit: null, time: "evening", yesterday: true }] }), "నిన్న సాయంత్రం ఆక్సిజన్ 3.5", PONDS, CTX, notes);
  assert.equal(t.readings[0].takenAt, "2026-12-10T12:30:00.000Z");
  assert.deepEqual(notes, []);
});

test("checkTurn: a question's ponds must be the farmer's", () => {
  const notes: TurnRule[] = [];
  const t = checkTurn(base({ kind: "question", question: { kind: "trend", param: "do", ponds: ["pond-2", "pond-7"], recordIds: [] } }), "రెండో చెరువులో ఆక్సిజన్ ఎలా ఉంది", PONDS, CTX, notes);
  assert.deepEqual(t.question?.ponds, ["pond-2"]);
  assert.deepEqual(notes, ["question_pond_unknown"]);
});

test("the linking sentence: short Telugu that only acknowledges; never a number, pond, medicine, verdict or question", () => {
  assert.equal(checkLink("సరే, అర్థమైంది."), null);
  assert.equal(checkLink("అయ్యో, మేత తినడం లేదా."), null);
  assert.equal(checkLink("సరే, feed తగ్గించారు."), null, "farm English is fine");
  assert.equal(checkLink(""), "empty");
  assert.equal(checkLink("ఆక్సిజన్ 2.8 ఉంది."), "number");
  assert.equal(checkLink("రెండు రోజులుగా ఇలా ఉంది."), "number");
  assert.equal(checkLink("తూర్పు చెరువు గురించి చెప్పారు."), "pond");
  assert.equal(checkLink("సరే, మందు వేశారు."), "medicine");
  assert.equal(checkLink("చెరువు ఆరోగ్యంగా ఉంది."), "health");
  assert.equal(checkLink("సరే, ఇది ప్రమాదం."), "health");
  assert.equal(checkLink("ఎప్పటి నుంచి?"), "question");
  assert.equal(checkLink("Okay, I understand."), "not_telugu");
  assert.equal(checkLink("సరే. అర్థమైంది. ఇంకా చెప్పండి."), "too_many_sentences");
  assert.equal(checkLink("సరే మీరు చెప్పింది నేను బాగా విన్నాను మరియు అర్థం చేసుకున్నాను ఇప్పుడు మనం ఇంకా కొన్ని విషయాలు చూద్దాం"), "too_long");
});

test("a failed linking sentence is dropped with a note; a good one is kept with its English", () => {
  let notes: TurnRule[] = [];
  let t = checkTurn(base({ linkTe: "చెరువు ఆరోగ్యంగా ఉంది.", linkEn: "The pond is healthy." }), "మేత తినడం లేదు", PONDS, CTX, notes);
  assert.equal(t.link, null);
  assert.deepEqual(notes, ["link_failed"]);
  notes = [];
  t = checkTurn(base({ linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see." }), "మేత తినడం లేదు", PONDS, CTX, notes);
  assert.deepEqual(t.link, { te: "అయ్యో, అర్థమైంది.", en: "Oh, I see." });
});

test("checkSteps: the technician's advice is split only into exact pieces of the farmer's words, in order (testing, item 10)", () => {
  const text = "రాత్రంతా ఏరేటర్లు నడపండి, రెండు రోజులు మేత సగం తగ్గించండి.";
  assert.deepEqual(checkSteps(["రాత్రంతా ఏరేటర్లు నడపండి,", " రెండు రోజులు మేత సగం తగ్గించండి."], text), ["రాత్రంతా ఏరేటర్లు నడపండి", "రెండు రోజులు మేత సగం తగ్గించండి"]);
  const notes: TurnRule[] = [];
  assert.equal(checkSteps(["రాత్రి మొత్తం ఏరేటర్లు నడపండి", "రెండు రోజులు మేత సగం తగ్గించండి"], text, notes), null, "a word changed");
  assert.deepEqual(notes, ["steps_not_exact"]);
  assert.equal(checkSteps(["రెండు రోజులు మేత సగం తగ్గించండి", "రాత్రంతా ఏరేటర్లు నడపండి"], text), null, "out of order");
  assert.equal(checkSteps([text], text), null, "one piece is not a split");
  assert.equal(checkSteps([], text), null);
});

test("linkGrounded: a linking sentence may name only what the farmer said (testing, item 7)", () => {
  assert.equal(linkGrounded("సరే, మేత మొత్తం తిన్నాయి.", "అంతా బాగానే ఉంది"), false);
  assert.equal(linkGrounded("సరే, అర్థమైంది.", "అంతా బాగానే ఉంది"), true);
  assert.equal(linkGrounded("అయ్యో, రొయ్యలు అంచుకు వస్తున్నాయా.", "రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి"), true, "the same thing in other words");
  assert.equal(linkGrounded("సరే, మేత వేశారు.", "ఇరవై కేజీలు వేశాను"), true, "kilos are feed");
  assert.equal(linkGrounded("సరే, ఆక్సిజన్ కొలిచారు.", "రెండు పాయింట్ ఎనిమిది వచ్చింది", ["oxygen", "measure"]), true, "a checked reading allows it");
  const notes: TurnRule[] = [];
  const t = checkTurn({ ...base(), linkTe: "సరే, ట్రేలో మేత మిగిలింది.", linkEn: "Okay, feed was left." }, "నిన్నటి నుంచి", [], { now: "2026-12-11T09:00:00.000Z", today: "2026-12-11" }, notes);
  assert.equal(t.link, null);
  assert.deepEqual(notes, ["link_not_said"]);
});
