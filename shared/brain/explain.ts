// How one farmer answer was read, in plain English for the display: by the AI brain (then checked by code),
// by the keyword parser because the brain was not available, or by code alone. Display only.

import type { Reply } from "../engine/conversation.ts";
import type { SkipReason } from "./gate.ts";
import { RULE_EN } from "./understanding.ts";
import { SYMPTOMS } from "../nlu/lexicon.ts";
import { PARAM_EN } from "../speech/lines.ts";

/** Why the AI brain's understanding was not used for a turn. */
export type BrainMiss = "no_key" | "timeout" | "limit" | "error";

export type BrainHow =
  | { by: "model" }
  | { by: "parser"; why: BrainMiss }
  | { by: "code"; why: SkipReason }
  /** Stage two: the AI brain pointed at saved records (a past incident, or the records for a question). */
  | { by: "lookup"; found: string };
export type BrainUse = BrainHow & { trace: Reply["trace"] };

export interface BrainExplained {
  how: string;
  /** What the AI understood, after the code checks. Null when the AI was not used. */
  understood: string | null;
  decided: string;
}

const MISS_EN: Record<BrainMiss, string> = {
  no_key: "AI brain: key not set",
  timeout: "the AI brain took too long",
  limit: "the AI brain's limit was reached",
  error: "the AI brain was not available",
};
const SKIP_EN: Record<SkipReason, string> = {
  clear_yes_no: "a plain yes or no needs no AI",
  weak_yes: "a sound like \"హా\" is not a clear yes: code asks again, with no AI",
  intent: "repeat, stop and later are handled by code",
  medical: "a medicine, dose, treatment or disease question: code refuses it, with no AI",
  step_not_used: "the farmer's words are kept exactly as said here",
  empty: "nothing was said",
};

export function explainBrain(use: BrainUse, ponds: { id: string; nameEn: string }[], model: string | null): BrainExplained {
  const how =
    use.by === "model" ? `AI brain${model ? ` (${model})` : ""}, then checked by code`
    : use.by === "parser" ? `keyword parser (${MISS_EN[use.why]})`
    : use.by === "lookup" ? `AI brain${model ? ` (${model})` : ""} pointed at saved records by id; code checked them and spoke every sentence`
    : `code alone (${SKIP_EN[use.why]})`;
  const u = use.trace?.understood ?? null;
  let understood: string | null = null;
  // brain v2 has no per-step trace: its facts are shown in "What the AI found", so nothing is said here (item 12)
  if (use.by === "model" && use.trace) {
    const bits: string[] = [];
    if (u?.pond) bits.push(`Pond: ${ponds.find((p) => p.id === u.pond)?.nameEn ?? u.pond}`);
    if (u?.symptoms.length) bits.push(`Symptoms: ${u.symptoms.map((c) => SYMPTOMS.find((s) => s.code === c)?.en ?? c).join(", ")}`);
    if (u && (u.reading !== null || u.param)) bits.push(`Reading: ${[u.param ? PARAM_EN[u.param] : null, u.reading, u.unit].filter((x) => x !== null).join(" ")}`);
    if (u?.yesNo) bits.push(`Yes / no: ${u.yesNo}`);
    understood = bits.length ? bits.join(" · ") : "nothing it could use";
  }
  if (use.by === "lookup") understood = use.found;
  const rules = use.trace?.rules ?? [];
  const flow =
    use.by === "lookup"
      ? "fixed sentences from this farmer's own records; medicine wording only for the same pond, with its confirm flag"
      : "the fixed conversation flow; numbers are read back and only a clear yes saves";
  const decided = rules.length ? rules.map((r) => RULE_EN[r]).join("; ") : flow;
  return { how, understood, decided };
}
