// How long the app waits for the voice to finish a reply before it stops waiting (testing, round 3, item 5).
// A voice that never starts, or never says it has finished, must not leave the screen on "speaking" for ever: the
// lines are already on screen, so the app stops the voice and goes on (to listening, when the reply asks something).

import type { Line } from "../../../shared/speech/lines.ts";
import { sentences } from "../speech/sentences.ts";

/** Time allowed for the voice to start (a recorded clip or a device voice loading, a server voice's network call). */
export const SPEAK_START_MS = 6_000;
/** Time allowed per spoken Telugu character: slower than any voice in use (about 12 to 15 characters a second). */
export const SPEAK_PER_CHAR_MS = 120;
/** Time allowed for each sentence to start: long text is spoken one sentence at a time (item 4), and a server voice
 *  makes one network call per sentence. */
export const SPEAK_PER_SENTENCE_MS = 2_000;
/** Never more than this for one reply, however long: well above the longest summary, so it is never cut short. */
export const SPEAK_MAX_MS = 600_000;

/** The longest the app waits for these lines to be spoken, in Telugu or in English (whichever is longer). */
export function speakLimitMs(lines: Line[]): number {
  let chars = 0;
  let pieces = 0;
  for (const l of lines) {
    chars += Math.max([...(l.te ?? "")].length, [...(l.en ?? "")].length);
    pieces += Math.max(sentences(l.te ?? "").length, sentences(l.en ?? "").length, 1);
  }
  return Math.min(SPEAK_MAX_MS, SPEAK_START_MS + chars * SPEAK_PER_CHAR_MS + pieces * SPEAK_PER_SENTENCE_MS);
}

/**
 * Speak, but wait no longer than the limit for the lines' length. Returns "late" when the limit was reached: the
 * voice is stopped then, and the caller goes on as if it had finished.
 */
export async function speakWithin(speak: () => Promise<void>, stop: () => void, limitMs: number): Promise<"done" | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), limitMs)));
  try {
    const r = await Promise.race([speak().then(() => "done" as const), late]);
    if (r === "late") stop();
    return r;
  } finally {
    clearTimeout(timer);
  }
}
