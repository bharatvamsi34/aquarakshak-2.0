import { useCallback, useEffect, useRef, useState } from "react";
import { start, step, type ChecklistItem, type Ctx, type Effect, type Input, type Mode, type Reply, type Session } from "../../../shared/engine/conversation.ts";
import { cannotListen, type Line } from "../../../shared/speech/lines.ts";
import type { Concern } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { skipModel } from "../../../shared/brain/gate.ts";
import { canReword, checkRewording, REWORD_WAIT_MS, rewordedLine } from "../../../shared/brain/reword.ts";
import type { BrainHow, BrainUse } from "../../../shared/brain/explain.ts";
import type { ListenFailure, Recognizer, Speaker } from "../speech/types.ts";
import { glossFarmer } from "../../../shared/nlu/gloss.ts";
import { ScreenAwake } from "../wakeLock.ts";

export type Source = "mic" | "demo" | "typed" | "edited" | "button";

type NewTurn = { who: "app"; lines: Line[] } | { who: "farmer"; text: string; source: Source; before: Session; gloss: string };
export type Turn = NewTurn & { id: number };

export type Status = "idle" | "listening" | "understanding" | "speaking" | "saving";


export interface ConversationOptions {
  ctx: () => Ctx;
  recognizer: Recognizer;
  speaker: Speaker;
  mode: Mode;
  pondId: string | null;
  concern?: Concern;
  checklist?: ChecklistItem[];
  /** Opened by tapping the mic on Home: listen at once instead of speaking the first question. */
  listenFirst: boolean;
  onSaved: () => void;
  /** The server has an AI brain key. Without it, every answer is read by the keyword parser, exactly as before. */
  brain?: boolean;
  /** Natural voice (stage three): a few fixed questions may be reworded by the AI brain. */
  naturalVoice?: boolean;
}

