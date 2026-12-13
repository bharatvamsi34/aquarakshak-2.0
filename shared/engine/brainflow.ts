// Brain v2: the conversation when the AI brain drives it (a key is set and BRAIN_FLOW is v2).
// The AI reads every answer and returns facts as data (shared/brain/turn.ts); code checks them, keeps a checklist
// of what is still needed, and asks only for what is missing. Code alone decides the verdict, reads back every
// number, and saves only on a clear yes. Without a model answer (failure, timeout) the keyword parser reads the
// words, only for the question that was asked. After the call, the checklist and the follow-up run in the old
// engine unchanged (shared/engine/conversation.ts), as does everything when there is no key.

import { refusesMedical, withRefusal } from "../brain/medical.ts";
import type { Concern, Param, Unit } from "../types.ts";
import { doStatus, isPossible, phStatus } from "../safety.ts";
import { detectCannotMeasure, detectFeeding, detectFeedKg, detectFeedPhrase, feedPhraseValue, detectIntent, detectNotMeasured, detectParam, detectPond, detectReadings, detectSinceDays, detectSincePhrase, detectSymptoms, isOnlyPhrase, saysThatsAllEn, withoutMedicalRequest, yesNo, type YesNo } from "../nlu/understand.ts";
import { SYMPTOMS } from "../nlu/lexicon.ts";
import { normalize } from "../nlu/text.ts";
import { checkSteps, checkTurn, parseTurn, TIME_WORDS, YESTERDAY_WORDS, timeToIso, type CheckedTurn, type TimeOfDay, type TurnRule } from "../brain/turn.ts";
import { M, recallIncident, type AskRecord, type Incident } from "../brain/memory.ts";
import { L, PH, confirmFeed, confirmPond, line, plain, whichPond, type Line } from "../speech/lines.ts";
import { V, confirmReadingV2, dailyReadback, historyShort, recordDoToday, recordFeedToday, techCount, unitFor, urgentLines } from "../speech/linesV2.ts";
import { classifyTechStep } from "./aftercall.ts";
import { answerLines } from "../brain/answers.ts";
import { buildGuidance, type ConfirmedReading } from "./guidance.ts";
import {
  newSession, prompt as promptOld, start as startOld, step as stepOld, STRONG_YES_STEPS,
  type Button, type ChecklistItem, type Ctx, type Effect, type Input, type Mode, type Reply, type Session, type Step, type V2Confirm, type V2State,
} from "./conversation.ts";

export type Need = "pond" | "what_happened" | "since" | "feed" | "feed_left" | "tested" | "reading" | "yes_no" | "question" | "feeding" | "advice";

/** The modes brain v2 runs itself; the rest go to the old engine unchanged. */
export const V2_MODES: Mode[] = ["home", "emergency", "daily", "ask"];
export const isV2 = (s: Session) => !!s.v2 && V2_MODES.includes(s.mode);
/** The follow-up and After the call, started with brain v2 on: still the old engine, with one AI call per answer. */
const isV2Old = (s: Session) => !!s.v2 && (s.mode === "followup" || s.mode === "aftercall");
/** Whether an answer at this point goes to the AI (the browser asks this before calling /api/brain/turn). */
export const wantsTurn = (s: Session) => isV2(s) || s.step === "home" || isV2Old(s);
/** The conversation, as the AI is told it. */
export function turnModeOf(s: Session): "home" | "report" | "daily" | "ask" | "followup" | "technician" {
  if (s.step === "home") return "home";
  if (s.mode === "emergency") return "report";
  if (s.mode === "daily") return "daily";
  if (s.mode === "followup") return "followup";
  if (s.mode === "aftercall") return "technician";
  return "ask";
}

/** A reading from the records counts as "today's" (and is not asked again) only if it is this recent. */
export const RECORD_DO_MAX_AGE_MS = 3 * 60 * 60 * 1000;

const BTN_YES: Button = { value: "yes", te: "అవును", en: "Yes", kind: "yes" };
const BTN_NO: Button = { value: "no", te: "కాదు", en: "No", kind: "no" };
const BTN_SKIP: Button = { value: "skip", te: "తర్వాత", en: "Skip / later", kind: "neutral" };
const PARAM_BTNS: Button[] = [
  { value: "param:do", te: "ఆక్సిజన్", en: "Oxygen (DO)" },
  { value: "param:ph", te: "పీహెచ్", en: "pH" },
  { value: "param:temp", te: "నీటి వేడి", en: "Temperature" },
  { value: "param:salinity", te: "సెలినిటీ", en: "Salinity" },
];
const YES_NO: Step[] = ["confirm_pond", "confirm_feed", "confirm_reading", "ask_tested", "ask_feed_left", "v2_history", "daily_confirm", "ask_save", "save_retry"];
/** Where only a clear yes counts: anything that fixes a number, saves, or reads the past recall in full. */
const STRONG: Step[] = [...STRONG_YES_STEPS, "daily_confirm", "v2_history"];
const FEEDING = ["off_feed", "leftover_feed"];
/** Signs that make oxygen the first question (testing, round 4, item 2). */
const DANGER = ["mortality", "at_edge"];

const freshV2 = (): V2State => ({
  pondSure: false, feedLeft: null, confirms: [], verdict: null, verdictSaid: false, historyDone: false, incident: null,
  asked: [], recordDo: null, recordFeed: false, times: [], daily: { feedKg: null, feedText: null, readings: [] }, techText: null,
});

const pondOf = (ctx: Ctx, id: string | null) => ctx.ponds.find((p) => p.id === id) ?? null;
const v2of = (s: Session): V2State => s.v2 ?? freshV2();
const withV2 = (s: Session, v: Partial<V2State>): Session => ({ ...s, v2: { ...v2of(s), ...v } });

// ---------- start ----------

export function start(ctx: Ctx, opts: { mode?: Mode; pondId?: string | null; concern?: Concern; checklist?: ChecklistItem[] } = {}): Reply {
  const mode = opts.mode ?? "home";
  if (mode === "followup" || mode === "aftercall") {
    // the old flow, marked so each answer gets the AI call (items 9 and 10)
    const r = startOld(ctx, opts);
    return { ...r, session: { ...r.session, v2: freshV2() } };
  }
  if (!V2_MODES.includes(mode)) return startOld(ctx, opts);
  const s: Session = { ...newSession(mode), v2: freshV2(), candidatePondId: opts.pondId && pondOf(ctx, opts.pondId) ? opts.pondId : null };
  if (mode === "ask") {
    const qs: Session = { ...s, pondId: s.candidatePondId, step: "ask_q" };
    return out(qs, ctx, [M.askIntro()]);
  }
  if (mode === "home") return out({ ...s, step: "home" }, ctx, [V.homeOpen()]);
  if (mode === "daily") return out(s, ctx, [V.dailyOpen()]);
  return out(s, ctx, [line(L.askReport)]);
}

// ---------- the reply ----------

function buttons(s: Session, ctx: Ctx): Button[] {
  if (s.step === "ask_param") return PARAM_BTNS;
  if (s.failures < 2) return [];
  if (YES_NO.includes(s.step)) return [BTN_YES, BTN_NO];
  if (s.step === "ask_pond") return ctx.ponds.map((p) => ({ value: `pond:${p.id}`, te: p.nameTe, en: p.nameEn }));
  if (s.step === "ask_since" || s.step === "ask_feed" || s.step === "ask_reading") return [BTN_SKIP];
  return [];
}

function out(s: Session, ctx: Ctx, say: Line[], effect: Effect | null = null): Reply {
  const listen = !["done", "saving", "recalling", "asking"].includes(s.step);
  return { session: s, say, buttons: buttons(s, ctx), listen, effect };
}

/** The question for the current step, to ask it again (repeat, silence, not understood, resume). */
export function prompt(s: Session, ctx: Ctx): Line[] {
  const v = v2of(s);
  const pond = pondOf(ctx, s.pondId ?? s.candidatePondId);
  switch (s.step) {
    case "home": return [V.homeOpen()];
    case "report": return [s.mode === "daily" ? V.dailyOpen() : line(L.askReport)];
    case "confirm_pond": return pond ? [confirmPond(pond)] : [whichPond(ctx.ponds)];
    case "ask_pond": return [whichPond(ctx.ponds)];
    case "ask_since": return [line(L.qSince)];
    case "ask_feed": return [s.mode === "daily" ? V.qFeedToday() : line(L.qFeed)];
    case "ask_feed_left": return [V.qFeedLeft()];
    case "ask_tested": return [line(L.qTested)];
    case "ask_reading": {
      if (v.redo) return [line(L.ambiguous)];
      if (s.mode === "daily") return [V.qReadingToday()];
      const want = otherReading(s);
      return [want === "ph" ? V.qPh() : want === "do" ? V.qDo() : V.qReadingWhen()];
    }
    case "ask_param": return [line(L.qParam)];
    case "confirm_feed":
    case "confirm_reading": {
      const c = v.confirms[0];
      if (c?.kind === "feed") return [confirmFeed(c.kg)];
      if (c?.kind === "reading" && pond) return [confirmReadingV2(pond, c.param, c.value, c.unit, c.time, c.yesterday)];
      return [V.qReadingWhen()];
    }
    case "v2_history": return [V.qHistory()];
    case "daily_confirm": return pond ? [dailyReadback(pond, v.daily.feedKg, dailyReadings(v))] : [whichPond(ctx.ponds)];
    case "ask_save": return [line(L.qSave)];
    case "save_retry": return [line(L.saveFailed)];
    case "ask_q": return [M.askMore()];
    default: return [];
  }
}

