// The voice order (device voice → clips → Sarvam) and gapless clip playback, against fake browser audio.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CLIPS, L, line, confirmReading, confirmPond, whichPond, confirmFeed, recall, techReadback } from "../../../shared/speech/lines.ts";

// ---- fake speech synthesis ----
const spoken: string[] = [];
const synth = { voices: [] as Array<{ lang: string; name: string }>, fail: false as false | string };
const voiceListeners = new Set<() => void>();
/** The device's voices finish loading (Android: a few seconds after a page load). */
const voicesArrive = (voices: Array<{ lang: string; name: string }>) => {
  synth.voices = voices;
  for (const l of [...voiceListeners]) l();
};
class FakeUtterance {
  text: string;
  lang = "";
  voice: unknown = null;
  rate = 1;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}
const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.SpeechSynthesisUtterance = FakeUtterance;
/** Engine state left behind after the screen was off (Android): stuck "speaking", or paused. */
const engine = { speaking: false, pending: false, paused: false, cancels: 0, resumes: 0, failNext: [] as string[] };
g.speechSynthesis = {
  getVoices: () => synth.voices,
  get speaking() { return engine.speaking; },
  get pending() { return engine.pending; },
  get paused() { return engine.paused; },
  speak(u: FakeUtterance) {
    // a stuck or paused engine says nothing until it is cancelled / resumed
    if (engine.speaking || engine.paused) return;
    spoken.push(u.text);
    const once = engine.failNext.shift();
    queueMicrotask(() => (once || synth.fail ? u.onerror?.({ error: once || (synth.fail as string) }) : u.onend?.()));
  },
  cancel() {
    engine.cancels++;
    engine.speaking = false;
    engine.pending = false;
  },
  resume() {
    engine.resumes++;
    engine.paused = false;
  },
  addEventListener(_t: string, l: () => void) { voiceListeners.add(l); },
  removeEventListener(_t: string, l: () => void) { voiceListeners.delete(l); },
};

// ---- fake Web Audio: every clip is 0.1 s silence, 0.3 s speech, 0.1 s silence at 1 kHz ----
const RATE = 1000;
const SRC_OF = new WeakMap<ArrayBufferLike, string>();
class FakeBuffer {
  numberOfChannels = 1;
  sampleRate = RATE;
  data: Float32Array;
  src: string;
  constructor(len: number, src = "") {
    this.data = new Float32Array(len);
    this.src = src;
  }
  get length() { return this.data.length; }
  get duration() { return this.data.length / RATE; }
  getChannelData() { return this.data; }
  copyToChannel(d: Float32Array) {
    this.data.set(d);
    this.src = SRC_OF.get(d.buffer) ?? ""; // a trimmed copy keeps the name of the clip it came from
  }
}
const started: Array<{ src: string; at: number; duration: number }> = [];
let lastNode: { onended: (() => void) | null } | null = null;
class FakeCtx {
  state = "running";
  currentTime = 10;
  destination = {};
  async resume() {}
  async decodeAudioData(ab: ArrayBuffer) {
    const src = new TextDecoder().decode(ab);
    const b = new FakeBuffer(500, src);
    SRC_OF.set(b.data.buffer, src);
    b.data.fill(0.5, 100, 400);
    return b;
  }
  createBuffer(_ch: number, len: number) { return new FakeBuffer(len); }
  createBufferSource() {
    const node = {
      buffer: null as FakeBuffer | null,
      onended: null as (() => void) | null,
      connect() {},
      start: (at: number) => started.push({ src: node.buffer!.src, at, duration: node.buffer!.duration }),
      stop() {},
    };
    lastNode = node;
    return node;
  }
}
g.AudioContext = FakeCtx;

const fetched: string[] = [];
g.fetch = async (url: string) => {
  fetched.push(url);
  return new Response(new TextEncoder().encode(url));
};

const { LocalSpeaker, ClipPlayer, trimBounds, KEEP_MS, PIECE_GAP_S, resetVoicesWait } = await import("./speaker.ts");

const manifest = { clips: Object.fromEntries([...CLIPS.keys()].map((id) => [id, `${id}.mp3`])) };
const P2 = { number: 2, nameTe: "రెండో చెరువు (పడమర)", nameEn: "Pond 2 West" };
const P1 = { number: 1, nameTe: "ఒకటో చెరువు (తూర్పు)", nameEn: "Pond 1 East" };
const CONFIRM = confirmReading(P2, "do", 2.8, "mg/L", "2026-11-29T13:39:00.000Z");
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

beforeEach(() => {
  spoken.length = 0;
  started.length = 0;
  fetched.length = 0;
  synth.voices = [];
  synth.fail = false;
  Object.assign(engine, { speaking: false, pending: false, paused: false, cancels: 0, resumes: 0, failNext: [] });
  resetVoicesWait();
});

// ---- 1. the device voice first ----

