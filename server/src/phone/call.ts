// One phone call is one conversation, run by the same engine as the web app's Home mic. This file plays the part
// the browser's useConversation plays on the web: it feeds each thing the farmer said to the same start/step
// functions, asks brain v2 the same way (skipTurn, textForAi, the medicine gate, needsOf, the last 10 lines), falls
// back to the keyword parser the same way, and carries out the engine's effects with the same save functions the
// web routes use. The engine alone decides what is said: every read-back, every warning, every refusal, and whether
// anything is saved (only after a clear yes). The AI never writes a number, a medicine, a dose or a disease here.

import type { Db } from "../db.ts";
import type { ServerConfig } from "../config.ts";
import type { Visitor } from "../visitors.ts";
import * as repo from "../repo.ts";
import { saveDaily, saveFollowup, saveSession, saveTechStep, tickTechStep } from "../records.ts";
import { dailyFrom, followupFrom, sessionFrom } from "../validate.ts";
import { takeDaily } from "../limits.ts";
import type { BrainClient } from "../brain/client.ts";
import { readTurn } from "../brain/turn.ts";
import { answerQuestion, findIncident, incidentCandidates } from "../brain/memory.ts";
import * as brainflow from "../../../shared/engine/brainflow.ts";
import { start as startOld, step as stepOld, type Ctx, type Effect, type Input, type Reply, type Session } from "../../../shared/engine/conversation.ts";
import { assess, type ConfirmedReading } from "../../../shared/engine/guidance.ts";
import { skipTurn } from "../../../shared/brain/gate.ts";
import { textForAi } from "../../../shared/brain/medical.ts";
import { isMedicineQuestion } from "../../../shared/brain/memory.ts";
import { isTechnicianReport } from "../../../shared/nlu/understand.ts";
import { SYMPTOMS } from "../../../shared/nlu/lexicon.ts";
import type { Line } from "../../../shared/speech/lines.ts";
/** As the web route: the longest answer sent to the AI brain. */
const MAX_BRAIN_CHARS = 300;

/** The phone's own few lines. Fixed Telugu, no numbers. */
export const PHONE_TE = {
  greeting: "నమస్కారం. ఇది ఆక్వా రక్షక్.",
  goodbye: "సరే. ధన్యవాదాలు, ఉంటాను.",
  tooLong: "ఈ కాల్ చాలా సేపు అయింది. మీ టెక్నీషియన్‌తో మాట్లాడండి. ధన్యవాదాలు.",
  notAllowed: "క్షమించండి, ఈ నంబర్ నుంచి ఈ సేవ అందుబాటులో లేదు.",
};

/** On a call there are no buttons: the lines that mention them are said without that part, or not at all. */
const PHONE_TEXT: Record<string, string | null> = {
  need_clear_yes: "దయచేసి అవును లేదా కాదు అని స్పష్టంగా చెప్పండి.",
  buttons_offer: null,
};

/** Twilio's trial waits 5 seconds for a reply. One phone reply gives brain v2's turn call at most this long, then the
 *  keyword parser reads the words. */
export const PHONE_TURN_MS = 3_500;
/** All the AI brain's work in one phone reply (the turn call, then a past-incident or records lookup) ends by this,
 *  so every /phone reply returns in under 4.5 seconds. A lookup with too little time left is not started. */
export const PHONE_REPLY_MS = 4_000;
const MIN_LOOKUP_MS = 300;

/** A call is ended after this many answers, whatever is happening (Twilio's trial ends calls at 10 minutes anyway). */
export const MAX_TURNS = 40;
/** Calls kept in memory for the technician's page; the oldest goes first. */
export const MAX_CALLS = 200;

export interface CallRecord {
  sid: string;
  startedAt: number;
  session: Session;
  history: { who: "app" | "farmer"; text: string }[];
  /** "Nothing heard" in a row. The first gets one more try; the second ends the call. */
  misses: number;
  turns: number;
  ended: boolean;
  /** An urgent line (tone "urgent") was said on this call. */
  urgentSaid: boolean;
  /** Ids of what was saved on this call (session, daily entry, follow-up, technician step). */
  saved: number[];
  /** How each answer was read: the AI brain (checked by code), the keyword parser, or code alone. */
  readBy: ("model" | "parser" | "code")[];
}

