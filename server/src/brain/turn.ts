// Brain v2, server side: one model call per farmer answer. The model sees the conversation so far, what the app
// still needs, this visitor's pond list, and (once the pond is known) that one pond's recent records. For a question
// about the ponds it sees this visitor's own records on every pond, by id. Everything is built here from the
// database for this visitor only; nothing from the browser but the farmer's words and the app's own lines.
// The answer is shape-checked here (parseTurn) and checked again against the farmer's words by the engine.

import type { Db } from "../db.ts";
import { settleQuestion } from "../../../shared/brain/answers.ts";
import type { Param, Pond } from "../../../shared/types.ts";
import type { AskRecord } from "../../../shared/brain/memory.ts";
import { parseTurn, TURN_SCHEMA, type Turn } from "../../../shared/brain/turn.ts";
import { SYMPTOMS } from "../../../shared/nlu/lexicon.ts";
import { detectPond } from "../../../shared/nlu/understand.ts";
import { askCandidates } from "./memory.ts";
import { BrainError, withTimeout, type BrainClient } from "./client.ts";

/** What the conversation is, so the model knows what the farmer may be doing. */
export type TurnMode = "home" | "report" | "daily" | "ask" | "followup" | "technician";
export const TURN_MODES: TurnMode[] = ["home", "report", "daily", "ask", "followup", "technician"];

/** The facts the app may still need: the engine sends the ones that are missing. */
export const NEEDS = ["pond", "what_happened", "since", "feed", "feed_left", "tested", "reading", "yes_no", "question", "feeding", "advice"] as const;
export type Need = (typeof NEEDS)[number];

const NEED_EN: Record<Need, string> = {
  pond: "which pond",
  what_happened: "what is wrong at the pond",
  since: "since when",
  feed: "how much feed was given (kg)",
  feed_left: "whether feed was left over in the check tray",
  tested: "whether the water was tested",
  reading: "the water readings and when they were taken",
  yes_no: "a yes or no to the app's last question",
  question: "a question about the ponds' records",
  feeding: "whether the prawns are eating well now",
  advice: "what the technician advised, step by step",
};

export interface TurnInput {
  mode: TurnMode;
  text: string;
  /** The last lines of the conversation, oldest first: the app's own lines and the farmer's words. */
  history: { who: "app" | "farmer"; text: string }[];
  /** What the app still needs, in order. */
  need: Need[];
  /** The pond already known for this conversation, if any (checked against this visitor's ponds by the route). */
  pondId: string | null;
}

const ymd = (iso: string) => iso.slice(0, 10);

/** One pond's recent records, compact: what the model needs to avoid asking for something already recorded. */
export function pondRecords(db: Db, v: string, pondId: string, today: string) {
  type Row = Record<string, unknown>;
  const readings = db
    .prepare("SELECT taken_at, param, value, unit FROM readings WHERE visitor_id = ? AND pond_id = ? AND substr(taken_at, 1, 10) <= ? ORDER BY taken_at DESC, id DESC LIMIT 12")
    .all(v, pondId, today) as Row[];
  const feed = db.prepare("SELECT date, qty_kg FROM feed_logs WHERE visitor_id = ? AND pond_id = ? AND date <= ? ORDER BY date DESC, id DESC LIMIT 5").all(v, pondId, today) as Row[];
  const problems = db.prepare("SELECT opened_at, summary_en, status FROM concerns WHERE visitor_id = ? AND pond_id = ? ORDER BY opened_at DESC, id DESC LIMIT 5").all(v, pondId) as Row[];
  return {
    readings: readings.map((r) => ({ date: ymd(String(r.taken_at)), time: String(r.taken_at).slice(11, 16), param: r.param, value: r.value, unit: r.unit })),
    feed: feed.map((r) => ({ date: r.date, kg: r.qty_kg })),
    problems: problems.map((r) => ({ date: ymd(String(r.opened_at)), summary: r.summary_en, open: r.status === "open" })),
  };
}