test("with a Telugu voice, the whole sentence is one utterance, and no clip is played or downloaded", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  const s = new LocalSpeaker(manifest);
  assert.equal(s.mode(), "device");
  await s.preload();
  await s.speak([CONFIRM, line(L.doLow)]);
  assert.deepEqual(spoken, [CONFIRM.parts.map((p) => p.te).join(" "), line(L.doLow).te]);
  assert.equal(started.length, 0);
  assert.equal(fetched.length, 0, "a phone with a Telugu voice never downloads the clips");
});

test("a device voice error: that sentence from the clips, the next sentence the device voice again", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  engine.failNext = ["synthesis-failed"];
  const s = new LocalSpeaker(manifest);
  const p = s.speak([line(L.qSave), line(L.qFuFeeding)]);
  await flush();
  lastNode?.onended?.();
  await p;
  assert.equal(started.at(-1)?.src, "/audio/te/q_save.mp3", "the failed sentence was played from its clip");
  assert.deepEqual(spoken, [line(L.qSave).te, line(L.qFuFeeding).te], "the next sentence tried the device voice");
  assert.equal(s.mode(), "device", "the device voice is not switched off");
  assert.equal(s.note(), null, "the next sentence worked, so no issue is shown");
});

test("the voice label says why a sentence used the clips", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  engine.failNext = ["interrupted"];
  const s = new LocalSpeaker(manifest);
  const p = s.speak([line(L.qSave)]);
  await flush();
  lastNode?.onended?.();
  await p;
  assert.equal(s.note(), "interrupted");
  assert.equal(s.mode(), "device");
});

test("the live-test case: a voice error during a long reply, then the next-day follow-up uses the device voice", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  const s = new LocalSpeaker(manifest);
  // the screen turns off in the middle of the guidance: Android reports an error for that sentence
  engine.failNext = ["synthesis-failed"];
  const p = s.speak([line(L.doLow)]);
  await flush();
  lastNode?.onended?.();
  await p;
  // ... and leaves its engine stuck "speaking" and paused
  engine.speaking = true;
  engine.paused = true;
  spoken.length = 0;
  started.length = 0;
  // next day, same page: the follow-up question
  await s.speak([line(L.qFuFeeding)]);
  assert.deepEqual(spoken, [line(L.qFuFeeding).te], "spoken by the device voice");
  assert.equal(started.length, 0, "no clip played");
  assert.ok(engine.cancels >= 1 && engine.resumes >= 1, "the stuck engine was reset first");
  assert.equal(s.mode(), "device");
});

// ---- 2. clips only without a Telugu voice ----

test("without a Telugu voice, the clips speak; all of them are preloaded once at start", async () => {
  synth.voices = [{ lang: "en-US", name: "English" }]; // Windows: voices, but none Telugu
  const s = new LocalSpeaker(manifest);
  assert.equal(s.mode(), "clips");
  await s.preload();
  assert.equal(fetched.length, CLIPS.size, "every clip fetched once");
  const p = s.speak([CONFIRM]);
  await flush();
  lastNode?.onended?.();
  await p;
  assert.equal(spoken.length, 0);
  assert.deepEqual(started.map((x) => x.src), ["cr_head_2_do", "n2", "point", "n8", "cr_tail_mgl"].map((id) => `/audio/te/${id}.mp3`));
  assert.equal(fetched.length, CLIPS.size, "nothing fetched again while speaking");
});

// ---- 3. whole-sentence clips: only numbers and dates are separate pieces ----

test("sentences around a number are whole clips: words · number · words", () => {
  assert.deepEqual(CONFIRM.parts.map((p) => p.clip), ["cr_head_2_do", "n2", "point", "n8", "cr_tail_mgl"]);
  assert.match(CLIPS.get("cr_head_2_do")!, /రెండో చెరువు ఆక్సిజన్/);
  assert.match(CLIPS.get("cr_tail_mgl")!, /ఎం జి పర్ లీటర్\. ఇప్పుడే కొలిచారు\. సరేనా\?/);
  assert.deepEqual(confirmReading(P2, "ph", 8.1, "pH", "2026-11-29T13:39:00.000Z").parts.map((p) => p.clip), ["cr_head_2_ph", "n8", "point", "n1", "cr_tail_none"]);
  assert.deepEqual(confirmPond(P2).parts.map((p) => p.clip), ["confirm_pond_2"]);
  assert.deepEqual(whichPond([P1, P2]).parts.map((p) => p.clip), ["which_pond_2"]);
  assert.deepEqual(confirmFeed(24).parts.map((p) => p.clip), ["n20", "n4", "kg_correct"]);
  const [head] = recall({ pond: P2, lastFeed: null, lastDo: null, lastConcern: null }, "2026-11-29");
  assert.deepEqual(head.parts.map((p) => p.clip), ["recall_head_2"]);
  // the screen text is unchanged
  assert.equal(confirmPond(P2).te, "రెండో చెరువు గురించేనా?");
});

// ---- 4. no gaps ----

