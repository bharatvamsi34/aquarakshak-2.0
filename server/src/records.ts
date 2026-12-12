// Writes for a confirmed conversation. One transaction per save, scoped to one visitor (v) and one pond.

import type { Db } from "./db.ts";
import { inTransaction } from "./db.ts";
import type { Clock } from "./clock.ts";
import { HttpError } from "./errors.ts";
import { getConcern, getPond } from "./repo.ts";
import { buildGuidance, followupCloses, type ConfirmedReading, type Guidance } from "../../shared/engine/guidance.ts";
import type { DailyPayload, FollowupPayload, SessionPayload } from "../../shared/engine/conversation.ts";
import { SYMPTOMS } from "../../shared/nlu/lexicon.ts";
import type { Line } from "../../shared/speech/lines.ts";
import { classifyTechStep, sampleMeaning, type TechStepKind } from "../../shared/engine/aftercall.ts";
import { isEnglishText } from "../../shared/brain/memory.ts";

const pair = (l: Line) => ({ te: l.te, en: l.en, tone: l.tone ?? null });

/** Guidance as stored: plain text pairs, recomputed on the server from the confirmed facts. */
export function storedGuidance(g: Guidance) {
  return {
    reported: g.reported.map(pair),
    measured: g.measured,
    measuredLines: g.measuredLines.map(pair),
    next: g.next.map(pair),
    doLow: g.doLow,
    source: g.source,
  };
}

function insertReadings(db: Db, v: string, pondId: string, readings: ConfirmedReading[]) {
  const ins = db.prepare("INSERT INTO readings (visitor_id, pond_id, taken_at, param, value, unit, source, is_sample) VALUES (?, ?, ?, ?, ?, ?, 'farmer', 0)");
  for (const r of readings) ins.run(v, pondId, r.takenAt, r.param, r.value, r.unit);
}

export function saveSession(db: Db, v: string, clock: Clock, p: SessionPayload) {
  if (!getPond(db, v, p.pondId, clock.today())) throw new HttpError(404, "pond not found");
  const guidance = buildGuidance({
    reportText: p.report?.text ?? null,
    symptoms: p.report?.symptoms ?? [],
    sinceText: p.since?.text ?? null,
    feedKg: p.feed?.kg ?? null,
    feedText: p.feed?.text ?? null,
    readings: p.readings,
  });
  const symptoms = (p.report?.symptoms ?? []).map((c) => SYMPTOMS.find((s) => s.code === c)!);
  const summaryTe = symptoms.length ? symptoms.map((s) => s.te).join(", ") : p.report?.text || "వివరాలు నమోదు చేశారు";
  // words typed in English are shown as themselves in Judge view, not "(see Telugu)" (finale, item 6)
  const summaryEn = symptoms.length ? symptoms.map((s) => s.en).join(", ") : p.report?.text ? (isEnglishText(p.report.text) ? `Farmer's own words: “${p.report.text}”` : "Farmer's own words (see Telugu)") : "Details recorded";
  const at = clock.nowIso();

  return inTransaction(db, () => {
    insertReadings(db, v, p.pondId, p.readings);
    const c = db
      .prepare("INSERT INTO concerns (visitor_id, pond_id, opened_at, status, symptoms, summary_en, summary_te, is_sample) VALUES (?, ?, ?, 'open', ?, ?, ?, 0)")
      .run(v, p.pondId, at, JSON.stringify(p.report?.symptoms ?? []), summaryEn, summaryTe);
    const concernId = Number(c.lastInsertRowid);
    const payload = { report: p.report, since: p.since, feed: p.feed, tested: p.tested, readings: p.readings, guidance: storedGuidance(guidance), ...(p.feedLeft !== undefined ? { feedLeft: p.feedLeft } : {}) };
    const d = db
      .prepare("INSERT INTO diary (visitor_id, pond_id, at, kind, concern_id, payload, is_sample) VALUES (?, ?, ?, 'session', ?, ?, 0)")
      .run(v, p.pondId, at, concernId, JSON.stringify(payload));
    return { id: Number(d.lastInsertRowid), concernId, doLow: guidance.doLow };
  });
}

/** Brain v2: a daily entry. The feed goes in the feed log for the demo date, the readings at their own times. */
export function saveDaily(db: Db, v: string, clock: Clock, p: DailyPayload) {
  if (!getPond(db, v, p.pondId, clock.today())) throw new HttpError(404, "pond not found");
  return inTransaction(db, () => {
    let feedId: number | null = null;
    if (p.feed) {
      const r = db.prepare("INSERT INTO feed_logs (visitor_id, pond_id, date, qty_kg, source, is_sample) VALUES (?, ?, ?, ?, 'farmer', 0)").run(v, p.pondId, clock.today(), p.feed.kg);
      feedId = Number(r.lastInsertRowid);
    }
    insertReadings(db, v, p.pondId, p.readings);
    return { feedId, readings: p.readings.length };
  });
}

