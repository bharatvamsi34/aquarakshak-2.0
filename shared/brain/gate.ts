// Whether a farmer's answer is worth sending to the AI brain. The model is asked only when the answer has more
// in it than our own code can settle at once: a plain, clear "yes" or "no" at a yes-or-no step goes straight on.

import { BRAIN_STEPS, YES_NO_STEPS, type Step } from "../engine/conversation.ts";
import { detectIntent, detectParam, detectPond, detectSymptoms, yesNo, type PondRef } from "../nlu/understand.ts";
import { onlyMedical, textForAi } from "./medical.ts";
import { scanNumbers } from "../nlu/numbers.ts";
import { normalize } from "../nlu/text.ts";
import { isThatsAll } from "../engine/brainflow.ts";

export type SkipReason = "step_not_used" | "clear_yes_no" | "intent" | "empty" | "weak_yes" | "medical";

/** null: ask the model. Otherwise, why not. */
export function skipModel(step: Step, text: string, ponds: PondRef[]): SkipReason | null {
  const norm = normalize(text);
  if (!norm) return "empty";
  if (!BRAIN_STEPS.includes(step)) return "step_not_used";
  // repeat, cancel, skip and the medicine refusal are decided by code before any understanding is used
  if (detectIntent(text)) return "intent";
  if (YES_NO_STEPS.includes(step)) {
    const yn = yesNo(text);
    const scan = scanNumbers(text);
    const nothingElse =
      norm.split(" ").length <= 3 && scan.numbers.length === 0 && !scan.clock &&
      detectPond(text, ponds).kind === "none" && !detectParam(text) && detectSymptoms(text).length === 0;
    if ((yn === "yes" || yn === "no") && nothingElse) return "clear_yes_no";
  }
  return null;
}

/** Brain v2 steps answered by a plain yes or no. */
const V2_YES_NO: Step[] = [
  "confirm_pond", "confirm_feed", "confirm_reading", "ask_tested", "ask_feed_left", "v2_history", "daily_confirm", "ask_save", "save_retry",
  // the follow-up and After the call with brain v2 on
  "fu_feeding", "fu_helped", "fu_measured", "ask_more", "ac_confirm", "ac_more",
];

/**
 * Brain v2: whether to send an answer to the AI (item 1: every answer, unless code settles it at once).
 * Not sent: nothing said; "repeat", "stop" or "later" (code decides); a plain clear yes or no with nothing else in it;
 * a medicine, dose, treatment or disease question (code refuses it). Sent: the technician's words, which may name one.
 */
export function skipTurn(step: Step, said: string, ponds: PondRef[]): SkipReason | null {
  if (!normalize(said)) return "empty";
  // a request for a medicine is refused by code; a report said with it goes on, without the request (textForAi)
  if (onlyMedical(step, said)) return "medical";
  const text = textForAi(step, said);
  const norm = normalize(text);
  const intent = detectIntent(text);
  if (intent && intent !== "medical") return "intent";
  // "that's all" as the whole answer ends the questions: code decides (a longer sentence goes to the AI)
  if ((step === "ask_q" || step === "ac_step" || step === "ac_more") && isThatsAll(text)) return "intent";
  if (V2_YES_NO.includes(step)) {
    const yn = yesNo(text);
    const scan = scanNumbers(text);
    const nothingElse =
      norm.split(" ").length <= 3 && scan.numbers.length === 0 && !scan.clock &&
      detectPond(text, ponds).kind === "none" && !detectParam(text) && detectSymptoms(text).length === 0;
    if ((yn === "yes" || yn === "no") && nothingElse) return "clear_yes_no";
    // "హా" alone: code asks for a clear yes; the AI could not make it one
    if (yn === "weak_yes" && nothingElse) return "weak_yes";
  }
  return null;
}
