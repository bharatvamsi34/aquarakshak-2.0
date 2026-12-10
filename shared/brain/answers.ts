// Brain v2, questions about the ponds (item 6): the AI picks the records and the kind of answer (latest, trend,
// comparison, or the records themselves). Code computes the answer from this farmer's own records and speaks it
// in fixed Telugu sentences. Every number comes from a record; nothing is a verdict; medicine wording is only ever
// read for the pond it was given for (askAnswer in memory.ts).

import type { Param, Unit } from "../types.ts";
import type { Ctx } from "../engine/conversation.ts";
import type { TurnQuestion } from "./turn.ts";
import { askAnswer, type AskRecord } from "./memory.ts";
import { composed, dateEn, digitParts, paramPart, paramTe, PARAM_EN, pondPart, relDayEn, relDayParts, relDayTeShow, unitParts, unitShow, type Line, type PondName } from "../speech/lines.ts";
import { V } from "../speech/linesV2.ts";

type ReadingRec = Extract<AskRecord, { kind: "reading" }>;

/** How many recent readings a trend looks at. */
export const TREND_MAX = 7;
/** A change smaller than this is "about the same". */
export const TREND_SAME = 0.2;

const isReading = (r: AskRecord): r is ReadingRec => r.kind === "reading";

/** "Pond 2: the last oxygen was 4.8 mg/L, today (11 Dec)." */
export function latestLine(p: PondName, r: ReadingRec, today: string): Line {
  return composed(
    "v2_ans_latest",
    `${p.nameEn}: the last ${PARAM_EN[r.param]} was ${r.value} ${unitShow(r.unit)}, ${relDayEn(r.at, today)} (${dateEn(r.at)}).`,
    [pondPart(p), { te: "చివరి" }, paramPart(r.param), ...digitParts(r.value), ...unitParts(r.unit), ...relDayParts(r.at, today)],
    `${p.nameTe}: చివరి ${paramTe(r.param)} ${r.value} ${unitShow(r.unit)}, ${relDayTeShow(r.at, today)}.`,
  );
}

export type Direction = "up" | "down" | "same";
const DIR_TE: Record<Direction, string> = { up: "పెరిగింది", down: "తగ్గింది", same: "దాదాపు అలాగే ఉంది" };
const DIR_EN: Record<Direction, string> = { up: "it went up", down: "it went down", same: "it stayed about the same" };

export function direction(first: number, last: number): Direction {
  const d = last - first;
  return Math.abs(d) < TREND_SAME ? "same" : d > 0 ? "up" : "down";
}

/** The trend of one reading on one pond: how many, first and last value, which way, and the lowest. */
export function trendLines(p: PondName, param: Param, recs: ReadingRec[], today: string): Line[] {
  const rs = recs.filter((r) => r.param === param).sort((a, b) => (a.at < b.at ? -1 : 1)).slice(-TREND_MAX);
  if (rs.length < 2) return rs.length ? [latestLine(p, rs[0], today)] : [];
  const first = rs[0];
  const last = rs[rs.length - 1];
  const dir = direction(first.value, last.value);
  const low = rs.reduce((m, r) => (r.value < m.value ? r : m), rs[0]);
  const u = (x: Unit) => unitShow(x);
  return [
    composed(
      "v2_ans_trend",
      `${p.nameEn}, ${PARAM_EN[param]}, last ${rs.length} readings: ${first.value} ${u(first.unit)} ${relDayEn(first.at, today)}, ${last.value} ${u(last.unit)} ${relDayEn(last.at, today)}; ${DIR_EN[dir]}.`,
      [pondPart(p), paramPart(param), { te: "చివరి" }, ...digitParts(rs.length), { te: "కొలతలు:" }, ...relDayParts(first.at, today), ...digitParts(first.value), ...unitParts(first.unit), { te: "," }, ...relDayParts(last.at, today), ...digitParts(last.value), ...unitParts(last.unit), { te: `. ${DIR_TE[dir]}.` }],
      `${p.nameTe}, ${paramTe(param)}, చివరి ${rs.length} కొలతలు: ${relDayTeShow(first.at, today)} ${first.value} ${u(first.unit)}, ${relDayTeShow(last.at, today)} ${last.value} ${u(last.unit)}. ${DIR_TE[dir]}.`,
    ),
    composed(
      "v2_ans_lowest",
      `The lowest was ${low.value} ${u(low.unit)}, ${relDayEn(low.at, today)} (${dateEn(low.at)}).`,
      [{ te: "అతి తక్కువ" }, ...digitParts(low.value), ...unitParts(low.unit), ...relDayParts(low.at, today)],
      `అతి తక్కువ ${low.value} ${u(low.unit)}, ${relDayTeShow(low.at, today)}.`,
    ),
  ];
}

/** The answer, in fixed sentences, from the records the server fetched for the AI's pick. */
export function answerLines(q: TurnQuestion, records: AskRecord[], text: string, ctx: Ctx): Line[] {
  const mine = (id: string) => ctx.ponds.find((p) => p.id === id) ?? null;
  const asked = q.ponds.map(mine).filter((p): p is NonNullable<typeof p> => !!p);
  const recs = records.filter((r) => mine(r.pondId) && (!asked.length || asked.some((p) => p.id === r.pondId)));
  const readings = recs.filter(isReading);
  if (q.param && q.kind !== "records") {
    const param = q.param;
    const ponds = q.kind === "compare" ? (asked.length >= 2 ? asked : ctx.ponds) : asked;
    if (!ponds.length) return [V.askWhich()];
    const out: Line[] = [];
    for (const p of q.kind === "compare" ? ponds : ponds.slice(0, 1)) {
      const rs = readings.filter((r) => r.pondId === p.id && r.param === param);
      if (!rs.length) continue;
      if (q.kind === "trend") out.push(...trendLines(p, param, rs, ctx.today));
      else out.push(latestLine(p, [...rs].sort((a, b) => (a.at < b.at ? 1 : -1))[0], ctx.today));
    }
    return out.length ? out : [V.askNone()];
  }
  // the records themselves (past problems, feed, what the technician said): for one pond, as before
  const pond = asked[0] ?? null;
  if (!pond) return [V.askWhich()];
  return askAnswer({ about: "ponds", pondId: pond.id, records: recs.filter((r) => r.pondId === pond.id) }, text, pond, ctx.today).lines;
}
