// Judge view with the mic set to English: each line's English is spoken instead of its Telugu. The screen is
// unchanged (English, with the Telugu line under it). Order of preference, per line:
//   1. the device's own English voice (en-IN first, then any English voice)
//   2. Sarvam's English voice, through our server (only where the server has a Sarvam key)
//   3. the usual Telugu speaker (device voice or recorded clips), so the visitor still hears the app
// Only code's own English is spoken. A line the AI reworded is spoken as the fixed line it replaced, and the AI's
// linking sentence has already passed the same checks in English as in Telugu (shared/brain/turn.ts checkLinkEn).

import type { Line } from "../../../shared/speech/lines.ts";
import { MAX_TTS_CHARS } from "../../../shared/speech/limits.ts";
import type { Speaker, VoiceMode } from "./types.ts";
import { RetryGate, retryAfterMs } from "./retry.ts";
import { unstickSpeech, voicesReady, VOICE_WAIT_MS } from "./speaker.ts";
import { withVisitor } from "../visitor.ts";
import { sentences } from "./sentences.ts";

/** The device's English voice: Indian English first, then any English voice. */
export function englishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = speechSynthesis.getVoices();
  const lang = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
  return voices.find((v) => lang(v) === "en-in") ?? voices.find((v) => lang(v).startsWith("en")) ?? null;
}

/** The English to speak for a line: code's own English, said the way a voice reads it best. */
export function spokenEnglish(l: Line): string {
  // a demo-data step's hand-written meaning is spoken in place of "(see Telugu)"; a medicine step's never is
  const en = l.meaning?.speak ? `${l.en.replace(/\s*\(see Telugu\)\.?\s*$/, "")}: ${l.meaning.en}.` : l.reworded ? l.reworded.fromEn : l.en;
  return en
    .replace(/[ఀ-౿‌‍]+/g, " ") // the Telugu words shown in brackets ("say 'yes' (అవును)")
    .replace(/\(\s*\)|\(\s*['"‘’“”]?\s*['"‘’“”]?\s*\)/g, " ")
    .replace(/\bmg\/L\b/g, "milligrams per litre")
    .replace(/°C/g, " degrees")
    .replace(/\bppm\b/g, "P P M")
    .replace(/\bppt\b/g, "P P T")
    .replace(/\bkg\b/g, "kilos")
    .replace(/\(DO\)/g, "")
    .replace(/\bDO\b/g, "D O")
    .replace(/\s+([?.,!])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export class EnglishSpeaker implements Speaker {
  private telugu: Speaker;
  private sarvam: boolean;
  private gate: RetryGate;
  private audio: HTMLAudioElement | null = null;
  private callSeq = 0;
  private lineSeq = 0;
  private current = 0;
  private onFail?: () => void;
  private onRecover?: () => void;

  /** `telugu`: the usual speaker, the last resort. `sarvam`: the server has a Sarvam key. */
  constructor(telugu: Speaker, opts: { sarvam: boolean; onFail?: () => void; onRecover?: () => void; now?: () => number }) {
    this.telugu = telugu;
    this.sarvam = opts.sarvam;
    this.onFail = opts.onFail;
    this.onRecover = opts.onRecover;
    this.gate = new RetryGate(opts.now);
  }

  mode(): VoiceMode {
    if (englishVoice()) return "device";
    if (this.sarvam && this.gate.canTry()) return "server";
    return this.telugu.mode();
  }

  note(): string | null {
    return null;
  }

  speaksFreeText(): boolean {
    return englishVoice() !== null || (this.sarvam && this.gate.canTry());
  }

  speaksFully(): boolean {
    return this.speaksFreeText();
  }

  async speak(lines: Line[]): Promise<void> {
    this.halt();
    const call = ++this.callSeq;
    await voicesReady(VOICE_WAIT_MS);
    for (const l of lines) {
      if (call !== this.callSeq) return;
      this.halt();
      const id = (this.current = ++this.lineSeq);
      // one sentence at a time, in order (item 4): a long summary is never cut off partway
      const pieces = sentences(spokenEnglish(l));
      if (!pieces.length) continue;
      // 1. the device's English voice
      if (englishVoice()) {
        let ok = true;
        for (const s of pieces) {
          ok = await this.say(s, id);
          if (call !== this.callSeq || id !== this.current) return;
          if (!ok) break;
        }
        if (ok) continue;
      }
      // 2. Sarvam's English voice
      if (this.sarvam && this.gate.canTry() && pieces.every((t) => t.length <= MAX_TTS_CHARS)) {
        let r: "ok" | "failed" | "stopped" = "ok";
        for (const s of pieces) {
          r = await this.server(s, id, call);
          if (r !== "ok") break;
        }
        if (r === "stopped") return;
        if (r === "ok") continue;
      }
      // 3. the usual Telugu voice
      if (call !== this.callSeq) return;
      await this.telugu.speak([l]);
    }
    if (call === this.callSeq) this.current = 0;
  }

  private async server(text: string, id: number, call: number): Promise<"ok" | "failed" | "stopped"> {
    let wait = 0;
    try {
      const res = await fetch("/api/speech/tts", { method: "POST", headers: withVisitor({ "content-type": "application/json" }), body: JSON.stringify({ text, lang: "en-IN" }) });
      if (!res.ok) {
        wait = retryAfterMs(res);
        throw new Error(String(res.status));
      }
      const blob = await res.blob();
      if (this.gate.ok()) this.onRecover?.();
      if (call !== this.callSeq || id !== this.current) return "stopped";
      const url = URL.createObjectURL(blob);
      await this.play(url, id);
      URL.revokeObjectURL(url);
      return call !== this.callSeq || id !== this.current ? "stopped" : "ok";
    } catch {
      if (call !== this.callSeq || id !== this.current) return "stopped";
      if (this.gate.fail(wait)) this.onFail?.();
      return "failed";
    }
  }

  private play(src: string, id: number): Promise<void> {
    return new Promise((resolve) => {
      const a = new Audio(src);
      this.audio = a;
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.onpause = () => resolve();
      if (id !== this.current) return resolve();
      a.play().catch(() => resolve());
    });
  }

  /** One sentence with the device's English voice. False if it failed (not when it was stopped). */
  private say(text: string, id: number): Promise<boolean> {
    const voice = englishVoice();
    if (!voice) return Promise.resolve(false);
    unstickSpeech();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice.lang;
      u.voice = voice;
      u.rate = 0.95;
      let finished = false;
      const done = (ok: boolean) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(guard);
        resolve(ok);
      };
      // Chrome sometimes never fires onend: don't hang the conversation
      const guard = window.setTimeout(() => done(true), 1500 + text.length * 90);
      u.onend = () => done(true);
      u.onerror = () => done(id !== this.current);
      speechSynthesis.speak(u);
    });
  }

  private halt(): void {
    this.current = 0;
    this.audio?.pause();
    this.audio = null;
    this.telugu.stop();
    if (typeof window !== "undefined" && "speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
  }

  stop(): void {
    this.callSeq++;
    this.halt();
    if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
  }
}
