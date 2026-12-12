// The conversation is a deterministic state machine. Program logic alone decides step order, number
// parsing, units, thresholds, confirmation and saving. Same session + same input → same reply.

import type { Concern, Param, PondOverview, Unit } from "../types.ts";
import { isPossible, UNITS_FOR } from "../safety.ts";
import { detectFeedKg, detectFeeding, detectIntent, detectParam, detectPond, detectReadings, detectSinceDays, detectSymptoms, detectUnit, isOnlyPhrase, saysThatsAllEn, withoutMedicalRequest, yesNo, type HeardReading, type PondMatch, type YesNo } from "../nlu/understand.ts";
import { SYMPTOMS } from "../nlu/lexicon.ts";
import { normalize } from "../nlu/text.ts";
import { refusesMedical, withRefusal } from "../brain/medical.ts";
import { checkUnderstood, combineYesNo, parseUnderstood, type RuleCode, type Understood } from "../brain/understanding.ts";
import { askAnswer, M, recallIncident, type AskResult, type Incident } from "../brain/memory.ts";
import { L, PARAM_EN, checklistAsk, techReadback, confirmFeed, confirmPond, confirmReading, followupIntro, fuOpenNoDo, heardReading, line, paramTe, plain, recall, whichPond, type Line } from "../speech/lines.ts";
import { buildGuidance, followupCloses, type ConfirmedReading, type Guidance } from "./guidance.ts";
import { classifyTechStep, type TechStepKind } from "./aftercall.ts";

export type Step =
  | "report" | "confirm_pond" | "ask_pond" | "ask_since" | "ask_feed" | "confirm_feed" | "ask_tested"
  | "ask_reading" | "ask_param" | "ask_unit" | "confirm_reading" | "ask_more" | "ask_save" | "saving" | "save_retry"
  | "fu_feeding" | "fu_measured" | "ac_step" | "ac_confirm" | "ac_more" | "cl_item" | "done"
  // AI brain only (never reached without a key): waiting for a past-incident recall, "did that help?",
  // and "Ask about my ponds" (the question, then waiting for the answer).
  | "recalling" | "fu_helped" | "ask_q" | "asking"
  // Brain v2 only (shared/engine/brainflow.ts; never reached by this engine): the Home open mic, the feed left in
  // the tray, "shall I read what the technician said then?", and the daily entry's one read-back.
  | "home" | "ask_feed_left" | "v2_history" | "daily_confirm";

export interface PendingReading {
  param: Param | null;
  value: number | null;
  unit: Unit | null;
  /** When the reading was read back for confirmation. The time spoken is the time saved. */
  at?: string;
}

export interface Session {
  mode: Mode;
  step: Step;
  pondId: string | null;
  candidatePondId: string | null;
  report: { text: string; symptoms: string[] } | null;
  since: { text: string; days: number | null } | null;
  feed: { text: string; kg: number | null } | null;
  pendingFeedKg: number | null;
  tested: boolean | null;
  pending: PendingReading | null;
  queue: PendingReading[];
  readings: ConfirmedReading[];
  failures: number;
  concernId: number | null;
  feedingImproved: boolean | null;
  guidance: Guidance | null;
  savedId: number | null;
  outcome: "saved" | "not_saved" | "cancelled" | null;
  /** After the call: the step being confirmed, and how many were saved. */
  tech: { text: string; kind: TechStepKind } | null;
  techSaved: number;
  /** Checklist mode: open tasks and the one being asked about. */
  checklist: ChecklistItem[];
  clIndex: number;
  /** The past incident recalled in this emergency, if any. */
  recalled: number | null;
  /** Follow-up: ask "did the technician's steps help?" (AI brain on, and that concern has technician steps). */
  askHelped: boolean;
  helped: boolean | null;
  /** Ask about my ponds: the question being answered, and the pond it names (or the screen's pond). */
  question: { text: string; pondId: string | null } | null;
  /** Brain v2 only: the checklist of facts and what has been asked. Absent in the old flow. */
  v2?: V2State;
}

/** "daily" and "home" are brain v2 only: the daily entry, and the Home open mic before it knows what was said. */
export type Mode = "emergency" | "followup" | "aftercall" | "checklist" | "ask" | "daily" | "home";

/** Brain v2: one number waiting to be read back. */
export type V2Confirm =
  | { kind: "feed"; kg: number; text: string }
  | { kind: "reading"; param: Param; value: number; unit: Unit; time: import("../brain/turn.ts").TimeOfDay | null; yesterday: boolean; takenAt: string | null };

export interface V2State {
  /** The pond came from the farmer's own words, read by code: it is not confirmed again. */
  pondSure: boolean;
  feedLeft: boolean | null;
  /** Numbers heard and not yet read back, in the order heard. */
  confirms: V2Confirm[];
  /** The verdict, decided by code (DO below 4 mg/L), and whether it has been spoken. */
  verdict: "urgent" | "watch" | "calm" | null;
  verdictSaid: boolean;
  /** The one-line history and its question: looked up once. */
  historyDone: boolean;
  incident: Incident | null;
  /** What has been asked already: a question is never asked twice. */
  asked: string[];
  /** Today's oxygen from the records (recent enough), used instead of asking. */
  recordDo: { value: number; unit: Unit; takenAt: string } | null;
  recordFeed: boolean;
  /** When each confirmed reading was taken, as the farmer said it (index-aligned with session.readings). */
  times: { time: import("../brain/turn.ts").TimeOfDay | null; yesterday: boolean }[];
  /** Daily entry: the facts heard, read back once together. */
  daily: { feedKg: number | null; feedText: string | null; readings: V2Confirm[] };
  /** Technician words heard at the Home mic, kept for After the call once the pond is known. */
  techText: string | null;
  /** The pieces of that advice the AI marked (each an exact piece of the farmer's words), if it marked several. */
  techSteps?: string[] | null;
  /** The pieces of the technician's advice still to read back and save, one at a time (item 10). */
  techQueue?: string[];
  /** A reading said so it could be read two ways ("రెండు ఎనిమిది"): asked again, with "point", before anything else. */
  redo?: { param: Param | null } | null;
}

