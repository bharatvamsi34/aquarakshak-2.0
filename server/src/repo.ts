// Read helpers. Every query is scoped to one visitor (v) and one pond, so neither visitors nor ponds
// ever see each other's records. A record id from another visitor is "not found".

import type { Db } from "./db.ts";
import { daysBetween } from "./clock.ts";
import type { Concern, DiaryItem, FeedLog, Pond, PondOverview, Reading } from "../../shared/types.ts";
import { sampleMeaning } from "../../shared/engine/aftercall.ts";

type Row = Record<string, unknown>;

const toPond = (r: Row, today: string): Pond => ({
  id: String(r.id),
  number: Number(r.number),
  nameEn: String(r.name_en),
  nameTe: String(r.name_te),
  sideEn: String(r.side_en),
  sideTe: String(r.side_te),
  cropDay: daysBetween(String(r.stocking_date), today),
  isSample: r.is_sample === 1,
});

const toReading = (r: Row): Reading => ({
  id: Number(r.id),
  pondId: String(r.pond_id),
  takenAt: String(r.taken_at),
  param: r.param as Reading["param"],
  value: Number(r.value),
  unit: r.unit as Reading["unit"],
  source: r.source as Reading["source"],
  isSample: r.is_sample === 1,
});

const toFeed = (r: Row): FeedLog => ({
  id: Number(r.id),
  pondId: String(r.pond_id),
  date: String(r.date),
  qtyKg: Number(r.qty_kg),
  isSample: r.is_sample === 1,
});

export const toConcern = (r: Row): Concern => ({
  id: Number(r.id),
  pondId: String(r.pond_id),
  openedAt: String(r.opened_at),
  status: r.status as Concern["status"],
  symptoms: JSON.parse(String(r.symptoms)) as string[],
  summaryEn: String(r.summary_en),
  summaryTe: String(r.summary_te),
  closedAt: r.closed_at == null ? null : String(r.closed_at),
  isSample: r.is_sample === 1,
  ...(r.helped == null ? {} : { helped: r.helped === 1 }),
});

export function getPond(db: Db, v: string, id: string, today: string): Pond | null {
  const r = db.prepare("SELECT * FROM ponds WHERE visitor_id = ? AND id = ?").get(v, id) as Row | undefined;
  return r ? toPond(r, today) : null;
}

// "As of" a demo date (YYYY-MM-DD, IST): only records on or before that day. Used for what the conversation reads
// back after the demo date was moved back, so a later-dated record is never presented as the latest. Read only.
const WIDE_OPEN = "9999-12-31T23:59:59.999Z";
/** The first instant after the IST day `day` (IST is UTC+5:30, so the day ends at 18:30 UTC). */
export const endOfIstDay = (day: string) => `${day}T18:30:00.000Z`;

export function lastReading(db: Db, v: string, pondId: string, param: string, upTo: string | null = null): Reading | null {
  const before = upTo ? endOfIstDay(upTo) : WIDE_OPEN;
  const r = db.prepare("SELECT * FROM readings WHERE visitor_id = ? AND pond_id = ? AND param = ? AND taken_at < ? ORDER BY taken_at DESC, id DESC LIMIT 1").get(v, pondId, param, before) as Row | undefined;
  return r ? toReading(r) : null;
}

export function lastFeed(db: Db, v: string, pondId: string, upTo: string | null = null): FeedLog | null {
  const r = db.prepare("SELECT * FROM feed_logs WHERE visitor_id = ? AND pond_id = ? AND date <= ? ORDER BY date DESC, id DESC LIMIT 1").get(v, pondId, upTo ?? "9999-12-31") as Row | undefined;
  return r ? toFeed(r) : null;
}

export function lastConcern(db: Db, v: string, pondId: string, upTo: string | null = null): Concern | null {
  const before = upTo ? endOfIstDay(upTo) : WIDE_OPEN;
  const r = db.prepare("SELECT * FROM concerns WHERE visitor_id = ? AND pond_id = ? AND opened_at < ? ORDER BY opened_at DESC, id DESC LIMIT 1").get(v, pondId, before) as Row | undefined;
  return r ? toConcern(r) : null;
}

export function overview(db: Db, v: string, pond: Pond, upTo: string | null = null): PondOverview {
  const open = db.prepare("SELECT COUNT(*) AS n FROM concerns WHERE visitor_id = ? AND pond_id = ? AND status = 'open'").get(v, pond.id) as { n: number };
  return {
    ...pond,
    lastDo: lastReading(db, v, pond.id, "do", upTo),
    lastFeed: lastFeed(db, v, pond.id, upTo),
    lastConcern: lastConcern(db, v, pond.id, upTo),
    openConcerns: Number(open.n),
  };
}

