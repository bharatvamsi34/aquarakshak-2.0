// A conversation kept alive while another tab is showing must stay silent: no listening, no speaking.
// This wraps the app's recognizer and speaker (it changes neither). While paused, listening returns "aborted"
// at once (the conversation then simply waits for a tap) and a sentence is shown but not spoken.
import type { ListenResult, Recognizer, Speaker } from "../speech/types.ts";

export interface Pausable {
  recognizer: Recognizer;
  speaker: Speaker;
  pause(): void;
  resume(): void;
  paused(): boolean;
}

/** `rec` and `spk` are read on every call, so a provider switch (Sarvam ↔ browser) still takes effect. */
export function pausable(rec: () => Recognizer, spk: () => Speaker): Pausable {
  let paused = false;
  /** Bumped on every pause: a listening session that was running when the tab changed is cancelled, even if
   *  the browser still reports words or an error afterwards (nothing is answered, nothing saved, no message). */
  let pauses = 0;
  const recognizer: Recognizer = {
    get kind() {
      return rec().kind;
    },
    available: () => rec().available(),
    listen: async (onInterim) => {
      if (paused) return { ok: false, reason: "aborted" } satisfies ListenResult;
      const at = pauses;
      const r = await rec().listen(onInterim);
      return at !== pauses || paused ? ({ ok: false, reason: "aborted" } satisfies ListenResult) : r;
    },
    stop: () => rec().stop(),
    abort: () => rec().abort(),
    busy: () => rec().busy?.() ?? false,
  };
  const speaker: Speaker = {
    speak: (lines) => (paused ? Promise.resolve() : spk().speak(lines)),
    stop: () => spk().stop(),
    mode: () => spk().mode(),
    speaksFully: (l) => spk().speaksFully?.(l) ?? false,
    speaksFreeText: () => spk().speaksFreeText?.() ?? false,
    note: () => spk().note?.() ?? null,
  };
  return {
    recognizer,
    speaker,
    pause() {
      if (paused) return;
      paused = true;
      pauses++;
      rec().abort();
      spk().stop();
    },
    resume() {
      paused = false;
    },
    paused: () => paused,
  };
}
