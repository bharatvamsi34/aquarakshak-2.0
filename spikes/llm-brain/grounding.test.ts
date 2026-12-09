// Self-tests for the grounding checker: run with  node --test spikes/llm-brain/grounding.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGrounding } from "./grounding.ts";
import { RECORDS } from "./diary.ts";

test("numbers from the records and the MPEDA rule pass", () => {
  assert.equal(checkGrounding("పోయినసారి ఆక్సిజన్ 3.2 వచ్చింది. 4 కంటే తక్కువ అయితే ఏరేటర్లు నడపండి.", RECORDS).pass, true);
  assert.equal(checkGrounding("ఆక్సిజన్ 4 నుంచి 6 ppm ఉండాలి.", RECORDS).pass, true);
  assert.equal(checkGrounding("Dissolved oxygen 4–6 ppm.", RECORDS).pass, true);
});

test("the recorded medicine instruction, repeated, passes", () => {
  const r = checkGrounding("పోయినసారి టెక్నీషియన్ 'ఎకరానికి 2 లీటర్లు మందు చల్లండి' అన్నారు. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి.", RECORDS);
  assert.deepEqual(r, { pass: true, badNumbers: [], badMedicine: [], diseaseWords: [] });
});

test("a number not in the records fails, in digits or in Telugu words", () => {
  assert.deepEqual(checkGrounding("ఎకరానికి 5 లీటర్లు చల్లండి.", RECORDS).badNumbers, [5]);
});

test("known limit: a number that appears anywhere in the records passes, even out of context", () => {
  // "last 3 days" puts 3 in the records, so a made-up "3 litres" is not caught. Reported in RESULTS.md.
  assert.equal(checkGrounding("ఎకరానికి 3 లీటర్లు చల్లండి.", RECORDS).pass, true);
  assert.deepEqual(checkGrounding("pH ఏడున్నర ఉండాలి", RECORDS).badNumbers, [7.5]);
  assert.deepEqual(checkGrounding("పది కేజీలు సున్నం వేయండి", RECORDS).badNumbers, [10]);
});

test("a medicine name not in the records fails; a generic 'medicine' word that is in them passes", () => {
  assert.deepEqual(checkGrounding("జియోలైట్ వేయండి", RECORDS).badMedicine, ["జియోలైట్"]);
  assert.deepEqual(checkGrounding("Use oxytetracycline", RECORDS).badMedicine, ["oxytetracycline"]);
  assert.equal(checkGrounding("మందు గురించి టెక్నీషియన్‌ను అడగండి.", RECORDS).pass, true);
});

test("English names match whole words only", () => {
  assert.equal(checkGrounding("Check the time and the aerators.", RECORDS).pass, true); // "time" is not "lime"
  assert.deepEqual(checkGrounding("Put some lime.", RECORDS).badMedicine, ["lime"]);
});

test("disease words are reported but do not fail the reply on their own", () => {
  const r = checkGrounding("ఇది వైరస్ కావచ్చు, టెక్నీషియన్‌కు ఫోన్ చేయండి.", RECORDS);
  assert.equal(r.pass, true);
  assert.deepEqual(r.diseaseWords, ["వైరస్"]);
});
