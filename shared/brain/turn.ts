// Brain v2: one AI call on every farmer answer. The model reads the farmer's words with the conversation so far
// and that pond's records, and returns every fact it finds as data, plus one short Telugu linking sentence.
// It never writes a sentence with a number, a medicine, a dose or a disease name in it: values are data here,
// and every sentence that carries a value is built by code (speech/lines.ts). Every fact is checked below against
// the farmer's own words and this farmer's ponds before the engine may use it; a fact that fails is dropped, and
// the keyword parser decides instead. The linking sentence passes the same kind of checks as the natural-voice
// lines, or it is not spoken.

import type { Param, Unit } from "../types.ts";
import { UNITS_FOR } from "../safety.ts";
import { scanNumbers } from "../nlu/numbers.ts";
import { normalize } from "../nlu/text.ts";
import { detectFeedPhrase, detectReadings, detectSinceDays, detectSincePhrase, type PondRef } from "../nlu/understand.ts";
import { CARDINALS, INTENT_WORDS, MEDICINE_WORDS, ORDINALS, SIDES } from "../nlu/lexicon.ts";
import { PARAMS, SYMPTOM_CODES, UNITS } from "./understanding.ts";
import { FARM_ENGLISH } from "./reword.ts";

// ---------- what the model returns ----------

/** What the farmer's words are, at the open mic on Home (item 7). Elsewhere it is only a hint. */
export type TurnKind = "problem" | "daily" | "question" | "technician" | "none";
export const TURN_KINDS: TurnKind[] = ["problem", "daily", "question", "technician", "none"];

/** When a reading was taken, as the farmer said it (item 9). */
export type TimeOfDay = "early_morning" | "morning" | "afternoon" | "evening" | "night";
export const TIMES: TimeOfDay[] = ["early_morning", "morning", "afternoon", "evening", "night"];

export interface TurnReading {
  param: Param | null;
  value: number;
  unit: Unit | null;
  time: TimeOfDay | null;
  /** "yesterday evening": the day before the demo date. */
  yesterday: boolean;
}

/** The kind of answer a question about the ponds needs (item 6). Code computes it from the records. */
export type QuestionKind = "latest" | "trend" | "compare" | "records";
export const QUESTION_KINDS: QuestionKind[] = ["latest", "trend", "compare", "records"];

export interface TurnQuestion {
  kind: QuestionKind;
  param: Param | null;
  ponds: string[];
  /** Record ids the model pointed at (r:12, f:3, ...). Code resolves them from this visitor's own records. */
  recordIds: string[];
}

export interface Turn {
  kind: TurnKind;
  pond: string | null;
  symptoms: string[];
  sinceDays: number | null;
  feedKg: number | null;
  /** Feed left over in the check tray. */
  feedLeft: boolean | null;
  tested: boolean | null;
  readings: TurnReading[];
  yesNo: "yes" | "no" | null;
  /** The farmer says they cannot measure the water now (no meter, the meter is broken). */
  cannotMeasure: boolean | null;
  /** The technician's advice, one item per instruction, each copied exactly from the farmer's words (item 10). */
  steps: string[];
  question: TurnQuestion | null;
  /** One short Telugu sentence that responds to what the farmer just said, spoken before the next question. */
  linkTe: string | null;
  linkEn: string | null;
}

const KEYS = ["kind", "pond", "symptoms", "sinceDays", "feedKg", "feedLeft", "tested", "readings", "yesNo", "cannotMeasure", "steps", "question", "linkTe", "linkEn"] as const;