export interface CallDeps {
  db: Db;
  config: ServerConfig;
  /** The AI brain, when its key is set; brain v2 runs only when it is and BRAIN_FLOW is v2. */
  brain: BrainClient | null;
  visitor: () => Visitor;
  realNow: () => number;
}

export interface Spoken {
  lines: string[];
  end: boolean;
}

export class CallLines {
  readonly calls = new Map<string, CallRecord>();
  private readonly d: CallDeps;
  constructor(d: CallDeps) {
    this.d = d;
  }

  /** Brain v2 runs the call when the key is set and BRAIN_FLOW is v2, as on the web; else the keyword-parser engine. */
  private get v2(): boolean {
    return !!this.d.brain && this.d.config.brainFlow === "v2";
  }

  ctx(): Ctx {
    const v = this.d.visitor();
    const today = v.clock.today();
    // the latest records on or before the demo date, as the web app's conversation reads them
    return { ponds: repo.listPonds(this.d.db, v.id, today, today), now: v.clock.nowIso(), today, brain: !!this.d.brain };
  }

  /** The call starts: the greeting, then the engine's own opening question. */
  begin(sid: string): Spoken {
    const existing = this.calls.get(sid);
    if (existing && !existing.ended) return { lines: [PHONE_TE.greeting, ...this.lastQuestion(existing)], end: false };
    const ctx = this.ctx();
    const first = this.v2 ? brainflow.start(ctx, { mode: "home" }) : startOld(ctx, { mode: "emergency" });
    const call: CallRecord = { sid, startedAt: this.d.realNow(), session: first.session, history: [], misses: 0, turns: 0, ended: false, urgentSaid: false, saved: [], readBy: [] };
    this.keep(call);
    return { lines: [PHONE_TE.greeting, ...this.spoken(call, first.say)], end: false };
  }

  /** One answer from the farmer (`speech` empty: nothing was heard). */
  async turn(sid: string, speech: string): Promise<Spoken> {
    const call = this.calls.get(sid);
    // a turn for a call we never greeted (a restart): start it, and ask the opening question
    if (!call) return this.begin(sid);
    if (call.ended) return { lines: [PHONE_TE.goodbye], end: true };
    const text = speech.trim().slice(0, 500);
    if (!text) {
      call.misses += 1;
      if (call.misses >= 2) return this.end(call, [PHONE_TE.goodbye]);
      return this.apply(call, { type: "nothing_heard" });
    }
    call.misses = 0;
    call.turns += 1;
    if (call.turns > MAX_TURNS) return this.end(call, [PHONE_TE.tooLong]);
    return this.apply(call, { type: "heard", text });
  }

  /** The caller hung up (or Twilio ended the call): nothing more is said, nothing more is saved. */
  hangup(sid: string): void {
    const call = this.calls.get(sid);
    if (call) call.ended = true;
  }

  // ---------- the engine, as the browser drives it ----------

  private async apply(call: CallRecord, input: Input): Promise<Spoken> {
    const step = this.v2 ? brainflow.step : stepOld;
    const s = call.session;
    const deadline = this.d.realNow() + PHONE_REPLY_MS;
    if (input.type === "heard") {
      input = await this.read(call, s, input.text, deadline);
      call.history.push({ who: "farmer", text: textForAi(s.step, input.text) });
    }
    let r: Reply = step(s, input, this.ctx());
    const say: Line[] = [...r.say];
    // effects, in order, as the browser performs them: a save, a past-incident lookup, a records question
    for (let i = 0; r.effect && i < 6; i++) {
      const result = await this.perform(call, r.effect, deadline);
      r = step(r.session, result, this.ctx());
      say.push(...r.say);
    }
    call.session = r.session;
    const lines = this.spoken(call, say);
    if (r.session.step === "done" || (!r.listen && !r.effect)) return this.end(call, [...lines, PHONE_TE.goodbye]);
    return { lines: lines.length ? lines : this.lastQuestion(call), end: false };
  }

