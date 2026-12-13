// Judge view on a real phone: sample responses tapped while the app speaks or listens. The real conversation hook
// (useConversation, run on a minimal hooks runtime) with the real LocalSpeaker over a fake device voice and
// fake clips, and a recognizer that misbehaves as phones do: a cancelled listening session reports "nothing heard".
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { Concern, PondOverview } from "../../../shared/types.ts";
import type { Ctx } from "../../../shared/engine/conversation.ts";
import type { ListenResult, Recognizer } from "../speech/types.ts";

register(new URL("../../test/fake-react-loader.mjs", import.meta.url));

// ---- a browser, just enough ----
const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });

/** Every audio source playing now (device voice, clips, Sarvam audio), and the most ever playing at once. */
const audio = { active: new Set<string>(), max: 0, clips: 0, said: [] as string[], overlap: "" };
const on = (name: string) => {
  audio.active.add(name);
  if (audio.active.size > audio.max) audio.overlap = [...audio.active].join(" + ");
  audio.max = Math.max(audio.max, audio.active.size);
};
const off = (name: string) => audio.active.delete(name);

// The device voice: one utterance plays at a time; cancel() stops it and, like Chrome, reports "interrupted" late.
const LINE_MS = 30;
let speaking: { u: FakeUtterance; timer: ReturnType<typeof setTimeout> } | null = null;
let failNext: string | null = null;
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
g.SpeechSynthesisUtterance = FakeUtterance;
let utt = 0;
g.speechSynthesis = {
  getVoices: () => [{ lang: "te-IN", name: "Telugu" }],
  get speaking() { return !!speaking; },
  get pending() { return false; },
  get paused() { return false; },
  speak(u: FakeUtterance) {
    const name = `voice#${++utt}`;
    on(name);
    audio.said.push(u.text);
    if (failNext) {
      const err = failNext;
      failNext = null;
      off(name);
      setTimeout(() => u.onerror?.({ error: err }), 1);
      return;
    }
    const timer = setTimeout(() => {
      off(name);
      speaking = null;
      u.onend?.();
    }, LINE_MS);
    speaking = { u, timer };
    (u as unknown as { _name: string })._name = name;
  },
  cancel() {
    if (!speaking) return;
    const { u, timer } = speaking;
    speaking = null;
    clearTimeout(timer);
    off((u as unknown as { _name: string })._name);
    setTimeout(() => u.onerror?.({ error: "interrupted" }), 2); // the late callback of a cancelled line
  },
  resume() {},
  addEventListener() {},
  removeEventListener() {},
};

/** Fake clips: playAll plays for a while (one source), stop() ends it. */
class FakePlayer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private resolve: (() => void) | null = null;
  async preload() {}
  async load() { return null; }
  playAll(srcs: string[]): Promise<void> {
    this.stop();
    audio.clips++;
    on("clip");
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.timer = setTimeout(() => this.end(), LINE_MS + srcs.length);
    });
  }
  private end() {
    off("clip");
    const r = this.resolve;
    this.resolve = null;
    r?.();
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.end();
  }
}

/** A recognizer that behaves like a phone's: abort() ends the session with "nothing heard" a moment later. */
class PhoneRecognizer implements Recognizer {
  readonly kind = "browser" as const;
  listening = 0;
  sessions = 0;
  private pending: ((r: ListenResult) => void) | null = null;
  available() { return true; }
  listen(): Promise<ListenResult> {
    if (this.pending) return Promise.resolve({ ok: false, reason: "busy" });
    this.sessions++;
    this.listening++;
    return new Promise((resolve) => {
      this.pending = (r) => {
        this.listening--;
        this.pending = null;
        resolve(r);
      };
    });
  }
  private end(r: ListenResult) {
    const p = this.pending;
    if (p) setTimeout(() => p(r), 3);
  }
  stop() { this.end({ ok: false, reason: "no_speech" }); }
  abort() { this.end({ ok: false, reason: "no_speech" }); } // the phone bug: not reported as "aborted"
}

// ---- the API ----
const posts: { path: string; body: string }[] = [];
let nextId = 1;
g.fetch = async (path: string, init?: RequestInit) => {
  await new Promise((r) => setTimeout(r, 4));
  if (init?.method === "POST") posts.push({ path, body: String(init.body) });
  return new Response(JSON.stringify({ id: nextId++ }), { status: 200, headers: { "content-type": "application/json" } });
};