export function turnSystem(ponds: Pond[], today: string): string {
  const pondList = ponds.map((p) => `- id "${p.id}": pond ${p.number}, ${p.sideEn} side (${p.sideTe})`).join("\n");
  const symptomList = SYMPTOMS.map((s) => `${s.code} (${s.en})`).join(", ");
  return `You help a pond-diary app for Telugu-speaking shrimp farmers understand one answer from the farmer, heard by speech recognition.
Today is ${today}. The farmer's ponds:
${pondList}
You read the farmer's latest words with the conversation so far and return every fact in them as data. You never advise.
Return JSON:
- kind: what the latest words are: "problem" (something is wrong at a pond), "daily" (a routine entry: feed given, a reading, with no problem), "question" (asks about the ponds' past records), "technician" (repeats what the technician advised), "none" (only answers the app's question, or none of these).
- pond: the id of the pond the farmer's words name (ordinal, number with a pond word, or side). Never guess it from the records. Else null.
- symptoms: codes for problems the farmer reports: ${symptomList}. Empty if none.
- sinceDays: days since the problem started, only if the farmer says it (today 0, yesterday 1, day before yesterday 2, "three days" 3). Else null. Take it from the phrase with "నుంచి" / "నుండి" ("రెండు రోజుల నుంచి" is 2), never from another part of the sentence ("నిన్న ఇరవై ఐదు కేజీలు వేశాను" says when the feed was given, not when the problem started).
- feedKg: the feed amount in kg the farmer says was given, exactly as said. Else null.
- feedLeft: true if the farmer says feed was left over in the check tray or the prawns did not eat it; false if the farmer says the tray was empty or they ate it all. Else null.
- tested: true if the farmer says they tested or measured the water; false if the farmer says they did not. Else null.
Every fact counts, whatever the app asked last: a farmer answering one question often says other things too.
- readings: each water reading the farmer states: param (do for oxygen/dissolved oxygen, ph, temp, salinity, ammonia; null if not named), value exactly as said ("twenty eight" is 28; if a number could be read two ways, like "రెండు ఎనిమిది" (2.8 or 28), leave the reading out), unit only if said, time: when it was taken, if the farmer says it (early_morning, morning, afternoon, evening, night), else null; yesterday: true only if the farmer says it was yesterday.
- yesNo: "yes" or "no" if the farmer answers yes or no, even with a correction ("no, 2.6"). A one-syllable sound such as "హా" or "హా అండి" is not a clear yes: null.
- cannotMeasure: true if the farmer says they cannot measure the water now (no meter, the meter is broken, no kit). Else null.
- steps: only when the words repeat the technician's advice: each separate instruction, in order, copied exactly, character for character, from the farmer's words (no word added, changed or left out; you may leave out joining words like "and" between two instructions). Else an empty list.
- question: only when kind is "question": kind "latest" (the last value), "trend" (how a value changed over days), "compare" (between ponds), or "records" (past problems, feed, or the technician's advice); param if a reading is asked about; ponds: the pond ids asked about; recordIds: ids of the records given that answer it, most relevant first. Else null.
- linkTe: one short, warm Telugu sentence (at most 10 words) that acknowledges what the farmer just said, like a person listening ("సరే, అర్థమైంది." or "అయ్యో, మేత తినడం లేదా."). Repeat only what the farmer said in their latest words, in the same meaning: never add a fact, a guess, a reason or a detail they did not say (if they say "అంతా బాగానే ఉంది", do not say they ate all the feed). When in doubt, use "సరే, అర్థమైంది.". It is spoken before the app's next question, which the app asks itself: so never ask anything and never end with a question mark. Never use a number, a pond name or side, a medicine, a dose, a disease name, or any judgement such as healthy, safe, fine, danger or urgent. Null if nothing fits.
- linkEn: the same sentence in English.`;
}

const MODE_EN: Record<TurnMode, string> = {
  report: "the farmer is reporting a problem",
  daily: "a daily diary entry",
  ask: "the farmer asks about their ponds' records",
  home: "the farmer spoke at the home screen; it may be anything",
  followup: "a follow-up check-in on a problem reported earlier: are the prawns eating well now, and any new readings",
  technician: "the farmer repeats what the technician advised on the phone; return each instruction in steps",
};

