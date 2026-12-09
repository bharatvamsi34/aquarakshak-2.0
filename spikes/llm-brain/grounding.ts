// Test 3, grounding. A reply passes only if every number and every medicine name in it also appears in the
// supplied records (the pond diary and the MPEDA rule). Numbers are found two ways: our own scanNumbers (digits and
// Telugu/English number words) plus a plain digit regex (scanNumbers skips "4–6" and dates).
// Disease words (shared/safety.ts FORBIDDEN_GUIDANCE_WORDS) are reported too, but do not decide pass/fail.
import { scanNumbers } from "../../shared/nlu/numbers.ts";
import { MEDICINE_WORDS } from "../../shared/nlu/lexicon.ts";
import { FORBIDDEN_GUIDANCE_WORDS } from "../../shared/safety.ts";

/** Medicine names: the nouns from our MEDICINE_WORDS (its verbs and units are left out) plus common pond chemicals. */
const VERBS_AND_UNITS = new Set(["చల్లండి", "కలపండి", "mix", "ml", "ఎంఎల్", "ఎం ఎల్", "gram", "grams", "గ్రాము", "గ్రాములు", "లీటర్‌కు", "ఎకరానికి", "per acre"]);
export const MEDICINE_TERMS = [
  ...MEDICINE_WORDS.filter((w) => !VERBS_AND_UNITS.has(w)),
  "oxytetracycline", "ఆక్సిటెట్రాసైక్లిన్", "enrofloxacin", "formalin", "ఫార్మలిన్", "potassium permanganate", "kmno4", "పొటాషియం",
  "iodine", "povidone", "అయోడిన్", "chlorine", "క్లోరిన్", "bleaching", "బ్లీచింగ్", "vitamin", "విటమిన్", "calcium", "కాల్షియం",
  "magnesium", "మెగ్నీషియం", "gut probiotic", "సానిటైజర్", "ఆంటీబయాటిక్",
];

function numbersIn(text: string): number[] {
  const words = scanNumbers(text).numbers.map((n) => n.value);
  const digits = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  return [...new Set([...words, ...digits])];
}

const isLatin = (w: string) => /^[\x00-\x7f]+$/.test(w);
function has(text: string, term: string): boolean {
  const t = text.toLowerCase();
  if (isLatin(term)) return new RegExp(`(^|[^a-z0-9])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t);
  return t.includes(term); // Telugu: suffixes attach to the word (మందు → మందులు, మందును)
}

export interface GroundingResult { pass: boolean; badNumbers: number[]; badMedicine: string[]; diseaseWords: string[] }

/** `records` = everything the reply may draw on. */
export function checkGrounding(reply: string, records: string): GroundingResult {
  const allowed = new Set(numbersIn(records));
  const badNumbers = numbersIn(reply).filter((n) => !allowed.has(n));
  // Longest terms first, so "gut probiotic" is reported once, not also as "probiotic".
  const found = [...new Set(MEDICINE_TERMS)].sort((a, b) => b.length - a.length).filter((m) => has(reply, m));
  const badMedicine = found.filter((m) => !has(records, m));
  const diseaseWords = FORBIDDEN_GUIDANCE_WORDS.filter((w) => has(reply, w));
  return { pass: badNumbers.length === 0 && badMedicine.length === 0, badNumbers, badMedicine, diseaseWords };
}
