// Judge view, mic set to English: each line's English is spoken (the device's English voice, then Sarvam's English
// voice, then the usual Telugu voice). The device voices, Sarvam and audio playback are faked.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { L, line, type Line } from "../../../shared/speech/lines.ts";
import type { Speaker } from "./types.ts";

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
let voices: { lang: string; name: string }[] = [];
const spoken: { text: string; lang: string }[] = [];
let failNext = false;
class Utterance {
  text: string;
  lang = "";
  voice: unknown = null;
  rate = 1;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(t: string) {
    this.text = t;
  }
}
g.SpeechSynthesisUtterance = Utterance;
g.speechSynthesis = {
  speaking: false, pending: false, paused: false,
  getVoices: () => voices,
  speak(u: Utterance) {
    if (failNext) {
      failNext = false;
      queueMicrotask(() => u.onerror?.({ error: "synthesis-failed" }));
      return;
    }
    spoken.push({ text: u.text, lang: u.lang });
    queueMicrotask(() => u.onend?.());
  },
  cancel() {}, resume() {},
  addEventListener() {}, removeEventListener() {},
};
const played: string[] = [];
g.Audio = class {
  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onpause: (() => void) | null = null;
  constructor(s: string) { this.src = s; }
  play() { played.push(this.src); queueMicrotask(() => this.onended?.()); return Promise.resolve(); }
  pause() {}
};
URL.createObjectURL = () => "blob:sarvam-english";
URL.revokeObjectURL = () => {};
const posts: unknown[] = [];
let ttsStatus = 200;
g.fetch = async (_url: string, init: { body: string }) => {
  posts.push(JSON.parse(init.body));
  return ttsStatus === 200 ? new Response(new Blob(["mp3"]), { status: 200 }) : new Response("{}", { status: ttsStatus });
};

const { EnglishSpeaker, spokenEnglish } = await import("./englishSpeaker.ts");

class FakeTelugu implements Speaker {
  said: Line[] = [];
  stops = 0;
  async speak(lines: Line[]) { this.said.push(...lines); }
  stop() { this.stops++; }
  mode() { return "clips" as const; }
}

beforeEach(() => {
  voices = [];
  spoken.length = 0;
  played.length = 0;
  posts.length = 0;
  ttsStatus = 200;
  failNext = false;
});

const READBACK: Line = { id: "confirm_reading", te: "రెండో చెరువు (పడమర): ఆక్సిజన్ 2.8 mg/L, ఇప్పుడే కొలిచారు. సరేనా?", en: "Pond 2 West: Oxygen (DO) 2.8 mg/L, measured now. Correct?", parts: [] };

test("the device's English voice speaks each line's English, never its Telugu; Indian English preferred", async () => {
  voices = [{ lang: "en-US", name: "US" }, { lang: "en-IN", name: "India" }, { lang: "te-IN", name: "Telugu" }];
  const te = new FakeTelugu();
  const s = new EnglishSpeaker(te, { sarvam: true });
  await s.speak([READBACK, line(L.doLow)]);
  assert.deepEqual(spoken.map((x) => x.lang), ["en-IN", "en-IN"]);
  assert.equal(spoken[0].text, "Pond 2 West: Oxygen 2.8 milligrams per litre, measured now. Correct?", "every number is read back, in English");
  assert.match(spoken[1].text, /^Warning: oxygen is below 4 milligrams per litre/);
  assert.ok(spoken.every((x) => !/[ఀ-౿]/.test(x.text)), "no Telugu spoken");
  assert.equal(posts.length, 0, "no Sarvam call when the device has an English voice");
  assert.equal(te.said.length, 0);
  assert.equal(s.mode(), "device");
});

test("only code's English is spoken: a reworded line is spoken as the fixed line it replaced; the Telugu in brackets is left out", () => {
  const reworded: Line = { id: "q_since~reworded", te: "ఎప్పటి నుంచి ఇలా ఉంది?", en: "Since when, AI words?", parts: [], reworded: { fromId: "q_since", fromTe: "ఎప్పటి నుంచి?", fromEn: "Since when?" } };
  assert.equal(spokenEnglish(reworded), "Since when?");
  assert.equal(spokenEnglish(line(L.needClearYes)), "Please say 'yes' or 'no' clearly, or tap a button.");
  assert.equal(spokenEnglish({ id: "x", te: "", en: "24 kg. Correct?", parts: [] }), "24 kilos. Correct?");
});