export interface ChecklistItem {
  id: number;
  text: string;
}

export interface Ctx {
  ponds: PondOverview[];
  now: string; // ISO timestamp of the demo clock
  today: string; // YYYY-MM-DD of the demo clock
  /** The AI brain is on (the server has a key). Off or absent: every step is exactly as without the brain. */
  brain?: boolean;
}

export type Input =
  | {
      type: "heard";
      text: string;
      /** What the AI brain understood, if it was asked. Checked here; anything that fails falls back to the parser. */
      understood?: unknown;
      /** Brain v2: the turn the AI read (POST /api/brain/turn), checked by brainflow.ts. Ignored by this engine. */
      turn?: unknown;
    }
  | { type: "nothing_heard" }
  | { type: "tap"; value: string }
  | { type: "save_result"; ok: boolean; id?: number }
  /** The past incident the AI brain found for this emergency (null: none, or the brain was not available). */
  | { type: "incident_result"; incident: Incident | null }
  /** The records the AI brain pointed at for a question (null: the brain was not available). */
  | { type: "ask_result"; result: AskResult | null };

export interface Button {
  value: string;
  te: string;
  en: string;
  kind?: "yes" | "no" | "neutral";
}

export interface SessionPayload {
  pondId: string;
  report: { text: string; symptoms: string[] } | null;
  since: { text: string; days: number | null } | null;
  feed: { text: string; kg: number | null } | null;
  tested: boolean | null;
  readings: ConfirmedReading[];
  /** Brain v2: feed left over in the check tray, when the farmer said. */
  feedLeft?: boolean | null;
}

export interface FollowupPayload {
  pondId: string;
  concernId: number;
  feedingImproved: boolean | null;
  readings: ConfirmedReading[];
  /** Only when "did that help?" was asked: the answer, saved with the incident. */
  helped?: boolean | null;
}

export type Effect =
  | { type: "save_session"; payload: SessionPayload }
  | { type: "save_followup"; payload: FollowupPayload }
  | { type: "save_tech_step"; payload: { pondId: string; text: string } }
  | { type: "tick_step"; payload: { id: number; done: boolean } }
  | { type: "find_incident"; payload: { pondId: string; text: string; symptoms: string[] } }
  | { type: "ask_records"; payload: { text: string; pondId: string | null } }
  /** Brain v2: a daily entry (feed and readings, no problem), confirmed by one read-back. */
  | { type: "save_daily"; payload: DailyPayload };

export interface DailyPayload {
  pondId: string;
  feed: { text: string; kg: number } | null;
  readings: ConfirmedReading[];
}

export interface Reply {
  session: Session;
  say: Line[];
  buttons: Button[];
  /** Start listening after the lines are spoken. */
  listen: boolean;
  effect: Effect | null;
  /** Judge view: what the AI understood (after the code checks) and which code rules decided. Absent when neither applies. */
  trace?: { understood: Understood | null; rules: RuleCode[] };
  /** Brain v2, Judge view: the facts the AI found after the code checks, and the rules code applied. */
  turnTrace?: { facts: unknown; rules: string[]; by: "model" | "parser" };
}

// ---------- helpers ----------

const BTN_YES: Button = { value: "yes", te: "అవును", en: "Yes", kind: "yes" };
const BTN_NO: Button = { value: "no", te: "కాదు", en: "No", kind: "no" };
const BTN_SKIP: Button = { value: "skip", te: "తర్వాత", en: "Skip / later", kind: "neutral" };
const UNIT_BTNS: Button[] = [
  { value: "unit:mg/L", te: "ఎం జి పర్ లీటర్", en: "mg/L" },
  { value: "unit:ppm", te: "పి పి ఎం", en: "ppm" },
];
const PARAM_BTNS: Button[] = [
  { value: "param:do", te: "ఆక్సిజన్", en: "Oxygen (DO)" },
  { value: "param:ph", te: "పీహెచ్", en: "pH" },
  { value: "param:temp", te: "నీటి వేడి", en: "Temperature" },
  { value: "param:salinity", te: "సెలినిటీ", en: "Salinity" },
];

export const YES_NO_STEPS: Step[] = ["confirm_pond", "confirm_feed", "ask_tested", "confirm_reading", "ask_more", "ask_save", "save_retry", "fu_feeding", "fu_measured", "ac_confirm", "ac_more", "cl_item", "fu_helped"];
/** Steps where only a clear yes (or a tap) is accepted: anything that saves or fixes a number. */
export const STRONG_YES_STEPS: Step[] = ["confirm_feed", "confirm_reading", "ask_save", "save_retry", "ac_confirm", "cl_item", "fu_helped"];

/**
 * Steps where the AI brain's understanding may be used. Not After the call or the checklist: there the
 * farmer repeats the technician's words, which are stored exactly as said.
 */