const dailyReadings = (v: V2State) =>
  v.daily.readings.filter((r): r is Extract<V2Confirm, { kind: "reading" }> => r.kind === "reading").map((r) => ({ param: r.param, value: r.value, unit: r.unit, time: r.time, yesterday: r.yesterday }));

function goto(s: Session, ctx: Ctx, step: Step, before: Line[] = [], mark?: string): Reply {
  let next: Session = { ...s, step, failures: 0 };
  if (mark) next = withV2(next, { asked: [...v2of(next).asked, mark] });
  return out(next, ctx, [...before, ...prompt(next, ctx)]);
}

function retry(s: Session, ctx: Ctx, why: Line): Reply {
  const next = { ...s, failures: s.failures + 1 };
  const extra = next.failures >= 2 && buttons(next, ctx).length ? [line(L.buttonsOffer)] : [];
  return out(next, ctx, [why, ...prompt(next, ctx), ...extra]);
}

const unclear = (s: Session, ctx: Ctx) => retry(s, ctx, line(L.notUnderstood));

// ---------- step ----------

export function step(s: Session, input: Input, ctx: Ctx): Reply {
  if (s.v2 && s.mode === "aftercall") return stepAftercallV2(s, input, ctx);
  if (s.v2 && s.mode === "followup") return stepFollowupV2(s, input, ctx);
  if (!isV2(s)) return stepOld(s, input, ctx);
  if (s.step === "done") return out(s, ctx, []);

  if (input.type === "save_result") {
    if (s.step !== "saving") return out(s, ctx, []);
    if (!input.ok) return goto(s, ctx, "save_retry");
    const done: Session = { ...s, step: "done", savedId: input.id ?? null, outcome: "saved", failures: 0 };
    if (s.mode === "daily") return out(done, ctx, [V.dailySaved()]);
    return out(done, ctx, [line(L.saved), line(L.summaryReady)]);
  }
  if (input.type === "incident_result") return onIncident(s, input.incident, ctx);
  if (input.type === "ask_result") {
    // the old lookup, used only when the turn call failed
    if (s.step !== "asking") return out(s, ctx, []);
    return stepOld(s, input, ctx);
  }
  // "ఆపు" while the app looks something up stops the conversation; nothing is saved (testing, round 3, item 5)
  if ((s.step === "recalling" || s.step === "asking") && input.type === "heard" && detectIntent(input.text) === "cancel") return out({ ...s, step: "done", outcome: "cancelled" }, ctx, [line(L.cancelled)]);
  if (s.step === "saving" || s.step === "recalling" || s.step === "asking") return out(s, ctx, []);
  if (input.type === "nothing_heard") return retry(s, ctx, line(L.notHeard));
  if (input.type === "tap") return onTap(s, input.value, ctx);

  const text = input.text.trim();
  if (!normalize(text)) return retry(s, ctx, line(L.notHeard));
  const intent = detectIntent(text);
  // "stop" while asking questions ends the questions, as "that's all" (అంతే) does
  if (intent === "cancel" && !(s.step === "ask_q" && isThatsAll(text))) return out({ ...s, step: "done", outcome: "cancelled" }, ctx, [line(L.cancelled)]);
  if (intent === "repeat") return out(s, ctx, prompt(s, ctx));

  const { facts, rules, records } = readFacts(input, text, ctx);
  // a medicine, dose, treatment or disease question gets the fixed refusal, decided by code (the AI was not asked:
  // gate.ts), in Ask and everywhere else. Only the technician's own words at the Home mic go on, to be saved as said.
  // A report said with it is taken first, as if said alone (the AI heard only that part: gate.ts textForAi).
  if (refusesMedical(s.step, text)) {
    const rest = withoutMedicalRequest(text);
    if (!normalize(rest)) return { ...out(s, ctx, [line(L.medical), ...prompt(s, ctx)]), turnTrace: { facts, rules, by: facts ? "model" : "parser" } };
    return withRefusal(step(s, { ...input, text: rest }, ctx));
  }
  const r = onHeard(s, text, intent, facts, records, ctx);
  // the linking sentence answers what the farmer told us: not before asking again, nor after a bare yes or no
  const toldNew = !YES_NO.includes(s.step) || h0(facts);
  // a question is answered directly, with no linking sentence first (testing, round 3, item 7)
  // the fixed answer to a greeting is said alone, with no linking sentence (testing, round 4, item 4)
  const question = r.session.mode === "ask" || s.mode === "ask" || r.say.some((l) => l.id === "v2_home_help");
  const link = !question && facts?.link && (r.say.length || r.effect?.type === "find_incident") && toldNew && !r.say.some((l) => RETRY_IDS.includes(l.id)) ? [plain("v2_link", facts.link.te, facts.link.en)] : [];
  // the AI's linking sentence goes first, then code's own lines; never before an urgent warning
  const urgentNow = r.say.some((l) => l.tone === "urgent");
  return { ...r, say: oneAck(urgentNow ? r.say : [...link, ...r.say]), turnTrace: { facts, rules, by: facts ? "model" : "parser" } };
}

/** The AI's facts, checked against the farmer's own words; none (or a failed check) means the parser reads them. */
function readFacts(input: Input, text: string, ctx: Ctx): { facts: CheckedTurn | null; rules: TurnRule[]; records: AskRecord[] } {
  const rules: TurnRule[] = [];
  let facts: CheckedTurn | null = null;
  let records: AskRecord[] = [];
  if (input.type === "heard" && input.turn !== undefined) {
    const raw = input.turn as { turn?: unknown; records?: unknown };
    const shaped = parseTurn(raw?.turn);
    if (shaped) {
      facts = checkTurn(shaped, text, ctx.ponds, ctx, rules);
      records = Array.isArray(raw.records) ? (raw.records as AskRecord[]).filter((r) => r && pondOf(ctx, r.pondId)) : [];
    } else rules.push("bad_shape");
  }
  return { facts, rules, records };
}

const RETRY_IDS = ["need_clear_yes", "not_understood", "not_heard", "ambiguous", "impossible", "medical_refusal", "ex_yes_no"];

/** Acknowledgements: the AI's linking sentence and code's "okay" lines. */
const ACKS = ["v2_link", "ok", "noted", "ask_done"];
/** Never two acknowledgements in a row ("Okay, I understand. Okay."): the second is dropped (testing, item 8). */
export function oneAck(say: Line[]): Line[] {
  return say.filter((l, i) => !(i > 0 && ACKS.includes(l.id) && ACKS.includes(say[i - 1].id)));
}

/** The words carry a fact the app collects (read by the AI, or by our own readers). */
function told(f: CheckedTurn | null, text: string): boolean {
  if (h0(f)) return true;
  const fk = detectFeedKg(text);
  return detectSymptoms(text).length > 0 || (fk.kind === "one" && /కేజీ|కిలో|kg/i.test(text));
}

/** The answer told something new (a sign, a number, a pond), not only yes or no. */
const h0 = (f: CheckedTurn | null) => !!f && (f.symptoms.length > 0 || f.readings.length > 0 || f.feedKg !== null || f.sinceDays !== null || f.feedLeft !== null);

function onTap(s: Session, value: string, ctx: Ctx): Reply {
  if (value === "yes" || value === "no") return onYesNo(s, value, "", null, ctx);
  if (value === "skip") return onHeard(s, "", "skip", null, [], ctx);
  if (value.startsWith("pond:") && (s.step === "ask_pond" || s.step === "confirm_pond")) {
    const p = pondOf(ctx, value.slice(5));
    return p ? next(withV2({ ...s, pondId: p.id, candidatePondId: p.id }, { pondSure: true }), ctx) : unclear(s, ctx);
  }
  if (value.startsWith("param:") && s.step === "ask_param") return setParam(s, value.slice(6) as Param, ctx);
  return out(s, ctx, prompt(s, ctx));
}

// ---------- taking in what was said ----------

/** When the farmer said a reading was taken, read by code from the words alone (the parser's fallback). */
function timeSaid(text: string): { time: TimeOfDay | null; yesterday: boolean } {
  const norm = normalize(text);
  const has = (ws: string[]) => ws.some((w) => norm.includes(normalize(w)));
  const time = (Object.keys(TIME_WORDS) as TimeOfDay[]).find((t) => has(TIME_WORDS[t])) ?? null;
  return { time, yesterday: !!time && has(YESTERDAY_WORDS) };
}

function readingConfirm(param: Param, value: number, unit: Unit | null, time: TimeOfDay | null, yesterday: boolean, ctx: Ctx): V2Confirm {
  let takenAt = time ? timeToIso(time, yesterday, ctx.today) : null;
  if (takenAt && takenAt > ctx.now) takenAt = null;
  return { kind: "reading", param, value, unit: unitFor(param, unit), time: takenAt ? time : null, yesterday: takenAt ? yesterday : false, takenAt };
}

