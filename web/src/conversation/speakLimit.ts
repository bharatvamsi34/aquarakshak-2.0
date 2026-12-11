// How long the app waits for the voice to finish a reply before it stops waiting (testing, round 3, item 5).
// A voice that never starts, or never says it has finished, must not leave the screen on "speaking" for ever: the
// lines are already on screen, so the app stops the voice and goes on (to listening, when the reply asks something).

import type { Line } from "../../../shared/speech/lines.ts";

/** Time allowed for the voice to start (a recorded clip or a device voice loading, a server voice's network call). */
export const SPEAK_START_MS = 6_000;
/** Time allowed per spoken Telugu character: slower than any voice in use (about 12 to 15 characters a second). */
export const SPEAK_PER_CHAR_MS = 120;
/** Never more than this for one reply, however long. */
export const SPEAK_MAX_MS = 90_000;

/** The longest the app waits for these lines to be spoken. */
export function speakLimitMs(lines: Line[]): number {
  const chars = lines.reduce((n, l) => n + [...(l.te ?? "")].length, 0);
  return Math.min(SPEAK_MAX_MS, SPEAK_START_MS + chars * SPEAK_PER_CHAR_MS);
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