export const BRAIN_STEPS: Step[] = [
  "report", "confirm_pond", "ask_pond", "confirm_feed", "ask_tested", "ask_reading", "ask_param", "ask_unit",
  "confirm_reading", "ask_more", "ask_save", "save_retry", "fu_feeding", "fu_measured", "fu_helped",
];

export function newSession(mode: Mode = "emergency"): Session {
  return {
    mode, step: "report", pondId: null, candidatePondId: null, report: null, since: null, feed: null, pendingFeedKg: null,
    tested: null, pending: null, queue: [], readings: [], failures: 0, concernId: null, feedingImproved: null, guidance: null,
    savedId: null, outcome: null, tech: null, techSaved: 0, checklist: [], clIndex: 0,
    recalled: null, askHelped: false, helped: null, question: null,
  };
}

const pondOf = (ctx: Ctx, id: string | null) => ctx.ponds.find((p) => p.id === id) ?? null;

function buttonsFor(s: Session, ctx: Ctx, force = false): Button[] {
  if (s.step === "ask_unit") return UNIT_BTNS;
  if (s.step === "ask_param") return PARAM_BTNS;
  const offer = force || s.failures >= 2;
  if (!offer) return [];
  if (YES_NO_STEPS.includes(s.step)) return [BTN_YES, BTN_NO];
  if (s.step === "ask_pond") return ctx.ponds.map((p) => ({ value: `pond:${p.id}`, te: p.nameTe, en: p.nameEn }));
  if (s.step === "ask_reading" || s.step === "ask_since" || s.step === "ask_feed" || s.step === "ac_step") return [BTN_SKIP];
  return [];
}

/** The question for the current step, used to re-ask after noise, silence or a refusal. */
/** The question for the current step (brain v2 reuses it for the follow-up and After the call). */
export function prompt(s: Session, ctx: Ctx): Line[] {
  const pond = pondOf(ctx, s.pondId ?? s.candidatePondId);
  switch (s.step) {
    case "report": return [line(L.askReport)];
    case "confirm_pond": return pond ? [confirmPond(pond)] : [whichPond(ctx.ponds)];
    case "ask_pond": return [whichPond(ctx.ponds)];
    case "ask_since": return [line(L.qSince)];
    case "ask_feed": return [line(L.qFeed)];
    case "confirm_feed": return s.pendingFeedKg !== null ? [confirmFeed(s.pendingFeedKg)] : [line(L.qFeed)];
    case "ask_tested": return [line(L.qTested)];
    case "ask_reading":
      return s.pending?.param && s.pending.value === null
        ? [plain("q_value_for", `${paramTe(s.pending.param)} విలువ ఎంత?`, `What is the ${PARAM_EN[s.pending.param]} value?`)]
        : [line(L.qReading)];
    case "ask_param": return [line(L.qParam)];
    case "ask_unit": return [line(L.qUnit)];
    case "confirm_reading": {
      const p = s.pending;
      return pond && p?.param && p.value !== null && p.unit ? [confirmReading(pond, p.param, p.value, p.unit, p.at ?? ctx.now)] : [line(L.qReading)];
    }
    case "ask_more": return [line(L.qMore)];
    case "ask_save": return [line(s.mode === "followup" ? L.qFuSave : L.qSave)];
    case "save_retry": return [line(L.saveFailed)];
    case "fu_feeding": return [line(L.qFuFeeding)];
    case "fu_measured": return [line(L.qFuMeasured)];
    case "ac_step": return [line(s.techSaved ? L.acNext : L.acFirst)];
    case "ac_confirm": return s.tech ? [techReadback(s.tech.text)] : [line(L.acFirst)];
    case "ac_more": return [line(L.acMore)];
    case "cl_item": return s.checklist[s.clIndex] ? [checklistAsk(s.checklist[s.clIndex].text)] : [];
    case "fu_helped": return [M.qHelped()];
    case "ask_q": return [M.askIntro()];
    default: return [];
  }
}

function reply(s: Session, ctx: Ctx, say: Line[], effect: Effect | null = null): Reply {
  const listen = s.step !== "done" && s.step !== "saving" && s.step !== "recalling" && s.step !== "asking";
  return { session: s, say, buttons: buttonsFor(s, ctx), listen, effect };
}

/** Move to a step and ask its question. Resets the failure count. */
function goto(s: Session, ctx: Ctx, step: Step, before: Line[] = [], effect: Effect | null = null): Reply {
  const next = { ...s, step, failures: 0 };
  if (step === "confirm_reading" && next.pending && !next.pending.at) next.pending = { ...next.pending, at: ctx.now };
  return reply(next, ctx, [...before, ...prompt(next, ctx)], effect);
}

/** An example of what to say at each step, for when the farmer was heard but not understood. */
function exampleFor(s: Session): Line | null {
  switch (s.step) {
    case "report": return line(L.exReport);
    case "ask_pond": return line(L.exPond);
    case "fu_feeding": return line(L.exFeeding);
    case "ask_param": return line(L.exParam);
    case "ask_unit": return line(L.exUnit);
    // the plain question "tell me the reading" already gives an example
    case "ask_reading": return s.pending?.param && s.pending.value === null ? line(L.exReading) : null;
    default: return YES_NO_STEPS.includes(s.step) ? line(L.exYesNo) : null;
  }
}

