// Classifiers over one recognised utterance. They only label words; numbers come from numbers.ts
// and are always confirmed by the farmer before anything is saved.

import type { Param, Unit } from "../types.ts";
import { findAll, findWord, hasAny, normalize } from "./text.ts";
import { CARDINALS, FEEDING_BETTER, FEEDING_WORSE, HEDGES_EN, INTENT_WORDS, KG_WORDS, NO, ORDINAL_ENDINGS, ORDINALS, PARAM_WORDS, POND_NOUNS, SIDES, SYMPTOMS, UNIT_WORDS, YES_STRONG, YES_WEAK, TECHNICIAN_WORDS, ASK_WORDS, ASK_STARTS, ASK_ENDINGS_TE, CLAUSE_JOINS } from "./lexicon.ts";
import { readSingleValue, scanNumbers, type ValueRead } from "./numbers.ts";

// ---------- "that's all" in English ----------

/**
 * English ways to say "that's all" (అంతే), for visitors who do not speak Telugu. Accepted wherever అంతే ends the
 * questions. Only the whole answer counts, so a question that merely contains "done" or "stop" is not taken as the end.
 */
export const THATS_ALL_EN_PHRASES = ["that's all", "that is all", "thats all", "nothing else", "no more"];
export const THATS_ALL_EN_WORDS = ["done", "stop"];

export function saysThatsAllEn(text: string): boolean {
  return isOnlyPhrase(text, [...THATS_ALL_EN_PHRASES, ...THATS_ALL_EN_WORDS]);
}

/**
 * Words that may come with a steering word ("stop", "that's all", ఆపు, అంతే) without making the answer a longer
 * sentence: "please stop", "I'm done, thanks", "సరే అంతే".
 */
const STEER_FILLERS = ["please", "plz", "ok", "okay", "now", "just", "it", "thanks", "thank you", "for now", "i m", "i am", "questions", "sir", "అండి", "సరే", "ఇక", "ఇంక", "ప్లీజ్"];

/**
 * True only when the whole answer is one of the phrases (repeated or with the fillers above), never when a phrase
 * sits inside a longer sentence or question: "should I stop feeding pond 2 tonight" is a question, not "stop".
 */
export function isOnlyPhrase(text: string, phrases: readonly string[]): boolean {
  const toks = normalize(text).split(" ").filter(Boolean);
  if (!toks.length) return false;
  const pieces = [
    ...phrases.map((w) => ({ toks: normalize(w).split(" "), filler: false })),
    ...STEER_FILLERS.map((w) => ({ toks: normalize(w).split(" "), filler: true })),
  ].filter((p) => p.toks[0]).sort((a, b) => b.toks.length - a.toks.length);
  let i = 0;
  let found = false;
  while (i < toks.length) {
    const p = pieces.find((x) => x.toks.every((t, k) => toks[i + k] === t));
    if (!p) return false;
    found ||= !p.filler;
    i += p.toks.length;
  }
  return found;
}

// ---------- yes / no ----------

export type YesNo = "yes" | "weak_yes" | "no" | null;

function matchesShort(norm: string, toks: string[], words: readonly string[]): boolean {
  return words.some((w) => (w.includes(" ") ? findWord(norm, w) >= 0 : toks.includes(w.toLowerCase())));
}

/** Telugu puts the negative on the verb: చేయలేదు ("did not do"), చూడలేదండి. Found in M0 card A9. */
const NEG_VERB = /(లేదు|లేదండి|లేదుగా)$/;
/** Plain past-tense "I did / we did" answers: చేశాను, చేసాము, చూశాను, కొలిచాను. */
const DID_WORDS = ["చేశాను", "చేసాను", "చేశాం", "చేసాం", "చేశాము", "చేసాము", "చేశా", "చూశాను", "చూసాను", "కొలిచాను", "కొలిచాం", "tested", "checked"];

