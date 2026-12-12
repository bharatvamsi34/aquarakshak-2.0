// After the call: classify what the technician said, as repeated by the farmer.
// Anything about a medicine, a quantity or a dose is stored in the farmer's exact words, flagged,
// and never becomes a checklist step. The app never validates, corrects or recommends a dose.

import { MEDICINE_WORDS } from "../nlu/lexicon.ts";
import { hasAny, normalize } from "../nlu/text.ts";
import { scanNumbers } from "../nlu/numbers.ts";

export type TechStepKind = "action" | "medicine";

const QUANTITY_UNITS = [
  "ml", "ఎంఎల్", "ఎం ఎల్", "gram", "grams", "గ్రాము", "గ్రాములు", "kg", "కేజీ", "కేజీలు", "కిలో", "litre", "liter", "లీటర్", "లీటర్లు",
  "acre", "ఎకరా", "ఎకరానికి", "bag", "బస్తా", "బస్తాలు", "packet", "ప్యాకెట్", "bottle", "బాటిల్", "సీసా", "spoon", "చెంచా",
];

export function classifyTechStep(text: string): TechStepKind {
  const norm = normalize(text);
  if (hasAny(norm, MEDICINE_WORDS)) return "medicine";
  // A number with a quantity unit ("2 లీటర్లు", "500 గ్రాములు") is a quantity: flag it.
  if (scanNumbers(text).numbers.length > 0 && hasAny(norm, QUANTITY_UNITS)) return "medicine";
  return "action";
}

export const TECH_LABEL = {
  te: "టెక్నీషియన్ సలహా: రైతు గుర్తు చేసుకున్నది, నిర్ధారించలేదు",
  en: "Farmer's recollection of the technician's advice, not verified",
} as const;
/** How a reading entered in a conversation is described: the farmer read it from the meter and said it. */
export const READING_SOURCE = { te: "రైతు చెప్పింది, మీటర్ నుంచి చదివి", en: "told by the farmer, read from the meter" } as const;
export const MEDICINE_FLAG = { te: "టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి", en: "Confirm again with your technician" } as const;

// ---------- Judge view: the English meaning of the demo data's technician steps ----------

/**
 * The English meaning of each technician step in the demo data, written by hand (never by the AI), for judges who
 * cannot read Telugu (live testing, fix 4). Only sample steps get one: a step a visitor saves live is kept exactly
 * as it was said, with no translation. The Telugu words stay the stored record.
 */
export const SAMPLE_TECH_MEANING: Readonly<Record<string, string>> = {
  "రాత్రంతా ఏరేటర్లు నడపండి": "Run the aerators all night",
  "రెండు రోజులు మేత సగం తగ్గించండి": "Cut the feed by half for two days",
  "ఎకరానికి 2 లీటర్లు మందు చల్లండి": "Spray 2 litres of medicine per acre",
};

/** The label shown above a hand-written meaning in Judge view. */
export const MEANING_LABEL = "English meaning, for judges";

/** The hand-written English meaning of a demo-data step; null for any step a visitor saved. */
export function sampleMeaning(text: string, isSample: boolean): string | null {
  return isSample ? SAMPLE_TECH_MEANING[text.trim()] ?? null : null;
}
