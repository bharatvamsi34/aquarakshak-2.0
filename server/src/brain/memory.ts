// Stage two of the AI brain, server side: the model points at records by id, and nothing else.
// Candidates are read here from this visitor's own records only. Any id the model returns that is not one of
// those candidates is dropped; records on a pond other than the one asked about are dropped. The spoken answer is
// built later by code from the records themselves (shared/brain/memory.ts), never from the model's words.

import type { Db } from "../db.ts";
import type { Param, Pond, Unit } from "../../../shared/types.ts";
import { sampleMeaning } from "../../../shared/engine/aftercall.ts";
import type { AskRecord, AskResult, Incident } from "../../../shared/brain/memory.ts";
import { BrainError, withTimeout, type BrainClient } from "./client.ts";

type Row = Record<string, unknown>;

/** How many of each kind of record per pond the model may choose from. */
const LIMITS = { readings: 30, feed: 14, concerns: 10, tech: 20 };
/** At most this many record ids are accepted from one answer. */
const MAX_IDS = 20;

const ymd = (iso: string) => iso.slice(0, 10);

async function ask(client: BrainClient, system: string, user: string, schema: { name: string; schema: object }, timeoutMs: number): Promise<Row> {
  const out = await withTimeout(client, { system, user, schema }, timeoutMs);
  try {
    const json = JSON.parse(out) as unknown;
    if (json && typeof json === "object" && !Array.isArray(json)) return json as Row;
  } catch {
    /* fall through */
  }
  throw new BrainError("empty", "AI brain answer was not JSON");
}

// ---------- past-incident recall ----------

/** This visitor's past incidents that have technician steps, on any of their ponds, newest first. */
export function incidentCandidates(db: Db, v: string): Incident[] {
  const rows = db.prepare("SELECT * FROM concerns WHERE visitor_id = ? ORDER BY opened_at DESC, id DESC LIMIT 50").all(v) as Row[];
  const steps = db.prepare("SELECT text, kind, is_sample FROM tech_steps WHERE visitor_id = ? AND concern_id = ? ORDER BY at, id");
  return rows
    .map((r) => ({
      id: Number(r.id),
      pondId: String(r.pond_id),
      openedAt: String(r.opened_at),
      summaryTe: String(r.summary_te),
      summaryEn: String(r.summary_en),
      helped: r.helped == null ? null : r.helped === 1,
      steps: (steps.all(v, Number(r.id)) as Row[]).map((s) => ({
        text: String(s.text), kind: s.kind === "medicine" ? ("medicine" as const) : ("action" as const), meaningEn: sampleMeaning(String(s.text), s.is_sample === 1),
      })),
    }))
    .filter((i) => i.steps.length > 0);
}

const RECALL_SCHEMA = {
  name: "recall",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["incidentId"],
    properties: { incidentId: { type: ["integer", "null"] } },
  },
};

const RECALL_SYSTEM = `A shrimp farmer is reporting a problem at a pond now. You are given the farmer's own past incidents.
Pick the one past incident most similar to today's problem (similar signs: feeding, water colour, prawns at the edge, deaths, smell),
or none if no past incident is clearly similar. Do not advise and do not explain. Return JSON: {"incidentId": <id> or null}.`;

/**
 * The past incident most like today's report, or null. Only the incidents' ids, ponds, dates, symptom codes and
 * English summaries are sent: not the technician's words.
 */
export async function findIncident(
  client: BrainClient, db: Db, v: string, ponds: Pond[], report: { pondId: string; text: string; symptoms: string[] }, timeoutMs: number,
): Promise<{ incident: Incident | null; rejected: boolean; asked: boolean }> {
  const candidates = incidentCandidates(db, v);
  if (!candidates.length) return { incident: null, rejected: false, asked: false };
  const pondNo = (id: string) => ponds.find((p) => p.id === id)?.number ?? null;
  const list = candidates.map((c) => ({ id: c.id, pond: pondNo(c.pondId), date: ymd(c.openedAt), summary: c.summaryEn }));
  const user = `Today, pond ${pondNo(report.pondId)}: the farmer said: ${report.text}\nSymptom codes heard: ${report.symptoms.join(", ") || "none"}\nPast incidents: ${JSON.stringify(list)}`;
  const out = await ask(client, RECALL_SYSTEM, user, RECALL_SCHEMA, timeoutMs);
  const id = out.incidentId;
  if (id === null) return { incident: null, rejected: false, asked: true };
  const hit = candidates.find((c) => c.id === id);
  // an id that is not one of this farmer's incidents is dropped
  return { incident: hit ?? null, rejected: !hit, asked: true };
}

// ---------- "Ask about my ponds" ----------

