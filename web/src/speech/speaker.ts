// Speaks our Lines. Order of preference, per line:
//   1. the device's own Telugu voice, the whole sentence as one utterance (Android Chrome has one)
//   2. pre-recorded Telugu clips, when every piece of the line has one (a laptop with no Telugu voice).
//      Clips are preloaded, their silence trimmed, and played back to back with no gap between pieces.
//   3. (SarvamSpeaker, sarvam.ts) Sarvam, for a line clips cannot cover, such as the farmer's own words
//   4. whatever clips exist for the line (numbers, units, pond names), skipping free text
//   5. silence: the screen always shows the Telugu text with its English gloss

import { CLIPS, type Line } from "../../../shared/speech/lines.ts";
import type { Speaker, VoiceMode } from "./types.ts";
import { sentences } from "./sentences.ts";

export interface ClipManifest {
  clips: Record<string, string>; // clip id → file name under /audio/te/
}

export async function loadManifest(): Promise<ClipManifest> {
  try {
    const res = await fetch("/audio/te/manifest.json", { cache: "no-cache" });
    if (!res.ok) return { clips: {} };
    const m = (await res.json()) as ClipManifest;
    return m && typeof m.clips === "object" ? m : { clips: {} };
  } catch {
    return { clips: {} };
  }
}

const isPunct = (s: string) => /^[\s?.,!:;]*$/.test(s);

export function teluguVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  return speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().replace("_", "-").startsWith("te")) ?? null;
}

/** Voices load asynchronously: on Android right after a page load the list is empty for a few seconds.
 *  Wait for them, at most `maxMs`. Deciding before they arrive picked the clips on a phone that has a voice. */
let voicesWait: Promise<void> | null = null;
export function voicesReady(maxMs = 3000): Promise<void> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve();
  if (speechSynthesis.getVoices().length) return Promise.resolve();
  // waited once already on this page (a device with no voices at all): don't delay every sentence
  return (voicesWait ??= new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(t);
      speechSynthesis.removeEventListener?.("voiceschanged", done);
      resolve();
    };
    const t = window.setTimeout(done, maxMs);
    speechSynthesis.addEventListener?.("voiceschanged", done);
  }));
}

/** For tests: forget that the voices were waited for. */
export function resetVoicesWait(): void {
  voicesWait = null;
}

// ---------- silence trimming ----------

/** Below this level a sample counts as silence (Sarvam clips start and end with ~0.2–0.5 s of it). */
export const SILENCE_LEVEL = 0.012;
/** Keep this much around the speech so words are not clipped. */
export const KEEP_MS = 40;

/** First and last sample to keep: the speech, plus a short margin. The whole clip if it is all silence. */
export function trimBounds(samples: Float32Array, sampleRate: number, level = SILENCE_LEVEL, keepMs = KEEP_MS): [number, number] {
  let a = 0;
  while (a < samples.length && Math.abs(samples[a]) < level) a++;
  if (a === samples.length) return [0, samples.length];
  let b = samples.length - 1;
  while (b > a && Math.abs(samples[b]) < level) b--;
  const keep = Math.round((keepMs / 1000) * sampleRate);
  return [Math.max(0, a - keep), Math.min(samples.length, b + 1 + keep)];
}

// ---------- gapless clip player ----------

type Ctx = AudioContext;
/** Pause between the pieces of one sentence (words · number · words), seconds. */
export const PIECE_GAP_S = 0.05;

/**
 * Plays clips with Web Audio: each file is fetched and decoded once, its silence trimmed, and the pieces
 * of a sentence are scheduled back to back on one clock, so there is no download or start-up gap between
 * them. Without Web Audio it falls back to one <audio> element per clip.
 */
export class ClipPlayer {
  private ctx: Ctx | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private sources: AudioBufferSourceNode[] = [];
  private audio: HTMLAudioElement | null = null;
  private finish: (() => void) | null = null;
  /** Bumped by stop(): a play started before the stop never sounds after it (one audio source at a time). */
  private token = 0;

