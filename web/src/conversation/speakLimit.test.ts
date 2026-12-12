// Round 3, item 5: the app never waits for ever on a voice that does not start or does not finish.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPEAK_MAX_MS, SPEAK_PER_CHAR_MS, SPEAK_PER_SENTENCE_MS, SPEAK_START_MS, speakLimitMs, speakWithin } from "./speakLimit.ts";
import { L, line } from "../../../shared/speech/lines.ts";

test("the time limit grows with the length of what is spoken, and has a ceiling", () => {
  const short = speakLimitMs([line(L.heardOk)]);
  const long = speakLimitMs([line(L.heardOk), line(L.stepCheckTray), line(L.stepObserve), line(L.stepTech), line(L.qSave)]);
  const ok = line(L.heardOk);
  assert.equal(short, SPEAK_START_MS + Math.max([...ok.te].length, [...ok.en].length) * SPEAK_PER_CHAR_MS + SPEAK_PER_SENTENCE_MS);
  assert.ok(long > short);
  assert.equal(speakLimitMs(Array(2000).fill(line(L.stepObserve))), SPEAK_MAX_MS);
});

test("a voice that never finishes is stopped at the limit and the app goes on; a normal one is waited for", async () => {
  let stopped = 0;
  const never = () => new Promise<void>(() => {});
  assert.equal(await speakWithin(never, () => stopped++, 20), "late");
  assert.equal(stopped, 1, "the voice is stopped");
  assert.equal(await speakWithin(() => Promise.resolve(), () => stopped++, 1000), "done");
  assert.equal(stopped, 1);
});

test("the conversation speaks through the limit, and 'ఆపు' is taken while the app looks something up", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./useConversation.ts", import.meta.url), "utf8");
  assert.match(src, /await speakWithin\(\(\) => opts\.current\.speaker\.speak\(lines\), \(\) => opts\.current\.speaker\.stop\(\), speakLimitMs\(lines\)\)/);
  assert.match(src, /const blocked = \(text: string\) => saving\.current && !\(lookingUp\.current && detectIntent\(text\) === "cancel"\)/);
});

test("item 4: the time limit never cuts a long summary short: it allows for the English, and for each sentence", () => {
  const en = "Summary for Pond 2 West. " + "Next: run the aerators now, check the tray, and call your technician today. ".repeat(20);
  const summary = { id: "summary", te: "సారాంశం.", en, parts: [] };
  const limit = speakLimitMs([summary]);
  // slower than any voice: 15 characters a second, plus a second per sentence
  assert.ok(limit >= (en.length / 15) * 1000 + 21 * 1000, `${limit} ms`);
  assert.ok(SPEAK_MAX_MS >= 600_000, "the ceiling is far above any summary");
});