  /** Brain v2 reads the answer when the web app would ask it; any miss is the keyword parser, as on the web. */
  private async read(call: CallRecord, s: Session, said: string, deadline: number): Promise<Extract<Input, { type: "heard" }>> {
    const plain = { type: "heard" as const, text: said };
    const { brain, db, config, realNow } = this.d;
    if (!this.v2 || !brain || !brainflow.wantsTurn(s)) {
      call.readBy.push(this.v2 ? "code" : "parser");
      return plain;
    }
    const ctx = this.ctx();
    if (skipTurn(s.step, said, ctx.ponds)) {
      call.readBy.push("code");
      return plain;
    }
    // never the farmer's request for a medicine: code refuses it (shared/brain/medical.ts), exactly as the route does
    const text = textForAi(s.step, said).slice(0, MAX_BRAIN_CHARS);
    const mode = brainflow.turnModeOf(s);
    if (!text.trim() || (isMedicineQuestion(text) && mode !== "technician" && !(mode === "home" && isTechnicianReport(text)))) {
      call.readBy.push("code");
      return plain;
    }
    if (!takeDaily(db, config.brainDailyCap, realNow(), "brain_usage")) {
      call.readBy.push("parser");
      return plain;
    }
    try {
      const v = this.d.visitor();
      const today = v.clock.today();
      const ponds = repo.listPonds(db, v.id, today);
      const history = call.history.slice(-10).map((h) => ({ who: h.who, text: h.text.slice(0, MAX_BRAIN_CHARS) }));
      const pondId = s.pondId && ponds.some((p) => p.id === s.pondId) ? s.pondId : null;
      const turn = await readTurn(brain, db, v.id, ponds, today, { mode, text, history, need: brainflow.needsOf(s), pondId }, Math.min(PHONE_TURN_MS, config.brainTurnTimeoutMs, Math.max(0, deadline - realNow())));
      call.readBy.push("model");
      return { ...plain, turn };
    } catch {
      // a failed or slow model: the keyword parser reads the words. Nothing is logged.
      call.readBy.push("parser");
      return plain;
    }
  }

  /** Carry out one effect with the same functions the web routes use, and give the engine its result. */
  private async perform(call: CallRecord, effect: Effect, deadline: number): Promise<Input> {
    const { db, config, brain, realNow } = this.d;
    /** Time left in this reply for a lookup, or 0 when too little is left to start one. */
    const left = () => {
      const ms = Math.min(config.brainTimeoutMs, deadline - realNow());
      return ms >= MIN_LOOKUP_MS ? ms : 0;
    };
    const v = this.d.visitor();
    const today = v.clock.today();
    const pondOk = (id: string) => !!repo.getPond(db, v.id, id, today);
    if (effect.type === "find_incident") {
      const ms = left();
      if (!brain || !ms || !incidentCandidates(db, v.id).length || !takeDaily(db, config.brainDailyCap, realNow(), "brain_usage")) return { type: "incident_result", incident: null };
      try {
        const out = await findIncident(brain, db, v.id, repo.listPonds(db, v.id, today), effect.payload, ms);
        return { type: "incident_result", incident: out.incident };
      } catch {
        return { type: "incident_result", incident: null };
      }
    }
    if (effect.type === "ask_records") {
      const text = effect.payload.text.trim().slice(0, MAX_BRAIN_CHARS);
      const pondId = effect.payload.pondId && pondOk(effect.payload.pondId) ? effect.payload.pondId : null;
      // a medicine question is never sent to the model: no records, and the engine answers with the fixed refusal
      if (isMedicineQuestion(text)) return { type: "ask_result", result: { about: "ponds", pondId, records: [] } };
      const ms = left();
      if (!brain || !text || !ms || !takeDaily(db, config.brainDailyCap, realNow(), "brain_usage")) return { type: "ask_result", result: null };
      try {
        const out = await answerQuestion(brain, db, v.id, repo.listPonds(db, v.id, today), today, text, pondId, ms);
        return { type: "ask_result", result: out.result };
      } catch {
        return { type: "ask_result", result: null };
      }
    }
    // a save: only ever reached after the engine heard a clear yes to its read-back
    try {
      let id: number;
      switch (effect.type) {
        case "save_session": {
          if (!pondOk(effect.payload.pondId)) throw new Error("pond");
          id = saveSession(db, v.id, v.clock, sessionFrom(effect.payload, effect.payload.pondId, v.clock.nowMs())).id;
          break;
        }
        case "save_daily": {
          if (!pondOk(effect.payload.pondId)) throw new Error("pond");
          id = saveDaily(db, v.id, v.clock, dailyFrom(effect.payload, effect.payload.pondId, v.clock.nowMs())).feedId ?? 0;
          break;
        }
        case "save_followup":
          id = saveFollowup(db, v.id, v.clock, followupFrom(effect.payload, effect.payload.concernId, v.clock.nowMs())).id;
          break;
        case "save_tech_step":
          if (!pondOk(effect.payload.pondId)) throw new Error("pond");
          id = saveTechStep(db, v.id, v.clock, effect.payload.pondId, effect.payload.text).id;
          break;
        case "tick_step":
          id = tickTechStep(db, v.id, v.clock, effect.payload.id, effect.payload.done).id;
          break;
      }
      call.saved.push(id);
      return { type: "save_result", ok: true, id };
    } catch {
      return { type: "save_result", ok: false };
    }
  }

