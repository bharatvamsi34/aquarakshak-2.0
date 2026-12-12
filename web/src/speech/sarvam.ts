// Sarvam provider: audio is recorded in the browser and sent to OUR server, which calls Sarvam with the key.
// The browser never sees the key.

import type { Line } from "../../../shared/speech/lines.ts";
import type { ListenResult, Recognizer, Speaker, VoiceMode } from "./types.ts";
import { RetryGate, retryAfterMs } from "./retry.ts";
import { MAX_STT_SECONDS, MAX_TTS_CHARS } from "../../../shared/speech/limits.ts";
import { withVisitor } from "../visitor.ts";
import { sentences } from "./sentences.ts";

const MAX_MS = Math.min(25_000, MAX_STT_SECONDS * 1000); // the server refuses more than 30 s
const SILENCE_MS = 1500;
const NO_SPEECH_MS = 7000;

export class SarvamRecognizer implements Recognizer {
  readonly kind = "sarvam" as const;
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private discard = false;
  private inFlight = false;
  /** te-IN for farmers; en-IN only for Judge view's English mic (the same server route, with ?lang=en-IN). */
  readonly lang: "te-IN" | "en-IN";

  constructor(opts: { lang?: "te-IN" | "en-IN" } = {}) {
    this.lang = opts.lang ?? "te-IN";
  }

  busy(): boolean {
    return this.inFlight && this.rec === null;
  }

  available(): boolean {
    return typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  async listen(onInterim?: (text: string) => void): Promise<ListenResult> {
    if (this.inFlight) return { ok: false, reason: "busy" };
    if (!navigator.onLine) return { ok: false, reason: "offline" };
    this.inFlight = true;
    // a new listening session: an abort from now on (a tap) cancels this one, even while the mic is opening
    this.discard = false;
    try {
      try {
        this.stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        return { ok: false, reason: this.discard ? "aborted" : "not_allowed" };
      }
      if (this.discard) return { ok: false, reason: "aborted" };
      const blob = await this.record(this.stream, onInterim);
      if (this.discard) return { ok: false, reason: "aborted" };
      if (!blob) return { ok: false, reason: "no_speech" };
      onInterim?.("…");
      const r = await this.transcribe(blob);
      // aborted while the words were being turned into text: the result is dropped
      return this.discard ? { ok: false, reason: "aborted" } : r;
    } finally {
      this.inFlight = false;
      this.rec = null;
    }
  }

  /** Send recorded audio to our server, which calls Sarvam. Any server-side failure (no credits 402,
   *  rate limit 429, Sarvam down 502/503) is a "network" failure: the caller can switch to browser speech. */
  async transcribe(blob: Blob): Promise<ListenResult> {
    let res: Response;
    try {
      res = await fetch(this.lang === "en-IN" ? "/api/speech/stt?lang=en-IN" : "/api/speech/stt", { method: "POST", headers: withVisitor({ "content-type": blob.type || "audio/webm" }), body: blob });
    } catch {
      return { ok: false, reason: navigator.onLine ? "network" : "offline" };
    }
    // a spending limit (429 + Retry-After), too-long audio or Sarvam itself failing: all mean "use browser listening"
    if (!res.ok) {
      const wait = retryAfterMs(res);
      return { ok: false, reason: "network", detail: `server ${res.status}`, ...(wait ? { retryAfterMs: wait } : {}) };
    }
    const { text } = (await res.json()) as { text: string };
    return text ? { ok: true, text } : { ok: false, reason: "no_speech" };
  }

  /** Record until ~1.5 s of silence after speech, a tap on stop, or the time limit. Null if nothing was said. */
  private record(stream: MediaStream, onInterim?: (t: string) => void): Promise<Blob | null> {
    return new Promise((resolve) => {
      const type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      // 32 kbps Opus is clear for speech and keeps a 25 s answer near 100 KB
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
      this.rec = rec;
      const chunks: Blob[] = [];
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const t0 = performance.now();
      let lastLoud = 0;
      let spoke = false;
      const tick = window.setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        const now = performance.now();
        if (peak > 18) {
          lastLoud = now;
          if (!spoke) onInterim?.("🎙");
          spoke = true;
        }
        const done = (spoke && now - lastLoud > SILENCE_MS) || now - t0 > MAX_MS || (!spoke && now - t0 > NO_SPEECH_MS);
        if (done && rec.state === "recording") rec.stop();
      }, 100);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        window.clearInterval(tick);
        void ctx.close();
        resolve(spoke && chunks.length ? new Blob(chunks, { type: rec.mimeType || "audio/webm" }) : null);
      };
      rec.start(250);
    });
  }

  stop(): void {
    if (this.rec?.state === "recording") this.rec.stop();
  }

  abort(): void {
    this.discard = true;
    this.stop();
  }
}