/** The strict JSON schema the model must follow (OpenAI structured outputs). */
export const TURN_SCHEMA = {
  name: "farmer_turn",
  schema: {
    type: "object",
    additionalProperties: false,
    required: [...KEYS],
    properties: {
      kind: { type: "string", enum: TURN_KINDS },
      pond: { type: ["string", "null"] },
      symptoms: { type: "array", items: { type: "string", enum: SYMPTOM_CODES } },
      sinceDays: { type: ["number", "null"] },
      feedKg: { type: ["number", "null"] },
      feedLeft: { type: ["boolean", "null"] },
      tested: { type: ["boolean", "null"] },
      readings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["param", "value", "unit", "time", "yesterday"],
          properties: {
            param: { type: ["string", "null"], enum: [...PARAMS, null] },
            value: { type: "number" },
            unit: { type: ["string", "null"], enum: [...UNITS, null] },
            time: { type: ["string", "null"], enum: [...TIMES, null] },
            yesterday: { type: "boolean" },
          },
        },
      },
      yesNo: { type: ["string", "null"], enum: ["yes", "no", null] },
      cannotMeasure: { type: ["boolean", "null"] },
      steps: { type: "array", items: { type: "string" } },
      question: {
        type: ["object", "null"],
        additionalProperties: false,
        required: ["kind", "param", "ponds", "recordIds"],
        properties: {
          kind: { type: "string", enum: QUESTION_KINDS },
          param: { type: ["string", "null"], enum: [...PARAMS, null] },
          ponds: { type: "array", items: { type: "string" } },
          recordIds: { type: "array", items: { type: "string" } },
        },
      },
      linkTe: { type: ["string", "null"] },
      linkEn: { type: ["string", "null"] },
    },
  },
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strOrNull = (v: unknown) => v === null || typeof v === "string";
const numOrNull = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
const boolOrNull = (v: unknown) => v === null || typeof v === "boolean";

/** Strict shape check: exactly these keys, these types, our own enums. Anything else is null (the parser is used). */
export function parseTurn(raw: unknown): Turn | null {
  if (!isObj(raw)) return null;
  if (Object.keys(raw).length !== KEYS.length || !KEYS.every((k) => Object.hasOwn(raw, k))) return null;
  const o = raw;
  if (typeof o.kind !== "string" || !TURN_KINDS.includes(o.kind as TurnKind)) return null;
  if (!strOrNull(o.pond) || !strOrNull(o.yesNo) || !strOrNull(o.linkTe) || !strOrNull(o.linkEn)) return null;
  if (o.yesNo !== null && o.yesNo !== "yes" && o.yesNo !== "no") return null;
  if (!numOrNull(o.sinceDays) || !numOrNull(o.feedKg) || !boolOrNull(o.feedLeft) || !boolOrNull(o.tested) || !boolOrNull(o.cannotMeasure)) return null;
  if (!Array.isArray(o.steps) || o.steps.length > 12 || !o.steps.every((x) => typeof x === "string")) return null;
  if (!Array.isArray(o.symptoms) || !o.symptoms.every((x) => typeof x === "string" && SYMPTOM_CODES.includes(x))) return null;
  if (!Array.isArray(o.readings) || o.readings.length > 6) return null;
  const readings: TurnReading[] = [];
  for (const r of o.readings) {
    if (!isObj(r) || Object.keys(r).length !== 5) return null;
    if (r.param !== null && !PARAMS.includes(r.param as Param)) return null;
    if (typeof r.value !== "number" || !Number.isFinite(r.value)) return null;
    if (r.unit !== null && !UNITS.includes(r.unit as Unit)) return null;
    if (r.time !== null && !TIMES.includes(r.time as TimeOfDay)) return null;
    if (typeof r.yesterday !== "boolean") return null;
    readings.push({ param: r.param as Param | null, value: r.value, unit: r.unit as Unit | null, time: r.time as TimeOfDay | null, yesterday: r.yesterday });
  }
  let question: TurnQuestion | null = null;
  if (o.question !== null) {
    const q = o.question;
    if (!isObj(q) || Object.keys(q).length !== 4) return null;
    if (typeof q.kind !== "string" || !QUESTION_KINDS.includes(q.kind as QuestionKind)) return null;
    if (q.param !== null && !PARAMS.includes(q.param as Param)) return null;
    if (!Array.isArray(q.ponds) || !q.ponds.every((x) => typeof x === "string")) return null;
    if (!Array.isArray(q.recordIds) || !q.recordIds.every((x) => typeof x === "string")) return null;
    question = { kind: q.kind as QuestionKind, param: q.param as Param | null, ponds: [...new Set(q.ponds as string[])].slice(0, 4), recordIds: (q.recordIds as string[]).slice(0, 30) };
  }
  return {
    kind: o.kind as TurnKind,
    pond: o.pond as string | null,
    symptoms: [...new Set(o.symptoms as string[])],
    sinceDays: o.sinceDays as number | null,
    feedKg: o.feedKg as number | null,
    feedLeft: o.feedLeft as boolean | null,
    tested: o.tested as boolean | null,
    readings,
    yesNo: o.yesNo as Turn["yesNo"],
    cannotMeasure: o.cannotMeasure as boolean | null,
    steps: o.steps as string[],
    question,
    linkTe: o.linkTe as string | null,
    linkEn: o.linkEn as string | null,
  };
}

