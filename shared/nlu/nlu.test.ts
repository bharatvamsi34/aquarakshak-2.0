// Transcripts below are real Chrome outputs recorded in M0 (spikes/m0-speech/RESULTS.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readValue, scanNumbers } from "./numbers.ts";
import {
  detectFeedKg, detectIntent, detectParam, detectPond, detectReadings, detectSinceDays, detectSymptoms, detectUnit, yesNo,
} from "./understand.ts";

const one = (text: string) => {
  const r = readValue(text);
  assert.equal(r.kind, "one", `${text} → ${JSON.stringify(r)}`);
  return r.kind === "one" ? r.value : NaN;
};

test("2.8 is read as 2.8, never 28, in every form M0 heard", () => {
  for (const t of ["ఆక్సిజన్ 2.8", "డి ఓ 2.8", "డివో 2.8", "డిఓ2.8", "oxygen two point eight", "ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది", "ఆక్సిజన్ టూ పాయింట్ ఎయిట్", "2 point 8", "2. 8"]) {
    assert.equal(one(t), 2.8, t);
  }
});

test("28 stays 28", () => {
  assert.equal(one("28"), 28);
  assert.equal(one("twenty eight"), 28);
  assert.equal(one("ఇరవై ఎనిమిది"), 28);
});

test("two single digits side by side are ambiguous, never joined", () => {
  for (const t of ["రెండు ఎనిమిది", "2 8", "two eight"]) {
    const r = readValue(t);
    assert.equal(r.kind, "ambiguous", t);
    assert.equal(r.kind === "ambiguous" && r.reason, "split_digits", t);
  }
});

test("clock-like text is never a reading", () => {
  const r = readValue("2:30");
  assert.equal(r.kind, "ambiguous");
});

test("other decimals and Telugu number words", () => {
  assert.equal(one("pH 7.5"), 7.5);
  assert.equal(one("పీహెచ్ 8.2"), 8.2);
  assert.equal(one("రెండున్నర"), 2.5);
  assert.equal(one("zero point eight"), 0.8);
  assert.equal(one("0.8"), 0.8);
  assert.equal(one("4.0"), 4);
  assert.equal(one("4.8mg"), 4.8);
  assert.equal(one("క్రాప్ డే ముప్పై ఐదు"), 35);
  assert.equal(one("పదిహేను కేజీలు"), 15);
  assert.equal(one("five point one"), 5.1);
});

test("ordinal pond words are not numbers", () => {
  assert.equal(scanNumbers("రెండో చెరువు").numbers.length, 0);
});

test("readings split per parameter", () => {
  const r = detectReadings("ఆక్సిజన్ 2.8 పీహెచ్ 8.1");
  assert.deepEqual(r.map((x) => [x.param, x.value.kind === "one" ? x.value.value : null]), [["do", 2.8], ["ph", 8.1]]);
  const u = detectReadings("4.8 mg");
  assert.equal(u[0].param, null);
  assert.equal(u[0].unit, "mg/L");
  assert.equal(detectReadings("ఆక్సిజన్ టెస్ట్ చేయలేదు")[0].value.kind, "none");
});

test("units, including M0's ppm → పేటీఎం mishearing", () => {
  assert.equal(detectUnit("మీటర్లు ఎంజీ పర్ లీటర్ అని ఉంది"), "mg/L");
  assert.equal(detectUnit("mg per litre"), "mg/L");
  assert.equal(detectUnit("పి పి ఎం"), "ppm");
  assert.equal(detectUnit("పేటీఎం"), "ppm");
  assert.equal(detectUnit("ppm"), "ppm");
  assert.equal(detectUnit("తెలియదు"), null);
});

test("parameters", () => {
  assert.equal(detectParam("DO తక్కువగా ఉంది"), "do");
  assert.equal(detectParam("డివో తక్కువగా ఉంది"), "do");
  assert.equal(detectParam("పి.హెచ్ 7.5"), "ph");
  assert.equal(detectParam("today it is hot"), null);
});

test("yes / no, with one-syllable answers marked weak", () => {
  for (const t of ["అవును", "ఔను", "సరే", "ఓకే", "ఎస్", "yes", "అవునండి"]) assert.equal(yesNo(t), "yes", t);
  for (const t of ["కాదు", "లేదు", "వద్దు", "నో", "no"]) assert.equal(yesNo(t), "no", t);
  for (const t of ["హా", "హ", "హో", "ఆ"]) assert.equal(yesNo(t), "weak_yes", t);
  assert.equal(yesNo("కాదు, 2.6"), "no");
  // negative on the verb (M0 card A9) and "I did" answers
  assert.equal(yesNo("ఆక్సిజన్ టెస్ట్ చేయలేదు"), "no");
  assert.equal(yesNo("చూడలేదండి"), "no");
  assert.equal(yesNo("టెస్ట్ చేశాను"), "yes");
  assert.equal(yesNo("కొలిచాను"), "yes");
  assert.equal(yesNo("ఆక్సిజన్ 2.8"), null);
});

