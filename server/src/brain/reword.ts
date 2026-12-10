// Stage three, server side: ask the model to reword one allowed fixed question, check it in code, retry once,
// then give up (the browser speaks the fixed line). The model is sent the fixed question and the farmer's last
// words only. Nothing is logged.

import { line } from "../../../shared/speech/lines.ts";
import { checkRewording, REWORDABLE, type RewordFail } from "../../../shared/brain/reword.ts";
import { BrainError, withTimeout, type BrainClient } from "./client.ts";

/** Both tries together never take longer than this; the browser stops waiting much sooner anyway. */
export const REWORD_SERVER_MS = 4000;
/** A second try is only started with at least this much time left. */
const RETRY_MIN_MS = 800;

const SCHEMA = {
  name: "reword",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["te", "en"],
    properties: { te: { type: "string" }, en: { type: "string" } },
  },
};

const SYSTEM = `You help a Telugu voice app for shrimp farmers sound natural. You are given one fixed question the app is about
to ask, and what the farmer just said. Rewrite the question in simple, warm, spoken coastal Andhra Telugu.
You may first acknowledge what the farmer said in a few words, then ask the same question.
Rules: at most two short sentences and at most 15 words; Telugu script only; no digits and no number words;
no pond names or sides; never mention medicine, chemicals or doses; do not give advice; end with the question mark;
keep the question's meaning and its key words. Return JSON: {"te": the Telugu line, "en": its plain English meaning}.`;

export type RewordResult =
  | { ok: true; te: string; en: string; tries: number; fails: RewordFail[] }
  | { ok: false; tries: number; fails: RewordFail[] };

export async function reword(client: BrainClient, id: string, farmerText: string, timeoutMs = REWORD_SERVER_MS): Promise<RewordResult> {
  if (!Object.hasOwn(REWORDABLE, id)) throw new BrainError("empty", "this line is never reworded");
  const fixed = line(id);
  const started = Date.now();
  const fails: RewordFail[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const left = timeoutMs - (Date.now() - started);
    if (attempt === 2 && left < RETRY_MIN_MS) break;
    const again = fails.length ? `\nYour last answer failed the check "${fails[fails.length - 1]}". Try again, following every rule.` : "";
    const user = `Fixed question: ${fixed.te} (${fixed.en})\nThe farmer just said: ${farmerText || "(nothing)"}${again}`;
    let te = "";
    let en = "";
    try {
      const out = JSON.parse(await withTimeout(client, { system: SYSTEM, user, schema: SCHEMA, fast: true }, left)) as { te?: unknown; en?: unknown };
      te = typeof out.te === "string" ? out.te.trim() : "";
      en = typeof out.en === "string" ? out.en.trim().slice(0, 200) : "";
    } catch (err) {
      if (err instanceof BrainError && err.kind === "timeout") return { ok: false, tries: attempt, fails };
      if (err instanceof BrainError) throw err;
      fails.push("empty"); // not JSON
      continue;
    }
    const fail = checkRewording(id, te);
    if (!fail) return { ok: true, te, en, tries: attempt, fails };
    fails.push(fail);
  }
  return { ok: false, tries: fails.length, fails };
}