/**
 * Sarvam speaking is the last resort: a line goes to Sarvam only when the device has no Telugu voice and
 * the recorded clips cannot cover it (the farmer's own words read back, on a laptop). Everything else is
 * spoken by the local speaker (device voice, then clips) with no server call and no credits.
 * On a Sarvam failure (credits run out, rate limit, down, no network) the line falls back to whatever
 * clips it has; Sarvam is tried again only after a short wait (retry.ts), not line by line.
 */
export class SarvamSpeaker implements Speaker {
  private audio: HTMLAudioElement | null = null;
  /** Each speak() call and each line get an id; stop() ends both. A stopped line's late callbacks are ignored,
   *  and its audio never starts after the stop (it may still be downloading). */
  private callSeq = 0;
  private lineSeq = 0;
  private current = 0;
  private fallback: Speaker;
  private gate: RetryGate;
  private onFail?: () => void;
  private onRecover?: () => void;

  constructor(fallback: Speaker, onFail?: () => void, opts: { now?: () => number; onRecover?: () => void } = {}) {
    this.fallback = fallback;
    this.onFail = onFail;
    this.onRecover = opts.onRecover;
    this.gate = new RetryGate(opts.now);
  }

  get degraded(): boolean {
    return this.gate.down;
  }

  /** Most lines are spoken by the device voice or the clips; Sarvam only fills in the rest. */
  mode(): VoiceMode {
    return this.fallback.mode();
  }

  note(): string | null {
    return this.fallback.note?.() ?? null;
  }

  /** The device voice can, or Sarvam is not resting after a failure. */
  speaksFreeText(): boolean {
    return (this.fallback.speaksFreeText?.() ?? false) || this.gate.canTry();
  }

  async speak(lines: Line[]): Promise<void> {
    this.halt();
    const call = ++this.callSeq;
    for (const l of lines) {
      if (call !== this.callSeq) return;
      // a new line: stop all audio first (Sarvam audio, the device voice and the clips)
      this.halt();
      const id = (this.current = ++this.lineSeq);
      // the device voice or the clips speak it in full: no server call, no credits
      if (this.fallback.speaksFully?.(l) ?? false) {
        await this.fallback.speak([l]);
        continue;
      }
      // one sentence at a time, in order (item 4): a long line is never cut off, nor refused for its length
      const pieces = sentences(l.parts.map((p) => p.te).join(" "));
      // a piece too long to send (the server would refuse it), or Sarvam is resting after a failure or a limit
      if (pieces.some((t) => t.length > MAX_TTS_CHARS) || !this.gate.canTry()) {
        await this.fallback.speak([l]);
        continue;
      }
      for (const text of pieces) {
        let wait = 0;
        try {
          const res = await fetch("/api/speech/tts", { method: "POST", headers: withVisitor({ "content-type": "application/json" }), body: JSON.stringify({ text }) });
          if (!res.ok) {
            wait = retryAfterMs(res);
            throw new Error(String(res.status));
          }
          const blob = await res.blob();
          if (this.gate.ok()) this.onRecover?.();
          if (call !== this.callSeq || id !== this.current) return; // stopped while it downloaded: never play it
          const url = URL.createObjectURL(blob);
          await this.play(url, id);
          URL.revokeObjectURL(url);
          if (call !== this.callSeq || id !== this.current) return; // stopped while it played: nothing more
        } catch {
          // a stopped line is not a failure; only a real Sarvam failure falls back to the clips
          if (call !== this.callSeq || id !== this.current) return;
          if (this.gate.fail(wait)) this.onFail?.();
          await this.fallback.speak([l]);
          break;
        }
      }
    }
  }

  /** Stop all audio: this speaker's Sarvam audio and the fallback (device voice and clips). */
  private halt(): void {
    this.current = 0;
    this.audio?.pause();
    this.audio = null;
    this.fallback.stop();
  }

  stop(): void {
    this.callSeq++;
    this.halt();
  }

  private play(src: string, id: number): Promise<void> {
    return new Promise((resolve) => {
      const a = new Audio(src);
      this.audio = a;
      // a late "ended" or "error" from a stopped line is ignored (the line is over either way)
      const end = () => resolve();
      a.onended = end;
      a.onerror = end;
      a.onpause = end;
      if (id !== this.current) return resolve();
      a.play().catch(end);
    });
  }
}