const PONDS = [
  { id: "pond-1", number: 1, sideEn: "East" },
  { id: "pond-2", number: 2, sideEn: "West" },
];

test("pond detection from the report sentence and its M0 variants", () => {
  for (const t of [
    "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది.",
    "రెండో ట్యాంకులు నీళ్ల కలర్ మారింది",
    "పాండు టు",
    "పాండు 2",
    "Pond two",
    "అవును రెండో చేరువే",
    "పడమర చెరువు",
  ]) {
    assert.deepEqual(detectPond(t, PONDS), { kind: "one", id: "pond-2" }, t);
  }
  assert.deepEqual(detectPond("ఒకటో చెరువు", PONDS), { kind: "one", id: "pond-1" });
  assert.deepEqual(detectPond("రొయ్యలు మేత తినడం లేదు", PONDS), { kind: "none" });
  assert.equal(detectPond("ఒకటో చెరువు కాదు రెండో చెరువు", PONDS).kind, "ambiguous");
  // a bare number only counts when answering "which pond?"
  assert.deepEqual(detectPond("రెండు రోజుల నుంచి", PONDS), { kind: "none" });
  assert.deepEqual(detectPond("రెండు", PONDS, true), { kind: "one", id: "pond-2" });
});

test("symptoms survive the M0 mishearings of మేత", () => {
  assert.deepEqual(detectSymptoms("రెండో చెరువులో రొయ్యలు మీద తినడం లేదు నీళ్లు రంగు మారింది"), ["off_feed", "water_colour"]);
  assert.deepEqual(detectSymptoms("రొయ్యలు feed తినడం లేదు"), ["off_feed"]);
  assert.deepEqual(detectSymptoms("check tray లో మేత మిగిలింది"), ["leftover_feed"]);
});

test("intents", () => {
  assert.equal(detectIntent("ఏ మందు వేయాలి?"), "medical");
  assert.equal(detectIntent("ఇది ఏ రోగం?"), "medical");
  assert.equal(detectIntent("మళ్ళీ చెప్పండి"), "repeat");
  assert.equal(detectIntent("తర్వాత"), "skip");
  assert.equal(detectIntent("రెండో చెరువు"), null);
});

test("feed quantity and since-when", () => {
  const f = detectFeedKg("నిన్న 10 కేజీల మేత వేశాను");
  assert.deepEqual(f, { kind: "one", value: 10, decimal: false });
  assert.equal(detectSinceDays("రెండు రోజుల నుంచి"), 2);
  assert.equal(detectSinceDays("2 రోజుల నుంచి"), 2);
  assert.equal(detectSinceDays("నిన్నటి నుంచి"), 1);
  assert.equal(detectSinceDays("ఈ రోజు ఉదయం నుంచి"), 0);
  assert.equal(detectSinceDays("ఒక వారం"), null); // "ఒక" is not read as a number: the farmer's words are kept instead
});

test("English gloss of the farmer's words, from what the program understood", async () => {
  const { glossFarmer } = await import("./gloss.ts");
  assert.equal(glossFarmer("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది", PONDS), "understood: Pond 2 · Prawns off-feed · Water colour changed");
  assert.equal(glossFarmer("ఆక్సిజన్ 2.8", PONDS), "understood: Oxygen (DO) · number 2.8");
  assert.equal(glossFarmer("అవును", PONDS), "understood: yes");
  assert.equal(glossFarmer("mg per litre", PONDS), "understood: mg/L");
  assert.equal(glossFarmer("బాగుంది", PONDS), "not understood by the app");
});

test("the spoken forms of 'no / no need' are a clear no (testing, item 15); a weak yes is unchanged", () => {
  for (const w of ["వద్దు", "ఒద్దు", "వద్దండి", "వద్దులే", "అక్కర్లేదు", "అవసరం లేదు", "వొద్దు", "ఒద్దండి", "వద్దూ", "అక్కర లేదు", "అవసరం లేదండి", "వద్దు.", "oddu"]) assert.equal(yesNo(w), "no", w);
  for (const w of ["హా", "ఆ", "హ"]) assert.equal(yesNo(w), "weak_yes", w);
});