/** Heard clearly, but not understood: say exactly that (not "I couldn't hear"), ask again, and give an example. */
function unclear(s: Session, ctx: Ctx): Reply {
  const next = { ...s, failures: s.failures + 1 };
  const ex = exampleFor(next);
  const extra = next.failures >= 2 && buttonsFor(next, ctx).length ? [line(L.buttonsOffer)] : [];
  return reply(next, ctx, [line(L.notUnderstood), ...prompt(next, ctx), ...(ex ? [ex] : []), ...extra]);
}

/** The farmer was not heard (silence, noise): say so, ask again, and offer buttons after two failures. */
function retry(s: Session, ctx: Ctx, why: Line): Reply {
  const next = { ...s, failures: s.failures + 1 };
  const extra = next.failures >= 2 && buttonsFor(next, ctx).length ? [line(L.buttonsOffer)] : [];
  return reply(next, ctx, [why, ...prompt(next, ctx), ...extra]);
}

// ---------- start ----------

export function start(ctx: Ctx, opts: { mode?: Mode; pondId?: string | null; concern?: Concern; checklist?: ChecklistItem[] } = {}): Reply {
  const s = newSession(opts.mode ?? "emergency");
  if (s.mode === "ask") {
    const qs: Session = { ...s, pondId: opts.pondId && pondOf(ctx, opts.pondId) ? opts.pondId : null, step: "ask_q" };
    return reply(qs, ctx, prompt(qs, ctx));
  }
  if (s.mode === "aftercall") {
    const as: Session = opts.pondId && pondOf(ctx, opts.pondId) ? { ...s, pondId: opts.pondId, step: "ac_step" } : { ...s, step: "ask_pond" };
    return reply(as, ctx, prompt(as, ctx));
  }
  if (s.mode === "checklist") {
    const items = opts.checklist ?? [];
    const cs: Session = { ...s, pondId: opts.pondId ?? null, checklist: items, step: items.length ? "cl_item" : "done" };
    if (!items.length) return reply(cs, ctx, [line(L.clEmpty)]);
    return reply(cs, ctx, [line(L.clIntro), ...prompt(cs, ctx)]);
  }
  if (s.mode === "followup" && opts.concern) {
    const pond = pondOf(ctx, opts.concern.pondId);
    if (!pond) throw new Error("follow-up pond not found");
    const askHelped = !!ctx.brain && (opts.concern.techSteps ?? 0) > 0;
    const fs: Session = { ...s, pondId: pond.id, concernId: opts.concern.id, step: "fu_feeding", askHelped };
    return reply(fs, ctx, [followupIntro(pond, opts.concern.openedAt, opts.concern.summaryTe, opts.concern.summaryEn, ctx.today), ...prompt(fs, ctx)]);
  }
  return reply({ ...s, candidatePondId: opts.pondId ?? null }, ctx, prompt(s, ctx));
}

// ---------- step ----------

export function step(s: Session, input: Input, ctx: Ctx): Reply {
  if (s.step === "done") return reply(s, ctx, []);

  if (input.type === "save_result") {
    if (s.step !== "saving") return reply(s, ctx, []);
    if (s.mode === "aftercall") {
      if (!input.ok) return goto(s, ctx, "ac_confirm", [line(L.saveFailed)]);
      return goto({ ...s, tech: null, techSaved: s.techSaved + 1, outcome: "saved" }, ctx, "ac_more", [line(L.acSaved)]);
    }
    if (s.mode === "checklist") {
      if (!input.ok) return goto(s, ctx, "cl_item", [line(L.saveFailed)]);
      return nextChecklistItem({ ...s, outcome: "saved" }, ctx, [line(L.clMarked)]);
    }
    if (!input.ok) return goto(s, ctx, "save_retry");
    const done: Session = { ...s, step: "done", savedId: input.id ?? null, outcome: "saved", failures: 0 };
    if (s.mode === "followup") {
      const g = s.guidance ?? { doAssessed: false, doLow: false };
      if (followupCloses(s.feedingImproved, g)) return reply(done, ctx, [line(L.fuClosed)]);
      // improved, but oxygen was not measured: saved, still open, asked again tomorrow (never "closed" or all clear)
      return reply(done, ctx, [s.feedingImproved === true && !g.doAssessed ? fuOpenNoDo() : line(L.fuOpen)]);
    }
    return reply(done, ctx, [line(L.saved), line(L.summaryReady)]);
  }
  if (input.type === "incident_result") return onIncident(s, input.incident, ctx);
  if (input.type === "ask_result") return onAskResult(s, input.result, ctx);
  // ignore speech while saving, or while the AI brain looks something up
  if (s.step === "saving" || s.step === "recalling" || s.step === "asking") return reply(s, ctx, []);

  if (input.type === "nothing_heard") return retry(s, ctx, line(L.notHeard));

  // Taps from buttons
  if (input.type === "tap") return onTap(s, input.value, ctx);

  const text = input.text.trim();
  if (!normalize(text)) return retry(s, ctx, line(L.notHeard));

  const intent = detectIntent(text);
  // After the call the farmer is repeating the technician's words, which may name medicines: record, never answer.
  // Everywhere else, "Ask about my ponds" included, a medicine question gets the fixed refusal, decided by code.
  // A report said with it ("prawns are dying, which medicine should I give") is taken first, then the refusal.
  if (s.mode !== "aftercall" && refusesMedical(s.step, text)) {
    const rest = withoutMedicalRequest(text);
    if (!normalize(rest)) return reply(s, ctx, [line(L.medical), ...prompt(s, ctx)]);
    return withRefusal(step(s, { ...input, text: rest }, ctx));
  }
  if (intent === "cancel" && !(THATS_ALL_STEPS.includes(s.step) && isThatsAll(text))) {
    if (s.mode === "aftercall" && s.techSaved) return finishAftercall(s, ctx);
    return reply({ ...s, step: "done", outcome: "cancelled" }, ctx, [line(L.cancelled)]);
  }
  if (intent === "repeat") return reply(s, ctx, prompt(s, ctx));

  const r = reader(s.step, text, input.understood, ctx);
  const out = onHeard(s, text, intent, ctx, r);
  return r.used || r.rules.length ? { ...out, trace: { understood: r.used, rules: [...new Set(r.rules)] } } : out;
}