/** impossible: the reading said that no meter can show (it is said so and asked again, never dropped silently). */
type Heard = { readings: V2Confirm[]; noParam: number | null; ambiguous: boolean; impossible: Param | null };

/** Readings in one answer: the AI's checked facts, or (no AI answer) the parser, only where a reading was asked. */
function readingsIn(text: string, facts: CheckedTurn | null, s: Session, ctx: Ctx): Heard {
  const out: Heard = { readings: [], noParam: null, ambiguous: false, impossible: null };
  const parsed = detectReadings(text);
  // our own number reader decides when a number could be read two ways: only a reading said as two bare digits
  // ("రెండు ఎనిమిది": 2.8 or 28). Numbers that belong to different facts ("two days", "25 kg") are not unclear.
  if (parsed.some((h) => h.value.kind === "ambiguous" && h.value.reason === "split_digits")) return { ...out, ambiguous: true };
  const list = facts
    ? facts.readings.map((r) => ({ param: r.param, value: r.value, unit: r.unit, time: r.time, yesterday: r.yesterday }))
    : ["ask_reading", "ask_tested", "report", "home", "ask_feed"].includes(s.step) || s.mode === "daily"
      ? parsed.filter((h) => h.value.kind === "one" && (h.param || s.step === "ask_reading")).map((h) => ({ param: h.param, value: (h.value as { value: number }).value, unit: h.unit, ...timeSaid(text) }))
      : [];
  for (const r of list) {
    if (!r.param) {
      out.noParam = r.value;
      continue;
    }
    if (!isPossible(r.param, r.value)) {
      out.impossible = r.param;
      continue;
    }
    out.readings.push(readingConfirm(r.param, r.value, r.unit, r.time, r.yesterday, ctx));
  }
  return out;
}

function symptomsIn(text: string, facts: CheckedTurn | null): string[] {
  const all = new Set([...detectSymptoms(text), ...(facts?.symptoms ?? [])]);
  return SYMPTOMS.map((x) => x.code).filter((c) => all.has(c));
}

/** Take every fact in one answer into the session; numbers go to the read-back queue. */
function absorb(s: Session, text: string, facts: CheckedTurn | null, ctx: Ctx, h: Heard): Session {
  let n = s;
  let v = v2of(s);
  // the pond: read by code from the words is sure; from the AI alone it is confirmed first
  if (!n.pondId) {
    const pm = detectPond(text, ctx.ponds, n.step === "ask_pond");
    if (pm.kind === "one") {
      n = { ...n, pondId: pm.id, candidatePondId: pm.id };
      v = { ...v, pondSure: true };
    } else if (facts?.pond) n = { ...n, candidatePondId: facts.pond };
  }
  const symptoms = symptomsIn(text, facts);
  if (n.mode === "emergency") {
    if (!n.report) n = { ...n, report: { text, symptoms } };
    else if (symptoms.some((c) => !n.report!.symptoms.includes(c))) n = { ...n, report: { ...n.report, symptoms: SYMPTOMS.map((x) => x.code).filter((c) => n.report!.symptoms.includes(c) || symptoms.includes(c)) } };
    if (!n.since && facts?.sinceDays != null) n = { ...n, since: { text, days: facts.sinceDays } };
    // no "since" from the AI: the farmer's own since phrase ("రెండు రోజుల నుంచి"), read by code
    const phrase = !n.since ? detectSincePhrase(text) : null;
    if (phrase !== null) n = { ...n, since: { text, days: phrase } };
    if (v.feedLeft === null && facts?.feedLeft != null) v = { ...v, feedLeft: facts.feedLeft };
    if (v.feedLeft === null && n.report?.symptoms.includes("leftover_feed")) v = { ...v, feedLeft: true };
  }
  // a feed amount: the AI's (checked), or the parser's where feed was asked
  let kg: number | null = facts?.feedKg ?? null;
  // at the feed question, a bare amount the AI missed ("8", "ఎనిమిది") is read by code, as with no AI answer, and
  // read back for a clear yes (never kept as words only); not when the AI found a reading in the answer instead
  // A number that belongs to something else is never a feed amount: a named reading ("ఆక్సిజన్ 5") or "since when"
  // ("రెండు రోజుల నుంచి").
  const elsewhere = detectReadings(text).some((x) => x.param) || detectSincePhrase(text) !== null;
  const aiMissedFeed = !!facts && kg === null && !facts.readings.length;
  if ((!facts || aiMissedFeed) && n.step === "ask_feed" && !elsewhere) {
    const f = detectFeedKg(text);
    kg = f.kind === "one" && f.value > 0 && f.value < 1000 ? f.value : null;
  } else if (!facts) kg = detectFeedPhrase(text); // "ముప్పై కేజీల మేత", said plainly with kg (testing round 4, item 1)
  if (kg !== null && !(kg > 0 && kg < 1000)) kg = null;
  if (n.tested === null && (facts?.tested != null || h.readings.length)) n = { ...n, tested: h.readings.length ? true : facts!.tested };
  if (n.mode === "daily") {
    const d = { ...v.daily };
    if (kg !== null) d.feedKg = kg, d.feedText = text;
    if (h.readings.length) {
      // a correction that gives only a new value keeps the time already given (live testing, fix 5)
      const keepTime = (x: V2Confirm): V2Confirm => {
        const was = d.readings.find((r) => r.kind === "reading" && x.kind === "reading" && r.param === x.param);
        return x.kind === "reading" && !x.time && was?.kind === "reading" && was.time ? { ...x, time: was.time, yesterday: was.yesterday, takenAt: was.takenAt } : x;
      };
      d.readings = [...d.readings.filter((r) => r.kind === "reading" && !h.readings.some((x) => x.kind === "reading" && x.param === r.param)), ...h.readings.map(keepTime)];
    }
    v = { ...v, daily: d };
  } else {
    const queue = [...v.confirms];
    if (kg !== null && !n.feed) queue.push({ kind: "feed", kg, text });
    queue.push(...h.readings);
    v = { ...v, confirms: queue };
  }
  return { ...n, v2: v };
}

/** The farmer cannot measure now: said in words code knows, or found by the AI. */
const cannotMeasure = (text: string, facts: CheckedTurn | null) => detectCannotMeasure(text) || facts?.cannotMeasure === true;

/**
 * The facts in an answer that are not numbers (numbers are always read back first): since when, the tray, tested
 * or not, a new sign, and "cannot measure". Taken in at any step, so nothing said is asked again (item 3).
 */
function takeSide(s: Session, text: string, facts: CheckedTurn | null): Session {
  let n = s;
  let v = v2of(s);
  if (cannotMeasure(text, facts)) {
    n = { ...n, tested: n.readings.length ? n.tested : false };
    v = { ...v, asked: [...new Set([...v.asked, "tested", "reading"])] };
  }
  // "oxygen not measured yet": in the daily entry, "did you measure oxygen today?" is not asked (testing, item 3)
  const noReading = (facts?.tested === false && !facts.readings.length) || detectNotMeasured(text);
  if (n.mode === "daily" && noReading && !v.daily.readings.length && !v.asked.includes("reading")) v = { ...v, asked: [...v.asked, "reading"] };
  if (n.mode === "emergency" && n.tested === null && noReading && !n.readings.length) n = { ...n, tested: false };
  if (n.mode === "emergency") {
    if (!n.since && facts?.sinceDays != null) n = { ...n, since: { text, days: facts.sinceDays } };
    if (v.feedLeft === null && facts?.feedLeft != null) v = { ...v, feedLeft: facts.feedLeft };
    if (n.tested === null && facts?.tested === false) n = { ...n, tested: false };
    const symptoms = symptomsIn(text, facts);
    if (n.report && symptoms.some((c) => !n.report!.symptoms.includes(c))) {
      const all = [...n.report.symptoms, ...symptoms];
      n = { ...n, report: { ...n.report, symptoms: SYMPTOMS.map((x) => x.code).filter((c) => all.includes(c)) } };
    }
    if (v.feedLeft === null && n.report?.symptoms.includes("leftover_feed")) v = { ...v, feedLeft: true };
  }
  const out = { ...n, v2: v };
  // the same session when nothing new was said, so the caller can tell
  return JSON.stringify(out) === JSON.stringify(s) ? s : out;
}