export function yesNo(text: string): YesNo {
  const norm = normalize(text);
  const toks = norm.split(" ");
  const no = matchesShort(norm, toks, NO) || toks.some((t) => t.length > 4 && NEG_VERB.test(t));
  const yes = matchesShort(norm, toks, YES_STRONG) || toks.some((t) => DID_WORDS.includes(t));
  // English: "yes, maybe" or "not sure" is never a clear yes
  const weak = matchesShort(norm, toks, YES_WEAK) || (yes && hasAny(norm, HEDGES_EN));
  if (yes && !no && hasAny(norm, HEDGES_EN)) return "weak_yes";
  if (no && (yes || weak)) {
    // "కాదు, ..." at the start is a no followed by a correction; anything else is unclear.
    // English "not correct" / "not right" starts with "not": a no as well
    return NO.includes(toks[0]) || toks[0] === "not" ? "no" : null;
  }
  if (no) return "no";
  if (yes) return "yes";
  if (weak) return "weak_yes";
  return null;
}

// ---------- feeding (follow-up) ----------

/** "Are the prawns eating well now?" answered in the farmer's own words. Worse words win: "eating, but less" is not better. */
export function detectFeeding(text: string): "better" | "worse" | null {
  const norm = normalize(text);
  if (hasAny(norm, FEEDING_WORSE)) return "worse";
  if (hasAny(norm, FEEDING_BETTER)) return "better";
  return null;
}

// ---------- pond ----------

export interface PondRef {
  id: string;
  number: number;
  sideEn: string;
}

export type PondMatch = { kind: "one"; id: string } | { kind: "ambiguous"; ids: string[] } | { kind: "none" };

/**
 * Which pond the farmer means. Ordinals ("రెండో") and a pond word next to a number ("pond 2") count anywhere.
 * With `bare`, a lone number or side ("రెండు", "west") also counts: used when answering "which pond?".
 */
export function detectPond(text: string, ponds: PondRef[], bare = false): PondMatch {
  const norm = normalize(text);
  const toks = norm.split(" ");
  const found = new Set<string>();
  for (const p of ponds) {
    const ord = ORDINALS[p.number] ?? [];
    const card = CARDINALS[p.number] ?? [String(p.number)];
    const side = SIDES[p.sideEn] ?? [];
    if (ord.some((w) => toks.some((t) => t.startsWith(w.toLowerCase())))) found.add(p.id);
    // a digit with an ordinal ending: "2va cheruvulo", "2వ చెరువులో", "1st pond"
    toks.forEach((t, i) => {
      if (t === String(p.number) && ORDINAL_ENDINGS.includes(toks[i + 1] ?? "")) found.add(p.id);
    });
    // pond noun within one word of a cardinal
    toks.forEach((t, i) => {
      if (!POND_NOUNS.some((n) => t.startsWith(n.toLowerCase()))) return;
      const near = [toks[i - 1], toks[i + 1], toks[i + 2]].filter(Boolean);
      if (near.some((x) => card.includes(x))) found.add(p.id);
    });
    if (hasAny(norm, side)) found.add(p.id);
    if (bare && toks.length <= 3 && toks.some((t) => card.includes(t))) found.add(p.id);
  }
  const ids = [...found];
  if (ids.length === 1) return { kind: "one", id: ids[0] };
  if (ids.length > 1) return { kind: "ambiguous", ids };
  return { kind: "none" };
}

// ---------- symptoms ----------

export function detectSymptoms(text: string): string[] {
  const norm = normalize(text);
  return SYMPTOMS.filter((s) => hasAny(norm, s.words)).map((s) => s.code);
}

// ---------- intents ----------

export type Intent = "repeat" | "cancel" | "skip" | "medical";

export function detectIntent(text: string): Intent | null {
  const norm = normalize(text);
  // only when the farmer asks for one: "I gave medicine" is a report, "which medicine should I give" a request
  if (isMedicalRequest(text)) return "medical";
  // "stop" only as the whole answer: "should I stop feeding pond 2 tonight" is a question (live testing, fix 1)
  if (isOnlyPhrase(text, INTENT_WORDS.cancel)) return "cancel";
  if (hasAny(norm, INTENT_WORDS.repeat)) return "repeat";
  if (hasAny(norm, INTENT_WORDS.skip)) return "skip";
  return null;
}

/**
 * The clauses of what the farmer said: split after "?" and "!", at a full stop, comma or semicolon followed by a
 * space (never inside "2.8"), and before "but", "and", "కానీ" and the like. Each keeps its own words.
 */
