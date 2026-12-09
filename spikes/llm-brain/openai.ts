// Minimal OpenAI Chat Completions client for the spike. Reads OPENAI_API_KEY from the environment only;
// never logs it. Returns the text, token usage, cost in USD and wall-clock latency.

export interface Price { input: number; cached: number; output: number } // USD per 1M tokens, Standard tier
// From https://developers.openai.com/api/docs/pricing, read 2026-12-09.
export const PRICES: Record<string, Price> = {
  "gpt-5-nano": { input: 0.05, cached: 0.005, output: 0.40 },
  "gpt-6-luna": { input: 0.10, cached: 0.01, output: 0.50 },
  "gpt-4o-mini": { input: 0.15, cached: 0.075, output: 0.60 },
  "gpt-5.4-nano": { input: 0.20, cached: 0.02, output: 1.25 },
  "gpt-5.6-luna": { input: 0.20, cached: 0.02, output: 1.20 },
};

export interface Msg { role: "system" | "user" | "assistant"; content: string }
export interface CallResult {
  text: string; ms: number; usd: number;
  usage: { prompt: number; cached: number; completion: number; reasoning: number };
  raw?: unknown;
}

export async function chat(model: string, messages: Msg[], opts: { schema?: { name: string; schema: object }; extra?: Record<string, unknown> } = {}): Promise<CallResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set");
  const body: Record<string, unknown> = { model, messages, ...(opts.extra ?? {}) };
  if (opts.schema) body.response_format = { type: "json_schema", json_schema: { name: opts.schema.name, strict: true, schema: opts.schema.schema } };
  const t0 = performance.now();
  let res: Response | undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status !== 429 && res.status < 500) break;
    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
  }
  const ms = performance.now() - t0;
  const json = await res!.json() as any;
  if (!res!.ok) throw new Error(`${model}: HTTP ${res!.status} ${JSON.stringify(json?.error ?? json).slice(0, 400)}`);
  const u = json.usage ?? {};
  const usage = {
    prompt: u.prompt_tokens ?? 0,
    cached: u.prompt_tokens_details?.cached_tokens ?? 0,
    completion: u.completion_tokens ?? 0, // includes reasoning tokens, which are billed as output
    reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0,
  };
  const p = PRICES[model];
  const usd = p ? ((usage.prompt - usage.cached) * p.input + usage.cached * p.cached + usage.completion * p.output) / 1e6 : NaN;
  return { text: json.choices?.[0]?.message?.content ?? "", ms, usd, usage };
}