const { renderHook } = (await import("../../test/fake-react.mjs")) as { renderHook: (fn: () => unknown) => { result: Hook; unmount(): void } };
const { useConversation } = await import("./useConversation.ts");
const { LocalSpeaker } = await import("../speech/speaker.ts");
const { SarvamSpeaker } = await import("../speech/sarvam.ts");
const { pausable } = await import("./pausable.ts");
const { judgeSamples, isRetry } = await import("./judgeSamples.ts");
const { CLIPS } = await import("../../../shared/speech/lines.ts");

type Hook = ReturnType<typeof useConversation>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pond = (n: number, te: string, en: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${en}`, nameTe: te, sideEn: en, sideTe: te, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx = (): Ctx => ({ ponds: [pond(1, "ఒకటో చెరువు", "East"), pond(2, "రెండో చెరువు", "West")], now: "2026-11-30T05:00:00.000Z", today: "2026-11-30" });
/** Every clip recorded, so a voice failure would be heard as clips. */
const manifest = { clips: Object.fromEntries([...CLIPS.keys()].map((id) => [id, `${id}.mp3`])) };

function reset() {
  audio.active.clear();
  audio.max = 0;
  audio.clips = 0;
  audio.said = [];
  audio.overlap = "";
  posts.length = 0;
  failNext = null;
}

function mount(o: { mode: "emergency" | "followup" | "aftercall"; pondId?: string | null; concern?: Concern; speaker?: InstanceType<typeof LocalSpeaker>; recognizer?: Recognizer }) {
  const speaker = o.speaker ?? new LocalSpeaker(manifest, new FakePlayer() as never);
  const recognizer = o.recognizer ?? new PhoneRecognizer();
  const h = renderHook(() =>
    useConversation({ ctx, recognizer, speaker, mode: o.mode, pondId: o.pondId ?? null, concern: o.concern, onSaved: () => {} }),
  );
  return { h, speaker, recognizer };
}

/** Tap the sample whose English starts with `en`, quickly: the app is still speaking or listening. */
async function tapQuick(h: { result: Hook }, en: string) {
  for (let i = 0; i < 200 && h.result.status === "saving"; i++) await sleep(2);
  const step = h.result.reply?.session.step;
  const ph = judgeSamples(step, true, false, h.result.used).find((p) => p.en.startsWith(en));
  assert.ok(ph, `step ${step}: no sample "${en}"`);
  h.result.demoSay(ph.te, ph.en);
  await sleep(6); // well inside the 30 ms the reply takes to speak
}

/** Item 10: every flow speaks its opening line first, then listens. Wait for the listening to start. */
async function untilListening(h: { result: Hook }, rec?: { listening: number }) {
  for (let i = 0; i < 100 && (h.result.status !== "listening" || (rec && rec.listening < 1)); i++) await sleep(2);
}

const retries = (h: { result: Hook }) => h.result.turns.filter((t) => t.who === "app" && isRetry(t.lines));

async function run(h: { result: Hook }, plan: Record<string, string[]>) {
  for (let n = 0; n < 40; n++) {
    await sleep(2);
    const step = h.result.reply?.session.step;
    if (!step || step === "done") return;
    if (step === "saving") continue;
    const want = plan[step]?.shift();
    assert.ok(want, `no answer planned for step ${step}; turns: ${h.result.turns.map((t) => (t.who === "farmer" ? "F:" + t.text : "A:" + t.lines.map((l) => l.id).join(","))).join(" | ")}`);
    await tapQuick(h, want);
  }
}

test("Bug A: a tap while the device voice speaks is not a voice failure: no clip plays over the next line, no error label", async () => {
  reset();
  const speaker = new LocalSpeaker(manifest, new FakePlayer() as never);
  const { L, line } = await import("../../../shared/speech/lines.ts");
  void speaker.speak([line(L.notHeard), line(L.notHeard)]);
  await sleep(8);
  // a tap: stop, then the next reply speaks at once; the cancelled line's "interrupted" arrives late
  speaker.stop();
  const next = speaker.speak([line(L.notHeard)]);
  await sleep(10);
  assert.equal(audio.clips, 0, "no recorded clip played");
  assert.ok(audio.max <= 1, "never two audio sources at once");
  await next;
  assert.equal(speaker.note(), null, "no 'device voice error: interrupted'");
  // a real voice failure still falls back to the recorded clip for that line
  reset();
  failNext = "synthesis-failed";
  await speaker.speak([line(L.notHeard)]);
  assert.equal(audio.clips, 1, "a real failure: the clip");
  assert.equal(speaker.note(), "synthesis-failed");
  assert.ok(audio.max <= 1, `audio sources at once: ${audio.overlap}`);
});

test("Bug A: Sarvam audio still downloading when a tap stops it never plays", async () => {
  reset();
  const played: string[] = [];
  g.Audio = class {
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onpause: (() => void) | null = null;
    src: string;
    constructor(src: string) {
      this.src = src;
    }
    play() { played.push(this.src); on("sarvam"); setTimeout(() => { off("sarvam"); this.onended?.(); }, LINE_MS); return Promise.resolve(); }
    pause() { off("sarvam"); this.onpause?.(); }
  };
  g.URL = Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
  const local = new LocalSpeaker({ clips: {} }, new FakePlayer() as never);
  (local as unknown as { voice: () => null }).voice = () => null; // a laptop: no device voice, no clips
  const sarvam = new SarvamSpeaker(local);
  const { L, line } = await import("../../../shared/speech/lines.ts");
  // the download is held open until after the tap, so the tap always lands mid-download, however slow the machine
  // (a fixed 4 ms download raced a 1 ms wait and failed once on a busy CI runner)
  const realFetch = g.fetch;
  let finish!: () => void;
  const downloaded = new Promise<void>((r) => (finish = r));
  let asked = 0;
  g.fetch = async (path: string, init?: RequestInit) => {
    asked++;
    await downloaded;
    return realFetch(path, init);
  };
  try {
    void sarvam.speak([line(L.notHeard)]);
    for (let i = 0; i < 100 && !asked; i++) await sleep(1);
    assert.equal(asked, 1, "the audio download started");
    sarvam.stop(); // the tap, while the audio downloads
    finish();
    await sleep(20);
    assert.deepEqual(played, [], "never played after the stop");
    assert.ok(audio.max <= 1, `audio sources at once: ${audio.overlap}`);
  } finally {
    g.fetch = realFetch;
  }
});

test("Bug B: a sample tapped while the mic listens cancels that session: no 'I couldn't hear', no second listen", async () => {
  reset();
  const rec = new PhoneRecognizer();
  const { h } = mount({ mode: "emergency", recognizer: rec });
  await sleep(2);
  assert.equal(h.result.status, "speaking", "the opening line is spoken first, the mic is not open yet");
  assert.equal(rec.listening, 0);
  await untilListening(h, rec);
  assert.equal(h.result.status, "listening");
  assert.ok(audio.said.length >= 1, "the opening line was spoken before listening");
  await tapQuick(h, "Prawns in Pond 2");
  await sleep(60);
  assert.deepEqual(retries(h), [], "no retry message after a tap");
  assert.ok(rec.listening <= 1, "never two listening sessions");
  assert.equal(h.result.reply?.session.step, "confirm_pond");
  h.unmount();
});

test("fast taps through the main flow, the follow-up and After the call: one audio source at a time, no retry message, nothing saved twice", async () => {
  // main flow, with the low reading
  reset();
  const main = mount({ mode: "emergency" });
  await run(main.h, {
    report: ["Prawns in Pond 2"], confirm_pond: ["Yes"], ask_since: ["Since two days"], ask_feed: ["Gave 24 kg"], confirm_feed: ["Yes"],
    ask_tested: ["Yes"], ask_reading: ["Oxygen 2.8"], ask_unit: ["mg/L"], confirm_reading: ["Yes"], ask_more: ["No"], ask_save: ["Yes"],
  });
  await sleep(80);
  assert.equal(main.h.result.reply?.session.step, "done");
  assert.equal(main.h.result.reply?.session.outcome, "saved");
  assert.deepEqual(retries(main.h), []);
  assert.equal(posts.filter((p) => p.path.endsWith("/sessions")).length, 1, "the session saved once");
  assert.ok(audio.max <= 1, `audio sources at once: ${audio.max}`);
  assert.equal(audio.clips, 0, "no clip fallback after a tap");
  assert.equal(main.speaker.note(), null);
  main.h.unmount();

  // the follow-up
  reset();
  const concern: Concern = { id: 1, pondId: "pond-2", openedAt: "2026-11-29T09:00:00.000Z", status: "open", symptoms: ["off_feed"], summaryEn: "Off-feed", summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false };
  const fu = mount({ mode: "followup", pondId: "pond-2", concern });
  await run(fu.h, { fu_feeding: ["Eating well"], fu_measured: ["No"], ask_save: ["Yes"] });
  await sleep(80);
  assert.equal(fu.h.result.reply?.session.step, "done");
  assert.deepEqual(retries(fu.h), []);
  assert.equal(posts.filter((p) => p.path.includes("/followups")).length, 1, "the follow-up saved once");
  assert.ok(audio.max <= 1, `audio sources at once: ${audio.overlap}`);
  assert.equal(audio.clips, 0);
  fu.h.unmount();

  // After the call: an ordinary step, then (its sample now hidden) the medicine step
  reset();
  const ac = mount({ mode: "aftercall", pondId: "pond-2" });
  await run(ac.h, { ac_step: ["Run the aerators", "Spray 2 litres of medicine"], ac_confirm: ["Yes", "Yes"], ac_more: ["Yes", "No"] });
  await sleep(80);
  assert.deepEqual(retries(ac.h), []);
  const steps = posts.filter((p) => p.path.endsWith("/tech-steps")).map((p) => JSON.parse(p.body).text);
  assert.deepEqual(steps, ["రాత్రంతా ఏరేటర్లు నడపండి", "ఎకరానికి 2 లీటర్లు మందు చల్లండి"], "each step saved once");
  assert.ok(audio.max <= 1, `audio sources at once: ${audio.overlap}`);
  assert.equal(audio.clips, 0);
  ac.h.unmount();
});

test("Bug C: a used sample is hidden in that conversation, and an identical technician step is never saved twice", async () => {
  // hidden: the technician step and the reading, once used; yes / no / that's all stay
  const used = ["రాత్రంతా ఏరేటర్లు నడపండి", "ఆక్సిజన్ 2.8", "అంతే"];
  const ac = judgeSamples("ac_step", true, false, used).map((p) => p.en);
  assert.ok(!ac.some((e) => e.startsWith("Run the aerators")));
  assert.ok(ac.includes("That's all"), "That's all is always offered");
  assert.ok(!judgeSamples("ask_reading", true, false, used).some((p) => p.en === "Oxygen 2.8"));
  assert.deepEqual(judgeSamples("ac_confirm", true, false, ["అవును"]).map((p) => p.en), ["Yes", "No"]);

  // the same step typed twice in one After the call: saved once
  reset();
  const { h } = mount({ mode: "aftercall", pondId: "pond-2" });
  for (const t of ["రాత్రంతా ఏరేటర్లు నడపండి", "అవును", "అవును", "రాత్రంతా ఏరేటర్లు నడపండి", "అవును", "కాదు"]) {
    for (let i = 0; i < 200 && h.result.status === "saving"; i++) await sleep(2);
    h.result.typed(t);
    await sleep(12);
  }
  await sleep(60);
  assert.equal(posts.filter((p) => p.path.endsWith("/tech-steps")).length, 1, "the identical step is not saved again");
  h.unmount();
});

test("switching tabs while it speaks or listens stops both: no error message, nothing saved", async () => {
  reset();
  const rec = new PhoneRecognizer();
  const local = new LocalSpeaker(manifest, new FakePlayer() as never);
  const p = pausable(() => rec, () => local);
  const { h } = mount({ mode: "emergency", recognizer: p.recognizer, speaker: p.speaker as never });
  await untilListening(h, rec);
  assert.equal(rec.listening, 1);
  p.pause(); // tab change while listening
  await sleep(30);
  assert.equal(rec.listening, 0, "the mic stopped");
  assert.deepEqual(retries(h), [], "no error message");
  p.resume();
  await tapQuick(h, "Prawns in Pond 2"); // the reply starts speaking
  assert.ok(audio.active.size >= 1, `speaking: ${[...audio.active]} status ${h.result.status} said ${audio.said.length}`);
  p.pause(); // tab change while speaking
  await sleep(1);
  assert.equal(audio.active.size, 0, "the voice stopped");
  await sleep(60);
  assert.deepEqual(retries(h), []);
  assert.equal(posts.length, 0, "nothing saved");
  assert.ok(audio.max <= 1, `audio sources at once: ${audio.overlap}`);
  h.unmount();
});

test("Reset demo discards any paused or in-progress conversation, stops audio and the mic; the next mic tap starts fresh", async () => {
  const nav = await import("../nav.ts");
  // a conversation in progress, left for the Home tab (paused there)
  let n = nav.mic(nav.initialNav({ name: "home" }), 1, "pond-2");
  n = nav.tab(n, "home", "pond-2");
  assert.ok(nav.inProgress(n), "paused, in progress");
  n = nav.discard(n);
  assert.equal(n.convo, null, "discarded");
  assert.deepEqual(n.view, { name: "home" });
  const fresh = nav.mic(n, 2, "pond-2");
  assert.equal(fresh.convo?.key, 2, "a brand new conversation, not the old one");
  assert.equal(fresh.convo?.mode, "emergency");
  // a finished one too, and one in Judge view: Judge view is not part of this state at all
  assert.equal(nav.discard(nav.setDone(nav.mic(nav.initialNav({ name: "home" }), 3, null), true)).convo, null);
  // the app: Reset stops the conversation's mic and voice and the app's own, then discards, then resets the farm
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  // ...and forgets the conversation kept for a reload (item 16)
  assert.match(app, /const resetDemo = \(\) => \{\s*convoSpeech\?\.pause\(\);\s*recognizer\.abort\(\);\s*voice\?\.stop\(\);\s*setNav\(nav\.discard\);\s*clearConvo\(\);\s*return demo\(api\.resetDemo\);\s*\};/);
  assert.match(app, /onResetDemo=\{resetDemo\}/);
  // the discarded conversation unmounts: its hook stops listening and speaking (as on any unmount)
  reset();
  const rec = new PhoneRecognizer();
  const { h } = mount({ mode: "emergency", recognizer: rec });
  await untilListening(h, rec);
  assert.equal(rec.listening, 1);
  h.unmount();
  await sleep(20);
  assert.equal(rec.listening, 0, "the mic stopped");
  assert.equal(audio.active.size, 0, "no audio");
  assert.equal(posts.length, 0, "nothing saved");
});

test("switching Judge view on or off mid-conversation keeps the same conversation and never starts a second one", async () => {
  reset();
  const rec = new PhoneRecognizer();
  const { h } = mount({ mode: "emergency", recognizer: rec });
  await untilListening(h, rec);
  await tapQuick(h, "Prawns in Pond 2");
  await sleep(50);
  const turns = h.result.turns.map((t) => t.id);
  const session = h.result.reply?.session;
  // the parent re-renders (as the Judge toggle does): the hook keeps its conversation; start() is not run again
  for (let i = 0; i < 4; i++) {
    (h as unknown as { rerender: () => void }).rerender();
    await sleep(2);
  }
  assert.deepEqual(h.result.turns.map((t) => t.id), turns, "the same turns");
  assert.equal(h.result.reply?.session, session, "the same session");
  assert.equal(h.result.reply?.session.step, "confirm_pond", "still at the same step, not back at the start");
  h.unmount();
  // the app: the toggle only changes the display; the conversation is keyed by its own id, never by Judge view
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /<JudgeToggle on=\{judge\} onChange=\{setJudge\} \/>/);
  assert.match(app, /key=\{navState\.convo\.key\}/);
  assert.doesNotMatch(app, /key=\{[^}]*judge/);
  const hook = readFileSync(new URL("./useConversation.ts", import.meta.url), "utf8");
  assert.doesNotMatch(hook, /judge/i, "the conversation hook does not depend on Judge view");
});

// ---- Brain v2, stage one: the microphone and the voice (items 10, 11, 12, 16) ----

test("Item 10 and 11: every flow speaks its opening line before the mic opens, and the mic is never open while the voice plays", async () => {
  for (const mode of ["emergency", "followup", "aftercall"] as const) {
    reset();
    const rec = new PhoneRecognizer();
    const concern: Concern = { id: 1, pondId: "pond-2", openedAt: "2026-11-29T09:00:00.000Z", status: "open", symptoms: ["off_feed"], summaryEn: "Off-feed", summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false };
    const { h } = mount({ mode, pondId: "pond-2", concern, recognizer: rec });
    let overlap = 0;
    for (let i = 0; i < 60; i++) {
      if (rec.listening > 0 && audio.active.size > 0) overlap++;
      await sleep(2);
    }
    assert.ok(audio.said.length >= 1, `${mode}: the opening was spoken`);
    assert.equal(rec.sessions, 1, `${mode}: then it listened, once`);
    assert.equal(overlap, 0, `${mode}: never listening while speaking`);
    assert.equal(h.result.status, "listening", `${mode}: the status says listening`);
    h.unmount();
  }
});

test("Item 12: pause stops the voice and the mic, ignores what is heard, and Resume repeats the question and listens", async () => {
  reset();
  const rec = new PhoneRecognizer();
  const { h } = mount({ mode: "emergency", recognizer: rec });
  await sleep(4);
  assert.equal(h.result.status, "speaking");
  h.result.pause();
  await sleep(2);
  assert.equal(audio.active.size, 0, "the voice stopped at once");
  assert.equal(h.result.paused, true);
  assert.equal(h.result.status, "idle");
  await sleep(60);
  assert.equal(rec.sessions, 0, "the mic never opened while paused");
  const turnsBefore = h.result.turns.length;
  // Resume: the question again, spoken, then the mic
  const saidBefore = audio.said.length;
  h.result.resume();
  await untilListening(h, rec);
  assert.equal(h.result.paused, false);
  assert.ok(audio.said.length > saidBefore, "the question was spoken again");
  assert.equal(h.result.turns.length, turnsBefore + 1, "and shown again in the chat");
  assert.equal(rec.sessions, 1);
  // paused while listening: the mic stops, and what it hears afterwards is ignored
  h.result.pause();
  await sleep(20);
  assert.equal(rec.listening, 0, "the mic stopped");
  assert.equal(h.result.reply?.session.step, "report", "nothing was answered");
  assert.deepEqual(retries(h), [], "no 'I couldn't hear' for the stopped session");
  // a tap is the farmer acting on purpose: it ends the pause and is answered
  await tapQuick(h, "Prawns in Pond 2");
  await sleep(40);
  assert.equal(h.result.paused, false);
  assert.equal(h.result.reply?.session.step, "confirm_pond");
  h.unmount();
});

test("Item 16: a conversation brought back after a reload is exactly as it was, paused and silent; Resume repeats the question", async () => {
  reset();
  const first = mount({ mode: "emergency" });
  await untilListening(first.h);
  await tapQuick(first.h, "Prawns in Pond 2");
  await sleep(60);
  const snap = { session: first.h.result.reply!.session, reply: first.h.result.reply!, turns: first.h.result.turns, used: first.h.result.used };
  first.h.unmount();
  // the reload
  reset();
  const rec = new PhoneRecognizer();
  const speaker = new LocalSpeaker(manifest, new FakePlayer() as never);
  const h = renderHook(() =>
    useConversation({ ctx, recognizer: rec, speaker, mode: "emergency", pondId: null, onSaved: () => {}, restore: JSON.parse(JSON.stringify(snap)) }),
  );
  await sleep(40);
  assert.equal(h.result.paused, true, "paused");
  assert.equal(audio.said.length, 0, "nothing spoken");
  assert.equal(rec.sessions, 0, "nothing heard");
  assert.equal(h.result.reply?.session.step, "confirm_pond", "at the same step");
  assert.deepEqual(h.result.turns.map((t) => t.id), snap.turns.map((t) => t.id), "the same chat");
  h.result.resume();
  await untilListening(h, rec);
  assert.ok(audio.said.length >= 1, "the question was repeated");
  assert.equal(h.result.reply?.session.step, "confirm_pond");
  h.unmount();
});

test("Item 16: only an unfinished conversation from today's demo date is kept; Back to Home and Reset forget it", async () => {
  const { loadConvo, storeConvo, clearConvo, savedKey } = await import("./saved.ts");
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const V = "a".repeat(32);
  const base = { v: 1 as const, key: 1, mode: "emergency" as const, pondId: null, today: "2026-11-30", turns: [], used: [] };
  const at = (step: string) => {
    const session = { step } as never;
    return { ...base, session, reply: { session } as never };
  };
  storeConvo(at("ask_since"), store, V);
  assert.ok(mem.has(savedKey(V)));
  assert.equal(loadConvo("2026-11-30", store, V)?.session.step, "ask_since");
  assert.equal(loadConvo("2026-12-01", store, V), null, "another demo day: not brought back");
  assert.equal(loadConvo("2026-11-30", store, "b".repeat(32)), null, "another visitor: nothing");
  storeConvo(at("done"), store, V);
  assert.equal(mem.has(savedKey(V)), false, "finished: forgotten");
  storeConvo(at("saving"), store, V);
  assert.equal(loadConvo("2026-11-30", store, V), null, "waiting on a save: not brought back");
  clearConvo(store, V);
  assert.equal(mem.size, 0);
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /onHome=\{\(\) => \{\s*clearHash\(\);\s*clearConvo\(\);/, "Back to Home forgets it");
});