function onHeard(s0: Session, text: string, intent: ReturnType<typeof detectIntent>, facts: CheckedTurn | null, records: AskRecord[], ctx: Ctx): Reply {
  // the open mic on Home: the AI says what kind of thing was said; without it, it is a problem report (as before)
  if (s0.step === "home") return fromHome(s0, text, facts, records, ctx);
  if (s0.mode === "ask") return onQuestion(s0, text, facts, records, ctx);

  const yn = (): YesNo => {
    const code = yesNo(text);
    // our own yes/no reader decides a weak yes; the AI may only add a clear yes or no where code heard none
    if (code !== null || !facts?.yesNo) return code;
    return facts.yesNo === "no" ? "no" : STRONG.includes(s.step) ? "weak_yes" : "yes";
  };

  const skip = intent === "skip" || !text;
  const h = skip ? { readings: [], noParam: null, ambiguous: false, impossible: null } : readingsIn(text, facts, s0, ctx);
  if (h.ambiguous) return KEEP_ON_UNCLEAR.includes(s0.step) ? unclearReading(s0, text, facts, ctx) : retry(s0, ctx, line(L.ambiguous));
  // every fact in this answer goes into the checklist, whatever question was open (item 3)
  const s = skip ? s0 : takeSide(s0, text, facts);
  // "the meter is broken": the reading is skipped, never asked for (item 4)
  if (!skip && cannotMeasure(text, facts) && (s0.step === "ask_tested" || s0.step === "ask_reading")) return next(s, ctx);
  // a value no meter or pond can give (oxygen 28, 5000 kg of feed): said so, and that value is asked again; the rest
  // of the answer is kept (live testing, fix 2). A number being read back handles its own correction (onConfirm).
  const badFeed = !skip && feedImpossible(text, facts, s0.step);
  if (!skip && (h.impossible || badFeed) && !NO_REJECT_STEPS.includes(s0.step)) return rejectImpossible(s, text, facts, h, badFeed, ctx);

  switch (s.step) {
    case "confirm_pond": {
      const pm = detectPond(text, ctx.ponds);
      if (pm.kind === "one" && pm.id !== s.candidatePondId) return goto({ ...s, candidatePondId: pm.id }, ctx, "confirm_pond");
      const a = yn();
      if (a === null) return unclear(s, ctx);
      if (a === "no") return goto({ ...s, candidatePondId: null }, ctx, "ask_pond");
      return next(withV2(absorb({ ...s, pondId: s.candidatePondId }, text, facts, ctx, h), { pondSure: true }), ctx);
    }
    case "ask_pond": {
      const pm = detectPond(text, ctx.ponds, true);
      const id = pm.kind === "one" ? pm.id : null;
      if (!id) return unclear(s, ctx);
      return next(withV2(absorb({ ...s, pondId: id, candidatePondId: id }, text, facts, ctx, h), { pondSure: true }), ctx);
    }
    case "confirm_feed":
    case "confirm_reading":
      return onConfirm(s, text, yn(), facts, h, ctx);
    case "daily_confirm":
    case "ask_save":
    case "save_retry":
    case "v2_history":
    case "ask_tested":
    case "ask_feed_left": {
      // a reading spoken straight away counts as a yes to "did you test?"
      if (s.step === "ask_tested" && h.readings.length) return next(absorb({ ...s, tested: true }, text, facts, ctx, h), ctx);
      if (s.step === "daily_confirm" && yn() === "no" && (h.readings.length || facts?.feedKg != null)) {
        // "no, 30 kg": the correction replaces what was heard, and it is read back again
        return toDaily(absorb(s, text, facts, ctx, h), ctx);
      }
      const a = skip && s.step === "ask_feed_left" ? "no" : yn();
      // numbers said along the way ("no; I gave 20 kg") are read back next, on an optional question
      const optional = s.step === "v2_history" || s.step === "ask_feed_left";
      const n = optional && !skip ? absorb(s, text, facts, ctx, h) : s;
      // an optional question answered with something else: what was said is taken in, and the question counts as
      // declined, never as a yes
      if (a === null && optional && (h.readings.length || told(facts, text))) return next(n, ctx);
      if (a === null && s !== s0) return next(s, ctx);
      if (a === null) return unclear(s, ctx);
      return onYesNo(n, a, text, facts, ctx, h);
    }
    case "ask_param": {
      const p = detectParam(text) ?? facts?.readings.find((r) => r.param)?.param ?? null;
      return p ? setParam(s, p, ctx) : unclear(s, ctx);
    }
    case "ask_since": {
      const days = facts?.sinceDays ?? detectSinceDays(text);
      return next(absorb({ ...s, since: { text: skip ? "—" : text, days: skip ? null : days } }, text, facts, ctx, h), ctx);
    }
    case "ask_feed": {
      if (skip) return next(s.mode === "daily" ? s : { ...s, feed: { text: text || "—", kg: null } }, ctx);
      const a = absorb(s, text, facts, ctx, h);
      const gotKg = s.mode === "daily" ? v2of(a).daily.feedKg !== null : v2of(a).confirms.some((c) => c.kind === "feed");
      // no number: the farmer's own words are kept, never a guessed amount; but words about something else
      // (the tray, a reading) are not kept as the feed
      const aboutElse = h.readings.length > 0 || detectSincePhrase(text) !== null || (!!facts && (facts.feedLeft !== null || facts.readings.length > 0 || facts.symptoms.some((c) => !s.report?.symptoms.includes(c))));
      return next(gotKg || s.mode === "daily" || aboutElse ? a : { ...a, feed: { text, kg: null } }, ctx);
    }
    case "ask_reading": {
      const redo = v2of(s).redo;
      if (redo) {
        // the reading said again with "point": a bare number is that same reading (oxygen, if oxygen was said)
        const clear = withV2(s, { redo: null, asked: [...new Set([...v2of(s).asked, "reading"])] });
        if (skip || (!h.readings.length && h.noParam === null && yn() === "no")) return next(clear, ctx);
        if (!h.readings.length && h.noParam !== null && redo.param) {
          if (!isPossible(redo.param, h.noParam)) return retry(s, ctx, line(L.impossible));
          const c = readingConfirm(redo.param, h.noParam, null, null, false, ctx);
          const v = v2of(clear);
          return next(s.mode === "daily" ? withV2(clear, { daily: { ...v.daily, readings: [...v.daily.readings, c] } }) : withV2(clear, { confirms: [...v.confirms, c] }), ctx);
        }
        if (h.readings.length) return next(absorb(clear, text, facts, ctx, h), ctx);
        if (h.noParam !== null) return goto({ ...clear, pending: { param: null, value: h.noParam, unit: null } }, ctx, "ask_param");
        return retry(s, ctx, line(L.notUnderstood));
      }
      if (skip) return next(withV2(s, { asked: [...v2of(s).asked, "reading"] }), ctx);
      if (h.impossible && !h.readings.length) return retry(s, ctx, line(L.impossible));
      if (h.noParam !== null && !h.readings.length) {
        // asked for pH (or oxygen) by name: a bare number is that reading
        const want = otherReading(s);
        const pending = { param: null, value: h.noParam, unit: null };
        return want ? setParam({ ...s, pending }, want, ctx) : goto({ ...s, pending }, ctx, "ask_param");
      }
      if (!h.readings.length) {
        if (s.mode === "daily" && yn() === "no") return next(s, ctx);
        if (yn() === "no") return next({ ...s, tested: s.tested ?? false }, ctx);
        return unclear(s, ctx);
      }
      return next(absorb(s, text, facts, ctx, h), ctx);
    }
    case "report":
    default: {
      if (h.impossible && !h.readings.length) return retry(s, ctx, line(L.impossible));
      const a = absorb(s, text, facts, ctx, h);
      if (s.mode === "daily" && !a.pondId && !a.candidatePondId && v2of(a).daily.feedKg === null && !v2of(a).daily.readings.length) return unclear(s, ctx);
      return next(a, ctx);
    }
  }
}

/** Steps where an impossible value is handled by the step itself: a read-back's "no, …" and "which reading?". */
const NO_REJECT_STEPS: Step[] = ["confirm_feed", "confirm_reading", "ask_param"];

/** A feed amount that cannot be right (1000 kg or more in one day): from the AI's checked facts or our own reader. */
function feedImpossible(text: string, facts: CheckedTurn | null, step: Step): boolean {
  let kg = facts?.feedKg ?? null;
  if (kg === null) {
    const f = step === "ask_feed" ? detectFeedKg(text) : null;
    kg = f ? (f.kind === "one" ? f.value : null) : feedPhraseValue(text);
  }
  return kg !== null && (kg < 0 || kg >= 1000);
}

/** "That value is not possible": everything else in the answer is kept, and the impossible value is asked again. */
function rejectImpossible(s: Session, text: string, facts: CheckedTurn | null, h: Heard, badFeed: boolean, ctx: Ctx): Reply {
  const f = facts && badFeed ? { ...facts, feedKg: null } : facts;
  let n = absorb(s, text, f, ctx, h);
  if (!n.pondId && (s.step === "ask_pond" || s.step === "confirm_pond")) {
    const pm = detectPond(text, ctx.ponds, true);
    if (pm.kind === "one") n = withV2({ ...n, pondId: pm.id, candidatePondId: pm.id }, { pondSure: true });
  }
  const v = v2of(n);
  const param = h.impossible;
  // the value rejected, and the one the question was asking for if it was not given: both are asked again
  const keys = [...(param ? ["reading"] : []), ...(badFeed ? ["feed"] : [])];
  if (s.step === "ask_reading" && !h.readings.length) keys.push("reading");
  if (s.step === "ask_feed" && !badFeed && (n.mode === "daily" ? v2of(n).daily.feedKg === null : !v2of(n).confirms.some((c) => c.kind === "feed"))) keys.push("feed");
  const daily = { ...v.daily, feedKg: badFeed ? null : v.daily.feedKg, feedText: badFeed ? null : v.daily.feedText, readings: v.daily.readings.filter((r) => !(r.kind === "reading" && r.param === param)) };
  n = withV2({ ...n, pending: null }, {
    daily,
    confirms: v.confirms.filter((c) => !(badFeed && c.kind === "feed") && !(c.kind === "reading" && c.param === param)),
    asked: v.asked.filter((x) => !keys.includes(x)),
    redo: null,
  });
  return param ? goto(n, ctx, "ask_reading", [line(L.impossible)], "reading") : goto(n, ctx, "ask_feed", [line(L.impossible)], "feed");
}