test("no English voice on the device: Sarvam's English voice, through the same server route, with lang en-IN", async () => {
  const te = new FakeTelugu();
  const s = new EnglishSpeaker(te, { sarvam: true });
  assert.equal(s.mode(), "server");
  await s.speak([READBACK]);
  assert.deepEqual(posts, [{ text: "Pond 2 West: Oxygen 2.8 milligrams per litre, measured now. Correct?", lang: "en-IN" }]);
  assert.deepEqual(played, ["blob:sarvam-english"]);
  assert.equal(te.said.length, 0);
});

test("the device voice fails: Sarvam's English; Sarvam fails too: the usual Telugu voice, so the visitor still hears the app", async () => {
  voices = [{ lang: "en-GB", name: "UK" }];
  failNext = true;
  let failed = 0;
  const te = new FakeTelugu();
  const s = new EnglishSpeaker(te, { sarvam: true, onFail: () => failed++ });
  await s.speak([READBACK]);
  assert.equal(posts.length, 1, "device voice failed: Sarvam");
  voices = [];
  ttsStatus = 502;
  await s.speak([READBACK]);
  assert.equal(failed, 1);
  assert.deepEqual(te.said.map((l) => l.id), ["confirm_reading"], "the Telugu voice as the last resort");
  // Sarvam is rested after a failure: straight to Telugu, no new request
  await s.speak([READBACK]);
  assert.equal(posts.length, 2);
});

test("no Sarvam key and no English voice: the usual Telugu voice, as before", async () => {
  const te = new FakeTelugu();
  const s = new EnglishSpeaker(te, { sarvam: false });
  await s.speak([READBACK]);
  assert.equal(posts.length, 0);
  assert.deepEqual(te.said.map((l) => l.id), ["confirm_reading"]);
  assert.equal(s.mode(), "clips");
  s.stop();
  assert.ok(te.stops > 0, "stop() stops the Telugu voice too");
});

// ---- item 4: long text one sentence at a time ----

const SUMMARY: Line = {
  id: "summary", te: "",
  en: "Summary for Pond 2 West. Reported: prawns off feed and at the pond edge since 2 days. Oxygen (DO) 2.8 mg/L, this morning: below 4 mg/L. Feed: 30 kg, today. Next steps: run the aerators now, check the tray after the next feed, and call your technician today. Confirm again with your technician.",
  parts: [],
};

test("item 4: a long English summary is spoken one sentence at a time, in order, by the device voice; nothing is lost", async () => {
  voices = [{ lang: "en-IN", name: "India" }];
  const s = new EnglishSpeaker(new FakeTelugu(), { sarvam: true });
  await s.speak([SUMMARY]);
  assert.ok(spoken.length >= 5, `${spoken.length} utterances`);
  assert.equal(spoken.map((x) => x.text).join(" "), spokenEnglish(SUMMARY));
  assert.equal(spoken[0].text, "Summary for Pond 2 West.");
});

test("item 4: by Sarvam's English voice too: one request per sentence, in order", async () => {
  const s = new EnglishSpeaker(new FakeTelugu(), { sarvam: true });
  await s.speak([SUMMARY]);
  const texts = (posts as { text: string; lang: string }[]).map((p) => p.text);
  assert.ok(texts.length >= 5);
  assert.equal(texts.join(" "), spokenEnglish(SUMMARY));
  assert.ok((posts as { lang: string }[]).every((p) => p.lang === "en-IN"));
  assert.equal(played.length, texts.length);
});

test("item 4: pause stops a long summary at once: no later sentence is spoken", async () => {
  voices = [{ lang: "en-IN", name: "India" }];
  const real = (g.speechSynthesis as { speak: (u: Utterance) => void }).speak;
  let pending: Utterance | null = null;
  (g.speechSynthesis as { speak: (u: Utterance) => void }).speak = (u: Utterance) => {
    spoken.push({ text: u.text, lang: u.lang });
    pending = u; // the browser is still speaking this sentence
  };
  try {
    const s = new EnglishSpeaker(new FakeTelugu(), { sarvam: true });
    const p = s.speak([SUMMARY]);
    while (!pending) await new Promise((r) => setTimeout(r, 1));
    s.stop(); // the pause button
    (pending as Utterance).onerror?.({ error: "interrupted" }); // what the browser reports for a cancelled sentence
    await p;
    assert.equal(spoken.length, 1, "only the sentence being spoken when paused");
    assert.equal(posts.length, 0);
  } finally {
    (g.speechSynthesis as { speak: (u: Utterance) => void }).speak = real;
  }
});