/** One question that could have been reworded, and what happened (for the display). */
export interface RewordEvent {
  fromId: string;
  fromTe: string;
  fromEn: string;
  /** used: the reworded line was spoken; else why the fixed line was. */
  outcome: "used" | "failed_checks" | "late" | "unavailable" | "no_voice";
  te?: string;
  en?: string;
  fails: string[];
  ms: number;
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const HARD_FAILURES: ListenFailure[] = ["not_allowed", "offline", "network", "unavailable", "error"];

export function useConversation(o: ConversationOptions) {
  const [reply, setReply] = useState<Reply | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [failure, setFailure] = useState<ListenFailure | null>(o.recognizer.available() ? null : "unavailable");
  const [demo, setDemo] = useState(!o.recognizer.available());
  const [brainUse, setBrainUse] = useState<BrainUse | null>(null);
  const [rewords, setRewords] = useState<RewordEvent[]>([]);
  /** The farmer's last words that said something (not a plain yes or no), which a reworded question may acknowledge. */
  const lastFarmer = useRef("");

  const session = useRef<Session | null>(null);
  const nextId = useRef(1);
  const alive = useRef(true);
  const demoRef = useRef(demo);
  demoRef.current = demo;
  const opts = useRef(o);
  opts.current = o;

  const push = (t: NewTurn): number => {
    const id = nextId.current++;
    setTurns((ts) => [...ts, { ...t, id }]);
    return id;
  };

  // Each listening session and each turn (one input and the reply it gets) has an id. A tap, a typed answer
  // or a new mic tap starts a new one; anything still running from an older one (a cancelled listening session
  // reporting "nothing heard", a stopped reply going on to listen) is ignored. No retry message after a tap.
  const listenSeq = useRef(0);
  const turnSeq = useRef(0);
  const saving = useRef(false);
  // Sample answers used in this conversation, and the technician steps saved in it (text → id).
  const [used, setUsed] = useState<string[]>([]);
  const savedSteps = useRef(new Map<string, number>());

  /** Stop listening and speaking now (a tap): the listening session is cancelled and its later result ignored. */
  const interrupt = () => {
    listenSeq.current++;
    opts.current.recognizer.abort();
    opts.current.speaker.stop();
    setInterim("");
    if (!saving.current) setStatus("idle");
  };

  const listen = useCallback(async () => {
    if (!alive.current) return;
    const id = ++listenSeq.current;
    opts.current.speaker.stop();
    setStatus("listening");
    setInterim("");
    const res = await opts.current.recognizer.listen((t) => id === listenSeq.current && setInterim(t));
    if (!alive.current || id !== listenSeq.current) return; // cancelled by a tap: its result is ignored
    setInterim("");
    setStatus("idle");
    if (res.ok) {
      setFailure(null);
      await apply({ type: "heard", text: res.text }, { text: res.text, source: "mic" });
      return;
    }
    if (res.reason === "busy" || res.reason === "aborted") return;
    if (HARD_FAILURES.includes(res.reason)) {
      // Service failure: say so clearly, keep everything, offer the labelled demo mode.
      setFailure(res.reason);
      setDemo(true);
      if (res.reason === "unavailable") await tellCannotListen();
      return;
    }
    await apply({ type: "nothing_heard" }, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perform = useCallback(async (effect: Effect): Promise<Input> => {
    // the AI brain looks something up: the screen shows "understanding", taps wait, and any miss means "nothing found"
    if (effect.type === "find_incident" || effect.type === "ask_records") {
      saving.current = true;
      setStatus("understanding");
      try {
        if (effect.type === "find_incident") return { type: "incident_result", incident: await api.recall(effect.payload) };
        return { type: "ask_result", result: await api.ask(effect.payload) };
      } finally {
        saving.current = false;
        setStatus("idle");
      }
    }
    // the same technician step is never saved twice in one conversation
    const stepKey = effect.type === "save_tech_step" ? effect.payload.text.trim().replace(/\s+/g, " ") : null;
    const already = stepKey !== null ? savedSteps.current.get(stepKey) : undefined;
    if (already !== undefined) return { type: "save_result", ok: true, id: already } as const;
    saving.current = true;
    setStatus("saving");
    try {
      let res: { id: number };
      switch (effect.type) {
        case "save_session":
          res = await api.post(`/api/ponds/${effect.payload.pondId}/sessions`, effect.payload);
          break;
        case "save_followup":
          res = await api.post(`/api/concerns/${effect.payload.concernId}/followups`, effect.payload);
          break;
        case "save_tech_step":
          res = await api.post(`/api/ponds/${effect.payload.pondId}/tech-steps`, { text: effect.payload.text });
          break;
        case "tick_step":
          res = await api.tick(effect.payload.id, effect.payload.done);
          break;
      }
      if (stepKey !== null) savedSteps.current.set(stepKey, res.id);
      opts.current.onSaved();
      return { type: "save_result", ok: true, id: res.id } as const;
    } catch {
      return { type: "save_result", ok: false } as const;
    } finally {
      saving.current = false;
      setStatus("idle");
    }
  }, []);

  /** For the display: what the AI brain's lookup came back with (record ids and ponds only). */
  const lookupFound = (input: Input, ponds: { id: string; nameEn: string }[]): string => {
    const name = (id: string | null) => ponds.find((p) => p.id === id)?.nameEn ?? "a pond that is not this farmer's";
    if (input.type === "incident_result") {
      const i = input.incident;
      return i ? `Past incident #${i.id}: ${name(i.pondId)}, ${i.openedAt.slice(0, 10)}, ${i.steps.length} technician steps` : "No similar past incident (or the AI brain was not available)";
    }
    if (input.type !== "ask_result") return "";
    const res = input.result;
    if (!res) return "No answer (the AI brain was not available)";
    if (res.about === "not_ponds") return "Not a question about the ponds";
    return res.records.length ? `Records ${res.records.map((x) => `${x.id} (${name(x.pondId)})`).join(", ")}` : "No record answers it";
  };

  /** Feed one input to the state machine, show and speak the reply, then act on it. */
  const apply = useCallback(
    async (input: Input, farmer: { text: string; source: Source; gloss?: string } | null, base?: Session, turn = ++turnSeq.current): Promise<void> => {
      const s = base ?? session.current;
      if (!s) return;
      if (farmer) {
        // a tapped button or a plain yes/no says nothing to acknowledge
        if (input.type === "heard" && skipModel(s.step, farmer.text, opts.current.ctx().ponds) !== "clear_yes_no") lastFarmer.current = farmer.text;
        const gloss = farmer.gloss ?? glossFarmer(farmer.text, opts.current.ctx().ponds, s.step);
        push({ who: "farmer", text: farmer.text, source: farmer.source, before: s, gloss });
      }
      // The AI brain reads spoken, typed and sample answers (never taps) unless code can settle them at once.
      let use: BrainHow | null = null;
      if (input.type === "heard" && farmer) {
        const skip = skipModel(s.step, input.text, opts.current.ctx().ponds);
        if (!opts.current.brain) use = { by: "parser", why: "no_key" };
        else if (skip) use = { by: "code", why: skip };
        else {
          setStatus("understanding"); // the screen shows "Understanding what you said…" while the model works
          const res = await api.understand(input.text, s.step);
          if (!alive.current || turn !== turnSeq.current) return; // a tap or a newer answer took over
          setStatus((st) => (st === "understanding" ? "idle" : st));
          if (res.ok) {
            input = { ...input, understood: res.understood };
            use = { by: "model" };
          } else use = { by: "parser", why: res.why };
        }
      }
      const r = step(s, input, opts.current.ctx());
      if (input.type === "incident_result" || input.type === "ask_result") use = { by: "lookup", found: lookupFound(input, opts.current.ctx().ponds) };
      if (use) setBrainUse({ ...use, trace: r.trace });
      session.current = r.session;
      setReply(r);
      const turnId = r.say.length ? push({ who: "app", lines: r.say }) : -1;
      if (r.effect?.type === "find_incident") {
        // the past-incident lookup starts now, while the pond history is being spoken
        const lookup = api.recall(r.effect.payload);
        let pending = true;
        void lookup.finally(() => (pending = false));
        await speak(r.say);
        saving.current = true;
        if (pending) setStatus("understanding");
        const incident = await lookup;
        saving.current = false;
        setStatus((st) => (st === "understanding" ? "idle" : st));
        return apply({ type: "incident_result", incident }, null, undefined, turn === turnSeq.current ? turn : ++turnSeq.current);
      }
      if (r.effect) {
        if (r.say.length) await speak(r.say);
        // the save goes ahead even if the farmer tapped meanwhile: it was confirmed (taps wait while saving)
        const result = await perform(r.effect);
        return apply(result, null, undefined, turn === turnSeq.current ? turn : ++turnSeq.current);
      }
      await say(r.say, turnId, turn);
      if (turn !== turnSeq.current) return; // a newer input took over: this reply does not go on to listen
      const auto = r.listen && !demoRef.current && r.session.failures < 2 && r.buttons.length === 0;
      if (auto && alive.current) void listen();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** The browser cannot listen: say so in the conversation itself (Telugu and English), once. */
  const toldCannotListen = useRef(false);
  const tellCannotListen = async () => {
    if (toldCannotListen.current) return;
    toldCannotListen.current = true;
    const l = cannotListen();
    push({ who: "app", lines: [l] });
    await speak([l]);
  };

  /**
   * Speak a reply. If its last line is one of the few questions the AI brain may reword (natural voice), the
   * rewording is requested at once, while the lines before it are spoken. It is used only if it passed the checks
   * (on the server, and again here), the voice can speak a line with no recorded clip, and it arrives in time:
   * the conversation never waits more than REWORD_WAIT_MS for it. Otherwise the fixed line is spoken.
   */
  const say = async (lines: Line[], turnId: number, turn: number) => {
    const q = lines[lines.length - 1];
    if (!q || !opts.current.brain || !opts.current.naturalVoice || !canReword(q.id)) return speak(lines);
    const log = (e: Omit<RewordEvent, "fromId" | "fromTe" | "fromEn">) => setRewords((rs) => [...rs, { fromId: q.id, fromTe: q.te, fromEn: q.en, ...e }]);
    if (!(opts.current.speaker.speaksFreeText?.() ?? false)) {
      log({ outcome: "no_voice", fails: [], ms: 0 });
      return speak(lines);
    }
    const started = performance.now();
    const ctl = new AbortController();
    let got: Awaited<ReturnType<typeof api.reword>> | undefined;
    const req = api.reword({ id: q.id, farmer: lastFarmer.current }, ctl.signal).then((r) => (got = r));
    await speak(lines.slice(0, -1));
    if (got === undefined && alive.current && turn === turnSeq.current) {
      // the question is about to be spoken: the screen says so, and never looks ready for an answer meanwhile
      setStatus("speaking");
      await Promise.race([req, delay(Math.max(0, started + REWORD_WAIT_MS - performance.now()))]);
    }
    const ms = Math.round(performance.now() - started);
    if (got === undefined) ctl.abort();
    if (!alive.current) return;
    let out = q;
    const res = got as Awaited<ReturnType<typeof api.reword>> | undefined;
    if (res === undefined) log({ outcome: "late", fails: [], ms });
    else if (res === null) log({ outcome: "unavailable", fails: [], ms });
    else if (!("te" in res)) log({ outcome: "failed_checks", fails: res.fails, ms });
    else {
      // checked on the server; checked again here, so a line that fails is never spoken
      const fail = checkRewording(q.id, res.te);
      if (fail) log({ outcome: "failed_checks", fails: [...res.fails, fail], ms });
      else {
        out = rewordedLine(q.id, res.te, res.en);
        log({ outcome: turn === turnSeq.current ? "used" : "late", te: out.te, en: out.en, fails: res.fails, ms });
      }
    }
    if (turn !== turnSeq.current) return; // the farmer answered (a tap) before the question was spoken
    if (out !== q) setTurns((ts) => ts.map((t) => (t.id === turnId && t.who === "app" ? { ...t, lines: t.lines.map((l, i) => (i === t.lines.length - 1 ? out : l)) } : t)));
    await speak([out]);
  };

  const speak = async (lines: Line[]) => {
    if (!lines.length || !alive.current) return;
    setStatus("speaking");
    await opts.current.speaker.speak(lines);
    if (alive.current) setStatus((st) => (st === "speaking" ? "idle" : st));
  };

  // Keep the screen on while listening, speaking or saving; let it sleep when idle.
  const awake = useRef<ScreenAwake | null>(null);
  useEffect(() => {
    awake.current = new ScreenAwake();
    return () => awake.current?.dispose();
  }, []);
  useEffect(() => {
    awake.current?.set(status !== "idle");
  }, [status]);

  // Start once
  useEffect(() => {
    alive.current = true;
    const first = start(opts.current.ctx(), { mode: o.mode, pondId: o.pondId, concern: o.concern, checklist: o.checklist });
    session.current = first.session;
    setReply(first);
    const firstId = push({ who: "app", lines: first.say });
    const turn = turnSeq.current;
    void (async () => {
      if (o.listenFirst && !demoRef.current) return void listen();
      await say(first.say, firstId, turn);
      if (turn !== turnSeq.current) return; // the farmer already answered (a tap) while it was speaking
      if (!opts.current.recognizer.available()) await tellCannotListen();
      if (first.listen && !demoRef.current && turn === turnSeq.current) void listen();
    })();
    return () => {
      alive.current = false;
      opts.current.recognizer.abort();
      opts.current.speaker.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Offline is announced at once, not only on the next tap (M0 card H3).
  useEffect(() => {
    const off = () => {
      opts.current.recognizer.abort();
      setFailure("offline");
      setDemo(true);
    };
    const on = () => setFailure((f) => (f === "offline" ? null : f));
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    if (!navigator.onLine) off();
    return () => {
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
    };
  }, []);

  // Rapid taps wedged Chrome's recogniser in M0 (card H5): ignore taps while it starts or stops,
  // and any second tap within half a second.
  const lastTap = useRef(0);
  const micTap = () => {
    const now = performance.now();
    if (now - lastTap.current < 500 || opts.current.recognizer.busy?.()) return;
    lastTap.current = now;
    if (status === "listening") return opts.current.recognizer.stop();
    if (status === "saving" || status === "understanding") return;
    setDemo(false);
    setFailure(null);
    turnSeq.current++; // a reply still speaking does not go on to start a second listening session
    void listen();
  };

  const tap = (value: string, te: string, en: string) => {
    if (saving.current) return;
    interrupt();
    void apply({ type: "tap", value }, { text: te, source: "button", gloss: en });
  };

  const demoSay = (text: string, en?: string) => {
    if (saving.current) return;
    interrupt();
    setUsed((u) => (u.includes(text) ? u : [...u, text]));
    void apply({ type: "heard", text }, { text, source: "demo", gloss: en });
  };
  const typed = (text: string) => {
    if (!text.trim() || saving.current) return;
    interrupt();
    void apply({ type: "heard", text: text.trim() }, { text: text.trim(), source: "typed" });
  };

  /** Correct the last thing the farmer said: rewind to just before it and apply the corrected text. */
  const editLast = (text: string) => {
    const lastFarmer = [...turns].reverse().find((t) => t.who === "farmer");
    if (!lastFarmer || lastFarmer.who !== "farmer" || !text.trim() || saving.current) return;
    interrupt();
    setTurns((ts) => ts.slice(0, ts.findIndex((t) => t.id === lastFarmer.id)));
    void apply({ type: "heard", text: text.trim() }, { text: text.trim(), source: "edited" }, lastFarmer.before);
  };

  return { reply, turns, status, interim, failure, demo, setDemo, micTap, tap, demoSay, typed, editLast, used, interrupt, brainUse, rewords };
}
