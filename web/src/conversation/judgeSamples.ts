// Judge view: the voice stays Telugu, so a judge who does not speak Telugu answers by tapping a sample response.
// The samples are the demo-mode phrases (DEMO_PHRASES): tapping one answers the step exactly as demo mode does.
import type { Step } from "../../../shared/engine/conversation.ts";
import type { Line } from "../../../shared/speech/lines.ts";
import { DEMO_PHRASES, type DemoPhrase } from "./demoPhrases.ts";

/** Steps whose answer becomes a record (a report, a reading, a technician step): a sample used there once is hidden
 *  for the rest of the conversation, so the same reading or step is never entered twice. Answers such as yes, no,
 *  "that's all", "later" or "don't know" are needed again and again, so they stay. */
const RECORD_STEPS: Step[] = ["report", "ask_reading", "ac_step"];
const REPEATABLE = new Set(["అంతే", "తర్వాత", "తెలియదు"]);

/** The sample responses for this step in Judge view: at every step that takes an answer; none when the conversation
 *  ended; a record sample already used in this conversation (`used`: the Telugu phrases tapped) is hidden. */
export function judgeSamples(
  step: Step | undefined,
  judge: boolean,
  done: boolean,
  used: readonly string[] = [],
  buttons: readonly { te: string; en: string }[] = [],
): DemoPhrase[] {
  if (!judge || done || !step) return [];
  // a step that already shows answer buttons (the unit step, yes/no after two misses): those choices are not repeated as chips
  const norm = (x: string) => x.trim().toLowerCase();
  const shown = new Set(buttons.flatMap((b) => [norm(b.te), norm(b.en)]));
  const all = (DEMO_PHRASES[step] ?? []).filter((p) => !shown.has(norm(p.te)) && !shown.has(norm(p.en)));
  if (!RECORD_STEPS.includes(step)) return all;
  return all.filter((p) => REPEATABLE.has(p.te) || !used.includes(p.te));
}

/** The engine's "not understood" and "not heard" lines, by id. */
const RETRY_LINES = new Set(["not_understood", "not_heard"]);

/** True when the app's reply asks again because it could not understand (or hear) the answer. */
export const isRetry = (lines: Line[]) => lines.some((l) => RETRY_LINES.has(l.id));
