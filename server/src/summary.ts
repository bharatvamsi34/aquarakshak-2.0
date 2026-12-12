// Technician-ready summary: only reported and confirmed facts from the pond's own records.
// No interpretation, no disease names, no treatment.

import type { Db } from "./db.ts";
import type { Clock } from "./clock.ts";
import { HttpError } from "./errors.ts";
import { getPond, openConcerns, readingsFor, toConcern } from "./repo.ts";
import { SYMPTOMS } from "../../shared/nlu/lexicon.ts";
import { sinceEnglish } from "../../shared/nlu/understand.ts";
import type { ConfirmedReading } from "../../shared/engine/guidance.ts";
import { PARAM_EN, paramTe } from "../../shared/speech/lines.ts";
import { assess } from "../../shared/engine/guidance.ts";
import { techSteps } from "./records.ts";

const isLowDo = (r: ConfirmedReading) => assess(r).status === "low";
/** pH, the second verified rule: outside or within MPEDA's 7.5 to 8.3 (decided by safety.ts). */
const phNote = (r: ConfirmedReading) => assess(r).status;

const TZ = "Asia/Kolkata";
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });
const day = (date: string) => new Date(date + "T06:30:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: TZ });
const unitShow = (u: string) => (u === "pH" ? "" : ` ${u}`);
// The same, in Telugu (finale, item 5): the farmer's view shows the summary in Telugu; Judge view in English.
const whenTe = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("te-IN", { day: "numeric", month: "long", timeZone: TZ })}, ${d.toLocaleTimeString("te-IN", { hour: "numeric", minute: "2-digit", dayPeriod: "short", timeZone: TZ })}`;
};
const dayTe = (date: string) => new Date(date + "T06:30:00Z").toLocaleDateString("te-IN", { day: "numeric", month: "long", timeZone: TZ });

/** Every fixed Telugu phrase of the summary, in one place, so each can be checked. */
export const SUMMARY_TE = {
  title: "ఆక్వా రక్షక్ సారాంశం",
  pond: "చెరువు",
  cropDay: "పంట రోజు",
  sampleData: "నమూనా డేటా",
  sample: "నమూనా",
  reported: "రైతు చెప్పినవి",
  farmerWords: "రైతు మాటల్లో",
  since: "ఎప్పటి నుంచి",
  lastFeed: "చివరి మేత",
  kg: "కేజీలు",
  farmerConfirmed: "రైతు నిర్ధారించారు",
  tested: "ఫోన్‌కు ముందు నీటిని పరీక్షించారా",
  yes: "అవును",
  no: "లేదు",
  nothingReported: "ఏమీ చెప్పలేదు.",
  readings: "కొలతలు (రైతు మీటర్ నుంచి చదివి చెప్పినవి)",
  belowFour: "4 కంటే తక్కువ: ప్రమాదం",
  phOutside: "7.5–8.3 పరిధి బయట, ఎంపెడా",
  phInside: "7.5–8.3 పరిధి లోపల, ఎంపెడా",
  noReading: "కొలత తీసుకోలేదు.",
  history: "ఇటీవలి రికార్డులు",
  feed: "మేత",
  fromMeter: "రైతు చెప్పింది, మీటర్ నుంచి చదివి",
  earlierConcern: "ముందటి సమస్య",
  closed: "ముగిసింది",
  noRecords: "రికార్డులు లేవు.",
  techAdvice: "టెక్నీషియన్ సలహా: రైతు గుర్తు చేసుకున్నది, నిర్ధారించలేదు",
  medicine: "మందు/మోతాదు: టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి",
  done: "చేశారు",
  toDo: "చేయాలి",
  open: "తెరిచి ఉన్న సమస్యలు",
  none: "ఏమీ లేవు.",
  footer: "రైతు చెప్పిన విషయాలు, రైతు మీటర్ నుంచి చదివి చెప్పిన కొలతలు మాత్రమే. రోగ నిర్ధారణ లేదు. నిపుణులు సమీక్షించే వరకు ఈ సూచనలు ప్రదర్శన కోసం మాత్రమే.",
} as const;
export const SUMMARY_FOOTER_EN = "Facts as reported by the farmer, and readings told by the farmer, read from the meter. No diagnosis. Guidance is demonstrative until reviewed by a qualified expert.";

interface SessionPayloadStored {
  report: { text: string; symptoms: string[] } | null;
  since: { text: string; days: number | null } | null;
  feed: { text: string; kg: number | null } | null;
  tested: boolean | null;
  readings: ConfirmedReading[];
  guidance: { doLow: boolean };
}

export interface TechnicianSummary {
  pondId: string;
  title: string;
  sections: { heading: string; lines: string[] }[];
  text: string;
  hasLowDo: boolean;
  /** The same summary in Telugu, for the farmer's view (Judge view shows the English). */
  te: { title: string; sections: { heading: string; lines: string[] }[]; text: string; footer: string };
}

export function technicianSummary(db: Db, v: string, clock: Clock, pondId: string, diaryId: number | null): TechnicianSummary {
  const pond = getPond(db, v, pondId, clock.today());
  if (!pond) throw new HttpError(404, "pond not found");

  // The session this summary is about: the one asked for, else the latest for this pond.
  const row = (
    diaryId
      ? db.prepare("SELECT * FROM diary WHERE visitor_id = ? AND id = ? AND pond_id = ? AND kind = 'session'").get(v, diaryId, pondId)
      : db.prepare("SELECT * FROM diary WHERE visitor_id = ? AND pond_id = ? AND kind = 'session' ORDER BY at DESC, id DESC LIMIT 1").get(v, pondId)
  ) as { at: string; payload: string } | undefined;
  if (diaryId && !row) throw new HttpError(404, "session not found for this pond");
  const s = row ? (JSON.parse(row.payload) as SessionPayloadStored) : null;

  const sections: TechnicianSummary["sections"] = [];
  const te: TechnicianSummary["sections"] = [];
  const T = SUMMARY_TE;
  sections.push({
    heading: "Pond",
    lines: [`${pond.nameEn} (${pond.nameTe}), crop day ${pond.cropDay}${pond.isSample ? " · SAMPLE DATA" : ""}`],
  });
  te.push({ heading: T.pond, lines: [`${pond.nameTe}, ${T.cropDay} ${pond.cropDay}${pond.isSample ? ` · ${T.sampleData}` : ""}`] });

  if (s) {
    const reported: string[] = [];
    for (const code of s.report?.symptoms ?? []) {
      const sym = SYMPTOMS.find((x) => x.code === code);
      if (sym) reported.push(`${sym.en} (${sym.te})`);
    }
    if (s.report?.text) reported.push(`Farmer's words: “${s.report.text}”`);
    if (s.since?.text) reported.push(`${sinceEnglish(s.since.text)} (farmer said: “${s.since.text}”)`);
    if (s.feed) reported.push(s.feed.kg !== null ? `Last feed: ${s.feed.kg} kg (farmer confirmed)` : `Last feed: ${s.feed.text}`);
    if (s.tested !== null) reported.push(`Had tested water before the call: ${s.tested ? "yes" : "no"}`);
    sections.push({ heading: `Reported by the farmer, ${when(row!.at)}`, lines: reported.length ? reported : ["Nothing reported."] });

    sections.push({
      heading: "Readings (told by the farmer, read from the meter)",
      lines: s.readings.length
        ? s.readings.map((r) => `${PARAM_EN[r.param]}: ${r.value}${unitShow(r.unit)} at ${when(r.takenAt)}${isLowDo(r) ? " (below 4 mg/L, MPEDA BMP)" : phNote(r) === "ph_outside" ? " (outside 7.5–8.3, MPEDA BMP)" : phNote(r) === "ph_inside" ? " (within 7.5–8.3, MPEDA BMP)" : ""}`)
        : ["No reading taken."],
    });

    const saidTe: string[] = [];
    for (const code of s.report?.symptoms ?? []) {
      const sym = SYMPTOMS.find((x) => x.code === code);
      if (sym) saidTe.push(sym.te);
    }
    if (s.report?.text) saidTe.push(`${T.farmerWords}: “${s.report.text}”`);
    if (s.since?.text) saidTe.push(`${T.since}: “${s.since.text}”`);
    if (s.feed) saidTe.push(s.feed.kg !== null ? `${T.lastFeed}: ${s.feed.kg} ${T.kg} (${T.farmerConfirmed})` : `${T.lastFeed}: ${s.feed.text}`);
    if (s.tested !== null) saidTe.push(`${T.tested}: ${s.tested ? T.yes : T.no}`);
    te.push({ heading: `${T.reported}, ${whenTe(row!.at)}`, lines: saidTe.length ? saidTe : [T.nothingReported] });
    te.push({
      heading: T.readings,
      lines: s.readings.length
        ? s.readings.map((r) => `${paramTe(r.param)}: ${r.value}${unitShow(r.unit)} · ${whenTe(r.takenAt)}${isLowDo(r) ? ` (${T.belowFour})` : phNote(r) === "ph_outside" ? ` (${T.phOutside})` : phNote(r) === "ph_inside" ? ` (${T.phInside})` : ""}`)
        : [T.noReading],
    });
  }

  // Recent recorded history: last three days of feed and DO before today.
  const feeds = db.prepare("SELECT date, qty_kg, is_sample FROM feed_logs WHERE visitor_id = ? AND pond_id = ? ORDER BY date DESC LIMIT 3").all(v, pondId) as { date: string; qty_kg: number; is_sample: number }[];
  const thisSession = new Set((s?.readings ?? []).map((r) => `${r.param}|${r.takenAt}|${r.value}`));
  const recentDo = readingsFor(db, v, pondId, 40)
    .filter((r) => r.param === "do" && !thisSession.has(`${r.param}|${r.takenAt}|${r.value}`))
    .slice(0, 3);
  const history = [
    ...feeds.map((f) => `Feed ${day(f.date)}: ${f.qty_kg} kg${f.is_sample ? " (sample)" : ""}`),
    ...recentDo.map((r) => `DO ${when(r.takenAt)}: ${r.value}${unitShow(r.unit)}${r.isSample ? " (sample)" : r.source === "farmer" ? " (told by the farmer, read from the meter)" : ""}`),
  ];
  const closed = db.prepare("SELECT * FROM concerns WHERE visitor_id = ? AND pond_id = ? AND status = 'closed' ORDER BY opened_at DESC LIMIT 2").all(v, pondId).map((r) => toConcern(r as Record<string, unknown>));
  history.push(...closed.map((c) => `Earlier concern ${when(c.openedAt)} (closed): ${c.summaryEn}`));
  sections.push({ heading: "Recent history", lines: history.length ? history : ["No records."] });
  const historyTe = [
    ...feeds.map((f) => `${T.feed} ${dayTe(f.date)}: ${f.qty_kg} ${T.kg}${f.is_sample ? ` (${T.sample})` : ""}`),
    ...recentDo.map((r) => `${paramTe("do")} ${whenTe(r.takenAt)}: ${r.value}${unitShow(r.unit)}${r.isSample ? ` (${T.sample})` : r.source === "farmer" ? ` (${T.fromMeter})` : ""}`),
    ...closed.map((c) => `${T.earlierConcern} ${whenTe(c.openedAt)} (${T.closed}): ${c.summaryTe}`),
  ];
  te.push({ heading: T.history, lines: historyTe.length ? historyTe : [T.noRecords] });

  const steps = techSteps(db, v, pondId);
  if (steps.length) {
    sections.push({
      heading: "Farmer's recollection of the technician's advice (not verified)",
      lines: steps.map((t) => `${when(t.at)}: “${t.text}”${t.kind === "medicine" ? " [medicine/dose: confirm again with technician]" : t.done ? " [done]" : " [to do]"}`),
    });
    te.push({
      heading: T.techAdvice,
      lines: steps.map((t) => `${whenTe(t.at)}: “${t.text}” [${t.kind === "medicine" ? T.medicine : t.done ? T.done : T.toDo}]`),
    });
  }

  const open = openConcerns(db, v).filter((c) => c.pondId === pondId);
  sections.push({ heading: "Open concerns", lines: open.length ? open.map((c) => `${when(c.openedAt)}: ${c.summaryEn}`) : ["None."] });
  te.push({ heading: T.open, lines: open.length ? open.map((c) => `${whenTe(c.openedAt)}: ${c.summaryTe}`) : [T.none] });

  const title = `AquaRakshak summary · ${pond.nameEn} · ${when(clock.nowIso())}`;
  const footer = SUMMARY_FOOTER_EN;
  const asText = (t: string, secs: TechnicianSummary["sections"], foot: string) =>
    [t, "", ...secs.flatMap((sec) => [`${sec.heading}:`, ...sec.lines.map((l) => `• ${l}`), ""]), foot].join("\n");
  const text = asText(title, sections, footer);
  const titleTe = `${T.title} · ${pond.nameTe} · ${whenTe(clock.nowIso())}`;
  const hasLowDo = !!s?.readings.some(isLowDo);
  return { pondId, title, sections, text, hasLowDo, te: { title: titleTe, sections: te, text: asText(titleTe, te, T.footer), footer: T.footer } };
}