  private context(): Ctx | null {
    if (this.ctx) return this.ctx;
    const C = (globalThis as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx }).AudioContext
      ?? (globalThis as { webkitAudioContext?: new () => Ctx }).webkitAudioContext;
    if (!C) return null;
    try {
      this.ctx = new C();
    } catch {
      return null;
    }
    return this.ctx;
  }

  get webAudio(): boolean {
    return this.context() !== null;
  }

  /** Fetch, decode and trim one clip (once). Null if it cannot be loaded: that piece is skipped. */
  load(src: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(src);
    if (!p) {
      p = this.decode(src);
      this.buffers.set(src, p);
    }
    return p;
  }

  private async decode(src: string): Promise<AudioBuffer | null> {
    const ctx = this.context();
    if (!ctx) return null;
    try {
      const res = await fetch(src);
      if (!res.ok) return null;
      const raw = await ctx.decodeAudioData(await res.arrayBuffer());
      const [a, b] = trimBounds(raw.getChannelData(0), raw.sampleRate);
      if (a === 0 && b === raw.length) return raw;
      const out = ctx.createBuffer(raw.numberOfChannels, b - a, raw.sampleRate);
      for (let ch = 0; ch < raw.numberOfChannels; ch++) out.copyToChannel(raw.getChannelData(ch).subarray(a, b), ch);
      return out;
    } catch {
      return null;
    }
  }

  /** Load many clips, a few at a time, without blocking speech. */
  async preload(srcs: string[], parallel = 6): Promise<void> {
    if (!this.context()) return;
    const queue = [...srcs];
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (queue.length) await this.load(queue.shift()!);
    }));
  }

  /** Play the pieces of one sentence back to back. Resolves when the last piece ends or on stop(). */
  async playAll(srcs: string[]): Promise<void> {
    const ctx = this.context();
    const tok = this.token;
    if (!ctx) {
      for (const s of srcs) {
        if (tok !== this.token) return;
        await this.playElement(s);
      }
      return;
    }
    const bufs = (await Promise.all(srcs.map((s) => this.load(s)))).filter((b): b is AudioBuffer => !!b);
    if (!bufs.length || tok !== this.token) return;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    if (tok !== this.token) return;
    if (ctx.state !== "running") {
      // the browser would not start audio (no tap yet): plain <audio> still plays
      for (const s of srcs) {
        if (tok !== this.token) return;
        await this.playElement(s);
      }
      return;
    }
    this.stop();
    const total = bufs.reduce((sum, b) => sum + b.duration + PIECE_GAP_S, 0);
    return new Promise<void>((resolve) => {
      // never hang the conversation if "ended" does not arrive
      const guard = setTimeout(() => this.done(), (total + 1.5) * 1000);
      this.finish = () => {
        clearTimeout(guard);
        resolve();
      };
      let t = ctx.currentTime + 0.02;
      bufs.forEach((buf, i) => {
        const node = ctx.createBufferSource();
        node.buffer = buf;
        node.connect(ctx.destination);
        node.start(t);
        t += buf.duration + (i < bufs.length - 1 ? PIECE_GAP_S : 0);
        if (i === bufs.length - 1) node.onended = () => this.done();
        this.sources.push(node);
      });
    });
  }

  private done() {
    this.sources = [];
    const f = this.finish;
    this.finish = null;
    f?.();
  }

  stop(): void {
    this.token++;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // not started yet
      }
    }
    this.audio?.pause();
    this.audio = null;
    this.done();
  }

  private playElement(src: string): Promise<void> {
    return new Promise((resolve) => {
      this.audio?.pause();
      const a = new Audio(src);
      this.audio = a;
      a.onended = () => resolve();
      a.onerror = () => resolve(); // a missing clip must never stop the conversation
      a.onpause = () => resolve(); // stopped by stop(): the play ends here
      a.play().catch(() => resolve());
    });
  }
}

// ---------- the local speaker ----------

/** How long to wait for the device's voices before deciding there is no Telugu voice. */
export const VOICE_WAIT_MS = 3000;

/**
 * Android Chrome can leave its speech engine paused, or "speaking" with nothing playing, after the screen
 * has been off. Nothing of ours is speaking when a new sentence starts, so clear that state first.
 */
export function unstickSpeech(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  if (speechSynthesis.paused) speechSynthesis.resume();
}

export class LocalSpeaker implements Speaker {
  private manifest: ClipManifest;
  private player: ClipPlayer;
  /** The line being spoken now (0: none). Each line gets a new id; stop() and every new speak() end the old one,
   *  so a late "end" or "error" from a cancelled line (Chrome reports "interrupted") is ignored, never a failure. */
  private lineSeq = 0;
  private current = 0;
  /** Each speak() call; stop() ends the call too, so its remaining lines are not spoken. */
  private callSeq = 0;
  /** Why the last sentence was not spoken by the device voice (its error), or null. Shown on screen.
   *  A device voice error never switches the voice off: the next sentence tries the device voice again.
   *  (It used to switch to the clips for the whole page session, so a screen turned off during a long
   *  reply left even the next day's follow-up on the clips.) */
  private issue: string | null = null;

  constructor(manifest: ClipManifest, player = new ClipPlayer()) {
    this.manifest = manifest;
    this.player = player;
    if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.getVoices(); // start loading voices early
  }

  private has(id: string | undefined) {
    return !!id && !!this.manifest.clips[id];
  }

  private src(id: string) {
    return `/audio/te/${this.manifest.clips[id]}`;
  }

  private fullyRecorded(l: Line) {
    return l.parts.every((p) => this.has(p.clip) || isPunct(p.te));
  }