test("the pieces of a sentence are scheduled back to back, with their silence trimmed", async () => {
  const player = new ClipPlayer();
  const p = player.playAll(["a.mp3", "b.mp3", "c.mp3"]);
  await flush();
  assert.equal(started.length, 3);
  const trimmed = (300 + 2 * KEEP_MS) / 1000; // 0.3 s of speech plus the margins, not 0.5 s
  for (const x of started) assert.ok(Math.abs(x.duration - trimmed) < 1e-9, `trimmed to ${x.duration}`);
  for (let i = 1; i < started.length; i++) {
    const gap = started[i].at - (started[i - 1].at + started[i - 1].duration);
    assert.ok(Math.abs(gap - PIECE_GAP_S) < 1e-9, `gap ${gap}`);
  }
  lastNode?.onended?.();
  await p;
});

test("trimBounds keeps the speech and a short margin, and leaves an all-silent clip alone", () => {
  const x = new Float32Array(1000);
  x.fill(0.3, 200, 700);
  assert.deepEqual(trimBounds(x, 1000, 0.012, 40), [160, 740]);
  assert.deepEqual(trimBounds(new Float32Array(50), 1000), [0, 50]);
});

test("stop() ends a sentence at once", async () => {
  const player = new ClipPlayer();
  const p = player.playAll(["x.mp3"]);
  await flush();
  player.stop();
  await p; // resolves without "ended"
});

// ---- 5. Sarvam's place is covered in fallback.browser.test.ts; here: which lines need it ----

test("only lines with the farmer's own words cannot be spoken by the clips", () => {
  const s = new LocalSpeaker(manifest);
  assert.equal(s.speaksFully(CONFIRM), true);
  assert.equal(s.speaksFully(line(L.doLow)), true);
  assert.equal(s.speaksFully(techReadback("ఏరేటర్ రాత్రంతా నడపండి")), false);
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  assert.equal(s.speaksFully(techReadback("ఏరేటర్ రాత్రంతా నడపండి")), true, "the device voice reads anything");
});

// ---- live test 29 Nov: the follow-up, opened right after a page load, used the clips on a phone with a voice ----

test("right after a page load, the speaker waits for the voices and uses the device voice, not the clips", async () => {
  synth.voices = []; // the list is still empty after the page load
  const s = new LocalSpeaker(manifest);
  const pre = s.preload();
  const p = s.speak([line(L.qFuFeeding)]);
  await new Promise((r) => setTimeout(r, 30));
  voicesArrive([{ lang: "en-IN", name: "English" }, { lang: "te-IN", name: "Telugu" }]);
  await Promise.all([p, pre]);
  assert.deepEqual(spoken, [line(L.qFuFeeding).te]);
  assert.equal(started.length, 0, "no clip played");
  assert.equal(fetched.length, 0, "no clip downloaded");
  assert.equal(s.mode(), "device", "the screen label says device voice");
});

test("speech blocked once (e.g. before a tap) uses clips for that line only; the device voice stays", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  synth.fail = "not-allowed";
  const s = new LocalSpeaker(manifest);
  const p = s.speak([line(L.qSave)]);
  await flush();
  lastNode?.onended?.();
  await p;
  assert.equal(started.at(-1)?.src, "/audio/te/q_save.mp3");
  synth.fail = false;
  await s.speak([line(L.qFuFeeding)]);
  assert.equal(spoken.at(-1), line(L.qFuFeeding).te);
  assert.equal(s.mode(), "device");
});

test("a device with no voices at all is not delayed on every sentence", async () => {
  synth.voices = [];
  const s = new LocalSpeaker(manifest);
  const t0 = Date.now();
  const p1 = s.speak([line(L.qSave)]);
  await new Promise((r) => setTimeout(r, 3100));
  lastNode?.onended?.();
  await p1;
  const t1 = Date.now();
  const p2 = s.speak([line(L.qSave)]);
  await flush();
  lastNode?.onended?.();
  await p2;
  assert.ok(Date.now() - t1 < 500, "second sentence starts at once");
  assert.ok(t1 - t0 >= 3000);
});

// ---- item 4: long text one sentence at a time ----

test("item 4: a long Telugu summary is spoken by the device voice one sentence at a time, in order; nothing is lost", async () => {
  synth.voices = [{ lang: "te-IN", name: "Telugu" }];
  const text =
    "రెండో చెరువు (పడమర) సారాంశం. సమస్య: రొయ్యలు రెండు రోజుల నుంచి మేత తినడం లేదు, గట్టు దగ్గరకు వస్తున్నాయి. ఆక్సిజన్ 2.8 mg/L, ఈ ఉదయం: నాలుగు కంటే తక్కువ. " +
    "మేత: 30 కేజీలు, ఈ రోజు. తర్వాత చేయాల్సినవి: ఏరేటర్లు ఇప్పుడే నడపండి, తర్వాతి మేత తర్వాత ట్రే చూడండి, ఈ రోజే మీ టెక్నీషియన్‌కు ఫోన్ చేయండి.";
  const s = new LocalSpeaker(manifest);
  await s.speak([{ id: "summary", te: text, en: "", parts: [{ te: text }] }]);
  assert.ok(spoken.length >= 4, `${spoken.length} utterances`);
  assert.equal(spoken.join(" "), text.replace(/\s+/g, " ").trim());
  assert.equal(spoken[0], "రెండో చెరువు (పడమర) సారాంశం.");
  assert.equal(started.length, 0, "no clip: the device voice said it all");
});