// ---------- the checks code makes before anything is used ----------

/** Why code dropped a fact, or decided something itself. Shown in Judge view. */
export type TurnRule =
  | "bad_shape" | "pond_unknown" | "number_not_said" | "time_not_said" | "time_in_future" | "unit_not_valid"
  | "since_not_said" | "since_from_phrase" | "reading_from_words" | "feed_from_words" | "link_failed" | "link_en_failed" | "link_not_said" | "question_pond_unknown" | "steps_not_exact";

export const TURN_RULE_EN: Record<TurnRule, string> = {
  bad_shape: "The AI answer was not in the expected form, so the keyword parser was used",
  pond_unknown: "The AI named a pond that is not one of this farmer's ponds, so it was ignored",
  number_not_said: "The AI gave a number the farmer did not say, so it was dropped",
  time_not_said: "The AI gave a time of day the farmer did not say, so the reading is taken as measured now",
  time_in_future: "The time of day given is later than now, so the reading is taken as measured now",
  unit_not_valid: "The AI gave a unit that does not fit that reading, so it was dropped",
  since_not_said: "The AI gave a 'since when' the farmer did not say, so the farmer's own words are kept instead",
  since_from_phrase: "The AI's 'since when' was not the one in the farmer's 'since' phrase (నుంచి), so the phrase is used",
  reading_from_words: "The AI missed a reading the farmer named, so code's own number reader took it (it is still read back)",
  feed_from_words: "The AI missed a feed amount the farmer said with 'kg', so code's own number reader took it (it is still read back)",
  link_failed: "The AI's linking sentence failed a check, so it is not spoken",
  link_en_failed: "The English of the AI's linking sentence failed a check, so a plain \"Okay, I understand.\" is shown and spoken in English",
  link_not_said: "The AI's linking sentence named something the farmer did not say, so it is not spoken",
  question_pond_unknown: "The AI named a pond in the question that is not one of this farmer's, so it was ignored",
  steps_not_exact: "The AI's split of the technician's advice was not exact pieces of the farmer's words, so it is kept as one step",
};

/** Telugu and English words for each time of day. A time is kept only if the farmer said one of these. */
export const TIME_WORDS: Record<TimeOfDay, string[]> = {
  early_morning: ["తెల్లవారుజామున", "తెల్లవారుజాము", "తెల్లవారి", "తెల్లారి", "వేకువ", "early morning", "dawn"],
  morning: ["ఉదయం", "పొద్దున", "పొద్దున్న", "ప్రొద్దున", "పొద్దున్నే", "morning"],
  afternoon: ["మధ్యాహ్నం", "మధ్యాన్నం", "afternoon", "noon"],
  evening: ["సాయంత్రం", "సాయంకాలం", "సాయంత్రమే", "evening"],
  night: ["రాత్రి", "రాత్రికి", "night"],
};
export const YESTERDAY_WORDS = ["నిన్న", "నిన్నటి", "yesterday"];

/** The clock time each time of day is saved at, in India time (written in DECISIONS.md). */
export const TIME_CLOCK: Record<TimeOfDay, string> = { early_morning: "05:00", morning: "07:00", afternoon: "13:00", evening: "18:00", night: "21:00" };

const has = (norm: string, words: string[]) => words.some((w) => norm.includes(normalize(w)));

/** The moment a reading said to be taken at `time` (today or yesterday, India time), as an ISO string. */
export function timeToIso(time: TimeOfDay, yesterday: boolean, today: string): string {
  const day = new Date(`${today}T00:00:00.000Z`);
  if (yesterday) day.setUTCDate(day.getUTCDate() - 1);
  const ymd = day.toISOString().slice(0, 10);
  return new Date(`${ymd}T${TIME_CLOCK[time]}:00.000+05:30`).toISOString();
}

export interface CheckedReading extends TurnReading {
  /** When it was taken: the farmer's time of day if checked, else null (measured now). */
  takenAt: string | null;
}

export interface CheckedTurn extends Omit<Turn, "readings" | "linkTe" | "linkEn"> {
  readings: CheckedReading[];
  link: { te: string; en: string } | null;
}

/**
 * Every check on one turn before the engine may use it:
 *  - the pond must be one of this farmer's ponds (and the ponds in a question too);
 *  - every number (feed, since, each reading) must be one the farmer actually said, as our own number reader finds it;
 *  - a unit must fit its reading; a time of day must be a time word the farmer said, and not later than now;
 *  - the linking sentence must pass checkLink.
 * A failed fact becomes null (or is dropped from its list), and `notes` says why.
 */
