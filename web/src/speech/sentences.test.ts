// Finale, item 4: long text is spoken one sentence at a time, in order, with nothing lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_PIECE, sentences } from "./sentences.ts";

const LONG_EN =
  "Summary for Pond 2 West. Reported: prawns off feed and at the pond edge since 2 days. Oxygen (DO) 2.8 mg/L, this morning: below 4 mg/L, which MPEDA calls low. " +
  "Feed: 30 kg, today. Next steps: run the aerators now, check the tray after the next feed, watch the prawns at the edge, and call your technician today. Confirm again with your technician.";
const LONG_TE =
  "రెండో చెరువు (పడమర) సారాంశం. సమస్య: రొయ్యలు రెండు రోజుల నుంచి మేత తినడం లేదు, గట్టు దగ్గరకు వస్తున్నాయి. ఆక్సిజన్ 2.8 mg/L, ఈ ఉదయం: నాలుగు కంటే తక్కువ. " +
  "మేత: 30 కేజీలు, ఈ రోజు. తర్వాత చేయాల్సినవి: ఏరేటర్లు ఇప్పుడే నడపండి, తర్వాతి మేత తర్వాత ట్రే చూడండి, ఈ రోజే మీ టెక్నీషియన్‌కు ఫోన్ చేయండి.";
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

test("item 4: short text is spoken whole, as before", () => {
  assert.deepEqual(sentences("Pond 2 West: Oxygen 2.8 milligrams per litre, measured now. Correct?"), ["Pond 2 West: Oxygen 2.8 milligrams per litre, measured now. Correct?"]);
  assert.deepEqual(sentences("  "), []);
});

test("item 4: a long summary, English and Telugu, becomes its sentences, in order, with nothing lost", () => {
  for (const t of [LONG_EN, LONG_TE]) {
    const s = sentences(t);
    assert.ok(s.length >= 4, `${s.length} pieces`);
    assert.equal(s.join(" "), squash(t), "in order, nothing lost");
    for (const p of s) assert.ok(p.length <= MAX_PIECE, p);
  }
  assert.equal(sentences(LONG_EN)[0], "Summary for Pond 2 West.");
  assert.ok(sentences(LONG_EN).some((p) => p.includes("2.8 mg/L")), "a decimal point is not a sentence end");
});

test("item 4: one very long sentence is split at its commas, then at word gaps; nothing lost", () => {
  const one = Array.from({ length: 30 }, (_, i) => `step number ${i + 1} for the pond`).join(", ") + ".";
  const s = sentences(one);
  assert.ok(s.length > 1);
  assert.equal(s.join(" "), one);
  for (const p of s) assert.ok(p.length <= MAX_PIECE);
  const noComma = Array.from({ length: 80 }, () => "word").join(" ");
  assert.equal(sentences(noComma).join(" "), noComma);
  for (const p of sentences(noComma)) assert.ok(p.length <= MAX_PIECE);
});