// ---------- reading the farmer's words ----------

/** One utterance, read by the AI brain's checked understanding where there is one, else by the keyword parser. */
interface Reader {
  used: Understood | null;
  rules: RuleCode[];
  pond(bare?: boolean): PondMatch;
  symptoms(): string[];
  readings(): HeardReading[];
  param(): Param | null;
  unit(): Unit | null;
  yn(): YesNo;
}

function reader(st: Step, text: string, raw: unknown, ctx: Ctx): Reader {
  const rules: RuleCode[] = [];
  let u: Understood | null = null;
  if (raw !== undefined && BRAIN_STEPS.includes(st)) {
    const shaped = parseUnderstood(raw);
    if (shaped) u = checkUnderstood(shaped, text, ctx.ponds, rules);
    else rules.push("bad_shape");
  }
  const strong = STRONG_YES_STEPS.includes(st);
  return {
    used: u,
    rules,
    pond: (bare = false) => (u?.pond ? { kind: "one", id: u.pond } : detectPond(text, ctx.ponds, bare)),
    symptoms: () => {
      const code = detectSymptoms(text);
      if (!u) return code;
      const all = new Set([...code, ...u.symptoms]);
      return SYMPTOMS.map((x) => x.code).filter((c) => all.has(c));
    },
    readings: () => {
      const parsed = detectReadings(text);
      if (!u || u.reading === null) return parsed;
      // our own number reader decides when a number could be read two ways, or when several were spoken
      if (parsed.some((h) => h.value.kind === "ambiguous")) return rules.push("ambiguous_number"), parsed;
      if (parsed.filter((h) => h.value.kind === "one").length > 1) return rules.push("many_readings"), parsed;
      const codeParam = parsed.find((h) => h.param)?.param ?? null;
      let param = u.param ?? codeParam;
      if (u.param && codeParam && u.param !== codeParam) {
        rules.push("param_disagree");
        param = codeParam;
      }
      const unit = u.unit ?? parsed.find((h) => h.unit)?.unit ?? null;
      return [{ param, value: { kind: "one", value: u.reading, decimal: !Number.isInteger(u.reading) }, unit }];
    },
    param: () => detectParam(text) ?? u?.param ?? null,
    unit: () => detectUnit(text) ?? u?.unit ?? null,
    yn: () => combineYesNo(yesNo(text), u ? u.yesNo : undefined, strong, rules),
  };
}

function onTap(s: Session, value: string, ctx: Ctx): Reply {
  if (value === "yes" || value === "no") return onYesNo(s, value === "yes" ? "yes" : "no", "", ctx);
  if (value === "skip") return onHeard(s, "", "skip", ctx);
  if (value.startsWith("pond:") && (s.step === "ask_pond" || s.step === "confirm_pond")) {
    return choosePond(s, value.slice(5), ctx);
  }
  if (value.startsWith("unit:") && s.step === "ask_unit") return setUnit(s, value.slice(5) as Unit, ctx);
  if (value.startsWith("param:") && s.step === "ask_param") return setParam(s, value.slice(6) as Param, ctx);
  return reply(s, ctx, prompt(s, ctx));
}

function choosePond(s: Session, pondId: string, ctx: Ctx): Reply {
  const pond = pondOf(ctx, pondId);
  if (!pond) return retry(s, ctx, line(L.notHeard));
  const next: Session = { ...s, pondId: pond.id, candidatePondId: pond.id };
  if (s.mode === "aftercall") return goto(next, ctx, "ac_step");
  const history = recall({ pond, lastFeed: pond.lastFeed, lastDo: pond.lastDo, lastConcern: pond.lastConcern }, ctx.today);
  if (s.mode === "emergency" && ctx.brain) {
    // the AI brain looks for a similar past incident; the recall itself is built by code (memory.ts)
    const payload = { pondId: pond.id, text: s.report?.text ?? "", symptoms: s.report?.symptoms ?? [] };
    return reply({ ...next, step: "recalling", failures: 0 }, ctx, history, { type: "find_incident", payload });
  }
  return goto(next, ctx, "ask_since", history);
}