function setParam(s: Session, param: Param, ctx: Ctx): Reply {
  const value = s.pending?.value ?? null;
  if (value === null) return goto({ ...s, pending: null }, ctx, "ask_reading");
  if (!isPossible(param, value)) return retry({ ...s, step: "ask_reading", pending: null }, ctx, line(L.impossible));
  const c = readingConfirm(param, value, null, null, false, ctx);
  const v = v2of(s);
  const n: Session = s.mode === "daily" ? withV2({ ...s, pending: null }, { daily: { ...v.daily, readings: [...v.daily.readings, c] } }) : withV2({ ...s, pending: null }, { confirms: [...v.confirms, c] });
  return next(n, ctx);
}

// ---------- reading back numbers ----------

function onConfirm(s: Session, text: string, a: YesNo, facts: CheckedTurn | null, h: Heard, ctx: Ctx): Reply {
  const v = v2of(s);
  const [head, ...rest] = v.confirms;
  if (!head) return next(s, ctx);
  if (a === "no") {
    // "no, 2.6": a corrected number for the same item replaces it, and is read back again
    if (head.kind === "feed") {
      const kg = facts?.feedKg ?? (() => {
        const f = detectFeedKg(text);
        return f.kind === "one" && f.value > 0 && f.value < 1000 ? f.value : null;
      })();
      if (kg !== null) return next(withV2(s, { confirms: [{ ...head, kg, text }, ...rest] }), ctx);
      const bad = feedImpossible(text, facts, "ask_feed") ? [line(L.impossible)] : [];
      return goto(withV2(s, { confirms: rest, asked: v.asked.filter((x) => x !== "feed") }), ctx, "ask_feed", bad, "feed");
    }
    const parsed = detectReadings(text).filter((x) => x.value.kind === "one");
    const fixedVal = facts?.readings[0]?.value ?? (parsed.length === 1 ? (parsed[0].value as { value: number }).value : null);
    if (fixedVal !== null && isPossible(head.param, fixedVal)) return next(withV2(s, { confirms: [{ ...head, value: fixedVal }, ...rest] }), ctx);
    // "no, 28": said so, and the reading is asked again (live testing, fix 2)
    return goto(withV2(s, { confirms: rest }), ctx, "ask_reading", fixedVal !== null ? [line(L.impossible)] : [], "reading");
  }
  if (a === null) return unclear(s, ctx);
  if (a === "weak_yes") return retry(s, ctx, line(L.needClearYes));
  // a clear yes: the number is confirmed
  if (head.kind === "feed") return next(withV2({ ...s, feed: { text: head.text, kg: head.kg } }, { confirms: rest }), ctx, [line(L.noted)]);
  const confirmed: ConfirmedReading = { param: head.param, value: head.value, unit: head.unit, takenAt: head.takenAt ?? ctx.now };
  let n: Session = withV2({ ...s, readings: [...s.readings, confirmed], tested: true }, { confirms: rest, times: [...v.times, { time: head.time, yesterday: head.yesterday }] });
  if (head.param === "do") {
    if (doStatus(head.value, head.unit) === "low") return urgent(n, ctx);
    if (!v2of(n).verdictSaid) {
      // the verdict is known now (a problem and oxygen 4 or more): it is said at once
      n = withV2(n, { verdict: "watch", verdictSaid: true });
      return next(n, ctx, [line(L.noted), V.watchDo()]);
    }
  }
  // pH (the second verified rule): said at once, outside or within MPEDA's range; never urgent (finale, item 8).
  // With oxygen already in (and not low), the two are said together before "shall I save?" (toSave).
  if (head.param === "ph") return next(n, ctx, [line(L.noted), ...(oxygenOf(n) ? [] : [phLine(head.value)])]);
  return next(n, ctx, [line(L.noted)]);
}

/** Oxygen known for this report: confirmed now, or measured in the last few hours (the records). */
function oxygenOf(s: Session): { value: number; unit: Unit } | null {
  const r = [...s.readings].reverse().find((x) => x.param === "do");
  return r ?? v2of(s).recordDo;
}
const phOf = (s: Session) => [...s.readings].reverse().find((x) => x.param === "ph") ?? null;

/**
 * After a problem report, the two verified rules go together: with oxygen in (and not low), pH is asked for; with
 * pH in, oxygen is asked for. Null when both are in, or neither (the first reading is asked as before).
 */
export function otherReading(s: Session): Param | null {
  if (s.mode !== "emergency") return null;
  const hasDo = !!oxygenOf(s);
  const hasPh = !!phOf(s);
  return hasDo && !hasPh ? "ph" : hasPh && !hasDo ? "do" : null;
}

/** A confirmed pH, by MPEDA's range: outside ("confirm with your technician") or within. */
const phLine = (value: number) => (phStatus(value) === "ph_outside" ? PH.outside() : PH.inside());

/** Confirmed oxygen below 4 mg/L: the warning at once, then straight to "shall I save?" (the user's choice 3). */
function urgent(s: Session, ctx: Ctx, before: Line[] = []): Reply {
  const n = withV2({ ...s, guidance: guidanceOf(s) }, { verdict: "urgent", verdictSaid: true, confirms: [] });
  return goto(n, ctx, "ask_save", [...before, ...urgentLines()]);
}

function guidanceOf(s: Session) {
  const v = v2of(s);
  const symptoms = [...(s.report?.symptoms ?? [])];
  if (v.feedLeft && !symptoms.includes("leftover_feed")) symptoms.push("leftover_feed");
  const record = v.recordDo && !s.readings.some((r) => r.param === "do") ? [{ param: "do" as Param, value: v.recordDo.value, unit: v.recordDo.unit, takenAt: v.recordDo.takenAt }] : [];
  return buildGuidance({ reportText: s.report?.text ?? null, symptoms, sinceText: s.since?.text ?? null, feedKg: s.feed?.kg ?? null, feedText: s.feed?.text ?? null, readings: [...s.readings, ...record] });
}

// ---------- the checklist: what is still needed ----------

/** What the app still needs, in order (sent to the AI so it knows what to listen for). */
export function needsOf(s: Session): Need[] {
  const v = v2of(s);
  if (s.mode === "followup") return s.step === "fu_feeding" ? ["feeding", "reading"] : s.step === "fu_measured" ? ["reading"] : ["yes_no"];
  if (s.mode === "aftercall") return s.step === "ac_step" || s.step === "ac_more" ? ["advice"] : ["yes_no"];
  if (s.mode === "ask" || s.step === "home") return s.step === "home" ? ["what_happened", "pond"] : ["question"];
  if (YES_NO.includes(s.step)) return ["yes_no"];
  const out: Need[] = [];
  if (!s.pondId) out.push("pond");
  if (s.mode === "daily") {
    if (v.daily.feedKg === null && !v.recordFeed) out.push("feed");
    if (!v.daily.readings.length) out.push("reading");
    return out;
  }
  if (!s.report) out.push("what_happened");
  if (!s.since) out.push("since");
  if (!s.feed && !v.recordFeed) out.push("feed");
  if (needFeedLeft(s)) out.push("feed_left");
  if (s.tested === null && !v.recordDo) out.push("tested");
  if (!s.readings.some((r) => r.param === "do") && !v.recordDo) out.push("reading");
  return out;
}

const needFeedLeft = (s: Session) => v2of(s).feedLeft === null && !!s.report?.symptoms.some((c) => FEEDING.includes(c));

/** Today's records: feed already logged today, and oxygen measured in the last few hours, are not asked again. */
function fromRecords(s: Session, ctx: Ctx): { s: Session; say: Line[] } {
  const v = v2of(s);
  const pond = pondOf(ctx, s.pondId);
  if (!pond || v.asked.includes("records")) return { s, say: [] };
  const say: Line[] = [];
  let recordDo = v.recordDo;
  let recordFeed = v.recordFeed;
  const feed = pond.lastFeed;
  if (feed && feed.date === ctx.today && !s.feed && !(s.mode === "daily" && v.daily.feedKg !== null) && !v.confirms.some((c) => c.kind === "feed")) {
    recordFeed = true;
    say.push(recordFeedToday(feed.qtyKg));
  }
  const d = pond.lastDo;
  const age = d ? Date.parse(ctx.now) - Date.parse(d.takenAt) : Infinity;
  if (s.mode !== "daily" && d && d.param === "do" && age >= 0 && age <= RECORD_DO_MAX_AGE_MS && !s.readings.some((r) => r.param === "do") && !v.confirms.some((c) => c.kind === "reading" && c.param === "do")) {
    recordDo = { value: d.value, unit: d.unit, takenAt: d.takenAt };
    say.push(recordDoToday(d.value, d.unit, d.takenAt, ctx.today));
  }
  return { s: withV2(s, { recordDo, recordFeed, asked: [...v.asked, "records"] }), say };
}

