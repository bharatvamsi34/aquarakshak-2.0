// Stage two of the AI brain: memory. The model only points at records by id. Everything spoken here is built by
// code from the stored records, in fixed sentences: values from the diary, technician steps in the farmer's own
// stored words. Medicine wording is spoken only from a saved record, only for the pond it was recorded on, only
// for a medicine question or a past-incident recall, and always with the confirm-with-your-technician flag.
//
// None of these sentences has a recorded clip yet: they use the recorded pond names, numbers and days where they
// can, and the rest is spoken by the device's Telugu voice or Sarvam, or read on screen.

import type { Param, Unit } from "../types.ts";
import { MEDICINE_FLAG } from "../engine/aftercall.ts";
import { detectIntent, type PondRef } from "../nlu/understand.ts";
import {
  composed, dateEn, digitParts, kgPart, line, L, PARAM_EN, paramPart, paramTe, plain, pondPart, quantityParts, recordHead, relDayEn, relDayParts,
  relDayTeShow, unitParts, shownUnit, unitShow, type Line, type Part, type PondName,
} from "../speech/lines.ts";

// ---------- what the server sends back ----------

/** A past incident (a concern) with the technician's steps as the farmer told them, and whether it helped. */
export interface Incident {
  id: number;
  pondId: string;
  openedAt: string;
  summaryTe: string;
  summaryEn: string;
  helped: boolean | null;
  /** meaningEn: the hand-written English meaning of a demo-data step (Judge view); never for a step saved live. */
  steps: { text: string; kind: "action" | "medicine"; meaningEn?: string | null }[];
}

/** One diary record the model pointed at, resolved by the server from this visitor's own records. */
export type AskRecord = { id: string; pondId: string; at: string } & (
  | { kind: "reading"; param: Param; value: number; unit: Unit }
  | { kind: "feed"; qtyKg: number }
  | { kind: "concern"; summaryTe: string; summaryEn: string }
  | { kind: "tech"; text: string; medicine: boolean; meaningEn?: string | null }
);

export interface AskResult {
  /** The model's view of whether the question is about the farmer's ponds at all. */
  about: "ponds" | "not_ponds";
  /** The pond the model thinks was asked about, if any (checked by code before use). */
  pondId: string | null;
  records: AskRecord[];
}

/** At most this many records are read out for one question. */
export const MAX_ANSWER_RECORDS = 5;

// ---------- the fixed sentences ----------

export const M = {
  askIntro: () => plain("ask_intro", "మీ చెరువుల రికార్డుల గురించి అడగండి. ఉదాహరణకు, రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?", "Ask about your ponds' records. For example: what was the last oxygen in Pond 2?"),
  askMore: () => plain("ask_more", "ఇంకా ఏమైనా అడగండి, లేకపోతే అంతే అనండి.", "Ask something else, or say 'that's all' (అంతే)."),
  askNotPonds: () => plain("ask_not_ponds", "నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే చెప్పగలను.", "I can only help with prawn ponds for now.", "info"),
  askWhichPond: () => plain("ask_which_pond", "ఏ చెరువు గురించి? చెరువు పేరుతో మళ్ళీ అడగండి.", "Which pond? Please ask again with the pond's name."),
  askFailed: () => plain("ask_failed", "ఇప్పుడు జవాబు చెప్పలేకపోయాను. చెరువు డైరీలో చూడండి.", "I couldn't answer just now. Please look in the pond diary.", "info"),
  askDone: () => plain("ask_done", "సరే.", "Okay."),
  qHelped: () => plain("q_fu_helped", "టెక్నీషియన్ చెప్పిన సూచనలు సహాయపడ్డాయా?", "Did the technician's steps help?"),
};

const quote = (text: string): Part => ({ te: `“${text}”` });

/** Words saved in English (no Telugu letter, some Latin ones): Judge view shows them as the English line itself,
 *  not "in your words (see Telugu)" (finale, item 6). */
export const isEnglishText = (text: string) => !/[\u0C00-\u0C7F]/.test(text) && /[A-Za-z]/.test(text);