export function turnUser(input: TurnInput, ponds: Pond[], records: unknown): string {
  const known = input.pondId ? ponds.find((p) => p.id === input.pondId) : null;
  const convo = input.history.map((h) => `${h.who === "app" ? "App" : "Farmer"}: ${h.text}`).join("\n");
  return [
    `Conversation: ${MODE_EN[input.mode]}.`,
    known ? `Pond already known: id "${known.id}" (pond ${known.number}).` : "Pond not known yet.",
    `The app still needs: ${input.need.map((n) => NEED_EN[n]).join("; ") || "nothing"}.`,
    convo ? `So far:\n${convo}` : "",
    `Records: ${JSON.stringify(records)}`,
    `Farmer's latest words: ${input.text}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The records a question needs, computed by code from the model's pick: kind, param and ponds. */
export function questionRecords(db: Db, v: string, ponds: Pond[], today: string, q0: Turn["question"], text = ""): AskRecord[] {
  if (!q0) return [];
  // "compare both ponds": the latest oxygen of every pond asked about, or of all of them (live testing, fix 6)
  const q = settleQuestion(q0, text);
  const named = q.ponds.filter((id) => ponds.some((p) => p.id === id));
  const mine = q.kind === "compare" && named.length < 2 ? ponds.map((p) => p.id) : named;
  const all = askCandidates(db, v, ponds);
  if (q.param && mine.length) {
    const param: Param = q.param;
    return [...all.values()]
      .filter((r) => r.kind === "reading" && r.param === param && mine.includes(r.pondId) && ymd(r.at) <= today)
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  // otherwise the records the model pointed at, if they are this visitor's, on the ponds asked about
  const picked = q.recordIds.map((id) => all.get(id)).filter((r): r is AskRecord => !!r && (!mine.length || mine.includes(r.pondId)));
  if (picked.length || q.kind === "compare") return picked;
  // "tell me about pond 1" and the model picked no records: that pond's newest records, chosen by code, so a pond
  // with records never gets "nothing in the records" (live testing). The pond: the model's, else the farmer's words.
  const said = detectPond(text, ponds);
  const about = mine.length ? mine : said.kind === "one" ? [said.id] : [];
  if (!about.length) return picked;
  return [...all.values()]
    .filter((r) => about.includes(r.pondId) && ymd(r.at) <= today)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, NEWEST_FALLBACK);
}

/** How many of a pond's newest records are sent when the model picked none (the answer shows the newest few). */
export const NEWEST_FALLBACK = 10;

/** Ask the model about one farmer answer; returns its facts in our own shape, or throws BrainError. */
export async function readTurn(client: BrainClient, db: Db, v: string, ponds: Pond[], today: string, input: TurnInput, timeoutMs: number): Promise<{ turn: Turn; records: AskRecord[] }> {
  const pondNo = (id: string) => ponds.find((p) => p.id === id)?.number ?? null;
  // a question may be about any of this visitor's ponds: their records go by id; otherwise only the known pond's
  const records =
    input.mode === "ask" || input.mode === "home"
      ? [...askCandidates(db, v, ponds).values()].filter((r) => ymd(r.at) <= today).slice(0, 80).map((r) => ({ id: r.id, pond: pondNo(r.pondId), date: ymd(r.at), ...(r.kind === "reading" ? { param: r.param, value: r.value, unit: r.unit } : r.kind === "feed" ? { feedKg: r.qtyKg } : r.kind === "concern" ? { problem: r.summaryEn } : { technician: r.medicine ? "(a medicine step)" : "(a step)" }) }))
      : input.pondId
        ? pondRecords(db, v, input.pondId, today)
        : {};
  const out = await withTimeout(client, { system: turnSystem(ponds, today), user: turnUser(input, ponds, records), schema: TURN_SCHEMA, fast: true }, timeoutMs);
  let json: unknown;
  try {
    json = JSON.parse(out);
  } catch {
    throw new BrainError("empty", "AI brain answer was not JSON");
  }
  const turn = parseTurn(json);
  if (!turn) throw new BrainError("empty", "AI brain answer had the wrong shape");
  return { turn, records: turn.kind === "question" ? questionRecords(db, v, ponds, today, turn.question, input.text) : [] };
}
