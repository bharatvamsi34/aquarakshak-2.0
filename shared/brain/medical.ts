// The medicine refusal, decided by code before the AI is called: when the farmer asks the app for a medicine,
// antibiotic, drug, dose, treatment or disease (a question or a request), the app says one fixed line (L.medical),
// anywhere a question can be asked. A report that only mentions one ("I gave medicine yesterday, prawns are dying")
// is never refused: it is taken as before. One sentence with both: the report first, then the refusal, once.
// The words are the app's own list (shared/nlu/lexicon.ts, which includes safety.ts's forbidden words).

import type { Reply, Step } from "../engine/conversation.ts";
import { isMedicalRequest, isTechnicianReport, withoutMedicalRequest } from "../nlu/understand.ts";
import { normalize } from "../nlu/text.ts";
import { L, line } from "../speech/lines.ts";

/** The technician-advice steps (After the call): the farmer repeats the technician's words, medicines included. */
const TECHNICIAN_STEPS: Step[] = ["ac_step", "ac_confirm", "ac_more"];

/**
 * Whether code refuses part of these words as a request for a medicine, dose, treatment or disease, before any AI
 * call. Not in the technician-advice flow: After the call, or "the technician said ..." at the Home mic, where the
 * farmer's words are saved as said.
 */
export function refusesMedical(step: Step, text: string): boolean {
  if (!isMedicalRequest(text)) return false;
  if (TECHNICIAN_STEPS.includes(step)) return false;
  if (step === "home" && isTechnicianReport(text)) return false;
  return true;
}

/** What may go on to the AI and the rest of the conversation: the words without the refused request ("" if the
 *  farmer said nothing else). */
export function textForAi(step: Step, text: string): string {
  return refusesMedical(step, text) ? withoutMedicalRequest(text) : text;
}

/** Whether nothing but the refused request was said. */
export const onlyMedical = (step: Step, text: string) => refusesMedical(step, text) && !normalize(withoutMedicalRequest(text));

/**
 * The reply to the report part, with the refusal said once after it: after the report, its read-back and any
 * warning. The screen keeps showing the report's own question (Conversation.tsx currentQuestion).
 */
export function withRefusal(r: Reply): Reply {
  return { ...r, say: [...r.say.filter((l) => l.id !== "medical_refusal"), line(L.medical)] };
}
