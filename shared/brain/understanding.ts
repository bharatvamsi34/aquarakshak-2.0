// What the AI brain may hand to the conversation engine, and the checks it must pass first.
// The model only labels the farmer's words. Code decides: every field is checked here against the farmer's own
// words and this farmer's ponds, and anything that fails falls back to the keyword parser. The model's yes can
// never confirm a reading or a save on its own; that decision stays in combineYesNo below.

import type { Param, Unit } from "../types.ts";
import { PARAM_WORDS, SYMPTOMS, UNIT_WORDS } from "../nlu/lexicon.ts";
import { scanNumbers } from "../nlu/numbers.ts";
import type { PondRef, YesNo } from "../nlu/understand.ts";

export interface Understood {
  /** A pond id, or null. */
  pond: string | null;
  symptoms: string[];
  param: Param | null;
  reading: number | null;
  unit: Unit | null;
  /** Separate from everything else, so "yes, pond 2" and "no, 2.6" keep both parts. */
  yesNo: "yes" | "no" | null;
}

export const PARAMS = Object.keys(PARAM_WORDS) as Param[];
export const UNITS = Object.keys(UNIT_WORDS) as Unit[];
export const SYMPTOM_CODES = SYMPTOMS.map((s) => s.code);

const KEYS = ["pond", "symptoms", "param", "reading", "unit", "yesNo"] as const;

/** Strict shape check: exactly these keys, these types, our own enums. Anything else is null (the parser is used). */
export function parseUnderstood(raw: unknown): Understood | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).length !== KEYS.length || !KEYS.every((k) => Object.hasOwn(o, k))) return null;
  const strOrNull = (v: unknown) => v === null || typeof v === "string";
  if (!strOrNull(o.pond) || !strOrNull(o.param) || !strOrNull(o.unit) || !strOrNull(o.yesNo)) return null;
  if (o.param !== null && !PARAMS.includes(o.param as Param)) return null;
  if (o.unit !== null && !UNITS.includes(o.unit as Unit)) return null;
  if (o.yesNo !== null && o.yesNo !== "yes" && o.yesNo !== "no") return null;
  if (o.reading !== null && (typeof o.reading !== "number" || !Number.isFinite(o.reading))) return null;
  if (!Array.isArray(o.symptoms) || !o.symptoms.every((x) => typeof x === "string" && SYMPTOM_CODES.includes(x))) return null;
  return {
    pond: o.pond as string | null,
    symptoms: [...new Set(o.symptoms as string[])],
    param: o.param as Param | null,
    reading: o.reading as number | null,
    unit: o.unit as Unit | null,
    yesNo: o.yesNo as Understood["yesNo"],
  };
}

/** Why code set something aside or decided something itself. Shown in Judge view. */
export type RuleCode =
  | "bad_shape" | "pond_unknown" | "number_not_said" | "ambiguous_number" | "many_readings" | "param_disagree"
  | "weak_yes" | "model_yes_needs_clear_yes" | "yes_no_disagree"
  | "record_set_aside" | "incident_unknown";

export const RULE_EN: Record<RuleCode, string> = {
  bad_shape: "The AI answer was not in the expected form, so the keyword parser was used",
  pond_unknown: "The AI named a pond that is not one of this farmer's ponds, so it was ignored",
  number_not_said: "The AI gave a number the farmer did not say, so the keyword parser was used",
  ambiguous_number: "The number could be read two ways, so the code asks again",
  many_readings: "Several readings were spoken, so the code keeps each one",
  param_disagree: "The AI and the code heard different parameters, so the code's was used",
  weak_yes: "A weak yes (హా, హా అండి) never confirms a reading or a save",
  model_yes_needs_clear_yes: "Only a clear yes confirms a reading or a save",
  yes_no_disagree: "The AI and the code heard different yes/no answers, so the code asks again",
  record_set_aside: "Records the AI pointed at on another pond, or medicine wording outside a medicine question, were set aside",
  incident_unknown: "The AI pointed at an incident that is not one of this farmer's, so nothing was recalled",
};

/**
 * Checks on one understanding before the engine may use it:
 *  - the pond must be one of this farmer's ponds;
 *  - a reading must be a number the farmer actually said (as our own number reader finds it).
 * A failed field becomes null, so the engine falls back to the parser for it.
 */
export function checkUnderstood(u: Understood, text: string, ponds: PondRef[], notes: RuleCode[]): Understood {
  let { pond, reading } = u;
  if (pond !== null && !ponds.some((p) => p.id === pond)) {
    notes.push("pond_unknown");
    pond = null;
  }
  if (reading !== null && !scanNumbers(text).numbers.some((n) => n.value === reading)) {
    notes.push("number_not_said");
    reading = null;
  }
  return { ...u, pond, reading };
}

/**
 * Yes or no, decided by code. `model` is undefined when no model answer is in use.
 * A weak yes stays weak whatever the model says; at a step that saves or fixes a number (`strong`),
 * the model's yes counts only if our own reading also hears a clear yes.
 */
export function combineYesNo(code: YesNo, model: Understood["yesNo"] | undefined, strong: boolean, notes: RuleCode[]): YesNo {
  if (code === "weak_yes") {
    if (strong) notes.push("weak_yes");
    return "weak_yes";
  }
  if (model === undefined || model === null) return code;
  if (code !== null) {
    if (code !== model) {
      notes.push("yes_no_disagree");
      return null;
    }
    return code;
  }
  if (model === "no") return "no";
  if (strong) {
    notes.push("model_yes_needs_clear_yes");
    return "weak_yes";
  }
  return "yes";
}
