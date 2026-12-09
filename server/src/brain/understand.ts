// Stage one of the AI brain: label one farmer utterance as strict JSON. The model sees only the words, the
// question the app just asked, and this visitor's pond numbers and sides (built on the server from the database,
// never from the browser). No names, no other records. Its answer is shape-checked here and checked again
// against the farmer's own words by the engine (shared/brain/understanding.ts) before anything uses it.

import type { Pond } from "../../../shared/types.ts";
import { PARAMS, parseUnderstood, SYMPTOM_CODES, UNITS, type Understood } from "../../../shared/brain/understanding.ts";
import { SYMPTOMS } from "../../../shared/nlu/lexicon.ts";
import type { Step } from "../../../shared/engine/conversation.ts";
import { BrainError, withTimeout, type BrainClient } from "./client.ts";

/** The question the app has just asked, in English, for each step where the brain is used. */
export const STEP_QUESTION: Partial<Record<Step, string>> = {
  report: "What is the problem at the pond?",
  confirm_pond: "Is it this pond? (yes or no)",
  ask_pond: "Which pond?",
  confirm_feed: "Is this the feed amount? (yes or no)",
  ask_tested: "Did you test the water? (yes or no)",
  ask_reading: "What reading did the meter show?",
  ask_param: "Which reading is it: oxygen, pH, temperature or salinity?",
  ask_unit: "What unit does the meter show?",
  confirm_reading: "Is this reading right? (yes or no)",
  ask_more: "Any other reading? (yes or no)",
  ask_save: "Shall I save this? (yes or no)",
  save_retry: "Saving failed. Try again? (yes or no)",
  fu_feeding: "Are the prawns eating well now? (yes or no)",
  fu_measured: "Did you measure the water again? (yes or no)",
};

export const UNDERSTAND_SCHEMA = {
  name: "understanding",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["pond", "symptoms", "param", "reading", "unit", "yesNo"],
    properties: {
      pond: { type: ["string", "null"] },
      symptoms: { type: "array", items: { type: "string", enum: SYMPTOM_CODES } },
      param: { type: ["string", "null"], enum: [...PARAMS, null] },
      reading: { type: ["number", "null"] },
      unit: { type: ["string", "null"], enum: [...UNITS, null] },
      yesNo: { type: ["string", "null"], enum: ["yes", "no", null] },
    },
  },
};

export function systemPrompt(ponds: Pond[]): string {
  const pondList = ponds.map((p) => `- id "${p.id}": pond ${p.number}, ${p.sideEn} side (${p.sideTe})`).join("\n");
  const symptomList = SYMPTOMS.map((s) => `${s.code} (${s.en})`).join(", ");
  return `You label one utterance from a Telugu-speaking shrimp farmer, heard by speech recognition, for a pond diary app.
You only label the words. You never answer the farmer, never advise, and never add anything the farmer did not say.
The farmer's ponds:
${pondList}
You are told the question the app just asked. Return JSON:
- pond: the id of a pond only if the farmer's words name it (ordinal, number with a pond word, or side). Never take it from the question. Else null.
- symptoms: codes for problems the farmer reports: ${symptomList}. Empty if none.
- param: the water reading the farmer names: do (dissolved oxygen), ph, temp, salinity, ammonia. Null if not named.
- reading: the number the farmer states for a water reading, exactly as said ("twenty eight" is 28). Null if no number, or if the number could be read two ways (for example "రెండు ఎనిమిది" could be 2.8 or 28): never guess.
- unit: the unit the farmer says: mg/L, ppm, pH, °C or ppt. Null if not said.
- yesNo: "yes" or "no" if the farmer answers yes or no, even when the same words also correct something ("no, 2.6" is "no" with reading 2.6; "yes, pond 2" is "yes" with that pond). A one-syllable sound such as "హా" or "హా అండి" is not a clear yes: null. Null if there is no yes or no.`;
}

export function userMessage(step: Step, text: string): string {
  return `App asked: ${STEP_QUESTION[step] ?? "(a question)"}\nFarmer said: ${text}`;
}

/** Ask the model; returns its understanding in our own shape, or throws BrainError. */
export async function understand(client: BrainClient, ponds: Pond[], step: Step, text: string, timeoutMs: number): Promise<Understood> {
  const out = await withTimeout(client, { system: systemPrompt(ponds), user: userMessage(step, text), schema: UNDERSTAND_SCHEMA }, timeoutMs);
  let json: unknown;
  try {
    json = JSON.parse(out);
  } catch {
    throw new BrainError("empty", "AI brain answer was not JSON");
  }
  const u = parseUnderstood(json);
  if (!u) throw new BrainError("empty", "AI brain answer had the wrong shape");
  return u;
}