  // ---------- what is said ----------

  /** The Telugu of the engine's lines, as said on a call (no buttons there). Kept in the history for the AI. */
  private spoken(call: CallRecord, say: Line[]): string[] {
    if (say.some((l) => l.tone === "urgent")) call.urgentSaid = true;
    const out: string[] = [];
    for (const l of say) {
      const te = Object.hasOwn(PHONE_TEXT, l.id) ? PHONE_TEXT[l.id] : l.te;
      if (te && te.trim()) out.push(te.trim());
    }
    if (out.length) call.history.push({ who: "app", text: out.join(" ") });
    return out;
  }

  /** The question being asked now, to ask it again. */
  private lastQuestion(call: CallRecord): string[] {
    const prompt = this.v2 ? brainflow.prompt : null;
    const lines = prompt ? prompt(call.session, this.ctx()) : [];
    const said = lines.map((l) => (Object.hasOwn(PHONE_TEXT, l.id) ? PHONE_TEXT[l.id] : l.te)).filter((t): t is string => !!t);
    if (said.length) return said;
    const last = [...call.history].reverse().find((h) => h.who === "app");
    return last ? [last.text] : [];
  }

  private end(call: CallRecord, lines: string[]): Spoken {
    call.ended = true;
    return { lines, end: true };
  }

  private keep(call: CallRecord) {
    this.calls.set(call.sid, call);
    while (this.calls.size > MAX_CALLS) this.calls.delete(this.calls.keys().next().value as string);
  }

  // ---------- the technician's page ----------

  summaries(): CallSummary[] {
    const ctx = this.ctx();
    const rows = [...this.calls.values()].map((c) => summarize(c, ctx));
    // urgent calls first, then the newest
    return rows.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.startedAt - a.startedAt);
  }
}

export interface CallSummary {
  startedAt: number;
  pond: string | null;
  signs: string[];
  readings: string[];
  urgency: string;
  urgent: boolean;
  saved: boolean;
  ended: boolean;
}

const PARAM_EN: Record<string, string> = { do: "Dissolved oxygen", ph: "pH", temp: "Temperature", salinity: "Salinity" };

function summarize(c: CallRecord, ctx: Ctx): CallSummary {
  const s = c.session;
  const pondId = s.pondId ?? s.candidatePondId;
  const pond = ctx.ponds.find((p) => p.id === pondId);
  const daily = (s.v2?.daily.readings ?? []).filter((r): r is Extract<typeof r, { kind: "reading" }> => r.kind === "reading");
  const readings: ConfirmedReading[] = [...s.readings, ...daily.map((r) => ({ param: r.param, value: r.value, unit: r.unit, takenAt: r.takenAt ?? ctx.now }))];
  // the same code rules the conversation used: oxygen below 4 mg/L is urgent; pH outside 7.5 to 8.3 is "watch"
  const assessed = readings.map(assess);
  const doLow = assessed.some((r) => r.status === "low") || !!s.guidance?.doLow;
  const phOut = assessed.some((r) => r.status === "ph_outside") || !!s.guidance?.phOutside;
  const urgent = doLow || c.urgentSaid;
  const urgency = urgent ? (doLow ? "URGENT: low oxygen" : "URGENT") : phOut ? "Watch: pH outside 7.5 to 8.3" : readings.length ? "No urgent reading" : "No reading confirmed";
  return {
    startedAt: c.startedAt,
    pond: pond ? pond.nameEn : null,
    signs: (s.report?.symptoms ?? []).map((code) => SYMPTOMS.find((x) => x.code === code)?.en ?? code),
    readings: readings.map((r) => `${PARAM_EN[r.param] ?? r.param} ${r.value}${r.unit ? " " + r.unit : ""}`),
    urgency,
    urgent,
    saved: c.saved.length > 0,
    ended: c.ended,
  };
}
