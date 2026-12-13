import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "./db.ts";
import { ensureVisitor, nextDay, prevDay, parseVisitorId, purgeIdleVisitors, resetVisitor, VISITOR_HEADER, type Visitor } from "./visitors.ts";
import type { ServerConfig } from "./config.ts";
import * as repo from "./repo.ts";
import { HttpError, LimitError } from "./errors.ts";
import { audioSeconds } from "./audio.ts";
import { ipKey, msUntilIstMidnight, PER_IP, PER_VISITOR, RateLimiter, takeDaily } from "./limits.ts";
import { MAX_STT_BYTES, MAX_STT_SECONDS, MAX_TTS_CHARS } from "../../shared/speech/limits.ts";
import { saveDaily, saveFollowup, saveSession, saveTechStep, techSteps, tickTechStep } from "./records.ts";
import { dailyFrom, followupFrom, sessionFrom } from "./validate.ts";
import { clipExt, isClipId, saveClip } from "./clips.ts";
import { technicianSummary } from "./summary.ts";
import { sarvamStt, sarvamTts, speechLang, TtsCache } from "./sarvam.ts";
import { CLIPS } from "../../shared/speech/lines.ts";
import type { AppConfig } from "../../shared/types.ts";
import { BrainError, openAiClient, type BrainClient } from "./brain/client.ts";
import { STEP_QUESTION, understand } from "./brain/understand.ts";
import { answerQuestion, findIncident, incidentCandidates } from "./brain/memory.ts";
import { reword } from "./brain/reword.ts";
import { NEEDS, readTurn, TURN_MODES, type Need, type TurnInput, type TurnMode } from "./brain/turn.ts";
import { canReword } from "../../shared/brain/reword.ts";
import type { Step } from "../../shared/engine/conversation.ts";
import { isMedicineQuestion } from "../../shared/brain/memory.ts";
import { refusesMedical } from "../../shared/brain/medical.ts";
import { isTechnicianReport } from "../../shared/nlu/understand.ts";
import { CallLines } from "./phone/call.ts";
import { phoneRouter } from "./phone/routes.ts";

/** Longest farmer utterance sent to the AI brain. */
export const MAX_BRAIN_CHARS = 300;

export interface AppDeps {
  db: Db;
  config: ServerConfig;
  realNow?: () => number;
  /** For tests: stands in for the network when calling Sarvam. */
  fetchImpl?: typeof fetch;
  /** For tests: stands in for the AI brain's model, so no key is needed. */
  brainClient?: BrainClient;
}

export { HttpError };

/** The phone line's demo farm: one anonymous visitor with the seeded sample ponds, shared by every call. */
export const PHONE_VISITOR = "70686f6e656c696e6500000000000000";

/** How often idle visitors are looked for. */
const PURGE_EVERY_MS = 60 * 60_000;

