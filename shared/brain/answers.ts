// Brain v2, questions about the ponds (item 6): the AI picks the records and the kind of answer (latest, trend,
// comparison, or the records themselves). Code computes the answer from this farmer's own records and speaks it
// in fixed Telugu sentences. Every number comes from a record; nothing is a verdict; medicine wording is only ever
// read for the pond it was given for (askAnswer in memory.ts).

import type { Param, Unit } from "../types.ts";
import { hasAny, normalize } from "../nlu/text.ts";
import type { Ctx } from "../engine/conversation.ts";
import type { TurnQuestion } from "./turn.ts";
import { askAnswer, type AskRecord } from "./memory.ts";
import { composed, dateEn, digitParts, paramPart, paramTe, PARAM_EN, pondPart, relDayEn, relDayParts, relDayTeShow, unitParts, unitShow, type Line, type PondName } from "../speech/lines.ts";
import { V, compareLower, compareSame } from "../speech/linesV2.ts";
import { L, PH, line, shownUnit } from "../speech/lines.ts";
import { doStatus, phStatus } from "../safety.ts";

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

const COMPARE_WORDS = ["compare", "comparison", "both ponds", "difference between", "పోల్చ", "పోలిక", "రెండు చెరువుల"];
const FEED_WORDS = ["feed", "మేత"];

/**
 * A request to compare the ponds that does not name what to compare ("Compare both ponds") compares the latest
 * oxygen, as "which pond has lower oxygen" does (live testing, fix 6). Decided by code from the words and the AI's
 * kind; a comparison of feed is left as it is.
 */
export function settleQuestion(q: TurnQuestion, text: string): TurnQuestion {
  if (q.param) return q;
  const norm = normalize(text);
  const compare = q.kind === "compare" || hasAny(norm, COMPARE_WORDS);
  if (!compare || hasAny(norm, FEED_WORDS)) return q;
  return { ...q, kind: "compare", param: "do" };
}

/** The answer, in fixed sentences, from the records the server fetched for the AI's pick. */
export function answerLines(q0: TurnQuestion, records: AskRecord[], text: string, ctx: Ctx): Line[] {
  const q = settleQuestion(q0, text);
  const mine = (id: string) => ctx.ponds.find((p) => p.id === id) ?? null;
  const asked = q.ponds.map(mine).filter((p): p is NonNullable<typeof p> => !!p);
  const recs = records.filter((r) => mine(r.pondId) && (!asked.length || asked.some((p) => p.id === r.pondId)));
  // old oxygen readings saved as ppm are said and shown as mg/L (the same number)
  const readings = recs.filter(isReading).map((r) => ({ ...r, unit: shownUnit(r.param, r.unit) }));
  if (q.param && q.kind !== "records") {
    const param = q.param;
    const ponds = q.kind === "compare" ? (asked.length >= 2 ? asked : ctx.ponds) : asked;
    if (!ponds.length) return [V.askWhich()];
    const out: Line[] = [];
    // the newest reading of each pond answered (for a trend too): the low-oxygen warning looks at these
    const latest: { p: (typeof ponds)[number]; r: ReadingRec }[] = [];
    for (const p of q.kind === "compare" ? ponds : ponds.slice(0, 1)) {
      const rs = readings.filter((r) => r.pondId === p.id && r.param === param);
      if (!rs.length) continue;
      const r = [...rs].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
      latest.push({ p, r });
      if (q.kind === "trend") out.push(...trendLines(p, param, rs, ctx.today));
      else out.push(latestLine(p, r, ctx.today));
    }
    if (!out.length) return [V.askNone()];
    if (q.kind === "compare") out.push(...compareEnd(latest, param));
    out.push(...lowWarning(latest, param));
    return out;
  }
  // the records themselves (past problems, feed, what the technician said): for one pond, as before
  const pond = asked[0] ?? null;
  if (!pond) return [V.askWhich()];
  return askAnswer({ about: "ponds", pondId: pond.id, records: recs.filter((r) => r.pondId === pond.id) }, text, pond, ctx.today).lines;
}

/**
 * A comparison ends with a conclusion: which pond is lower (mg/L and ppm are the same number for oxygen), and the
 * existing low-oxygen warning if any value shown is below 4 mg/L (decided by safety.ts).
 */
function compareEnd(latest: { p: PondName; r: ReadingRec }[], param: Param): Line[] {
  const out: Line[] = [];
  if (latest.length >= 2) {
    const values = latest.map((x) => x.r.value);
    const low = Math.min(...values);
    const lows = latest.filter((x) => x.r.value === low);
    out.push(lows.length === latest.length ? compareSame() : compareLower(lows[0].p, param, latest.length > 2));
  }
  return out;
}

/**
 * The existing low-oxygen warning, when a newest oxygen value answered is below 4 mg/L (decided by safety.ts): for a
 * comparison, the latest reading and the trend alike (testing, round 3, item 6). Older low values in a trend do not
 * add it: the "lowest was" line already says them.
 */
function lowWarning(latest: { r: ReadingRec }[], param: Param): Line[] {
  // pH, the second verified rule: the same fixed line as in the conversation when a newest pH is outside 7.5 to 8.3
  if (param === "ph") return latest.some((x) => phStatus(x.r.value) === "ph_outside") ? [PH.outside()] : [];
  return param === "do" && latest.some((x) => doStatus(x.r.value, x.r.unit) === "low") ? [line(L.doLow)] : [];
}