/** Decide the next thing to say: a read-back, the verdict, or the first missing fact. Never a question asked before. */
function next(s0: Session, ctx: Ctx, before: Line[] = []): Reply {
  let s = s0;
  const v = v2of(s);
  // 0. a reading that was not clear: asked again before anything else (testing, item 1)
  if (v.redo) return goto(s, ctx, "ask_reading", before);
  // 1. a number waiting to be read back
  if (v.confirms.length) {
    if (!s.pondId) return askPond(s, ctx, before);
    const head = v.confirms[0];
    return goto(s, ctx, head.kind === "feed" ? "confirm_feed" : "confirm_reading", before);
  }
  // 2. the pond: confirmed only when it is unclear
  if (!s.pondId) return askPond(s, ctx, before);
  // 3. what the records already show
  const rec = fromRecords(s, ctx);
  s = rec.s;
  before = [...before, ...rec.say];
  if (s.mode === "daily") return nextDaily(s, ctx, before);
  const w = v2of(s);
  // a low reading already saved today: "today's oxygen is already in the records" with its value, then the warning
  // (testing, round 4, item 5)
  if (w.recordDo && doStatus(w.recordDo.value, w.recordDo.unit) === "low" && !w.verdictSaid) return urgent(s, ctx, before);
  // prawns dying or at the edge, and no oxygen reading yet: the oxygen reading is asked first, before the history
  // line, since when and feed (testing, round 4, item 2)
  const hasDo0 = s.readings.some((r) => r.param === "do") || !!w.recordDo;
  const danger = !!s.report?.symptoms.some((c) => DANGER.includes(c));
  if (danger && !hasDo0 && s.tested !== false && !w.asked.includes("reading") && !w.asked.includes("tested")) {
    const n = withV2({ ...s, step: "ask_reading", failures: 0 }, { asked: [...w.asked, "tested", "reading"] });
    return out(n, ctx, [...before, line(L.measureNow)]);
  }
  // 4. the one-line history, once (the AI looks for a similar past incident)
  if (!w.historyDone && ctx.brain && s.report) {
    const payload = { pondId: s.pondId!, text: s.report.text, symptoms: s.report.symptoms };
    return { ...out(withV2({ ...s, step: "recalling", failures: 0 }, { historyDone: true }), ctx, before), effect: { type: "find_incident", payload } };
  }
  const ask = (step: Step, mark: string) => goto(s, ctx, step, before, mark);
  const asked = (m: string) => w.asked.includes(m);
  if (!s.report && !asked("report")) return ask("report", "report");
  if (!s.since && !asked("since")) return ask("ask_since", "since");
  if (!s.feed && !w.recordFeed && !asked("feed")) return ask("ask_feed", "feed");
  if (needFeedLeft(s) && !asked("feed_left")) return ask("ask_feed_left", "feed_left");
  const hasDo = s.readings.some((r) => r.param === "do") || !!w.recordDo;
  if (s.tested === null && !hasDo && !asked("tested")) return ask("ask_tested", "tested");
  // the other reading (pH after oxygen, oxygen after pH), asked once; "later" or "no" moves on
  const want = otherReading(s);
  const askReading = (marks: string[]) => goto(withV2(s, { asked: [...new Set([...w.asked, ...marks])] }), ctx, "ask_reading", before);
  if (s.tested && !hasDo && !asked("reading")) return askReading(["reading", ...(want ? [want] : [])]);
  if (s.tested !== false && want && !asked(want)) return askReading(["reading", want]);
  return toSave(s, ctx, before);
}

function askPond(s: Session, ctx: Ctx, before: Line[]): Reply {
  if (s.candidatePondId && pondOf(ctx, s.candidatePondId)) return goto(s, ctx, "confirm_pond", before);
  if (ctx.ponds.length === 1) return goto({ ...s, candidatePondId: ctx.ponds[0].id }, ctx, "confirm_pond", before);
  return goto(s, ctx, "ask_pond", before);
}

/** Everything is known: the verdict (if not said yet), what to do next, then "shall I save?". */
function toSave(s: Session, ctx: Ctx, before: Line[]): Reply {
  const v = v2of(s);
  const g = guidanceOf(s);
  const hasDo = s.readings.some((r) => r.param === "do") || !!v.recordDo;
  const say: Line[] = [...before];
  let n = withV2({ ...s, guidance: g }, {});
  if (!v.verdictSaid) {
    say.push(hasDo ? V.watchDo() : V.watchNone());
    n = withV2(n, { verdict: "watch", verdictSaid: true });
  }
  // oxygen and pH, said together (oxygen is not low here: low oxygen goes to urgent() and never reaches this)
  const ox = oxygenOf(s);
  const ph = phOf(s);
  if (s.mode === "emergency" && ox && doStatus(ox.value, ox.unit) !== "low") {
    say.push(!ph ? V.phNotMeasured() : phStatus(ph.value) === "ph_inside" ? V.bothInRange() : V.doOkPhOutside());
  } else if (s.mode === "emergency" && !ox && ph) say.push(phLine(ph.value));
  say.push(line(L.nextHead), ...g.next);
  return goto(n, ctx, "ask_save", say);
}

// ---------- the daily entry ----------

function nextDaily(s: Session, ctx: Ctx, before: Line[]): Reply {
  const v = v2of(s);
  if (v.daily.feedKg === null && !v.recordFeed && !v.asked.includes("feed")) return goto(s, ctx, "ask_feed", before, "feed");
  if (!v.daily.readings.length && !v.asked.includes("reading")) return goto(s, ctx, "ask_reading", before, "reading");
  return toDaily(s, ctx, before);
}

function toDaily(s: Session, ctx: Ctx, before: Line[] = []): Reply {
  const v = v2of(s);
  if (!s.pondId) return askPond(s, ctx, before);
  if (v.daily.feedKg === null && !v.daily.readings.length) return out({ ...s, step: "done", outcome: "not_saved" }, ctx, [...before, V.dailyNothing(), line(L.notSaved)]);
  return goto(s, ctx, "daily_confirm", before);
}

// ---------- yes and no ----------

function onYesNo(s: Session, a: "yes" | "weak_yes" | "no", text: string, facts: CheckedTurn | null, ctx: Ctx, h?: Heard): Reply {
  if (s.step === "confirm_feed" || s.step === "confirm_reading") return onConfirm(s, text, a, facts, h ?? { readings: [], noParam: null, ambiguous: false, impossible: null }, ctx);
  if (a === "weak_yes" && STRONG.includes(s.step)) return retry(s, ctx, line(L.needClearYes));
  const yes = a !== "no";
  const v = v2of(s);
  switch (s.step) {
    case "confirm_pond":
      if (!yes) return goto({ ...s, candidatePondId: null }, ctx, "ask_pond");
      return next(withV2({ ...s, pondId: s.candidatePondId }, { pondSure: true }), ctx);
    case "ask_tested":
      if (yes) return next({ ...s, tested: true }, ctx);
      // "please measure now and tell me the value, or say later" asks the question itself
      return out(withV2({ ...s, tested: false, step: "ask_reading", failures: 0 }, { asked: [...v.asked, "reading"] }), ctx, [line(L.measureNow)]);
    case "ask_feed_left":
      return next(withV2(s, { feedLeft: yes }), ctx, [line(L.heardOk)]);
    case "v2_history": {
      const inc = v.incident;
      const incPond = inc ? pondOf(ctx, inc.pondId) : null;
      const lines = yes && inc && incPond && s.pondId ? recallIncident(inc, incPond, s.pondId, ctx.today) : [line(L.heardOk)];
      return next(withV2({ ...s, recalled: yes && inc ? inc.id : null }, {}), ctx, lines);
    }
    case "daily_confirm": {
      if (!yes) return out({ ...s, step: "done", outcome: "not_saved", failures: 0 }, ctx, [line(L.notSaved)]);
      const pondId = s.pondId!;
      const readings: ConfirmedReading[] = v.daily.readings.flatMap((r) => (r.kind === "reading" ? [{ param: r.param, value: r.value, unit: r.unit, takenAt: r.takenAt ?? ctx.now }] : []));
      const dos = readings.filter((r) => r.param === "do");
      const low = dos.some((r) => doStatus(r.value, r.unit) === "low");
      const phs = readings.filter((r) => r.param === "ph");
      const phOut = phs.some((r) => phStatus(r.value) === "ph_outside");
      // the verdict, as soon as the numbers are confirmed: urgent, nothing urgent, or no oxygen reading
      // with no oxygen reading a routine entry has no verdict: it is just saved (testing, item 6)
      // pH: its line (outside or within MPEDA's range), and "watch" when it is outside; low oxygen alone decides
      // urgent (finale, item 8)
      const verdict: Line[] = [
        ...(low ? urgentLines() : dos.length ? [V.calm()] : []),
        ...phs.map((r) => phLine(r.value)),
        ...(phOut && !low ? [V.watchPh()] : []),
      ];
      const n = withV2({ ...s, readings, step: "saving", failures: 0 }, { verdict: low ? "urgent" : phOut ? "watch" : dos.length ? "calm" : null, verdictSaid: true });
      const feed = v.daily.feedKg !== null ? { text: v.daily.feedText ?? "", kg: v.daily.feedKg } : null;
      return out(n, ctx, [...verdict, line(L.saving)], { type: "save_daily", payload: { pondId, feed, readings } });
    }
    case "ask_save":
    case "save_retry": {
      if (!yes) return out({ ...s, step: "done", outcome: "not_saved", failures: 0 }, ctx, [line(L.notSaved)]);
      const symptoms = [...(s.report?.symptoms ?? [])];
      if (v.feedLeft && !symptoms.includes("leftover_feed")) symptoms.push("leftover_feed");
      const report = s.report ? { text: s.report.text, symptoms: SYMPTOMS.map((x) => x.code).filter((c) => symptoms.includes(c)) } : null;
      const effect: Effect = { type: "save_session", payload: { pondId: s.pondId!, report, since: s.since, feed: s.feed, tested: s.tested, readings: s.readings, feedLeft: v.feedLeft } };
      return out({ ...s, step: "saving", failures: 0 }, ctx, [line(L.saving)], effect);
    }
    default:
      return out(s, ctx, prompt(s, ctx));
  }
}

