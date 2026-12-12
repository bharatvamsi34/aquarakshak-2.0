// Web Speech API recognition, lang te-IN. Rules from M0 testing (spikes/m0-speech/RESULTS.md):
//  - use only the top result (alternatives held 2.08 / 2.0 for "2.8")
//  - an empty result is a failed turn, not an answer
//  - Chrome gives no clear error when offline (Android said "aborted") or when the mic is blocked
//    (Android returned nothing): check both ourselves
//  - rapid taps wedged the recogniser (card H5): explicit phases; taps while starting/stopping are ignored
//  - Brave (and some other Chromium browsers) have the API but cannot listen: Brave blocks Google's speech
//    service, so every turn ended at once with nothing heard. Detect Brave, and any browser whose recognition
//    ends at once twice in a row, and report "unavailable" instead of "could not hear you" forever.
//  - Windows stopped listening after a 2-second pause (card E5): on desktop, listen continuously and end
//    ~2.5 s after the last word instead. Android keeps single-phrase mode (its continuous mode repeats results).

import type { ListenResult, Recognizer } from "./types.ts";

type SR = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
};

export type Phase = "idle" | "starting" | "listening" | "stopping";

/** End of speech after this much quiet, in continuous mode. */
export const PAUSE_MS = 2500;
/** Give up if nothing at all is heard. */
export const NO_SPEECH_MS = 8000;
/** Hard limit for one answer. */
export const MAX_MS = 20000;
/** Recognition that ends faster than this with nothing heard and no error did not really listen. */
export const QUICK_END_MS = 1200;
/** After this many such turns in a row, the browser is reported as unable to listen. */
export const QUICK_ENDS_LIMIT = 2;

/** Brave exposes navigator.brave; its speech recognition never returns anything. */
export const isBrave = (): boolean => typeof navigator !== "undefined" && !!(navigator as { brave?: unknown }).brave;

const Ctor = (): (new () => SR) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export async function micBlocked(): Promise<boolean> {
  try {
    const st = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return st?.state === "denied";
  } catch {
    return false; // not supported: let recognition report it
  }
}

export class BrowserRecognizer implements Recognizer {
  readonly kind = "browser" as const;
  private rec: SR | null = null;
  private _phase: Phase = "idle";
  private stopRequested = false;
  private aborted = false;
  private quickEnds = 0;
  readonly continuous: boolean;
  /** te-IN for farmers; en-IN only for Judge view's English mic. */
  readonly lang: "te-IN" | "en-IN";

  constructor(opts: { continuous?: boolean; lang?: "te-IN" | "en-IN" } = {}) {
    this.continuous = opts.continuous ?? !/Android/i.test(navigator.userAgent);
    this.lang = opts.lang ?? "te-IN";
  }

  get phase(): Phase {
    return this._phase;
  }

  /** False when there is no recognition, or the browser is known not to listen (Brave, or quick ends). */
  available(): boolean {
    return Ctor() !== null && !isBrave() && this.quickEnds < QUICK_ENDS_LIMIT;
  }

  busy(): boolean {
    return this._phase === "starting" || this._phase === "stopping";
  }

  async listen(onInterim?: (text: string) => void): Promise<ListenResult> {
    const C = Ctor();
    if (!C) return { ok: false, reason: "unavailable" };
    if (isBrave()) return { ok: false, reason: "unavailable", detail: "brave" };
    if (this.quickEnds >= QUICK_ENDS_LIMIT) return { ok: false, reason: "unavailable", detail: "ends at once" };
    if (this._phase !== "idle") return { ok: false, reason: "busy" };
    this._phase = "starting";
    this.stopRequested = false;
    this.aborted = false;
    if (!navigator.onLine) return this.idle({ ok: false, reason: "offline" });
    if (await micBlocked()) return this.idle({ ok: false, reason: "not_allowed" });
    if (this.stopRequested) return this.idle({ ok: false, reason: "aborted" });

    return new Promise<ListenResult>((resolve) => {
      const rec = new C();
      this.rec = rec;
      rec.lang = this.lang;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = this.continuous;
      let finalText = "";
      let interim = "";
      let error: string | null = null;
      let pauseTimer = 0;
      let startedAt = 0;
      const stopNow = () => {
        if (this._phase === "listening") {
          this._phase = "stopping";
          rec.stop();
        }
      };
      const noSpeech = window.setTimeout(stopNow, NO_SPEECH_MS);
      const guard = window.setTimeout(stopNow, MAX_MS);

      rec.onstart = () => {
        startedAt = performance.now();
        this._phase = "listening";
        if (this.stopRequested) stopNow();
      };
      rec.onresult = (e) => {
        interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim();
          else interim += r[0].transcript;
        }
        onInterim?.((finalText + " " + interim).trim());
        window.clearTimeout(noSpeech);
        if (this.continuous) {
          window.clearTimeout(pauseTimer);
          pauseTimer = window.setTimeout(stopNow, PAUSE_MS);
        }
      };
      rec.onerror = (e) => {
        error = e.error;
      };
      rec.onend = () => {
        window.clearTimeout(guard);
        window.clearTimeout(noSpeech);
        window.clearTimeout(pauseTimer);
        this.rec = null;
        const text = (finalText || interim).trim();
        const quick = !text && !error && !this.aborted && !this.stopRequested && performance.now() - startedAt < QUICK_END_MS;
        this.quickEnds = quick ? this.quickEnds + 1 : text ? 0 : this.quickEnds;
        if (this.quickEnds >= QUICK_ENDS_LIMIT) return resolve(this.idle({ ok: false, reason: "unavailable", detail: "ends at once" }));
        void this.classify(text, error).then((r) => resolve(this.idle(r)));
      };
      try {
        rec.start();
      } catch (err) {
        window.clearTimeout(guard);
        window.clearTimeout(noSpeech);
        this.rec = null;
        resolve(this.idle({ ok: false, reason: "error", detail: err instanceof Error ? err.message : String(err) }));
      }
    });
  }

  private idle(r: ListenResult): ListenResult {
    this._phase = "idle";
    return r;
  }

  private async classify(text: string, error: string | null): Promise<ListenResult> {
    if (text && !this.aborted) return { ok: true, text };
    if (this.aborted) return { ok: false, reason: "aborted" };
    if (error === "not-allowed" || error === "service-not-allowed" || error === "audio-capture") return { ok: false, reason: "not_allowed", detail: error };
    if (!navigator.onLine) return { ok: false, reason: "offline", detail: error ?? undefined };
    if (error === "network") return { ok: false, reason: "network", detail: error };
    // Android airplane mode ended with "aborted" that we did not ask for.
    if (error === "aborted") return { ok: false, reason: "network", detail: "aborted" };
    // Android with a blocked mic returned nothing at all: check the permission before calling it silence.
    if (await micBlocked()) return { ok: false, reason: "not_allowed" };
    return { ok: false, reason: "no_speech", detail: error ?? undefined };
  }

  stop(): void {
    if (this._phase === "starting") this.stopRequested = true;
    else if (this._phase === "listening" && this.rec) {
      this._phase = "stopping";
      this.rec.stop();
    }
  }

  abort(): void {
    this.aborted = true;
    if (this._phase === "starting") this.stopRequested = true;
    this.rec?.abort();
  }
}