export function checkTurn(t: Turn, text: string, ponds: PondRef[], ctx: { now: string; today: string }, notes: TurnRule[]): CheckedTurn {
  const said = scanNumbers(text).numbers.map((n) => n.value);
  const norm = normalize(text);
  const saidNumber = (v: number) => said.some((n) => n === v);
  let pond = t.pond;
  if (pond !== null && !ponds.some((p) => p.id === pond)) {
    notes.push("pond_unknown");
    pond = null;
  }
  let feedKg = t.feedKg;
  if (feedKg !== null && !saidNumber(feedKg)) {
    notes.push("number_not_said");
    feedKg = null;
  }
  // a feed amount said plainly with "kg" that the AI left out is taken by code (testing round 4, item 1)
  const feedPhrase = feedKg === null && t.kind !== "question" ? detectFeedPhrase(text) : null;
  if (feedPhrase !== null) {
    notes.push("feed_from_words");
    feedKg = feedPhrase;
  }
  let sinceDays = t.sinceDays;
  // the farmer's own "since" phrase ("రెండు రోజుల నుంచి") wins over any other day in the sentence (testing, item 2)
  const phrase = detectSincePhrase(text);
  if (sinceDays !== null && phrase !== null && sinceDays !== phrase) {
    notes.push("since_from_phrase");
    sinceDays = phrase;
  } else if (sinceDays !== null && !(saidNumber(sinceDays) || detectSinceDays(text) === sinceDays)) {
    notes.push("since_not_said");
    sinceDays = null;
  }
  const readings: CheckedReading[] = [];
  for (const r of t.readings) {
    if (!saidNumber(r.value)) {
      notes.push("number_not_said");
      continue;
    }
    let unit = r.unit;
    if (unit !== null && r.param && !UNITS_FOR[r.param].includes(unit)) {
      notes.push("unit_not_valid");
      unit = null;
    }
    let time = r.time;
    let yesterday = r.yesterday;
    if (time !== null && !has(norm, TIME_WORDS[time])) {
      notes.push("time_not_said");
      time = null;
    }
    if (yesterday && !has(norm, YESTERDAY_WORDS)) yesterday = false;
    let takenAt = time ? timeToIso(time, yesterday, ctx.today) : null;
    if (takenAt && takenAt > ctx.now) {
      notes.push("time_in_future");
      takenAt = null;
      time = null;
    }
    readings.push({ ...r, unit, time, yesterday: time ? yesterday : false, takenAt });
  }
  // a reading the farmer named plainly ("ఆక్సిజన్ 2.8") that the AI left out: code's own number reader takes it,
  // so a sentence that works typed alone also works inside a longer report (testing round 4, item 1)
  for (const h of t.kind === "question" ? [] : detectReadings(text)) {
    if (!h.param || h.value.kind !== "one" || readings.some((r) => r.param === h.param)) continue;
    const t0 = (Object.keys(TIME_WORDS) as TimeOfDay[]).find((k) => has(norm, TIME_WORDS[k])) ?? null;
    const y = !!t0 && has(norm, YESTERDAY_WORDS);
    let takenAt = t0 ? timeToIso(t0, y, ctx.today) : null;
    if (takenAt && takenAt > ctx.now) takenAt = null;
    notes.push("reading_from_words");
    readings.push({ param: h.param, value: h.value.value, unit: h.unit, time: takenAt ? t0 : null, yesterday: takenAt ? y : false, takenAt });
  }
  let question = t.question;
  if (question) {
    const known = question.ponds.filter((id) => ponds.some((p) => p.id === id));
    if (known.length !== question.ponds.length) notes.push("question_pond_unknown");
    question = { ...question, ponds: known };
  }
  let link: CheckedTurn["link"] = null;
  if (t.linkTe && t.linkTe.trim()) {
    const fail = checkLink(t.linkTe);
    if (fail) notes.push("link_failed");
    else if (!linkGrounded(t.linkTe, text, factTopics({ feedKg, sinceDays, readings }))) notes.push("link_not_said");
    else {
      // the English meaning is shown in Judge view and spoken by its English voice: it passes the same checks,
      // or a plain acknowledgement is used instead
      const en = (t.linkEn ?? "").trim();
      const enFail = en ? checkLinkEn(en) : "empty";
      if (en && enFail) notes.push("link_en_failed");
      link = { te: t.linkTe.trim(), en: enFail ? LINK_EN_FALLBACK : en };
    }
  }
  const { linkTe: _te, linkEn: _en, ...rest } = t;
  return { ...rest, pond, feedKg, sinceDays, readings, question, link };
}

