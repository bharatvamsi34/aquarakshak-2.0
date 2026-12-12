import type { AppConfig, Concern, DiaryItem, Pond, PondOverview } from "../../shared/types.ts";
import { withVisitor } from "./visitor.ts";
import type { BrainMiss } from "../../shared/brain/explain.ts";
import type { AskResult, Incident } from "../../shared/brain/memory.ts";

export interface TechStep {
  id: number;
  pondId: string;
  at: string;
  text: string;
  kind: "action" | "medicine";
  done: boolean;
  doneAt: string | null;
  /** The hand-written English meaning of a demo-data step (Judge view); null for a step saved live. */
  meaningEn?: string | null;
}

export interface TechnicianSummary {
  pondId: string;
  title: string;
  sections: { heading: string; lines: string[] }[];
  text: string;
  hasLowDo: boolean;
  /** The same summary in Telugu, for the farmer's view (Judge view shows the English). */
  te: { title: string; sections: { heading: string; lines: string[] }[]; text: string; footer: string };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: withVisitor({ "content-type": "application/json", ...((init?.headers as Record<string, string>) ?? {}) }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body?: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });

/** The browser waits a little longer than the server's own 6-second limit, then uses the keyword parser. */
export const BRAIN_WAIT_MS = 6_500;


/** One call to an AI brain endpoint. Never throws: a miss says why, and the app goes on without the brain. */
async function brainPost<T>(path: string, body: unknown, waitMs = BRAIN_WAIT_MS): Promise<{ ok: true; body: T } | { ok: false; why: BrainMiss }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), waitMs);
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: withVisitor({ "content-type": "application/json" }),
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!res.ok) return { ok: false, why: res.status === 503 ? "no_key" : res.status === 429 ? "limit" : res.status === 504 ? "timeout" : "error" };
    return { ok: true, body: (await res.json()) as T };
  } catch {
    return { ok: false, why: ctl.signal.aborted ? "timeout" : "error" };
  } finally {
    clearTimeout(timer);
  }
}

/** Brain v2: the browser shows "thinking" for at most this long, a little over the server's 4-second limit. */
export const TURN_WAIT_MS = 7_500;

export interface TurnRequest {
  mode: "home" | "report" | "daily" | "ask" | "followup" | "technician";
  text: string;
  history: { who: "app" | "farmer"; text: string }[];
  need: string[];
  pondId: string | null;
}

/** Brain v2: the facts in one answer. On a miss (or after 4.5 s) the keyword parser reads the words. */
async function turn(payload: TurnRequest): Promise<{ ok: true; turn: unknown } | { ok: false; why: BrainMiss }> {
  const r = await brainPost<{ turn?: unknown; records?: unknown }>("/api/brain/turn", payload, TURN_WAIT_MS);
  return r.ok ? { ok: true, turn: r.body } : r;
}

/** Ask the AI brain what the farmer's words say. On a miss, the keyword parser is used. */
async function understand(text: string, step: string): Promise<{ ok: true; understood: unknown } | { ok: false; why: BrainMiss }> {
  const r = await brainPost<{ understood?: unknown }>("/api/brain/understand", { text, step });
  return r.ok ? { ok: true, understood: r.body.understood } : r;
}

/** A similar past incident for this emergency. On a miss there is simply no recall. */
async function recall(payload: { pondId: string; text: string; symptoms: string[] }): Promise<Incident | null> {
  const r = await brainPost<{ incident?: Incident | null }>("/api/brain/recall", payload);
  return r.ok ? (r.body.incident ?? null) : null;
}

/** A reworded question (stage three), already checked on the server; null means speak the fixed line. */
async function reword(payload: { id: string; farmer: string }, signal?: AbortSignal): Promise<{ te: string; en: string; tries: number; fails: string[] } | { fails: string[]; tries: number } | null> {
  try {
    const res = await fetch("/api/brain/reword", {
      method: "POST",
      headers: withVisitor({ "content-type": "application/json" }),
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { ok?: boolean; te?: string; en?: string; tries?: number; fails?: string[] };
    if (body.ok && typeof body.te === "string") return { te: body.te, en: body.en ?? "", tries: body.tries ?? 1, fails: body.fails ?? [] };
    return { fails: body.fails ?? [], tries: body.tries ?? 0 };
  } catch {
    return null;
  }
}

/** The records that answer a question about the ponds. On a miss: null, and the app says it could not answer. */
async function ask(payload: { text: string; pondId: string | null }): Promise<AskResult | null> {
  const r = await brainPost<{ result?: AskResult }>("/api/brain/ask", payload);
  return r.ok ? (r.body.result ?? null) : null;
}

export const api = {
  config: () => call<AppConfig>("/api/config"),
  ponds: () => call<PondOverview[]>("/api/ponds"),
  /** each pond's latest records on or before the demo date: what a conversation reads back */
  pondsAsOf: () => call<PondOverview[]>("/api/ponds?asOf=demo-date"),
  pond: (id: string) => call<PondOverview>(`/api/ponds/${id}`),
  diary: (id: string) => call<{ pond: Pond; items: DiaryItem[] }>(`/api/ponds/${id}/diary`),
  followups: () => call<Concern[]>("/api/followups"),
  summary: (pondId: string, diaryId: number | null) =>
    call<TechnicianSummary>(`/api/ponds/${pondId}/technician-summary${diaryId ? `?session=${diaryId}` : ""}`),
  techSteps: (pondId: string) => call<TechStep[]>(`/api/ponds/${pondId}/tech-steps`),
  tick: (id: number, done: boolean) => post<TechStep>(`/api/tech-steps/${id}/done`, { done }),
  resetDemo: () => post<{ ok: boolean }>("/api/demo/reset"),
  nextDay: () => post<{ ok: boolean; today: string }>("/api/demo/next-day"),
  prevDay: () => post<{ ok: boolean; today: string }>("/api/demo/prev-day"),
  post,
  understand,
  turn,
  recall,
  ask,
  reword,
};