/** A demo-data step's hand-written English meaning, for Judge view; a medicine step's is shown, never spoken. */
const withMeaning = (l: Line, en: string | null | undefined, speak: boolean): Line => (en ? { ...l, meaning: { en, speak } } : l);

/** "Pond 2 records have nothing on this." */
function noRecord(p: PondName): Line {
  return composed("ask_no_record", `${p.nameEn}: the records have nothing on this.`, [pondPart(p), { te: "రికార్డుల్లో దీని గురించి ఏమీ లేదు." }], `${p.nameTe}: రికార్డుల్లో దీని గురించి ఏమీ లేదు.`);
}

/** One record, read out by code in a fixed sentence: the day, then the stored value or the stored words. */
export function recordLine(r: AskRecord, today: string): Line {
  const day = relDayParts(r.at, today);
  const dayTe = relDayTeShow(r.at, today);
  const dayEn = `${relDayEn(r.at, today)} (${dateEn(r.at)})`;
  switch (r.kind) {
    case "reading":
      const u = shownUnit(r.param, r.unit);
      return composed("ask_reading", `${dayEn}: ${PARAM_EN[r.param]} ${r.value} ${unitShow(u)}`, [...day, paramPart(r.param), ...digitParts(r.value), ...unitParts(u)], `${dayTe}: ${paramTe(r.param)} ${r.value} ${unitShow(u)}`);
    case "feed":
      return composed("ask_feed", `${dayEn}: feed ${r.qtyKg} kg`, [...day, { te: "మేత" }, ...quantityParts(r.qtyKg), kgPart()], `${dayTe}: మేత ${r.qtyKg} కేజీలు`);
    case "concern":
      return composed("ask_concern", `${dayEn}: problem reported: ${r.summaryEn}`, [...day, { te: "సమస్య:" }, { te: r.summaryTe }], `${dayTe}: సమస్య: ${r.summaryTe}`);
    case "tech":
      if (r.medicine) {
        return withMeaning(composed(
          "ask_medicine",
          isEnglishText(r.text) ? `${dayEn}: the technician's medicine step, in your words: “${r.text}”. ${MEDICINE_FLAG.en}.` : `${dayEn}: the technician's medicine step, in your words (see Telugu). ${MEDICINE_FLAG.en}.`,
          [...day, { te: "టెక్నీషియన్ చెప్పింది, మీ మాటల్లో:" }, quote(r.text), { te: `${MEDICINE_FLAG.te}.` }],
          `${dayTe}: టెక్నీషియన్ చెప్పింది, మీ మాటల్లో: “${r.text}”. ${MEDICINE_FLAG.te}.`,
          "info",
        ), r.meaningEn, false);
      }
      if (isEnglishText(r.text)) return composed("ask_tech", `${dayEn}: the technician's advice, in your words: “${r.text}”`, [...day, { te: "టెక్నీషియన్ సూచన, మీ మాటల్లో:" }, quote(r.text)], `${dayTe}: టెక్నీషియన్ సూచన, మీ మాటల్లో: “${r.text}”`);
      return withMeaning(composed("ask_tech", `${dayEn}: the technician's advice, in your words (see Telugu).`, [...day, { te: "టెక్నీషియన్ సూచన, మీ మాటల్లో:" }, quote(r.text)], `${dayTe}: టెక్నీషియన్ సూచన, మీ మాటల్లో: “${r.text}”`), r.meaningEn, true);
  }
}

/** Code decides what a question is about medicine: our own medicine and disease words, not the model. */
export const isMedicineQuestion = (text: string) => detectIntent(text) === "medical";

export interface AskAnswer {
  lines: Line[];
  /** Records the model pointed at that code set aside: another pond, or medicine outside a medicine question. */
  dropped: number;
}

/**
 * The spoken answer to "Ask about my ponds". `pond` is the pond asked about, already decided by code.
 * Only records on that pond are read; a medicine question reads only that pond's saved medicine steps (with
 * the confirm flag) and otherwise gets the usual refusal; any other question never reads medicine wording.
 */