/** This visitor's recent records on every pond, keyed by the ids the model sees ("r:12", "f:3", "c:5", "t:9"). */
export function askCandidates(db: Db, v: string, ponds: Pond[]): Map<string, AskRecord> {
  const out = new Map<string, AskRecord>();
  for (const p of ponds) {
    const q = (sql: string, limit: number) => db.prepare(sql).all(v, p.id, limit) as Row[];
    for (const r of q("SELECT * FROM readings WHERE visitor_id = ? AND pond_id = ? ORDER BY taken_at DESC, id DESC LIMIT ?", LIMITS.readings)) {
      out.set(`r:${r.id}`, { id: `r:${r.id}`, pondId: p.id, at: String(r.taken_at), kind: "reading", param: r.param as Param, value: Number(r.value), unit: r.unit as Unit });
    }
    for (const r of q("SELECT * FROM feed_logs WHERE visitor_id = ? AND pond_id = ? ORDER BY date DESC, id DESC LIMIT ?", LIMITS.feed)) {
      out.set(`f:${r.id}`, { id: `f:${r.id}`, pondId: p.id, at: `${r.date}T12:00:00.000Z`, kind: "feed", qtyKg: Number(r.qty_kg) });
    }
    for (const r of q("SELECT * FROM concerns WHERE visitor_id = ? AND pond_id = ? ORDER BY opened_at DESC, id DESC LIMIT ?", LIMITS.concerns)) {
      out.set(`c:${r.id}`, { id: `c:${r.id}`, pondId: p.id, at: String(r.opened_at), kind: "concern", summaryTe: String(r.summary_te), summaryEn: String(r.summary_en) });
    }
    for (const r of q("SELECT * FROM tech_steps WHERE visitor_id = ? AND pond_id = ? ORDER BY at DESC, id DESC LIMIT ?", LIMITS.tech)) {
      out.set(`t:${r.id}`, { id: `t:${r.id}`, pondId: p.id, at: String(r.at), kind: "tech", text: String(r.text), medicine: r.kind === "medicine", meaningEn: sampleMeaning(String(r.text), r.is_sample === 1) });
    }
  }
  return out;
}

const ASK_SCHEMA = {
  name: "pond_question",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["about", "pondId", "recordIds"],
    properties: {
      about: { type: "string", enum: ["ponds", "not_ponds"] },
      pondId: { type: ["string", "null"] },
      recordIds: { type: "array", items: { type: "string" } },
    },
  },
};

function askSystem(ponds: Pond[], today: string): string {
  return `A shrimp farmer asks a question about their ponds' diary. Today is ${today}. Their ponds:
${ponds.map((p) => `- id "${p.id}": pond ${p.number}, ${p.sideEn} side (${p.sideTe})`).join("\n")}
You are given his diary records, each with an id. You never answer in words: you only point at records.
Return JSON:
- about: "ponds" if the question is about these ponds or their records; "not_ponds" for anything else (weather, prices, general advice, other topics).
- pondId: the id of the pond the question is about, if it names one; else null.
- recordIds: the ids of the records that answer the question, most relevant first, at most 5. Empty if none answers it.`;
}

/** Text sent for one record: its id, pond, date and what it holds. Technician steps go as the farmer said them. */
function recordForModel(r: AskRecord, pondNo: number | null) {
  const base = { id: r.id, pond: pondNo, date: ymd(r.at) };
  switch (r.kind) {
    case "reading": return { ...base, kind: "reading", param: r.param, value: r.value, unit: r.unit };
    case "feed": return { ...base, kind: "feed", kg: r.qtyKg };
    case "concern": return { ...base, kind: "problem reported", summary: r.summaryEn };
    case "tech": return { ...base, kind: r.medicine ? "technician step (medicine)" : "technician step", words: r.text };
  }
}

/**
 * The records that answer a question, as this visitor's own records. `askedPondId` is the pond code has already
 * found in the question or the screen; when it is null the model's pond is used if it is one of this farmer's.
 * Records on any other pond are dropped here, and again by the engine.
 */
export async function answerQuestion(
  client: BrainClient, db: Db, v: string, ponds: Pond[], today: string, text: string, askedPondId: string | null, timeoutMs: number,
): Promise<{ result: AskResult; dropped: number }> {
  const candidates = askCandidates(db, v, ponds);
  const pondNo = (id: string) => ponds.find((p) => p.id === id)?.number ?? null;
  const records = [...candidates.values()].map((r) => recordForModel(r, pondNo(r.pondId)));
  const out = await ask(client, askSystem(ponds, today), `Question: ${text}\nRecords: ${JSON.stringify(records)}`, ASK_SCHEMA, timeoutMs);
  const about = out.about === "not_ponds" ? "not_ponds" : "ponds";
  const modelPond = typeof out.pondId === "string" && ponds.some((p) => p.id === out.pondId) ? out.pondId : null;
  const ids = Array.isArray(out.recordIds) ? out.recordIds.filter((x): x is string => typeof x === "string").slice(0, MAX_IDS) : [];
  const pond = askedPondId ?? modelPond;
  const found = ids.map((id) => candidates.get(id)).filter((r): r is AskRecord => !!r);
  const kept = found.filter((r) => pond !== null && r.pondId === pond);
  return { result: { about, pondId: modelPond, records: about === "ponds" ? kept : [] }, dropped: ids.length - kept.length };
}
