// A conversation left for another tab is paused: it neither listens nor speaks until it is shown again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pausable } from "./pausable.ts";
import type { Recognizer, Speaker } from "../speech/types.ts";

function fakes() {
  const log: string[] = [];
  const rec: Recognizer = {
    kind: "browser",
    available: () => true,
    listen: async () => (log.push("listen"), { ok: true, text: "అవును" }),
    stop: () => log.push("rec.stop"),
    abort: () => log.push("rec.abort"),
  };
  const spk: Speaker = {
    speak: async () => void log.push("speak"),
    stop: () => log.push("spk.stop"),
    mode: () => "device",
  };
  return { log, rec, spk };
}

test("paused: listening returns 'aborted' at once and nothing is spoken; pausing stops the mic and the voice", async () => {
  const { log, rec, spk } = fakes();
  const p = pausable(() => rec, () => spk);
  p.pause();
  assert.deepEqual(log, ["rec.abort", "spk.stop"]);
  assert.deepEqual(await p.recognizer.listen(), { ok: false, reason: "aborted" });
  await p.speaker.speak([{ te: "నమస్తే", en: "Hello" }]);
  assert.deepEqual(log, ["rec.abort", "spk.stop"], "no listen, no speak while paused");
  p.resume();
  assert.deepEqual(await p.recognizer.listen(), { ok: true, text: "అవును" });
  await p.speaker.speak([{ te: "నమస్తే", en: "Hello" }]);
  assert.deepEqual(log.slice(2), ["listen", "speak"]);
  assert.equal(p.speaker.mode(), "device");
  assert.equal(p.recognizer.kind, "browser");
});

test("the paused wrapper passes on whether the voice can speak a line with no recorded clip (natural voice)", () => {
  const { rec, spk } = fakes();
  assert.equal(pausable(() => rec, () => spk).speaker.speaksFreeText?.(), false);
  assert.equal(pausable(() => rec, () => ({ ...spk, speaksFreeText: () => true })).speaker.speaksFreeText?.(), true);
});