  private voice(): SpeechSynthesisVoice | null {
    return teluguVoice();
  }

  /** Why the last sentence fell back to the clips, for the voice label; null when all is well. */
  note(): string | null {
    return this.issue;
  }

  /** Clips are needed on this device: there is no working Telugu voice. */
  needsClips(): boolean {
    return this.voice() === null;
  }

  /** Download and decode every clip now, so speech has no gaps. Only where clips are needed: the voices
   *  are awaited first, so a phone whose Telugu voice loads late does not download them. */
  async preload(force = false): Promise<void> {
    await voicesReady(VOICE_WAIT_MS);
    if (!force && !this.needsClips()) return;
    return this.player.preload(Object.keys(this.manifest.clips).filter((id) => CLIPS.has(id)).map((id) => this.src(id)));
  }

  /** Overall: device voice, else all clips recorded, else some clips, else none. */
  mode(): VoiceMode {
    if (this.voice()) return "device";
    const ids = [...CLIPS.keys()];
    const have = ids.filter((id) => this.has(id)).length;
    if (have === ids.length) return "clips";
    if (have > 0) return "partial-clips";
    return "none";
  }

  coverage(): { have: number; total: number } {
    const ids = [...CLIPS.keys()];
    return { have: ids.filter((id) => this.has(id)).length, total: ids.length };
  }

  /** How this line will sound: the device voice, all clips, some clips, or nothing. */
  howFor(l: Line): VoiceMode {
    if (this.voice()) return "device";
    if (this.fullyRecorded(l)) return "clips";
    if (l.parts.some((p) => this.has(p.clip))) return "partial-clips";
    return "none";
  }

  /** This line can be spoken in full without a server: device voice, or every piece recorded. */
  speaksFreeText(): boolean {
    return this.voice() !== null;
  }

  speaksFully(l: Line): boolean {
    const how = this.howFor(l);
    return how === "device" || how === "clips";
  }

  async speak(lines: Line[]): Promise<void> {
    // a new speech ends whatever was playing: never two audio sources at once
    this.halt();
    const call = ++this.callSeq;
    // Right after a page load the voice list may still be empty: wait for it before choosing clips.
    await voicesReady(VOICE_WAIT_MS);
    for (const l of lines) {
      if (call !== this.callSeq) return;
      const id = this.beginLine();
      if (this.howFor(l) === "device") {
        // one sentence at a time, in order: a browser cuts a long utterance off partway (item 4)
        let r: { ok: true } | { ok: false; error: string } = { ok: true };
        for (const s of sentences(l.parts.map((p) => p.te).join(" "))) {
          r = await this.say(s, id);
          if (call !== this.callSeq || id !== this.current) return; // stopped: not a failure, and nothing more plays
          if (!r.ok) break;
        }
        if (r.ok) {
          this.issue = null;
          continue;
        }
        // a real device voice failure: this sentence from the clips; the next sentence tries the device voice again
        this.issue = r.error;
        void this.preload(true); // the clips may be needed again: load them so they play without gaps
      }
      const ids = l.parts.map((p) => p.clip).filter((cid): cid is string => this.has(cid));
      if (ids.length) await this.player.playAll(ids.map((cid) => this.src(cid)));
      if (call !== this.callSeq) return;
    }
    if (call === this.callSeq) this.current = 0;
  }

  /** A new line: stop all audio first (device voice and clips), then give the line its id. */
  private beginLine(): number {
    this.halt();
    this.current = ++this.lineSeq;
    return this.current;
  }

  /** Stop the device voice and the clips, and end the current line (its late callbacks are then ignored). */
  private halt(): void {
    this.current = 0;
    this.player.stop();
    if (typeof window !== "undefined" && "speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
  }

  stop(): void {
    this.callSeq++;
    this.halt();
    if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
  }

  /** Speak one sentence with the device voice. On an error, nothing (or not all) was spoken. */
  private say(text: string, id: number): Promise<{ ok: true } | { ok: false; error: string }> {
    const voice = this.voice();
    if (!voice) return Promise.resolve({ ok: false, error: "no voice" });
    unstickSpeech();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "te-IN";
      u.voice = voice;
      u.rate = 0.95;
      let finished = false;
      const done = (r: { ok: true } | { ok: false; error: string }) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(guard);
        resolve(r);
      };
      // Chrome sometimes never fires onend: don't hang the conversation.
      const guard = window.setTimeout(() => done({ ok: true }), 1500 + text.length * 120);
      u.onend = () => done({ ok: true });
      u.onerror = (e) => {
        // a line we stopped (a tap, a new line, stop()) is not a failure, whatever the browser reports
        // ("interrupted", "canceled"); anything else (the screen turned off, say) is, for this sentence
        if (id !== this.current) return done({ ok: true });
        done({ ok: false, error: String(e.error || "error") });
      };
      speechSynthesis.speak(u);
    });
  }
}