export function askAnswer(result: AskResult, question: string, pond: PondName & PondRef, today: string): AskAnswer {
  if (result.about === "not_ponds") return { lines: [M.askNotPonds()], dropped: result.records.length };
  const mine = result.records.filter((r) => r.pondId === pond.id);
  let dropped = result.records.length - mine.length;
  const medicineQ = isMedicineQuestion(question);
  const use = mine.filter((r) => (medicineQ ? r.kind === "tech" && r.medicine : !(r.kind === "tech" && r.medicine)));
  dropped += mine.length - use.length;
  if (!use.length) return { lines: [medicineQ ? line(L.medical) : noRecord(pond)], dropped };
  const newest = [...use].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MAX_ANSWER_RECORDS);
  return { lines: [recordHead(pond), ...newest.map((r) => recordLine(r, today))], dropped };
}

// ---------- past-incident recall during an emergency ----------

/**
 * The fixed recall: pond, date, the technician's steps in the farmer's stored words, whether it helped, and
 * "confirm with your technician". Medicine wording only when the incident was on the pond being reported now;
 * for another pond, only that there was a medicine step and to ask the technician.
 */
export function recallIncident(inc: Incident, incPond: PondName, nowPondId: string, today: string): Line[] {
  const day = relDayTeShow(inc.openedAt, today);
  const out: Line[] = [
    composed(
      "incident_head",
      `A similar problem before: ${incPond.nameEn}, ${relDayEn(inc.openedAt, today)} (${dateEn(inc.openedAt)}).`,
      [{ te: "ఇంతకు ముందు ఇలాంటి సమస్య వచ్చింది:" }, pondPart(incPond), ...relDayParts(inc.openedAt, today)],
      `ఇంతకు ముందు ఇలాంటి సమస్య వచ్చింది: ${incPond.nameTe}, ${day}.`,
    ),
    plain("incident_steps_head", "అప్పుడు టెక్నీషియన్ చెప్పినవి, మీ మాటల్లో:", "What the technician said then, in your words:"),
  ];
  const samePond = inc.pondId === nowPondId;
  let otherPondMedicine = false;
  inc.steps.forEach((st, i) => {
    if (st.kind === "medicine") {
      if (!samePond) return void (otherPondMedicine = true);
      const medEn = isEnglishText(st.text) ? `Step ${i + 1}, a medicine step in your words: “${st.text}”. ${MEDICINE_FLAG.en}.` : `Step ${i + 1}, a medicine step in your words (see Telugu). ${MEDICINE_FLAG.en}.`;
      out.push(withMeaning(composed("incident_medicine", medEn, [quote(st.text), { te: `${MEDICINE_FLAG.te}.` }], `“${st.text}”. ${MEDICINE_FLAG.te}.`, "info"), st.meaningEn, false));
    } else {
      if (isEnglishText(st.text)) out.push(composed("incident_step", `Step ${i + 1}, in your words: “${st.text}”`, [quote(st.text)], `“${st.text}”`));
      else out.push(withMeaning(composed("incident_step", `Step ${i + 1}, in your words (see Telugu).`, [quote(st.text)], `“${st.text}”`), st.meaningEn, true));
    }
  });
  if (otherPondMedicine) {
    out.push(plain("incident_other_medicine", "ఒక మందు సూచన కూడా ఉంది. అది వేరే చెరువుది. దాని గురించి మీ టెక్నీషియన్‌ను అడగండి.", "There was also a medicine step. It was for another pond: ask your technician about it.", "info"));
  }
  out.push(
    inc.helped === true ? plain("incident_helped", "అవి సహాయపడ్డాయి అని మీరు చెప్పారు.", "You said they helped.")
    : inc.helped === false ? plain("incident_not_helped", "అవి సహాయపడలేదు అని మీరు చెప్పారు.", "You said they did not help.")
    : plain("incident_helped_unknown", "అవి సహాయపడ్డాయో లేదో నమోదు కాలేదు.", "Whether they helped was not recorded."),
    plain("incident_confirm", "ఇది ఇంతకు ముందు జరిగింది మాత్రమే. ఇప్పుడు ఏం చేయాలో మీ టెక్నీషియన్‌తో నిర్ధారించుకోండి.", "This is only what happened before. Confirm with your technician what to do now.", "info"),
  );
  return out;
}