// ---------- the one-line history ----------

function onIncident(s: Session, inc: Incident | null, ctx: Ctx): Reply {
  if (s.step !== "recalling") return out(s, ctx, []);
  const incPond = inc ? pondOf(ctx, inc.pondId) : null;
  // an incident on a pond this farmer does not have is never read out
  if (!inc || !incPond || !s.pondId) return next({ ...s, step: "report" }, ctx);
  const n = withV2({ ...s, step: "v2_history" }, { incident: inc });
  return goto(n, ctx, "v2_history", [historyShort(incPond, inc.pondId === s.pondId, inc.openedAt, ctx.today)]);
}

// ---------- the Home open mic ----------

function fromHome(s: Session, text: string, facts: CheckedTurn | null, records: AskRecord[], ctx: Ctx): Reply {
  // a greeting or "what can you do?": one fixed line on what the app does, then the opening question again; never
  // "which pond?" (testing, round 4, item 4)
  if (isSmallTalk(text, facts, ctx)) return out({ ...s, failures: 0 }, ctx, [V.homeHelp(), V.homeOpen()]);
  const kind = facts?.kind ?? "problem";
  if (kind === "question") return onQuestion({ ...s, mode: "ask", step: "ask_q" }, text, facts, records, ctx);
  if (kind === "technician") {
    // the technician's words are stored exactly as said, in After the call (the old engine, unchanged)
    const pm = detectPond(text, ctx.ponds);
    const pondId = pm.kind === "one" ? pm.id : null;
    const pieces = facts ? checkSteps(facts.steps, text) : null;
    const first = startOld(ctx, { mode: "aftercall", pondId });
    const ac: Session = { ...first.session, v2: { ...freshV2(), techText: pondId ? null : text, techSteps: pondId ? null : pieces } };
    if (pondId) {
      const r = takeTech(ac, text, pieces, ctx);
      return { ...r, say: [V.toTechnician(), ...r.say] };
    }
    return { ...first, session: ac, say: [V.toTechnician(), ...first.say] };
  }
  const mode: Mode = kind === "daily" ? "daily" : "emergency";
  const n: Session = { ...s, mode, step: "report" };
  const h = readingsIn(text, facts, n, ctx);
  if (h.ambiguous) return unclearReading(n, text, facts, ctx);
  // an impossible value in the first answer at the Home mic: said so and asked again, as at any step (fix 2)
  const badFeed = feedImpossible(text, facts, "report");
  if (h.impossible || badFeed) return rejectImpossible(takeSide(n, text, facts), text, facts, h, badFeed, ctx);
  return next(takeSide(absorb(n, text, facts, ctx, h), text, facts), ctx);
}

/** Greetings, and questions about the app itself, read by code (whole words only). */
const GREETINGS = ["నమస్కారం", "నమస్కారమండి", "నమస్తే", "నమస్తేండి", "హలో", "హాయ్", "బాగున్నారా", "hello", "hi", "namaskaram", "namaste"];
const ABOUT_APP = [
  "ఏం చేయగలవు", "ఏమి చేయగలవు", "ఏం చేస్తావు", "ఏమి చేస్తావు", "ఏం చేయగలరు", "ఏమి చేయగలరు", "ఏం చేస్తారు", "ఏమి చేస్తారు",
  "నువ్వు ఎవరు", "మీరు ఎవరు", "ఎలా పని చేస్తుంది", "what can you do", "who are you", "how does this work", "what do you do",
];
const hasWords = (norm: string, ws: string[]) => ws.some((w) => ` ${norm} `.includes(` ${normalize(w)} `));
/**
 * Small talk at the Home mic: a greeting or a question about the app, with nothing about a pond in it (no pond, no
 * sign, no number). Code's own words decide; the AI's "nothing to note" counts too, when nothing at all was told.
 */
function isSmallTalk(text: string, facts: CheckedTurn | null, ctx: Ctx): boolean {
  const norm = normalize(text);
  const aboutPond = detectPond(text, ctx.ponds).kind !== "none" || detectSymptoms(text).length > 0 || detectReadings(text).some((h) => h.value.kind !== "none") || !!facts?.pond || h0(facts) || facts?.tested != null;
  if (aboutPond) return false;
  const about = hasWords(norm, ABOUT_APP);
  // a real question about the ponds is answered; only a question about the app itself gets the fixed line
  if (facts?.kind === "question") return about;
  if (facts && facts.kind !== "none") return false;
  return about || hasWords(norm, GREETINGS) || facts?.kind === "none";
}

/** Where an unclear reading inside a longer answer keeps everything else that was said (testing, item 1). */
const KEEP_ON_UNCLEAR: Step[] = ["report", "ask_pond", "ask_since", "ask_feed", "ask_feed_left", "ask_tested", "ask_reading", "v2_history"];

/**
 * A reading said so it could be read two ways ("ఆక్సిజన్ రెండు ఎనిమిది": 2.8 or 28). Nothing else is lost: the pond,
 * the signs and every other fact in the sentence are kept, and only the reading is asked for again, with "point",
 * before the history line and every other question. Code never guesses which number was meant.
 */
function unclearReading(s: Session, text: string, facts: CheckedTurn | null, ctx: Ctx): Reply {
  // asked again and still unclear: the same "say it with point" line, once
  if (v2of(s).redo) return out({ ...s, failures: s.failures + 1 }, ctx, prompt(s, ctx));
  const hit = detectReadings(text).find((x) => x.value.kind === "ambiguous" && x.value.reason === "split_digits");
  const rest = facts ? { ...facts, readings: [] } : null;
  const none: Heard = { readings: [], noParam: null, ambiguous: false, impossible: null };
  let n = takeSide(absorb(s, text, rest, ctx, none), text, rest);
  if (s.step === "ask_pond" && !n.pondId) {
    const pm = detectPond(text, ctx.ponds, true);
    if (pm.kind === "one") n = withV2({ ...n, pondId: pm.id, candidatePondId: pm.id }, { pondSure: true });
  }
  // a reading was taken, so "did you test?" is answered
  n = withV2({ ...n, tested: true, failures: 0 }, { redo: { param: hit?.param ?? null } });
  return next(n, ctx);
}

// ---------- After the call, with brain v2: the advice in steps (item 10) ----------

/**
 * After the call with brain v2 on: the old flow, except that advice the AI split into steps (each an exact piece of
 * the farmer's words, checked by code) is read back and saved one step at a time, and only a step that names a
 * medicine, a quantity or a dose is flagged. The words said at the Home mic are used once the pond is chosen.
 */
export function stepAftercallV2(s: Session, input: Input, ctx: Ctx): Reply {
  const t = s.v2?.techText;
  if (t) {
    const r = stepOld(s, input, ctx);
    if (r.session.step !== "ac_step") return r;
    const r2 = takeTech(withV2(r.session, { techText: null, techSteps: null }), t, s.v2?.techSteps ?? null, ctx);
    return { ...r2, say: [...r.say.filter((l) => l.id !== L.acFirst), ...r2.say] };
  }
  if (input.type === "save_result" && s.step === "saving") {
    const queue = v2of(s).techQueue ?? [];
    const r = stepOld(s, input, ctx);
    if (!input.ok || !queue.length || r.session.step !== "ac_more") return r;
    // the next step of the same advice, without "did the technician say anything else?"
    const [head, ...rest] = queue;
    const r2 = takeTech(withV2(r.session, { techQueue: rest }), head, null, ctx, true);
    return { ...r2, say: [...r.say.filter((l) => l.id !== L.acMore), ...r2.say] };
  }
  if (input.type === "heard") {
    const text = input.text.trim();
    const newAdvice = s.step === "ac_step" || (s.step === "ac_more" && yesNo(text) === null && normalize(text).split(" ").length >= 2);
    // the technician's words may name a medicine: they are stored as said, and flagged
    const intent = detectIntent(text);
    if (newAdvice && !isThatsAll(text) && (intent === null || intent === "medical")) {
      const { facts, rules } = readFacts(input, text, ctx);
      const pieces = facts ? checkSteps(facts.steps, text, rules) : null;
      if (pieces) return { ...takeTech(s, text, pieces, ctx), turnTrace: { facts, rules, by: "model" } };
      if (facts) return { ...stepOld(s, { type: "heard", text }, ctx), turnTrace: { facts, rules, by: "model" } };
    }
  }
  return stepOld(s, input, ctx);
}