function onHeard(s: Session, text: string, intent: ReturnType<typeof detectIntent>, ctx: Ctx, r: Reader = reader(s.step, text, undefined, ctx)): Reply {
  switch (s.step) {
    case "report": {
      const symptoms = r.symptoms();
      const pm = r.pond();
      const next: Session = { ...s, report: { text, symptoms } };
      if (pm.kind === "one") return goto({ ...next, candidatePondId: pm.id }, ctx, "confirm_pond");
      if (pm.kind === "none" && s.candidatePondId) return goto(next, ctx, "confirm_pond");
      return goto({ ...next, candidatePondId: null }, ctx, "ask_pond");
    }
    case "ask_pond": {
      const pm = r.pond(true);
      if (pm.kind === "one") return choosePond(s, pm.id, ctx);
      return unclear(s, ctx);
    }
    case "ask_since": {
      if (intent === "skip" || !text) return goto({ ...s, since: { text: text || "—", days: null } }, ctx, "ask_feed", [line(L.heardOk)]);
      return goto({ ...s, since: { text, days: detectSinceDays(text) } }, ctx, "ask_feed", [line(L.heardOk)]);
    }
    case "ask_feed": {
      if (intent === "skip" || !text) return goto({ ...s, feed: { text: text || "—", kg: null } }, ctx, "ask_tested", [line(L.heardOk)]);
      const v = detectFeedKg(text);
      if (v.kind === "ambiguous") return retry(s, ctx, line(L.ambiguous));
      if (v.kind === "one") {
        if (!(v.value > 0 && v.value < 1000)) return retry(s, ctx, line(L.impossible));
        return goto({ ...s, pendingFeedKg: v.value, feed: { text, kg: null } }, ctx, "confirm_feed");
      }
      // No number: keep the farmer's own words, never a guessed amount.
      return goto({ ...s, feed: { text, kg: null } }, ctx, "ask_tested", [line(L.heardOk)]);
    }
    case "ac_step": {
      const short = normalize(text).split(" ").length <= 2;
      if (!text || intent === "skip" || isThatsAll(text) || (short && yesNo(text) === "no")) return finishAftercall(s, ctx);
      return takeTechStep(s, text, ctx);
    }
    case "ac_more": {
      if (isThatsAll(text)) return finishAftercall(s, ctx);
      // a new instruction spoken straight away, instead of yes/no
      if (yesNo(text) === null && normalize(text).split(" ").length >= 2) return takeTechStep(s, text, ctx);
      break;
    }
    case "ask_reading": {
      if (intent === "skip" || !text) return finishReadings(s, ctx);
      return takeReadings(s, r.readings(), ctx);
    }
    case "ask_param": {
      const p = r.param();
      return p ? setParam(s, p, ctx) : unclear(s, ctx);
    }
    case "ask_unit": {
      const u = r.unit();
      return u ? setUnit(s, u, ctx) : unclear(s, ctx);
    }
    case "ask_tested":
    case "ask_more":
    case "fu_measured": {
      // A reading spoken straight away ("ఆక్సిజన్ 2.8") is taken as a yes plus the reading.
      const heard = r.readings().filter((h) => h.value.kind !== "none");
      if (heard.length && r.yn() !== "no") return takeReadings({ ...s, tested: s.step === "ask_tested" ? true : s.tested }, heard, ctx);
      break;
    }
    case "confirm_reading": {
      // "కాదు, 2.6" → correction for the same parameter
      if (r.yn() === "no") {
        const heard = r.readings().filter((h) => h.value.kind !== "none");
        if (heard.length) {
          const prev = s.pending;
          const fixed = heard.map((h) => {
            const param = h.param ?? prev?.param ?? null;
            // same reading corrected: keep the unit the farmer already confirmed
            return { ...h, param, unit: h.unit ?? (prev && param === prev.param ? prev.unit : null) };
          });
          return takeReadings({ ...s, pending: null }, fixed, ctx);
        }
      }
      break;
    }
    case "ask_q": {
      if (isThatsAll(text)) return reply({ ...s, step: "done", question: null }, ctx, [M.askDone()]);
      // a pond named in the question wins; otherwise the pond whose screen it was asked from
      const pm = detectPond(text, ctx.ponds);
      const question = { text, pondId: pm.kind === "one" ? pm.id : s.pondId };
      return reply({ ...s, step: "asking", question, failures: 0 }, ctx, [], { type: "ask_records", payload: question });
    }
    case "fu_helped": {
      if (intent === "skip") return goto({ ...s, helped: null }, ctx, "fu_measured", [line(L.heardOk)]);
      break;
    }
    case "fu_feeding": {
      const f = detectFeeding(text);
      if (f) return onYesNo(s, f === "better" ? "yes" : "no", text, ctx);
      break;
    }
    case "confirm_pond": {
      const pm = r.pond();
      if (pm.kind === "one" && pm.id !== s.candidatePondId) return goto({ ...s, candidatePondId: pm.id }, ctx, "confirm_pond");
      break;
    }
    case "confirm_feed": {
      if (r.yn() === "no") {
        const v = detectFeedKg(text);
        if (v.kind === "one" && v.value > 0 && v.value < 1000) return goto({ ...s, pendingFeedKg: v.value }, ctx, "confirm_feed");
        // "no, five thousand kg": said so, and the feed is asked again (live testing, fix 2)
        if (v.kind === "one" && !(v.value > 0 && v.value < 1000)) return goto({ ...s, pendingFeedKg: null }, ctx, "ask_feed", [line(L.impossible)]);
      }
      break;
    }
  }
  if (YES_NO_STEPS.includes(s.step)) {
    const yn = r.yn();
    if (yn === null) return unclear(s, ctx);
    return onYesNo(s, yn, text, ctx);
  }
  return unclear(s, ctx);
}

