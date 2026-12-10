import type { Line } from "../../../shared/speech/lines.ts";

export type ListenFailure = "no_speech" | "not_allowed" | "offline" | "network" | "unavailable" | "aborted" | "busy" | "error";

export type ListenResult = { ok: true; text: string } | { ok: false; reason: ListenFailure; detail?: string; retryAfterMs?: number };

/** Speech-to-text. Implementations: browser Web Speech API (default), Sarvam via our server proxy (M6). */
export interface Recognizer {
  readonly kind: "browser" | "sarvam";
  available(): boolean;
  listen(onInterim?: (text: string) => void): Promise<ListenResult>;
  /** Stop listening and use what was heard so far. */
  stop(): void;
  /** Stop listening and discard. */
  abort(): void;
  /** True while the microphone is starting or stopping: taps are ignored then. */
  busy?(): boolean;
}

export type VoiceMode = "clips" | "device" | "partial-clips" | "server" | "none";

/** Text-to-speech for our Lines. */
export interface Speaker {
  speak(lines: Line[]): Promise<void>;
  stop(): void;
  mode(): VoiceMode;
  /** True if this speaker can say the whole line by itself (device voice, or every piece recorded). */
  speaksFully?(l: Line): boolean;
  /** True if it can speak a sentence that has no recorded clip (a device Telugu voice, or Sarvam). */
  speaksFreeText?(): boolean;
  /** Why the last sentence was not spoken by the usual voice, for the voice label; null when all is well. */
  note?(): string | null;
}