export function createApp(deps: AppDeps) {
  const { db, config, realNow = Date.now } = deps;
  // Visitors idle for 7 days are deleted with all their data: at start, then every hour.
  purgeIdleVisitors(db, realNow());
  const purgeTimer = setInterval(() => purgeIdleVisitors(db, realNow()), PURGE_EVERY_MS);
  purgeTimer.unref?.();

  const app = express();
  app.disable("x-powered-by");
  // Behind Render's proxy the visitor's address is in X-Forwarded-For; trust only that many hops.
  if (config.trustProxy > 0) app.set("trust proxy", config.trustProxy);
  app.use(express.json({ limit: "100kb" }));

  // Every API request carries the browser's anonymous visitor id. It scopes everything: ponds, diary,
  // readings, follow-ups, technician steps and summaries, Reset demo and the demo clock.
  // Not needed for the clip list and the local-only recorder, which hold no farm data.
  app.use("/api", (req, res, next) => {
    if (req.path === "/clips" || req.path.startsWith("/dev/")) return next();
    try {
      res.locals.visitor = ensureVisitor(db, parseVisitorId(req.get(VISITOR_HEADER)), realNow);
    } catch (err) {
      // drain the body before answering, or the client may see a reset connection instead of the 400
      let sent = false;
      const fail = () => {
        if (!sent) (sent = true), next(err);
      };
      req.resume();
      req.on("end", fail);
      if (req.readableEnded) fail();
      return;
    }
    next();
  });
  const visitorOf = (res: Response): Visitor => res.locals.visitor as Visitor;

  const pondOr404 = (v: Visitor, id: string) => {
    const pond = repo.getPond(db, v.id, id, v.clock.today());
    if (!pond) throw new HttpError(404, "pond not found");
    return pond;
  };

  // ---- AI brain (only when OPENAI_API_KEY is set; tests pass a fake client) ----
  const brain: BrainClient | null = deps.brainClient ?? (config.openaiApiKey ? openAiClient(config.openaiApiKey, config.openaiModel, deps.fetchImpl) : null);
  // Its own counters with the same per-visitor and per-IP windows as Sarvam, and its own daily cap.
  const brainPerVisitor = new RateLimiter(PER_VISITOR);
  const brainPerIp = new RateLimiter(PER_IP);

  app.get("/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ status: "ok" });
  });

  app.get("/api/config", (_req, res) => {
    const v = visitorOf(res);
    const body: AppConfig = {
      speechProvider: config.speechProvider,
      sarvamKeySet: Boolean(config.sarvamApiKey),
      today: v.clock.today(),
      dayOffset: v.clock.offsetDays,
      recorder: config.recorder,
      brainKeySet: Boolean(brain),
      brainModel: brain ? config.openaiModel : null,
      brainNaturalVoice: Boolean(brain) && config.brainNaturalVoice,
      brainFlow: brain ? config.brainFlow : null,
      phoneLine: Boolean(config.phone),
    };
    res.json(body);
  });

  // ?asOf=demo-date: the latest records on or before this visitor's demo date (what a conversation reads back).
  app.get("/api/ponds", (req, res) => {
    const v = visitorOf(res);
    const today = v.clock.today();
    res.json(repo.listPonds(db, v.id, today, req.query.asOf === "demo-date" ? today : null));
  });

  app.get("/api/ponds/:id", (req, res) => {
    const v = visitorOf(res);
    res.json(repo.overview(db, v.id, pondOr404(v, req.params.id)));
  });

  app.get("/api/ponds/:id/diary", (req, res) => {
    const v = visitorOf(res);
    const pond = pondOr404(v, req.params.id);
    res.json({ pond, items: repo.diaryFor(db, v.id, pond.id) });
  });

  app.get("/api/ponds/:id/technician-summary", (req, res) => {
    const v = visitorOf(res);
    const pond = pondOr404(v, req.params.id);
    const diaryId = req.query.session ? Number(req.query.session) : null;
    if (diaryId !== null && !Number.isInteger(diaryId)) throw new HttpError(400, "bad session id");
    res.json(technicianSummary(db, v.id, v.clock, pond.id, diaryId));
  });

  app.get("/api/followups", (_req, res) => {
    res.json(repo.openConcerns(db, visitorOf(res).id));
  });

  app.post("/api/ponds/:id/sessions", (req, res) => {
    const v = visitorOf(res);
    const pond = pondOr404(v, req.params.id);
    const payload = sessionFrom(req.body, pond.id, v.clock.nowMs());
    res.status(201).json(saveSession(db, v.id, v.clock, payload));
  });

  // Brain v2: a daily entry (feed, readings), saved only after one read-back and a clear yes in the browser.
  app.post("/api/ponds/:id/daily", (req, res) => {
    const v = visitorOf(res);
    const pond = pondOr404(v, req.params.id);
    const payload = dailyFrom(req.body, pond.id, v.clock.nowMs());
    res.status(201).json(saveDaily(db, v.id, v.clock, payload));
  });

  app.post("/api/concerns/:id/followups", (req, res) => {
    const v = visitorOf(res);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new HttpError(400, "bad concern id");
    const payload = followupFrom(req.body, id, v.clock.nowMs());
    res.status(201).json(saveFollowup(db, v.id, v.clock, payload));
  });

  app.get("/api/ponds/:id/tech-steps", (req, res) => {
    const v = visitorOf(res);
    res.json(techSteps(db, v.id, pondOr404(v, req.params.id).id));
  });

  app.post("/api/ponds/:id/tech-steps", (req, res) => {
    const v = visitorOf(res);
    const pond = pondOr404(v, req.params.id);
    const text = (req.body as { text?: unknown })?.text;
    if (typeof text !== "string") throw new HttpError(400, "text is required");
    res.status(201).json(saveTechStep(db, v.id, v.clock, pond.id, text));
  });

  app.post("/api/tech-steps/:id/done", (req, res) => {
    const v = visitorOf(res);
    const id = Number(req.params.id);
    const done = (req.body as { done?: unknown })?.done;
    if (!Number.isInteger(id) || typeof done !== "boolean") throw new HttpError(400, "id and done are required");
    res.json(tickTechStep(db, v.id, v.clock, id, done));
  });

  // Reset demo and Simulate next day act on this visitor's farm and clock only.
  app.post("/api/demo/reset", (_req, res) => {
    const v = visitorOf(res);
    resetVisitor(db, v);
    res.json({ ok: true, today: v.clock.today() });
  });

  app.post("/api/demo/next-day", (_req, res) => {
    const v = visitorOf(res);
    nextDay(db, v);
    res.json({ ok: true, today: v.clock.today(), dayOffset: v.clock.offsetDays });
  });

  // Back one day, never earlier than the real today (409 there, and nothing changes).
  app.post("/api/demo/prev-day", (_req, res) => {
    const v = visitorOf(res);
    if (!prevDay(db, v)) throw new HttpError(409, "the demo date is already today");
    res.json({ ok: true, today: v.clock.today(), dayOffset: v.clock.offsetDays });
  });

  // ---- Sarvam speech proxy (only when SARVAM_API_KEY is set) ----
  const sarvam = config.sarvamApiKey
    ? { apiKey: config.sarvamApiKey, ttsModel: config.sarvamTtsModel, ttsSpeaker: config.sarvamTtsSpeaker, ttsSpeakerEn: config.sarvamTtsSpeakerEn, fetchImpl: deps.fetchImpl }
    : null;
  const ttsCache = new TtsCache();
  const needKey = () => {
    if (!sarvam) throw new HttpError(503, "Sarvam: key not set");
    return sarvam;
  };

  // Spending guards (limits.ts): per visitor and per IP, then one global daily cap.
  const perVisitor = new RateLimiter(PER_VISITOR);
  const perIp = new RateLimiter(PER_IP);
  const rateLimit = (req: Request, res: Response) => {
    const now = realNow();
    const wait = Math.max(perVisitor.take(visitorOf(res).id, now), perIp.take(ipKey(req.ip), now));
    if (wait) throw new LimitError(wait, "rate");
  };
  const dailyCap = () => {
    const now = realNow();
    if (!takeDaily(db, config.sarvamDailyCap, now)) throw new LimitError(msUntilIstMidnight(now), "daily");
  };

  app.post("/api/speech/stt", express.raw({ type: ["audio/*", "video/webm"], limit: MAX_STT_BYTES }), async (req, res) => {
    const o = needKey();
    rateLimit(req, res);
    if (!Buffer.isBuffer(req.body) || req.body.length < 200) throw new HttpError(400, "no audio received");
    // the length is read from the audio itself, never from what the browser says
    const seconds = audioSeconds(req.body);
    if (seconds === null) throw new HttpError(415, "audio format not recognised");
    if (seconds > MAX_STT_SECONDS) throw new HttpError(413, `audio longer than ${MAX_STT_SECONDS} seconds`);
    dailyCap();
    // ?lang=en-IN: Judge view's English mic; anything else is Telugu, as before
    const text = await sarvamStt(o, req.body, String(req.headers["content-type"] ?? "audio/webm"), speechLang(req.query.lang));
    res.json({ text });
  });

  app.post("/api/speech/tts", async (req, res) => {
    const o = needKey();
    const text = (req.body as { text?: unknown })?.text;
    // "en-IN": Judge view's English voice; anything else is Telugu, as before
    const lang = speechLang((req.body as { lang?: unknown })?.lang);
    if (typeof text !== "string" || !text.trim()) throw new HttpError(400, "text is required");
    if (text.length > MAX_TTS_CHARS) throw new HttpError(413, `text longer than ${MAX_TTS_CHARS} characters`);
    // a line already spoken costs nothing: served from the cache without touching any limit
    const cacheKey = lang === "te-IN" ? text : `${lang}:${text}`;
    let audio = ttsCache.get(cacheKey);
    if (!audio) {
      rateLimit(req, res);
      dailyCap();
      audio = await sarvamTts(o, text, lang);
      ttsCache.set(cacheKey, audio);
    }
    res.type("audio/mpeg").set("cache-control", "private, max-age=86400").send(audio);
  });

  // Stage one: label the farmer's words. Any failure here is a quiet fallback to the keyword parser in the browser.
  const brainOn = (): BrainClient => {
    if (!brain) throw new HttpError(503, "AI brain: key not set");
    return brain;
  };
  const brainText = (raw: unknown): string => {
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text || text.length > MAX_BRAIN_CHARS) throw new HttpError(400, `text must be 1 to ${MAX_BRAIN_CHARS} characters`);
    return text;
  };
  /** One model call's worth of this visitor's and this IP's limits, then the brain's own daily cap. */
  const brainSpend = (req: Request, v: Visitor) => {
    const now = realNow();
    const wait = Math.max(brainPerVisitor.take(v.id, now), brainPerIp.take(ipKey(req.ip), now));
    if (wait) throw new LimitError(wait, "rate");
    if (!takeDaily(db, config.brainDailyCap, now, "brain_usage")) throw new LimitError(msUntilIstMidnight(now), "daily");
  };
  /** Any failure of the model is a clean 504 or 502: the browser then falls back quietly. Nothing is logged. */
  const brainCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof BrainError) throw new HttpError(err.kind === "timeout" ? 504 : 502, err.message);
      throw new HttpError(502, "AI brain failed");
    }
  };

  // Stage one: label the farmer's words. Any failure here is a quiet fallback to the keyword parser in the browser.
  app.post("/api/brain/understand", async (req, res) => {
    const client = brainOn();
    const body = (req.body ?? {}) as { text?: unknown; step?: unknown };
    const text = brainText(body.text);
    if (typeof body.step !== "string" || !Object.hasOwn(STEP_QUESTION, body.step)) throw new HttpError(400, "step is not one the AI brain is used for");
    // a medicine question is refused by code and never sent to the model (the technician's words still are)
    if (refusesMedical(body.step as Step, text)) throw new HttpError(422, "a medicine question is refused by code, not sent to the AI brain");
    const v = visitorOf(res);
    brainSpend(req, v);
    // only this visitor's ponds, from the database: id, number and side
    const ponds = repo.listPonds(db, v.id, v.clock.today());
    res.json({ understood: await brainCall(() => understand(client, ponds, body.step as Step, text, config.brainTimeoutMs)) });
  });

  // Stage three: natural voice. One allowed fixed question, reworded and checked in code; else the fixed line.
  app.post("/api/brain/reword", async (req, res) => {
    const client = brainOn();
    if (!config.brainNaturalVoice) throw new HttpError(503, "AI brain: natural voice is off");
    const body = (req.body ?? {}) as { id?: unknown; farmer?: unknown };
    if (typeof body.id !== "string" || !canReword(body.id)) throw new HttpError(400, "this line is never reworded");
    const farmer = typeof body.farmer === "string" ? body.farmer.trim().slice(0, MAX_BRAIN_CHARS) : "";
    const v = visitorOf(res);
    brainSpend(req, v);
    res.json(await brainCall(() => reword(client, body.id as string, farmer)));
  });

  // Stage two: a similar past incident on any of this farmer's ponds, or none. The recall is spoken by code.
  app.post("/api/brain/recall", async (req, res) => {
    const client = brainOn();
    const body = (req.body ?? {}) as { pondId?: unknown; text?: unknown; symptoms?: unknown };
    const v = visitorOf(res);
    const pond = pondOr404(v, typeof body.pondId === "string" ? body.pondId : "");
    const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_BRAIN_CHARS) : "";
    const symptoms = Array.isArray(body.symptoms) ? body.symptoms.filter((x): x is string => typeof x === "string").slice(0, 10) : [];
    const ponds = repo.listPonds(db, v.id, v.clock.today());
    // no past incident with technician steps: nothing to ask the model, and nothing is spent
    if (!incidentCandidates(db, v.id).length) return void res.json({ incident: null });
    brainSpend(req, v);
    const out = await brainCall(() => findIncident(client, db, v.id, ponds, { pondId: pond.id, text, symptoms }, config.brainTimeoutMs));
    res.json({ incident: out.incident, rejected: out.rejected });
  });

  // Stage two: "Ask about my ponds". The model points at record ids; only this visitor's records on the pond asked
  // about come back, and the answer is spoken by code from them.
  app.post("/api/brain/ask", async (req, res) => {
    const client = brainOn();
    const body = (req.body ?? {}) as { text?: unknown; pondId?: unknown };
    const text = brainText(body.text);
    const v = visitorOf(res);
    const askedPondId = typeof body.pondId === "string" ? pondOr404(v, body.pondId).id : null;
    // a medicine, dose, treatment or disease question is never sent to the model: no records, and the engine
    // answers with the fixed refusal (memory.ts)
    if (isMedicineQuestion(text)) return void res.json({ result: { about: "ponds", pondId: askedPondId, records: [] }, dropped: 0 });
    brainSpend(req, v);
    const ponds = repo.listPonds(db, v.id, v.clock.today());
    const out = await brainCall(() => answerQuestion(client, db, v.id, ponds, v.clock.today(), text, askedPondId, config.brainTimeoutMs));
    res.json({ result: out.result, dropped: out.dropped });
  });

  // Brain v2: one call per farmer answer. Every fact comes back as data and is checked by the engine against the
  // farmer's words; the records sent are this visitor's own (the known pond's, or by id for a question).
  app.post("/api/brain/turn", async (req, res) => {
    const client = brainOn();
    if (config.brainFlow !== "v2") throw new HttpError(503, "AI brain: brain v2 is off");
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = brainText(body.text);
    if (typeof body.mode !== "string" || !TURN_MODES.includes(body.mode as TurnMode)) throw new HttpError(400, "mode is invalid");
    const v = visitorOf(res);
    const pondId = typeof body.pondId === "string" && body.pondId ? pondOr404(v, body.pondId).id : null;
    const history = (Array.isArray(body.history) ? body.history : [])
      .slice(-10)
      .filter((h): h is { who: string; text: string } => !!h && typeof h === "object" && typeof (h as { text?: unknown }).text === "string")
      .map((h) => ({ who: h.who === "app" ? ("app" as const) : ("farmer" as const), text: h.text.slice(0, MAX_BRAIN_CHARS) }));
    const need = (Array.isArray(body.need) ? body.need : []).filter((n): n is Need => typeof n === "string" && (NEEDS as readonly string[]).includes(n));
    const input: TurnInput = { mode: body.mode as TurnMode, text, history, need, pondId };
    // the same refusal, by code: only the technician's own words may name a medicine (After the call, or "the
    // technician said ..." at the Home mic); a question about one is never sent to the model
    if (isMedicineQuestion(text) && input.mode !== "technician" && !(input.mode === "home" && isTechnicianReport(text))) {
      throw new HttpError(422, "a medicine question is refused by code, not sent to the AI brain");
    }
    brainSpend(req, v);
    const today = v.clock.today();
    const ponds = repo.listPonds(db, v.id, today);
    res.json(await brainCall(() => readTurn(client, db, v.id, ponds, today, input, config.brainTurnTimeoutMs)));
  });

  // ---- The phone line (prototype): 503 on every /phone route unless all its settings are set ----
  const callLines = new CallLines({ db, config, brain, realNow, visitor: () => ensureVisitor(db, PHONE_VISITOR, realNow) });
  app.use("/phone", phoneRouter({ phone: config.phone ?? null, lines: callLines, fetchImpl: deps.fetchImpl, realNow }));

  // ---- Pre-recorded Telugu clips ----
  app.get("/api/clips", (_req, res) => {
    res.json({ recorder: config.recorder, clips: [...CLIPS.entries()].map(([id, te]) => ({ id, te })) });
  });
  if (config.recorder) {
    const targets = [config.clipsDir, join(config.webDist, "audio", "te")].filter((d, i, a) => a.indexOf(d) === i);
    app.put("/api/dev/clips/:id", express.raw({ type: "audio/*", limit: "2mb" }), (req, res) => {
      const id = String(req.params.id);
      if (!isClipId(id)) throw new HttpError(404, "unknown clip");
      const ext = clipExt(req.headers["content-type"]);
      if (!ext) throw new HttpError(415, "send audio/webm, audio/ogg, audio/mpeg or audio/wav");
      if (!Buffer.isBuffer(req.body) || req.body.length < 200) throw new HttpError(400, "recording is empty");
      saveClip(existsSync(config.webDist) ? targets : [config.clipsDir], id, ext, req.body);
      res.json({ ok: true, id });
    });
  }

  app.use("/api", (req, res) => {
    // Read and discard any request body first: answering before it is read can reset the
    // connection, so the client would see a dropped connection instead of a clean 404.
    req.resume();
    req.on("end", () => res.status(404).json({ error: "not found" }));
    if (req.readableEnded) res.status(404).json({ error: "not found" });
  });

  // The built web app. In development Vite serves it instead.
  const index = join(config.webDist, "index.html");
  if (existsSync(index)) {
    app.use(express.static(config.webDist, { index: false, maxAge: "1h" }));
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      res.sendFile(index);
    });
  } else {
    app.get("/", (_req, res) => {
      res.type("text").send("AquaRakshak API is running. Build the web app (npm run build) to serve the UI here.");
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // body-parser errors (e.g. 413 too large) carry their own 4xx status
    const own = (err as { status?: unknown })?.status;
    const status = err instanceof HttpError ? err.status : typeof own === "number" && own >= 400 && own < 500 ? own : 500;
    if (err instanceof LimitError) res.set("retry-after", String(Math.ceil(err.retryAfterMs / 1000)));
    if (status === 500) console.error(err);
    res.status(status).json({ error: err instanceof Error && status !== 500 ? err.message : "internal error" });
  });

  /** Stop the hourly cleanup (tests). */
  const stop = () => clearInterval(purgeTimer);
  return { app, stop };
}