function onYesNo(s: Session, yn: "yes" | "weak_yes" | "no", _text: string, ctx: Ctx): Reply {
  if (yn === "weak_yes" && STRONG_YES_STEPS.includes(s.step)) return retry(s, ctx, line(L.needClearYes));
  const yes = yn !== "no";
  switch (s.step) {
    case "confirm_pond":
      return yes && s.candidatePondId ? choosePond(s, s.candidatePondId, ctx) : goto({ ...s, candidatePondId: null }, ctx, "ask_pond");
    case "confirm_feed":
      if (yes) return goto({ ...s, feed: { text: s.feed?.text ?? "", kg: s.pendingFeedKg }, pendingFeedKg: null }, ctx, "ask_tested", [line(L.noted)]);
      return goto({ ...s, pendingFeedKg: null }, ctx, "ask_feed");
    case "ask_tested": {
      if (yes) return goto({ ...s, tested: true }, ctx, "ask_reading");
      // "Please measure now and tell me the value, or say later" already asks the question.
      const r = goto({ ...s, tested: false }, ctx, "ask_reading");
      return { ...r, say: [line(L.measureNow)] };
    }
    case "confirm_reading": {
      const p = s.pending;
      if (!yes || !p?.param || p.value === null || !p.unit) return goto({ ...s, pending: p?.param ? { param: p.param, value: null, unit: null } : null }, ctx, "ask_reading");
      const confirmed: ConfirmedReading = { param: p.param, value: p.value, unit: p.unit, takenAt: p.at ?? ctx.now };
      const next: Session = { ...s, readings: [...s.readings, confirmed], pending: null };
      if (next.queue.length) {
        const [head, ...rest] = next.queue;
        return advancePending({ ...next, queue: rest }, head, ctx, [line(L.noted)]);
      }
      return goto(next, ctx, "ask_more", [line(L.noted)]);
    }
    case "ask_more":
      return yes ? goto(s, ctx, "ask_reading") : finishReadings(s, ctx);
    case "ask_save":
    case "save_retry": {
      if (!yes) return reply({ ...s, step: "done", outcome: "not_saved", failures: 0 }, ctx, [line(L.notSaved)]);
      const pondId = s.pondId!;
      const effect: Effect =
        s.mode === "followup"
          ? { type: "save_followup", payload: { pondId, concernId: s.concernId!, feedingImproved: s.feedingImproved, readings: s.readings, ...(s.askHelped ? { helped: s.helped } : {}) } }
          : { type: "save_session", payload: { pondId, report: s.report, since: s.since, feed: s.feed, tested: s.tested, readings: s.readings } };
      return reply({ ...s, step: "saving", failures: 0 }, ctx, [line(L.saving)], effect);
    }
    case "fu_feeding":
      return goto({ ...s, feedingImproved: yes }, ctx, s.askHelped ? "fu_helped" : "fu_measured", [line(yes ? L.fuImproved : L.fuNotImproved)]);
    case "fu_helped":
      return goto({ ...s, helped: yes }, ctx, "fu_measured", [line(L.noted)]);
    case "fu_measured":
      return yes ? goto(s, ctx, "ask_reading") : finishReadings(s, ctx);
    case "ac_confirm": {
      if (!yes || !s.tech || !s.pondId) return goto({ ...s, tech: null }, ctx, "ac_step", [line(L.acRepeat)]);
      return reply({ ...s, step: "saving", failures: 0 }, ctx, [], { type: "save_tech_step", payload: { pondId: s.pondId, text: s.tech.text } });
    }
    case "ac_more":
      return yes ? goto(s, ctx, "ac_step") : finishAftercall(s, ctx);
    case "cl_item": {
      const item = s.checklist[s.clIndex];
      if (!item) return reply({ ...s, step: "done" }, ctx, [line(L.clDone)]);
      if (!yes) return nextChecklistItem(s, ctx, [line(L.clKept)]);
      return reply({ ...s, step: "saving", failures: 0 }, ctx, [], { type: "tick_step", payload: { id: item.id, done: true } });
    }
    default:
      return reply(s, ctx, prompt(s, ctx));
  }
}

// ---------- readings ----------

function takeReadings(s: Session, heard: HeardReading[], ctx: Ctx): Reply {
  const usable = heard.filter((r) => r.value.kind !== "none" || r.param);
  if (!usable.length) return unclear({ ...s, step: "ask_reading" }, ctx);
  const [first, ...rest] = usable;
  if (first.value.kind === "ambiguous") return retry({ ...s, step: "ask_reading", pending: first.param ? { param: first.param, value: null, unit: null } : s.pending }, ctx, line(L.ambiguous));
  if (first.value.kind === "none") {
    // a parameter without a value: ask for the value
    return goto({ ...s, pending: { param: first.param, value: null, unit: null } }, ctx, "ask_reading");
  }
  const queue = rest
    .filter((r) => r.value.kind === "one" && r.param)
    .map((r) => ({ param: r.param, value: r.value.kind === "one" ? r.value.value : null, unit: r.unit }));
  const param = first.param ?? (s.pending?.value === null ? s.pending?.param ?? null : null);
  return advancePending({ ...s, queue: [...queue, ...s.queue] }, { param, value: first.value.value, unit: first.unit }, ctx);
}

/** Validate a heard value, then ask for whatever is missing: parameter, unit, confirmation. */
function advancePending(s: Session, p: PendingReading, ctx: Ctx, before: Line[] = []): Reply {
  if (p.param && p.value !== null && !isPossible(p.param, p.value)) {
    return retry({ ...s, step: "ask_reading", pending: { param: p.param, value: null, unit: null } }, ctx, line(L.impossible));
  }
  if (!p.param) return goto({ ...s, pending: p }, ctx, "ask_param", [...before, ...(p.value !== null ? [heardReading(null, p.value)] : [])]);
  const units = UNITS_FOR[p.param];
  const unit = p.unit && units.includes(p.unit) ? p.unit : units.length === 1 ? units[0] : null;
  const pending = { ...p, unit };
  if (!unit) return goto({ ...s, pending }, ctx, "ask_unit", [...before, heardReading(p.param, p.value!)]);
  return goto({ ...s, pending }, ctx, "confirm_reading", before);
}