export interface TechStep {
  id: number;
  pondId: string;
  at: string;
  text: string;
  kind: TechStepKind;
  done: boolean;
  doneAt: string | null;
  /** The hand-written English meaning of a demo-data step (Judge view); null for a step saved live. */
  meaningEn: string | null;
}

const toTechStep = (r: Record<string, unknown>): TechStep => ({
  id: Number(r.id),
  pondId: String(r.pond_id),
  at: String(r.at),
  text: String(r.text),
  kind: r.kind as TechStepKind,
  done: r.done === 1,
  doneAt: r.done_at == null ? null : String(r.done_at),
  meaningEn: sampleMeaning(String(r.text), r.is_sample === 1),
});

/** A technician instruction, in the farmer's words. The server classifies it itself; the client's view is not trusted. */
export function saveTechStep(db: Db, v: string, clock: Clock, pondId: string, text: string) {
  if (!getPond(db, v, pondId, clock.today())) throw new HttpError(404, "pond not found");
  const clean = text.trim();
  if (!clean || clean.length > 500) throw new HttpError(400, "text must be 1 to 500 characters");
  const kind = classifyTechStep(clean);
  const open = db.prepare("SELECT id FROM concerns WHERE visitor_id = ? AND pond_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1").get(v, pondId) as { id: number } | undefined;
  const r = db.prepare("INSERT INTO tech_steps (visitor_id, pond_id, concern_id, at, text, kind) VALUES (?, ?, ?, ?, ?, ?)").run(v, pondId, open?.id ?? null, clock.nowIso(), clean, kind);
  return { id: Number(r.lastInsertRowid), kind };
}

export function techSteps(db: Db, v: string, pondId: string): TechStep[] {
  return (db.prepare("SELECT * FROM tech_steps WHERE visitor_id = ? AND pond_id = ? ORDER BY at, id").all(v, pondId) as Record<string, unknown>[]).map(toTechStep);
}

export function tickTechStep(db: Db, v: string, clock: Clock, id: number, done: boolean) {
  const r = db.prepare("SELECT * FROM tech_steps WHERE visitor_id = ? AND id = ?").get(v, id) as Record<string, unknown> | undefined;
  if (!r) throw new HttpError(404, "step not found");
  if (r.kind === "medicine") throw new HttpError(400, "medicine and dose steps are not checklist items; confirm them with your technician");
  db.prepare("UPDATE tech_steps SET done = ?, done_at = ? WHERE visitor_id = ? AND id = ?").run(done ? 1 : 0, done ? clock.nowIso() : null, v, id);
  return toTechStep(db.prepare("SELECT * FROM tech_steps WHERE visitor_id = ? AND id = ?").get(v, id) as Record<string, unknown>);
}

export function saveFollowup(db: Db, v: string, clock: Clock, p: FollowupPayload) {
  const concern = getConcern(db, v, p.concernId);
  if (!concern) throw new HttpError(404, "concern not found");
  if (concern.pondId !== p.pondId) throw new HttpError(400, "concern belongs to another pond");
  if (concern.status !== "open") throw new HttpError(409, "concern is already closed");
  const guidance = buildGuidance({ reportText: null, symptoms: [], sinceText: null, feedKg: null, feedText: null, readings: p.readings });
  const close = followupCloses(p.feedingImproved, guidance);
  const at = clock.nowIso();

  return inTransaction(db, () => {
    insertReadings(db, v, p.pondId, p.readings);
    const payload = { feedingImproved: p.feedingImproved, readings: p.readings, guidance: storedGuidance(guidance), closed: close, ...(p.helped !== undefined ? { helped: p.helped } : {}) };
    const d = db
      .prepare("INSERT INTO diary (visitor_id, pond_id, at, kind, concern_id, payload, is_sample) VALUES (?, ?, ?, 'followup', ?, ?, 0)")
      .run(v, p.pondId, at, p.concernId, JSON.stringify(payload));
    if (close) db.prepare("UPDATE concerns SET status = 'closed', closed_at = ? WHERE visitor_id = ? AND id = ?").run(at, v, p.concernId);
    // saved with the incident, so a later recall can say whether the technician's steps helped
    if (typeof p.helped === "boolean") db.prepare("UPDATE concerns SET helped = ? WHERE visitor_id = ? AND id = ?").run(p.helped ? 1 : 0, v, p.concernId);
    return { id: Number(d.lastInsertRowid), closed: close, doLow: guidance.doLow };
  });
}
