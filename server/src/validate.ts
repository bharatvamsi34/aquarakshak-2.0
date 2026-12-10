// The browser's state machine already confirmed everything, but the server never trusts a request:
// it re-checks every value against the same rules before anything reaches the database.

import { isPossible, UNITS_FOR } from "../../shared/safety.ts";
import { SYMPTOMS } from "../../shared/nlu/lexicon.ts";
import { isParam, type ConfirmedReading } from "../../shared/engine/guidance.ts";
import type { DailyPayload, FollowupPayload, SessionPayload } from "../../shared/engine/conversation.ts";
import type { Unit } from "../../shared/types.ts";
import { HttpError } from "./errors.ts";

const SYMPTOM_CODES = new Set(SYMPTOMS.map((s) => s.code));
const DAY_MS = 86_400_000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number, field: string): string => {
  if (typeof v !== "string" || v.length > max) throw new HttpError(400, `${field} must be text up to ${max} characters`);
  return v;
};
const fail = (msg: string): never => {
  throw new HttpError(400, msg);
};

export function readingsFrom(v: unknown, nowMs: number): ConfirmedReading[] {
  if (!Array.isArray(v) || v.length > 12) fail("readings must be a list of at most 12");
  return (v as unknown[]).map((r, i) => {
    if (!isObj(r)) return fail(`reading ${i} is invalid`);
    if (!isParam(r.param)) return fail(`reading ${i}: unknown parameter`);
    const value = r.value;
    if (typeof value !== "number" || !isPossible(r.param, value)) return fail(`reading ${i}: impossible value`);
    const unit = r.unit as Unit;
    if (!UNITS_FOR[r.param].includes(unit)) return fail(`reading ${i}: unit ${String(r.unit)} not valid for ${r.param}`);
    const takenAt = str(r.takenAt, 40, `reading ${i} time`);
    const t = Date.parse(takenAt);
    if (!Number.isFinite(t) || Math.abs(t - nowMs) > 2 * DAY_MS) fail(`reading ${i}: time out of range`);
    return { param: r.param, value, unit, takenAt: new Date(t).toISOString() };
  });
}

export function sessionFrom(body: unknown, pondId: string, nowMs: number): SessionPayload {
  if (!isObj(body)) return fail("body must be an object");
  if (body.pondId !== pondId) fail("pondId does not match the URL");
  let report: SessionPayload["report"] = null;
  if (body.report != null) {
    if (!isObj(body.report) || !Array.isArray(body.report.symptoms)) return fail("report is invalid");
    const symptoms = (body.report.symptoms as unknown[]).filter((c): c is string => typeof c === "string" && SYMPTOM_CODES.has(c));
    report = { text: str(body.report.text, 1000, "report text"), symptoms };
  }
  let since: SessionPayload["since"] = null;
  if (body.since != null) {
    if (!isObj(body.since)) return fail("since is invalid");
    const days = body.since.days;
    if (days !== null && !(Number.isInteger(days) && (days as number) >= 0 && (days as number) <= 365)) fail("since.days is invalid");
    since = { text: str(body.since.text, 300, "since text"), days: days as number | null };
  }
  let feed: SessionPayload["feed"] = null;
  if (body.feed != null) {
    if (!isObj(body.feed)) return fail("feed is invalid");
    const kg = body.feed.kg;
    if (kg !== null && !(typeof kg === "number" && kg > 0 && kg < 1000)) fail("feed.kg is invalid");
    feed = { text: str(body.feed.text, 300, "feed text"), kg: kg as number | null };
  }
  const tested = body.tested;
  if (tested !== null && typeof tested !== "boolean") fail("tested is invalid");
  const out: SessionPayload = { pondId, report, since, feed, tested: tested as boolean | null, readings: readingsFrom(body.readings, nowMs) };
  // brain v2: feed left over in the check tray, when the farmer said
  if (body.feedLeft !== undefined && body.feedLeft !== null && typeof body.feedLeft !== "boolean") fail("feedLeft is invalid");
  if (typeof body.feedLeft === "boolean") out.feedLeft = body.feedLeft;
  return out;
}

/** Brain v2: a daily entry. A feed amount, readings, or both; nothing else. */
export function dailyFrom(body: unknown, pondId: string, nowMs: number): DailyPayload {
  if (!isObj(body)) return fail("body must be an object");
  if (body.pondId !== pondId) fail("pondId does not match the URL");
  let feed: DailyPayload["feed"] = null;
  if (body.feed != null) {
    if (!isObj(body.feed)) return fail("feed is invalid");
    const kg = body.feed.kg;
    if (!(typeof kg === "number" && kg > 0 && kg < 1000)) fail("feed.kg is invalid");
    feed = { text: str(body.feed.text, 300, "feed text"), kg: kg as number };
  }
  const readings = readingsFrom(body.readings, nowMs);
  if (!feed && !readings.length) fail("a daily entry needs a feed amount or a reading");
  return { pondId, feed, readings };
}

export function followupFrom(body: unknown, concernId: number, nowMs: number): Omit<FollowupPayload, "pondId"> & { pondId: string } {
  if (!isObj(body)) return fail("body must be an object");
  if (body.concernId !== concernId) fail("concernId does not match the URL");
  const fi = body.feedingImproved;
  if (fi !== null && typeof fi !== "boolean") fail("feedingImproved is invalid");
  const out = { pondId: str(body.pondId, 40, "pondId"), concernId, feedingImproved: fi as boolean | null, readings: readingsFrom(body.readings, nowMs) };
  // "did the technician's steps help?": only present when it was asked
  if (!("helped" in body)) return out;
  if (body.helped !== null && typeof body.helped !== "boolean") fail("helped is invalid");
  return { ...out, helped: body.helped as boolean | null };
}