/** Every pond with its latest records; with `upTo`, the latest records on or before that demo date. */
export function listPonds(db: Db, v: string, today: string, upTo: string | null = null): PondOverview[] {
  const rows = db.prepare("SELECT * FROM ponds WHERE visitor_id = ? ORDER BY number").all(v) as Row[];
  return rows.map((r) => overview(db, v, toPond(r, today), upTo));
}

export function openConcerns(db: Db, v: string): Concern[] {
  const rows = db.prepare("SELECT * FROM concerns WHERE visitor_id = ? AND status = 'open' ORDER BY opened_at").all(v) as Row[];
  const steps = db.prepare("SELECT COUNT(*) AS n FROM tech_steps WHERE visitor_id = ? AND concern_id = ?");
  return rows.map((r) => ({ ...toConcern(r), techSteps: Number((steps.get(v, Number(r.id)) as { n: number }).n) }));
}

export function getConcern(db: Db, v: string, id: number): Concern | null {
  const r = db.prepare("SELECT * FROM concerns WHERE visitor_id = ? AND id = ?").get(v, id) as Row | undefined;
  return r ? toConcern(r) : null;
}

export function readingsFor(db: Db, v: string, pondId: string, limit = 50): Reading[] {
  return (db.prepare("SELECT * FROM readings WHERE visitor_id = ? AND pond_id = ? ORDER BY taken_at DESC, id DESC LIMIT ?").all(v, pondId, limit) as Row[]).map(toReading);
}

/** All records of one pond, newest first, for the pond diary. */
export function diaryFor(db: Db, v: string, pondId: string): DiaryItem[] {
  const items: DiaryItem[] = [];
  for (const f of (db.prepare("SELECT * FROM feed_logs WHERE visitor_id = ? AND pond_id = ?").all(v, pondId) as Row[]).map(toFeed)) {
    items.push({ at: f.date + "T12:00:00.000Z", kind: "feed", pondId, isSample: f.isSample, data: { date: f.date, qtyKg: f.qtyKg } });
  }
  for (const r of (db.prepare("SELECT * FROM readings WHERE visitor_id = ? AND pond_id = ?").all(v, pondId) as Row[]).map(toReading)) {
    items.push({ at: r.takenAt, kind: "reading", pondId, isSample: r.isSample, data: { param: r.param, value: r.value, unit: r.unit, source: r.source } });
  }
  for (const c of (db.prepare("SELECT * FROM concerns WHERE visitor_id = ? AND pond_id = ?").all(v, pondId) as Row[]).map(toConcern)) {
    items.push({ at: c.openedAt, kind: "concern", pondId, isSample: c.isSample, data: { ...c } });
  }
  for (const d of db.prepare("SELECT * FROM diary WHERE visitor_id = ? AND pond_id = ?").all(v, pondId) as Row[]) {
    items.push({
      at: String(d.at),
      kind: d.kind as DiaryItem["kind"],
      pondId,
      isSample: d.is_sample === 1,
      data: { id: Number(d.id), concernId: d.concern_id == null ? null : Number(d.concern_id), ...(JSON.parse(String(d.payload)) as Row) },
    });
  }
  for (const t of db.prepare("SELECT * FROM tech_steps WHERE visitor_id = ? AND pond_id = ?").all(v, pondId) as Row[]) {
    items.push({
      at: String(t.at),
      kind: "technician",
      pondId,
      isSample: t.is_sample === 1,
      data: { id: Number(t.id), text: String(t.text), kind: String(t.kind), done: t.done === 1, doneAt: t.done_at == null ? null : String(t.done_at), meaningEn: sampleMeaning(String(t.text), t.is_sample === 1) },
    });
  }
  // A follow-up belongs to the concern it checked on: link both ways, with both dates.
  const concerns = new Map(items.filter((i) => i.kind === "concern").map((i) => [Number((i.data as Row).id), i]));
  for (const it of items) {
    if (it.kind !== "followup") continue;
    const d = it.data as Row;
    const c = concerns.get(Number(d.concernId));
    if (!c) continue;
    const cd = c.data as Row;
    d.concern = { id: cd.id, openedAt: cd.openedAt, summaryTe: cd.summaryTe, summaryEn: cd.summaryEn };
    const list = ((cd.followups as Row[] | undefined) ?? []);
    list.push({ at: it.at, feedingImproved: d.feedingImproved ?? null, closed: !!d.closed });
    cd.followups = list.sort((a, b) => (String(a.at) < String(b.at) ? -1 : 1));
  }
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
