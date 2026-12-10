// The AI brain's model client. Server only: the key is read from the environment by config.ts, passed in here,
// sent only in the Authorization header to OpenAI, and never logged, stored or returned. Errors carry the HTTP
// status only, never the upstream body, the request or the farmer's words.

export interface BrainRequest {
  system: string;
  user: string;
  /** Strict JSON schema the reply must follow. */
  schema: { name: string; schema: object };
  signal: AbortSignal;
  /** Answer as fast as the model can (no reasoning): used for rewording, which has 1.5 seconds. */
  fast?: boolean;
}

/** Anything that can answer one brain request with the model's JSON text. Tests pass a fake. */
export interface BrainClient {
  complete(req: BrainRequest): Promise<string>;
}

export class BrainError extends Error {
  kind: "timeout" | "upstream" | "unreachable" | "empty";
  constructor(kind: BrainError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

/** OpenAI Chat Completions with Structured Outputs. One attempt, no retries: the caller falls back to the parser. */
export function openAiClient(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): BrainClient {
  // a model that refuses `reasoning_effort: "none"` is asked without it from then on
  let fastRefused = false;
  return {
    async complete({ system, user, schema, signal, fast }) {
      let res: Response;
      const send = (withFast: boolean) =>
        fetchImpl("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "system", content: system }, { role: "user", content: user }],
            response_format: { type: "json_schema", json_schema: { name: schema.name, strict: true, schema: schema.schema } },
            ...(withFast ? { reasoning_effort: "none" } : {}),
          }),
          signal,
        });
      try {
        const withFast = !!fast && !fastRefused;
        res = await send(withFast);
        if (withFast && res.status === 400) {
          fastRefused = true;
          res = await send(false);
        }
      } catch {
        if (signal.aborted) throw new BrainError("timeout", "AI brain timed out");
        throw new BrainError("unreachable", "AI brain unreachable");
      }
      if (!res.ok) throw new BrainError("upstream", `AI brain failed (${res.status})`);
      const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[] } | null;
      const text = body?.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text) throw new BrainError("empty", "AI brain returned nothing");
      return text;
    },
  };
}

/** One call with a hard time limit. The model's late answer, if any, is dropped. */
export async function withTimeout(client: BrainClient, req: Omit<BrainRequest, "signal">, ms: number): Promise<string> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reject(new BrainError("timeout", "AI brain timed out"));
    }, ms);
  });
  try {
    return await Promise.race([client.complete({ ...req, signal: ctl.signal }), late]);
  } finally {
    clearTimeout(timer);
  }
}