/** One piece of advice to read back (`single`), or the farmer's words split into pieces; no pieces: the old way. */
function takeTech(s: Session, text: string, pieces: string[] | null, ctx: Ctx, single = false): Reply {
  if (!single && !pieces) return stepOld({ ...s, step: "ac_step" }, { type: "heard", text }, ctx);
  const [first, ...rest] = single ? [text] : pieces!;
  const kind = classifyTechStep(first);
  const n = withV2({ ...s, tech: { text: first, kind }, step: "ac_confirm", failures: 0 }, single ? {} : { techQueue: rest });
  const say = [...(single ? [] : [techCount(pieces!.length)]), ...(kind === "medicine" ? [line(L.acMedicine)] : []), ...promptOld(n, ctx)];
  return { session: n, say, buttons: [], listen: true, effect: null };
}

/** Kept for older callers: After the call reached from Home. */
export const stepAftercallFromHome = stepAftercallV2;

// ---------- the follow-up check-in, with brain v2 (item 9) ----------

/**
 * The follow-up with brain v2 on: the old flow, with one AI call per answer. A reading said along the way ("eating
 * well now, oxygen 5.2 this morning") is read back in place of "have you measured again?", and "not measured" or
 * "the meter is broken" skips that question. Feeding in the farmer's own words is read as before.
 */
function stepFollowupV2(s: Session, input: Input, ctx: Ctx): Reply {
  return followupLow(s, followupTurn(s, input, ctx), ctx);
}

/**
 * Oxygen below 4 confirmed in the follow-up: the urgent warning at once, then straight to "shall I save?", as in the
 * report (testing, round 4, item 3). Readings still waiting to be read back are not asked, as in the report.
 */
function followupLow(s: Session, r: Reply, ctx: Ctx): Reply {
  const fresh = r.session.readings.slice(s.readings.length);
  const low = fresh.some((x) => x.param === "do" && doStatus(x.value, x.unit) === "low");
  if (r.session.mode !== "followup" || !low || r.session.step === "ask_save" || r.session.step === "saving") return r;
  const fin = stepOld({ ...r.session, step: "ask_more", pending: null, queue: [], failures: 0 }, { type: "tap", value: "no" }, ctx);
  if (fin.session.step !== "ask_save") return r;
  return { ...fin, session: withV2(fin.session, { verdict: "urgent", verdictSaid: true }), say: [...urgentLines(), line(L.qFuSave)], turnTrace: r.turnTrace };
}

function followupTurn(s: Session, input: Input, ctx: Ctx): Reply {
  // "any other reading?" answered "ఇంకేమీ లేదు", "ఇంకేం లేదు" or "అంతే": a no (testing, round 4, item 3)
  if (input.type === "heard" && s.step === "ask_more" && isThatsAll(input.text)) {
    const { facts, rules } = readFacts(input, input.text.trim(), ctx);
    return { ...afterFollowup(stepOld(s, { type: "tap", value: "no" }, ctx), ctx, []), turnTrace: { facts, rules, by: facts ? "model" : "parser" } };
  }
  if (input.type !== "heard") return afterFollowup(stepOld(s, input, ctx), ctx, []);
  const text = input.text.trim();
  const intent = detectIntent(text);
  if (!normalize(text) || intent) return afterFollowup(stepOld(s, input, ctx), ctx, []);
  const { facts, rules } = readFacts(input, text, ctx);
  const trace = { facts, rules, by: (facts ? "model" : "parser") as "model" | "parser" };
  if (!facts) return { ...afterFollowup(stepOld(s, input, ctx), ctx, []), turnTrace: trace };
  const FU = ["fu_feeding", "fu_helped", "fu_measured"];
  let n = s;
  let h: Heard = { readings: [], noParam: null, ambiguous: false, impossible: null };
  if (FU.includes(s.step)) {
    h = readingsIn(text, facts, s, ctx);
    if (h.ambiguous) return { session: { ...s, failures: s.failures + 1 }, say: [line(L.ambiguous), ...promptOld(s, ctx)], buttons: [], listen: true, effect: null, turnTrace: trace };
    const v = v2of(s);
    const noMeasure = cannotMeasure(text, facts) || (facts.tested === false && !h.readings.length);
    n = withV2(s, { confirms: [...v.confirms, ...h.readings], asked: noMeasure ? [...new Set([...v.asked, "reading"])] : v.asked });
  }
  const link = facts.link ? [plain("v2_link", facts.link.te, facts.link.en)] : [];
  // "have you measured again?" is already answered: go straight on
  if (s.step === "fu_measured" && (h.readings.length || v2of(n).asked.includes("reading"))) {
    return { ...afterFollowup({ session: n, say: [], buttons: [], listen: true, effect: null }, ctx, link), turnTrace: trace };
  }
  // feeding in the farmer's own words is read by code first; else a sign of not eating, or the AI's yes or no
  let answer: Input = { type: "heard", text };
  if (s.step === "fu_feeding" && !detectFeeding(text)) {
    const off = facts.symptoms.some((c) => FEEDING.includes(c));
    const a = yesNo(text) ?? (off ? "no" : facts.yesNo);
    if (a === "yes" || a === "no") answer = { type: "tap", value: a };
  }
  const r = stepOld(n, answer, ctx);
  const told = s.step === "fu_feeding" || h0(facts);
  return { ...afterFollowup(r, ctx, told && !r.say.some((l) => RETRY_IDS.includes(l.id)) ? link : []), turnTrace: trace };
}

/** Where the old flow would ask "have you measured again?", what was already said answers it. */
/** The follow-up's own acknowledgements of what the farmer said. */
const FU_ACKS = [...ACKS, "fu_improved", "fu_not_improved", "heard_ok"];

function afterFollowup(r: Reply, ctx: Ctx, link: Line[]): Reply {
  let out = r;
  if (r.session.step === "fu_measured") {
    const v = v2of(r.session);
    const readings = v.confirms.filter((c): c is Extract<V2Confirm, { kind: "reading" }> => c.kind === "reading");
    const before = r.say.filter((l) => l.id !== L.qFuMeasured);
    if (readings.length) {
      const toPending = (c: (typeof readings)[number]) => ({ param: c.param, value: c.value, unit: c.unit, ...(c.takenAt ? { at: c.takenAt } : {}) });
      const [head, ...rest] = readings;
      const n = withV2({ ...r.session, step: "confirm_reading", pending: toPending(head), queue: rest.map(toPending), failures: 0 }, { confirms: [] });
      // read back with the time of day the farmer gave ("this morning"), as in the rest of brain v2
      const pond = pondOf(ctx, n.pondId);
      const ask = pond ? [confirmReadingV2(pond, head.param, head.value, head.unit, head.time, head.yesterday)] : promptOld(n, ctx);
      out = { ...r, session: n, say: [...before, ...ask], buttons: [], listen: true, effect: null };
    } else if (v.asked.includes("reading")) {
      const fin = stepOld(r.session, { type: "tap", value: "no" }, ctx);
      out = { ...fin, say: [...before, ...fin.say] };
    }
  }
  const urgentNow = out.say.some((l) => l.tone === "urgent");
  // one acknowledgement only: the AI's linking sentence, or code's own ("Feeding has improved", "Okay, noted"),
  // never both (testing, round 3, item 8)
  const codeAck = out.say.some((l) => FU_ACKS.includes(l.id));
  return { ...out, say: oneAck(urgentNow || codeAck ? out.say : [...link, ...out.say]) };
}

// ---------- questions ----------

const THATS_ALL = ["అంతే", "అంతేనండి", "అయిపోయింది", "ఇంకేం లేదు", "ఇంకేమీ లేదు", "ఇంకేమి లేదు", "ఇంకా ఏమీ లేదు", "ఇంకేం లేదండి", "ఇంకేమీ లేదండి", "thats all", "that is all", "nothing else"];
/** "That's all": the end of the questions, decided by code. */
export const isThatsAll = (text: string) => isOnlyPhrase(text, THATS_ALL) || saysThatsAllEn(text);

function onQuestion(s: Session, text: string, facts: CheckedTurn | null, records: AskRecord[], ctx: Ctx): Reply {
  if (isThatsAll(text)) return out({ ...s, step: "done" }, ctx, [M.askDone()]);
  if (!facts) {
    // no AI answer: the old lookup (which needs the AI too; on failure it says so)
    const pm = detectPond(text, ctx.ponds);
    const question = { text, pondId: pm.kind === "one" ? pm.id : s.pondId };
    return { ...out({ ...s, step: "asking", question, failures: 0 }, ctx, []), effect: { type: "ask_records", payload: question } };
  }
  const back: Session = { ...s, mode: "ask", step: "ask_q", failures: 0, v2: v2of(s) };
  if (facts.kind !== "question" || !facts.question) return out(back, ctx, [M.askNotPonds(), M.askMore()]);
  const lines = answerLines(facts.question, records, text, ctx);
  return out(back, ctx, [...lines, M.askMore()]);
}