function setParam(s: Session, param: Param, ctx: Ctx): Reply {
  if (!s.pending || s.pending.value === null) return goto({ ...s, pending: { param, value: null, unit: null } }, ctx, "ask_reading");
  return advancePending(s, { ...s.pending, param }, ctx);
}

function setUnit(s: Session, unit: Unit, ctx: Ctx): Reply {
  if (!s.pending?.param || s.pending.value === null) return goto(s, ctx, "ask_reading");
  if (!UNITS_FOR[s.pending.param].includes(unit)) return unclear(s, ctx);
  return goto({ ...s, pending: { ...s.pending, unit } }, ctx, "confirm_reading");
}

// ---------- guidance and save ----------

function finishReadings(s: Session, ctx: Ctx): Reply {
  const guidance = buildGuidance({
    reportText: s.mode === "followup" ? null : s.report?.text ?? null,
    symptoms: s.mode === "followup" ? [] : s.report?.symptoms ?? [],
    sinceText: s.since?.text ?? null,
    feedKg: s.feed?.kg ?? null,
    feedText: s.feed?.text ?? null,
    readings: s.readings,
  });
  const next: Session = { ...s, guidance, pending: null, queue: [] };
  return goto(next, ctx, "ask_save", guidanceLines(guidance, s.mode));
}

/** What is spoken for the guidance. The screen shows the same three sections separately. */
export function guidanceLines(g: Guidance, mode: Session["mode"]): Line[] {
  const out: Line[] = [];
  if (mode === "emergency" && g.reported.length) out.push(line(L.reportedHead), ...g.reported);
  out.push(line(L.measuredHead), ...(g.measuredLines.length ? g.measuredLines : [line(L.nothingMeasured)]));
  out.push(line(L.nextHead), ...g.next);
  return out;
}

export { buildGuidance };

// ---------- AI brain: past-incident recall and "Ask about my ponds" ----------

function onIncident(s: Session, inc: Incident | null, ctx: Ctx): Reply {
  if (s.step !== "recalling") return reply(s, ctx, []);
  const incPond = inc ? pondOf(ctx, inc.pondId) : null;
  // an incident on a pond this farmer does not have is never read out
  const lines = inc && incPond && s.pondId ? recallIncident(inc, incPond, s.pondId, ctx.today) : [];
  const r = goto({ ...s, recalled: lines.length ? inc!.id : null }, ctx, "ask_since", lines);
  return inc && !incPond ? { ...r, trace: { understood: null, rules: ["incident_unknown"] } } : r;
}

function onAskResult(s: Session, result: AskResult | null, ctx: Ctx): Reply {
  if (s.step !== "asking" || !s.question) return reply(s, ctx, []);
  const back: Session = { ...s, step: "ask_q", failures: 0 };
  if (!result) return reply(back, ctx, [M.askFailed(), M.askMore()]);
  if (result.about === "not_ponds") return reply(back, ctx, [M.askNotPonds(), M.askMore()]);
  const rules: RuleCode[] = [];
  // the pond asked about: named in the question, else the screen's, else the model's if it is one of this farmer's
  let pondId = s.question.pondId;
  if (!pondId && result.pondId) {
    if (pondOf(ctx, result.pondId)) pondId = result.pondId;
    else rules.push("pond_unknown");
  }
  const pond = pondOf(ctx, pondId);
  if (!pond) return withRules(reply(back, ctx, [M.askWhichPond()]), rules);
  const a = askAnswer(result, s.question.text, pond, ctx.today);
  if (a.dropped) rules.push("record_set_aside");
  return withRules(reply(back, ctx, [...a.lines, M.askMore()]), rules);
}

const withRules = (r: Reply, rules: RuleCode[]): Reply => (rules.length ? { ...r, trace: { understood: null, rules } } : r);

// ---------- After the call and checklist ----------

const THATS_ALL = ["అంతే", "అంతేనండి", "అయిపోయింది", "ఇంకేం లేదు", "ఇంకా ఏమీ లేదు", "thats all", "that is all", "nothing else"];
const isThatsAll = (text: string) => isOnlyPhrase(text, THATS_ALL) || saysThatsAllEn(text);
/** Steps where "that's all" (అంతే) ends the questions; there "stop" means the same, not "cancel". */
const THATS_ALL_STEPS: Step[] = ["ask_q", "ac_step", "ac_more"];

function takeTechStep(s: Session, text: string, ctx: Ctx): Reply {
  const kind = classifyTechStep(text);
  return goto({ ...s, tech: { text, kind } }, ctx, "ac_confirm", kind === "medicine" ? [line(L.acMedicine)] : []);
}

function finishAftercall(s: Session, ctx: Ctx): Reply {
  const done: Session = { ...s, step: "done", tech: null, outcome: s.techSaved ? "saved" : "not_saved" };
  return reply(done, ctx, [line(s.techSaved ? L.acDone : L.notSaved)]);
}

function nextChecklistItem(s: Session, ctx: Ctx, before: Line[]): Reply {
  const i = s.clIndex + 1;
  if (i >= s.checklist.length) return reply({ ...s, clIndex: i, step: "done" }, ctx, [...before, line(L.clDone)]);
  return goto({ ...s, clIndex: i }, ctx, "cl_item", before);
}
