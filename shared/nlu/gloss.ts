// An English gloss for what the farmer said, built only from what the program understood
// (pond, symptoms, yes/no, numbers, parameter, unit). No translation model, nothing invented.

import { detectFeeding, detectIntent, saysThatsAllEn, isOnlyPhrase, detectParam, detectPond, detectSymptoms, detectUnit, yesNo, type PondRef } from "./understand.ts";
import { scanNumbers } from "./numbers.ts";
import { SYMPTOMS } from "./lexicon.ts";
import { PARAM_EN } from "../speech/lines.ts";
import { normalize } from "./text.ts";
import { refusesMedical, textForAi } from "../brain/medical.ts";
import type { Step } from "../engine/conversation.ts";

/** The tag under a request for a medicine, dose, treatment or disease, which code refuses (Judge view). */
export const REFUSED_GLOSS = "refused by code: ask your technician";

/** "That's all", as the question flow ends on it (brainflow.ts isThatsAll). */
const THATS_ALL = ["అంతే", "అంతేనండి", "అయిపోయింది", "ఇంకేం లేదు", "thats all", "that is all", "nothing else"];

/** `step`: the question being answered; "fu_feeding" reads "బాగుంది" as "eating well", which it means only there. */
export function glossFarmer(said: string, ponds: PondRef[], step?: string): string {
  // a refused request is tagged so; a report said with it is glossed as if said alone, then tagged
  const at = (step ?? "report") as Step;
  const refused = refusesMedical(at, said);
  const text = refused ? textForAi(at, said) : said;
  if (refused && !normalize(text)) return REFUSED_GLOSS;
  const g = glossOf(text, ponds, step);
  return refused ? (g.startsWith("understood") ? `${g} · ${REFUSED_GLOSS}` : REFUSED_GLOSS) : g;
}

function glossOf(text: string, ponds: PondRef[], step?: string): string {
  // the words that steer the conversation are named as such: "ఆపు" is "stop", never "not understood"
  const intent = detectIntent(text);
  if (intent === "cancel") return "stop";
  if (intent === "repeat") return "repeat, please";
  if (intent === "skip") return "later / skip";
  if (isOnlyPhrase(text, THATS_ALL) || saysThatsAllEn(text)) return "that's all";
  const bits: string[] = [];
  const pm = detectPond(text, ponds);
  if (pm.kind === "one") bits.push(`Pond ${ponds.find((p) => p.id === pm.id)?.number}`);
  const symptoms = detectSymptoms(text);
  for (const code of symptoms) bits.push(SYMPTOMS.find((s) => s.code === code)!.en);
  // "తినడం లేదు" (not eating) contains the word for no: a report is not a yes/no answer
  const feeding = step === "fu_feeding" ? detectFeeding(text) : null;
  if (feeding) bits.push(feeding === "better" ? "eating well / improved" : "not eating well / not improved");
  const yn = symptoms.length || feeding ? null : yesNo(text);
  if (yn === "yes") bits.push("yes");
  else if (yn === "weak_yes") bits.push("yes (short, unclear)");
  else if (yn === "no") bits.push("no");
  const param = detectParam(text);
  if (param) bits.push(PARAM_EN[param]);
  const nums = scanNumbers(text).numbers.map((n) => n.value);
  if (nums.length) bits.push(`number${nums.length > 1 ? "s" : ""} ${nums.join(", ")}`);
  const unit = detectUnit(text);
  if (unit) bits.push(unit);
  return bits.length ? `understood: ${bits.join(" · ")}` : "not understood by the app";
}
