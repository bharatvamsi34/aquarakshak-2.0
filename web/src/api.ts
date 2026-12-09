import type { AppConfig, Concern, DiaryItem, Pond, PondOverview } from "../../shared/types.ts";
import { withVisitor } from "./visitor.ts";
import type { BrainMiss } from "../../shared/brain/explain.ts";

export interface TechStep {
  id: number;
  pondId: string;
  at: string;
  text: string;
  kind: "action" | "medicine";
  done: boolean;
  doneAt: string | null;
}

export interface TechnicianSummary {
  pondId: string;
  title: string;
  sections: { heading: string; lines: string[] }[];
  text: string;
  hasLowDo: boolean;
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


/** Ask the AI brain what the farmer's words say. Never throws: a miss says why, and the parser is used. */
async function understand(text: string, step: string): Promise<{ ok: true; understood: unknown } | { ok: false; why: BrainMiss }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), BRAIN_WAIT_MS);
  try {
    const res = await fetch("/api/brain/understand", {
      method: "POST",
      headers: withVisitor({ "content-type": "application/json" }),
      body: JSON.stringify({ text, step }),
      signal: ctl.signal,
    });
    if (!res.ok) return { ok: false, why: res.status === 503 ? "no_key" : res.status === 429 ? "limit" : res.status === 504 ? "timeout" : "error" };
    const body = (await res.json()) as { understood?: unknown };
    return { ok: true, understood: body.understood };
  } catch {
    return { ok: false, why: ctl.signal.aborted ? "timeout" : "error" };
  } finally {
    clearTimeout(timer);
  }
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
};