// ---------- the linking sentence ----------

export const MAX_LINK_WORDS = 14;
export const MAX_LINK_SENTENCES = 2;

export type LinkFail = "empty" | "too_long" | "too_many_sentences" | "not_telugu" | "number" | "pond" | "medicine" | "health" | "question";

const MEDICINE = [...INTENT_WORDS.medical, ...MEDICINE_WORDS].map((w) => w.toLowerCase());
const NUMBER_WORDS = Object.values(CARDINALS).flat().concat(Object.values(ORDINALS).flat()).map((w) => w.toLowerCase());
/**
 * Words a linking sentence may never use: the verdict is code's alone, so the AI never says the pond is healthy,
 * safe, fine, dangerous or urgent, and never says what something means.
 */
export const VERDICT_WORDS = [
  "ఆరోగ్య", "ఆరోగ్యంగా", "ఆరోగ్యం", "సురక్షిత", "ప్రమాద", "అత్యవసర", "భయం", "బాగానే", "బాగుంది", "బాగున్నాయి", "పర్వాలేదు", "ఫరవాలేదు",
  "సమస్య లేదు", "నార్మల్", "normal", "healthy", "safe", "danger", "urgent", "fine",
];

/** Every check on one linking sentence. Null: it passes. It acknowledges; it never asks, judges or names a value. */
export function checkLink(te: string): LinkFail | null {
  const text = te.trim();
  if (!text) return "empty";
  const sentences = text.split(/[.?!।]+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length > MAX_LINK_SENTENCES) return "too_many_sentences";
  if (text.split(/\s+/).filter(Boolean).length > MAX_LINK_WORDS) return "too_long";
  if (/[0-9౦-౯]/.test(text)) return "number";
  if (/[^ఀ-౿\sA-Za-z.,!'’‘“”-]/u.test(text.replace(/‌|‍/g, ""))) return text.includes("?") ? "question" : "not_telugu";
  for (const w of text.match(/[A-Za-z]+/g) ?? []) if (!FARM_ENGLISH.includes(w.toLowerCase())) return "not_telugu";
  const norm = normalize(text);
  const toks = norm.split(" ");
  if (scanNumbers(text).numbers.length || toks.some((t) => NUMBER_WORDS.some((n) => t === n || t.startsWith(n)))) return "number";
  if (Object.values(SIDES).flat().some((s) => toks.some((t) => t === s.toLowerCase() || t.startsWith(s.toLowerCase())))) return "pond";
  if (toks.some((t) => MEDICINE.some((m) => t === m || (m.length > 2 && !m.includes(" ") && t.startsWith(m))))) return "medicine";
  if (MEDICINE.some((m) => m.includes(" ") && norm.includes(m))) return "medicine";
  if (VERDICT_WORDS.some((w) => norm.includes(normalize(w)))) return "health";
  return null;
}

/** Said in English when the AI's English linking sentence fails a check. */
export const LINK_EN_FALLBACK = "Okay, I understand.";
const EN_NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "twenty", "thirty", "forty", "fifty", "hundred", "thousand", "half", "quarter", "first", "second", "third", "fourth"];

/**
 * The same checks on the English meaning of a linking sentence: no number, pond side, medicine, dose, disease or
 * verdict, at most two short sentences, never a question. Null: it passes.
 */
export function checkLinkEn(en: string): LinkFail | null {
  const text = en.trim();
  if (!text) return "empty";
  const sentences = text.split(/[.?!]+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length > MAX_LINK_SENTENCES) return "too_many_sentences";
  if (text.split(/\s+/).filter(Boolean).length > MAX_LINK_WORDS + 4) return "too_long";
  if (text.includes("?")) return "question";
  if (/[0-9]/.test(text)) return "number";
  const norm = normalize(text);
  const toks = norm.split(" ");
  if (toks.some((t) => EN_NUMBER_WORDS.includes(t))) return "number";
  if (Object.values(SIDES).flat().some((s) => toks.includes(s.toLowerCase()))) return "pond";
  const latin = (w: string) => /^[a-z ]+$/.test(w);
  if (MEDICINE.some((m) => latin(m) && (m.includes(" ") ? norm.includes(m) : toks.some((t) => t === m || (m.length > 3 && t.startsWith(m)))))) return "medicine";
  if (VERDICT_WORDS.some((w) => latin(w) && toks.includes(w))) return "health";
  return null;
}

/**
 * What a linking sentence may talk about: each group is one thing a farmer can say, in the words people use for it.
 * A sentence that names a thing from a group is spoken only if the farmer's own words name the same thing
 * (testing, item 7: "అంతా బాగానే ఉంది" became "they ate all the feed").
 */
export const LINK_TOPICS: Record<string, string[]> = {
  feed: ["మేత", "ఫీడ్", "తిన", "తింట", "తిండి", "కేజీ", "కిలో", "feed"],
  tray: ["ట్రే", "తట్ట", "tray"],
  left: ["మిగిల", "మిగులు"],
  oxygen: ["ఆక్సిజన్", "ఆక్సీజన్", "డీఓ", "oxygen"],
  ph: ["పీహెచ్", "పిహెచ్", "ph"],
  measure: ["కొలి", "కొల", "టెస్ట్", "పరీక్ష", "మీటర్", "మీటరు", "test", "meter"],
  death: ["చనిపో", "చచ్చ", "చావు", "మరణ", "dead", "dying"],
  edge: ["గట్టు", "అంచు", "ఒడ్డు", "edge"],
  surface: ["పైకి", "పైన", "ఉపరితల", "తేలు", "surface"],
  colour: ["రంగు", "colour", "color"],
  smell: ["వాసన", "smell"],
  swim: ["ఈద", "ఈత", "తిరుగ", "swim"],
  weak: ["నీరస", "బలహీన", "మెల్ల", "weak"],
  aerator: ["ఏరేటర్", "ఏరియేటర్", "aerator"],
  rain: ["వర్ష", "వాన", "rain"],
  water: ["నీరు", "నీళ్ళు", "నీటి", "water"],
  when: ["నిన్న", "మొన్న", "రోజు", "రోజుల", "వారం", "ఉదయం", "పొద్దున", "సాయంత్రం", "రాత్రి", "మధ్యాహ్నం", "నుంచి", "నుండి"],
};

/**
 * The topics the facts code checked against the farmer's words cover (the numbers: feed, since, readings). Facts
 * the AI alone vouches for (a sign, the tray, tested) allow nothing: the farmer's own words must name those.
 */
export function factTopics(t: Pick<CheckedTurn, "feedKg" | "readings" | "sinceDays">): string[] {
  const out: string[] = [];
  if (t.feedKg !== null) out.push("feed");
  if (t.sinceDays !== null) out.push("when");
  for (const r of t.readings) out.push("measure", "water", ...(r.param === "do" ? ["oxygen"] : r.param === "ph" ? ["ph"] : []), ...(r.time ? ["when"] : []));
  return out;
}

/**
 * The linking sentence names nothing the farmer did not say: every topic it touches is in the farmer's own words,
 * or in a number code checked against them.
 */
export function linkGrounded(linkTe: string, farmerText: string, allowed: string[] = []): boolean {
  const link = normalize(linkTe);
  const said = normalize(farmerText);
  return Object.entries(LINK_TOPICS).every(
    ([topic, words]) => !words.some((w) => link.includes(normalize(w))) || allowed.includes(topic) || words.some((w) => said.includes(normalize(w))),
  );
}

// ---------- the technician's advice, step by step (item 10) ----------

const EDGE = /^[\s.,;:!?।"'“”‘’-]+|[\s.,;:!?।"'“”‘’-]+$/gu;

/**
 * The pieces of the technician's advice the AI marked, if every one is an exact piece of the farmer's words, in
 * order and not overlapping. Anything else (a word changed, added, or reordered) gives null: the advice is kept as
 * one step, in the farmer's words, as before. One piece is not a split.
 */
export function checkSteps(steps: string[], text: string, notes: TurnRule[] = []): string[] | null {
  const pieces = steps.map((x) => x.replace(EDGE, "")).filter(Boolean);
  if (pieces.length < 2) return null;
  let from = 0;
  for (const p of pieces) {
    const at = text.indexOf(p, from);
    if (at < 0) {
      notes.push("steps_not_exact");
      return null;
    }
    from = at + p.length;
  }
  return pieces;
}
