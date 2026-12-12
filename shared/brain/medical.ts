// The medicine refusal, decided by code before the AI is called (finale fix): a question about a medicine,
// antibiotic, drug, dose, treatment or a disease name always gets the same fixed line (L.medical), anywhere a question
// can be asked. The words are the app's own list (shared/nlu/lexicon.ts, which includes safety.ts's forbidden words).

import type { Step } from "../engine/conversation.ts";
import { detectIntent, isTechnicianReport } from "../nlu/understand.ts";

/** The technician-advice steps (After the call): the farmer repeats the technician's words, medicines included. */
const TECHNICIAN_STEPS: Step[] = ["ac_step", "ac_confirm", "ac_more"];

/**
 * Whether code refuses these words as a medicine, dose, treatment or disease question, before any AI call: any
 * of the forbidden words (English or Telugu), anywhere a question can be asked. Not in the technician-advice flow:
 * After the call, or "the technician said ..." at the Home mic, where the farmer's words are saved as said.
 */
export function refusesMedical(step: Step, text: string): boolean {
  if (detectIntent(text) !== "medical") return false;
  if (TECHNICIAN_STEPS.includes(step)) return false;
  if (step === "home" && isTechnicianReport(text)) return false;
  return true;
}
