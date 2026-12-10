// Stage three of the AI brain: natural voice. The model may reword a few fixed questions that hold no number,
// no pond name and no medicine, so they sound less robotic, for example by acknowledging what the farmer just
// said. Everything else is never reworded. Every rewording passes these checks in code, or the fixed line is used.

import { L, line, plain, type Line } from "../speech/lines.ts";
import { scanNumbers } from "../nlu/numbers.ts";
import { normalize } from "../nlu/text.ts";
import { CARDINALS, INTENT_WORDS, MEDICINE_WORDS, ORDINALS, SIDES } from "../nlu/lexicon.ts";

/**
 * The only lines the model may reword, each with the key words that show it still asks for the same thing:
 * every group must be present (any one word of a group).
 */
export const REWORDABLE: Record<string, { keys: string[][] }> = {
  [L.qSince]: { keys: [["ఎప్పటి", "ఎప్పుడు", "ఎన్ని రోజుల"]] },
  [L.qTested]: { keys: [["ఆక్సిజన్", "పీహెచ్"], ["పరీక్ష", "టెస్ట్", "కొలిచారా", "చూశారా"]] },
  [L.qMore]: { keys: [["కొలత", "కొలతలు"], ["ఇంకా", "మరో", "వేరే"]] },
  [L.qFuFeeding]: { keys: [["మేత"], ["తింటున్నాయా", "తింటున్నాయి", "తింటున్నాయో"]] },
  [L.qFuMeasured]: { keys: [["ఆక్సిజన్", "పీహెచ్"], ["కొలిచారా", "పరీక్ష", "టెస్ట్", "చూశారా"]] },
};

/**
 * Never reworded, kept here so a test can hold the line: read-backs, confirmations, unit and time questions,
 * warnings and safe lines, the MPEDA line, the save question, refusals, and every recall and medicine sentence.
 * (Anything not in REWORDABLE is never reworded; this list names the ones that matter most.)
 */
export const NEVER_REWORDED: string[] = [
  L.qUnit, L.qReading, L.qValueFor, L.qParam, L.qFeed, L.qSave, L.qFuSave, L.saveFailed, L.saved, L.notSaved,
  L.needClearYes, L.medical, L.doLow, L.doNotLow, L.noReference, L.stepAeration, L.stepRemeasureNow, L.stepTechNow,
  L.stepRemeasure, L.stepMeasureDo, L.stepTech, L.acMedicine, L.acFirst, L.acNext, L.acMore, L.askReport,
  "confirm_reading", "confirm_feed", "confirm_pond", "which_pond", "ac_readback", "recall_head", "q_helped",
];

export const canReword = (id: string): boolean => Object.hasOwn(REWORDABLE, id);

export const MAX_REWORD_WORDS = 20;
export const MAX_REWORD_SENTENCES = 2;
/** A rewording later than this is not used: the fixed line is spoken at once (the browser's limit). */
export const REWORD_WAIT_MS = 1500;

/** English farm words a Telugu sentence may carry in Latin letters. Anything else in Latin letters fails. */
export const FARM_ENGLISH = ["ok", "okay", "pond", "tank", "feed", "aerator", "aerators", "oxygen", "ph", "do", "check", "tray", "meter", "test"];

export type RewordFail =
  | "empty" | "too_long" | "too_many_sentences" | "not_telugu" | "number" | "pond" | "medicine" | "not_a_question" | "missing_key";

const MEDICINE = [...INTENT_WORDS.medical, ...MEDICINE_WORDS].map((w) => w.toLowerCase());
const NUMBER_WORDS = Object.values(CARDINALS).flat().concat(Object.values(ORDINALS).flat()).map((w) => w.toLowerCase());

/** Every check on one rewording of the fixed line `id`. Null: it passes. */
export function checkRewording(id: string, te: string): RewordFail | null {
  const spec = REWORDABLE[id];
  const text = te.trim();
  if (!spec || !text) return "empty";
  const sentences = text.split(/[.?!।]+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length > MAX_REWORD_SENTENCES) return "too_many_sentences";
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > MAX_REWORD_WORDS) return "too_long";
  if (/[0-9౦-౯]/.test(text)) return "number";
  // Telugu script, spaces and plain punctuation; Latin letters only as whole allowed farm words
  if (/[^ఀ-౿\sA-Za-z.,?!'’‘“”-]/u.test(text.replace(/‌|‍/g, ""))) return "not_telugu";
  for (const w of text.match(/[A-Za-z]+/g) ?? []) if (!FARM_ENGLISH.includes(w.toLowerCase())) return "not_telugu";
  const norm = normalize(text);
  const toks = norm.split(" ");
  if (scanNumbers(text).numbers.length || toks.some((t) => NUMBER_WORDS.some((n) => t === n || t.startsWith(n)))) return "number";
  // a pond name: its side ("పడమర"); its number is already refused above
  if (Object.values(SIDES).flat().some((s) => toks.some((t) => t === s.toLowerCase() || t.startsWith(s.toLowerCase())))) return "pond";
  if (toks.some((t) => MEDICINE.some((m) => t === m || (m.length > 2 && !m.includes(" ") && t.startsWith(m))))) return "medicine";
  if (MEDICINE.some((m) => m.includes(" ") && norm.includes(m))) return "medicine";
  if (!text.endsWith("?")) return "not_a_question";
  if (!spec.keys.every((group) => group.some((k) => text.includes(k)))) return "missing_key";
  return null;
}

/** The reworded line, spoken in place of the fixed one. It has no recorded clip, and says what it replaced. */
export function rewordedLine(id: string, te: string, en: string): Line {
  const fixed = line(id);
  return { ...plain(`${id}~reworded`, te.trim(), en.trim() || fixed.en, fixed.tone), reworded: { fromId: id, fromTe: fixed.te, fromEn: fixed.en } };
}
