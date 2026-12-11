// Guidance is computed only from what the farmer reported and what was confirmed.
// One rule: confirmed DO below 4 mg/L (= ppm) → urgent low-oxygen warning (MPEDA BMP).
// No other parameter has a threshold. No disease names, no medicines, no doses.

import type { Param, Unit } from "../types.ts";
import { SYMPTOMS } from "../nlu/lexicon.ts";
import { sinceEnglish } from "../nlu/understand.ts";
import { MPEDA_SOURCE, doStatus, hasReference } from "../safety.ts";
import { L, line, plain, readingShow, type Line } from "../speech/lines.ts";

export interface ConfirmedReading {
  param: Param;
  value: number;
  unit: Unit;
  takenAt: string;
}

export interface GuidanceInput {
  reportText: string | null;
  symptoms: string[];
  sinceText: string | null;
  feedKg: number | null;
  feedText: string | null;
  readings: ConfirmedReading[];
}

export interface AssessedReading extends ConfirmedReading {
  status: "low" | "ok" | "no_reference";
}

export interface Guidance {
  reported: Line[];
  measured: AssessedReading[];
  measuredLines: Line[];
  next: Line[];
  doLow: boolean;
  doAssessed: boolean;
  source: typeof MPEDA_SOURCE | null;
}

export function assess(r: ConfirmedReading): AssessedReading {
  if (r.param === "do" && hasReference("do")) return { ...r, status: doStatus(r.value, r.unit) };
  return { ...r, status: "no_reference" };
}

/**
 * A follow-up closes its concern only when feeding has improved AND a confirmed oxygen reading says DO is not low
 * (4 mg/L or more, MPEDA). "Improved" with no oxygen reading keeps the concern open, to be asked again the next day.
 * Used by the conversation (what is said) and by the server (what is saved), so the two always agree.
 */
export function followupCloses(feedingImproved: boolean | null, g: Pick<Guidance, "doAssessed" | "doLow">): boolean {
  return feedingImproved === true && g.doAssessed && !g.doLow;
}

export function buildGuidance(g: GuidanceInput): Guidance {
  const reported: Line[] = [];
  for (const code of g.symptoms) {
    const s = SYMPTOMS.find((x) => x.code === code);
    if (s) reported.push(plain(`sym_${code}`, s.te, s.en));
  }
  if (g.reportText && reported.length === 0) reported.push(plain("report_words", `“${g.reportText}”`, "(farmer's own words, shown as heard)"));
  if (g.sinceText) reported.push(plain("since", `ఎప్పటి నుంచి: ${g.sinceText}`, sinceEnglish(g.sinceText)));
  if (g.feedKg !== null) reported.push(plain("feed", `చివరి మేత: ${g.feedKg} కేజీలు`, `Last feed: ${g.feedKg} kg (as told by the farmer)`));
  else if (g.feedText) reported.push(plain("feed", `చివరి మేత: ${g.feedText}`, `Last feed: ${g.feedText}`));

  const measured = g.readings.map(assess);
  const measuredLines: Line[] = [];
  for (const r of measured) {
    measuredLines.push(readingShow(r.param, r.value, r.unit));
    if (r.status === "low") measuredLines.push(line(L.doLow));
    else if (r.status === "ok") measuredLines.push(line(L.doNotLow));
    else measuredLines.push(line(L.noReference));
  }

  const doLow = measured.some((r) => r.status === "low");
  const doAssessed = measured.some((r) => r.param === "do");
  const next: Line[] = [];
  if (doLow) {
    next.push(line(L.stepAeration), line(L.stepRemeasureNow), line(L.stepTechNow));
  } else {
    if (!doAssessed) next.push(line(L.stepMeasureDo));
    else next.push(line(L.stepRemeasure));
    if (g.symptoms.includes("off_feed") || g.symptoms.includes("leftover_feed")) next.push(line(L.stepCheckTray));
    next.push(line(L.stepObserve), line(L.stepTech));
  }

  return { reported, measured, measuredLines, next, doLow, doAssessed, source: doAssessed ? MPEDA_SOURCE : null };
}

export const isParam = (p: unknown): p is Param => typeof p === "string" && ["do", "ph", "temp", "salinity", "ammonia"].includes(p);