export function clauses(text: string): string[] {
  const joins = CLAUSE_JOINS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(?<=[?？!])\\s*|(?<=[.,;।])\\s+|\\s+(?=(?:${joins})(?:\\s|$))`, "i");
  return text.split(re).map((c) => c.trim()).filter((c) => normalize(c));
}

/** Whether one clause asks the app for something: a question mark, a question or request word, an English clause
 *  that starts as a question ("is this ...", "did it ..."), or a Telugu question or request ending ("వేయాలా"). */
export function asksClause(clause: string): boolean {
  if (/[?？]/.test(clause)) return true;
  const norm = normalize(clause);
  if (hasAny(`${norm} `, ASK_WORDS)) return true;
  const words = norm.split(" ");
  if (CLAUSE_JOINS.includes(words[0])) words.shift();
  if (ASK_STARTS.includes(words[0]) || words.includes("ఏ")) return true;
  return ASK_ENDINGS_TE.test(words[words.length - 1] ?? "");
}

/** A question or a request, by code: any clause that asks something. */
export function isQuestion(text: string): boolean {
  return clauses(text).some(asksClause);
}

/** The clauses that ask the app for a medicine, antibiotic, drug, dose, treatment or disease (the app's own word
 *  list, English and Telugu). A clause that only tells what the farmer did or saw ("I gave medicine") is not one. */
function medicalRequests(text: string): string[] {
  return clauses(text).filter((c) => asksClause(c) && hasAny(normalize(c), INTENT_WORDS.medical));
}

/** Whether the farmer asks the app for a medicine, dose, treatment or disease anywhere in what they said. */
export function isMedicalRequest(text: string): boolean {
  return medicalRequests(text).length > 0;
}

/** What the farmer said without the clauses that ask for a medicine: the report part, to be taken as before. "" if
 *  nothing else was said. */
export function withoutMedicalRequest(text: string): string {
  const asked = new Set(medicalRequests(text));
  return clauses(text).filter((c) => !asked.has(c)).join(" ").replace(/[,;]\s*$/, "").trim();
}

/**
 * The technician-advice flow at the Home mic: the farmer reports what the technician said ("the technician told me
 * to ..."), which may name a medicine and is saved as said. A question is never one, even if it names the technician.
 */
export function isTechnicianReport(text: string): boolean {
  return hasAny(normalize(text), TECHNICIAN_WORDS) && !isQuestion(text);
}

// ---------- readings ----------

export interface HeardReading {
  param: Param | null;
  value: ValueRead;
  unit: Unit | null;
}

const PARAMS = Object.keys(PARAM_WORDS) as Param[];
const UNITS = Object.keys(UNIT_WORDS) as Unit[];

/** Character offset of each token in the normalised text. */
function tokenOffsets(norm: string): number[] {
  const out: number[] = [];
  let pos = 0;
  for (const t of norm.split(" ")) {
    out.push(pos);
    pos += t.length + 1;
  }
  return out;
}

/**
 * Split an utterance like "oxygen 2.8, pH 8.1" into one entry per parameter word.
 * Numbers before the first parameter word belong to an entry with param = null.
 */
export function detectReadings(text: string): HeardReading[] {
  const norm = normalize(text);
  const scan = scanNumbers(text);
  const offsets = tokenOffsets(norm);
  const paramHits = PARAMS.flatMap((p) => findAll(norm, PARAM_WORDS[p]).map(([at]) => ({ at, p })))
    .sort((a, b) => a.at - b.at)
    // the same spot can match two spellings; keep the first
    .filter((h, i, arr) => i === 0 || h.at !== arr[i - 1].at);
  const unitHits = UNITS.flatMap((u) => findAll(norm, UNIT_WORDS[u]).map(([at]) => ({ at, u })));

  const bounds = [{ at: -1, p: null as Param | null }, ...paramHits.map((h) => ({ at: h.at, p: h.p as Param | null }))];
  const out: HeardReading[] = [];
  bounds.forEach((b, i) => {
    const end = i + 1 < bounds.length ? bounds[i + 1].at : Infinity;
    const nums = scan.numbers.filter((n) => offsets[n.first] > b.at && offsets[n.first] < end);
    const units = unitHits.filter((u) => u.at > b.at && u.at < end);
    if (b.p === null && nums.length === 0) return;
    out.push({ param: b.p, value: readSingleValue(nums, scan.clock && nums.length === 0), unit: units.length === 1 ? units[0].u : null });
  });
  return out;
}

export function detectUnit(text: string): Unit | null {
  const norm = normalize(text);
  const hits = UNITS.filter((u) => UNIT_WORDS[u].length && hasAny(norm, UNIT_WORDS[u]));
  return hits.length === 1 ? hits[0] : null;
}

export function detectParam(text: string): Param | null {
  const norm = normalize(text);
  const hits = PARAMS.filter((p) => hasAny(norm, PARAM_WORDS[p]));
  return hits.length === 1 ? hits[0] : null;
}

// ---------- feed and duration ----------

export function detectFeedKg(text: string): ValueRead {
  const scan = scanNumbers(text);
  return readSingleValue(scan.numbers, scan.clock);
}

export function mentionsKg(text: string): boolean {
  return hasAny(normalize(text), KG_WORDS);
}

/** The "since when" answer in English, built only from what was understood: "Since 2 days", "Since yesterday". */
export function sinceEnglish(text: string): string {
  const norm = normalize(text);
  const days = detectSinceDays(text);
  if (days === null) return "Since: not clear (the farmer's own words are shown in Telugu)";
  if (days === 0) return "Since today";
  if (days === 1 && hasAny(norm, ["నిన్న", "yesterday"])) return "Since yesterday";
  if (days === 2 && hasAny(norm, ["మొన్న", "day before yesterday"])) return "Since the day before yesterday";
  if (days % 7 === 0 && hasAny(norm, ["వారం", "వారాలు", "వారాల", "week", "weeks"])) {
    const w = days / 7;
    return `Since ${w} week${w === 1 ? "" : "s"}`;
  }
  return `Since ${days} day${days === 1 ? "" : "s"}`;
}

/** "since when" answer → days, when the words say it plainly. The farmer's own words are always kept too. */
/** The words that mark a "since when" phrase ("రెండు రోజుల నుంచి"). */
const SINCE_MARKS = ["నుంచి", "నుండి", "నుంచే", "నుండే", "నుంచీ", "నుండీ", "రోజుల్నుంచి", "రోజులనుంచి", "రోజులనుండి", "పొద్దున్నుంచి", "నిన్నటినుంచి", "నిన్నటి నుంచి", "since", "for the last", "for the past"];

/**
 * "Since when", from the phrase that says it ("రెండు రోజుల నుంచి"), not from another part of the sentence
 * ("నిన్న ఇరవై ఐదు కేజీలు వేశాను" is when the feed was given). Null when no part of the sentence carries a since word.
 */
export function detectSincePhrase(text: string): number | null {
  const en = detectSinceEn(text);
  if (en !== null) return en;
  for (const part of text.split(/[,.;!?।\n]+/)) {
    if (!hasAny(normalize(part), SINCE_MARKS)) continue;
    const d = sinceIn(part);
    if (d !== null) return d;
  }
  return null;
}

/**
 * A feed amount said plainly with "kg" ("ముప్పై కేజీల మేత వేశాను"): the one number in the one part of the sentence
 * that has a kg word. Null when no part, or more than one, has one, or the number in it is not clear.
 */
export function detectFeedPhrase(text: string): number | null {
  const v = feedPhraseValue(text);
  return v !== null && v > 0 && v < 1000 ? v : null;
}

/** The amount in a feed phrase said with "kg", whatever its size (an impossible one is said so, never dropped). */
export function feedPhraseValue(text: string): number | null {
  const parts = text.split(/[,.;!?।\n]+/).filter((p) => mentionsKg(p));
  if (parts.length !== 1) return null;
  const v = detectFeedKg(parts[0]);
  return v.kind === "one" ? v.value : null;
}

/**
 * English durations, for visitors who do not speak Telugu (live testing, fix 3): "for two days", "since two days",
 * "for the last 3 days", "two days ago", "for a week", "since yesterday", "from this morning". Only a duration
 * phrase counts: the number must sit between a duration word (for, since, from, over, last, past) or before
 * "ago", and "day(s)" or "week(s)".
 */
export function detectSinceEn(text: string): number | null {
  const norm = normalize(text);
  if (/\b(since|from) (this )?morning\b|\b(since|from) today\b/.test(norm)) return 0;
  if (/\b(since|from) (the )?day before yesterday\b/.test(norm)) return 2;
  if (/\b(since|from) (yesterday|last night)\b/.test(norm)) return 1;
  const count = (words: string): number | null => {
    const w = words.trim().replace(/^(about|around|almost|nearly|over|more than|the last|the past|last|past)\s+/, "");
    if (/^(a|an|one)$/.test(w)) return 1;
    if (/^(a )?couple( of)?$/.test(w)) return 2;
    const got = readSingleValue(scanNumbers(w).numbers);
    return got.kind === "one" && Number.isInteger(got.value) && got.value >= 1 ? got.value : null;
  };
  const NUM = "((?:[a-z0-9.]+ ){0,3}?[a-z0-9.]+)";
  const days = (n: number | null, unit: string) => (n === null ? null : unit.startsWith("week") ? n * 7 : n);
  // the words before "days": the longest run that reads as one count ("the last three", "pond 2 two" → "two")
  const fromWords = (m: RegExpExecArray | null): number | null => {
    if (!m) return null;
    const words = m[1].split(" ");
    for (let k = 0; k < words.length; k++) {
      const d = days(count(words.slice(k).join(" ")), m[2]);
      if (d !== null) return d;
    }
    return null;
  };
  const re = (src: string) => new RegExp(src, "g");
  for (const m of norm.matchAll(re(`\\b(?:for|since|from|over|in) ${NUM} (days?|weeks?)\\b`))) {
    const d = fromWords(m as RegExpExecArray);
    if (d !== null) return d;
  }
  for (const m of norm.matchAll(re(`\\b${NUM} (days?|weeks?) (?:ago|back)\\b`))) {
    const d = fromWords(m as RegExpExecArray);
    if (d !== null) return d;
  }
  return null;
}

export function detectSinceDays(text: string): number | null {
  return detectSincePhrase(text) ?? sinceIn(text);
}

function sinceIn(text: string): number | null {
  const norm = normalize(text);
  if (hasAny(norm, ["ఈ రోజు", "ఈరోజు", "ఇవాళ", "ఇవ్వాళ", "today", "ఉదయం నుంచి", "పొద్దున్నుంచి", "this morning"])) return 0;
  if (hasAny(norm, ["మొన్న", "day before yesterday"])) return 2;
  if (hasAny(norm, ["నిన్న", "yesterday"])) return 1;
  const v = readSingleValue(scanNumbers(text).numbers);
  if (v.kind !== "one" || !Number.isInteger(v.value)) return null;
  if (hasAny(norm, ["వారం", "వారాలు", "వారాల", "week", "weeks"])) return v.value * 7;
  if (hasAny(norm, ["రోజు", "రోజుల", "రోజులు", "రోజుల్నుంచి", "day", "days"])) return v.value;
  return null;
}

// ---------- cannot measure (brain v2, item 4) ----------

/** "The meter is broken", "I can't measure": the reading is skipped, not asked for again. */
export const CANNOT_MEASURE = [
  "కొలవలేను", "కొలవలేము", "కొలవలేం", "కొలవలేకపోతున్నాను", "కొలవడం కుదరదు", "కొలవడానికి కుదరదు", "కొలవడానికి లేదు",
  "మీటర్ లేదు", "మీటర్ లేదండి", "మీటర్ పాడైంది", "మీటర్ పాడయింది", "మీటర్ పాడై", "మీటర్ చెడిపోయింది", "మీటర్ పని చేయడం లేదు",
  "మీటర్ పనిచేయడం లేదు", "మీటర్ పని చేయట్లేదు", "మీటర్ పనిచేయట్లేదు", "మీటరు లేదు", "మీటరు పాడైంది", "కిట్ లేదు",
  "no meter", "meter broken", "meter is broken", "meter not working", "cannot measure", "can't measure", "cant measure",
];
export function detectCannotMeasure(text: string): boolean {
  return hasAny(normalize(text), CANNOT_MEASURE);
}

/** "Oxygen was not measured" (today, so far): the reading is not asked for again in the daily entry. */
export const NOT_MEASURED = [
  "కొలవలేదు", "కొలవలేదండి", "కొలవ లేదు", "కొలవలేదు ఇంకా", "కొలిచి చూడలేదు", "టెస్ట్ చేయలేదు", "టెస్ట్ చెయ్యలేదు", "పరీక్ష చేయలేదు",
  "పరీక్ష చెయ్యలేదు", "చెక్ చేయలేదు", "చెక్ చెయ్యలేదు", "not measured", "not tested", "didn't measure", "did not measure", "haven't measured",
];
export function detectNotMeasured(text: string): boolean {
  return hasAny(normalize(text), NOT_MEASURED);
}
