// Judge view's English mic: the same recognizers, told to listen in Indian English. The recording goes to the same
// server route with ?lang=en-IN; a failure is reported exactly as a Telugu one, so the app asks again and the visitor
// can type. Sarvam, the network and the browser's speech recognition are faked.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ListenResult, Recognizer } from "./types.ts";

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
class FakeSR {
  static last: FakeSR | null = null;
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  constructor() {
    FakeSR.last = this;
  }
  start() {
    queueMicrotask(() => this.onstart?.());
  }
  stop() {
    queueMicrotask(() => this.onend?.());
  }
  abort() {
    this.onerror?.({ error: "aborted" });
    queueMicrotask(() => this.onend?.());
  }
}
g.webkitSpeechRecognition = FakeSR;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { onLine: true, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/158", permissions: { query: async () => ({ state: "granted" }) } },
});
const urls: string[] = [];
let reply: () => Promise<Response> = async () => new Response(JSON.stringify({ text: "Oxygen is 2.8" }), { status: 200 });
g.fetch = async (url: string) => {
  urls.push(String(url));
  return reply();
};

const { SarvamRecognizer } = await import("./sarvam.ts");
const { BrowserRecognizer } = await import("./browserRecognizer.ts");
const { FallbackRecognizer } = await import("./fallback.ts");
const blob = () => new Blob([new Uint8Array(500)], { type: "audio/webm" });
const flush = () => new Promise<void>((r) => setImmediate(r));

test("Telugu (the default) posts to /api/speech/stt as before; English posts to the same route with ?lang=en-IN", async () => {
  urls.length = 0;
  assert.deepEqual(await new SarvamRecognizer().transcribe(blob()), { ok: true, text: "Oxygen is 2.8" });
  assert.deepEqual(await new SarvamRecognizer({ lang: "te-IN" }).transcribe(blob()), { ok: true, text: "Oxygen is 2.8" });
  assert.deepEqual(await new SarvamRecognizer({ lang: "en-IN" }).transcribe(blob()), { ok: true, text: "Oxygen is 2.8" });
  assert.deepEqual(urls, ["/api/speech/stt", "/api/speech/stt", "/api/speech/stt?lang=en-IN"]);
});

test("English speech-to-text failing or timing out (the server's 502 after its 20 s limit, 429, no network) is reported exactly as Telugu", async () => {
  for (const make of [() => new Response("{}", { status: 502 }), () => new Response("{}", { status: 429 }), () => { throw new TypeError("Failed to fetch"); }]) {
    reply = async () => make();
    const te = await new SarvamRecognizer().transcribe(blob());
    const en = await new SarvamRecognizer({ lang: "en-IN" }).transcribe(blob());
    assert.deepEqual(en, te);
    assert.equal(en.ok, false);
  }
});

class Fake implements Recognizer {
  kind: "browser" | "sarvam";
  r: ListenResult;
  constructor(kind: "browser" | "sarvam", r: ListenResult) {
    this.kind = kind;
    this.r = r;
  }
  available() { return true; }
  async listen() { return this.r; }
  stop() {}
  abort() {}
}

test("English mic, Sarvam failing: the conversation gets 'not heard' (its usual retry line), never an error, and the next try uses browser English", async () => {
  const r = new FallbackRecognizer(new Fake("sarvam", { ok: false, reason: "network", detail: "server 502" }), new Fake("browser", { ok: true, text: "yes" }));
  const first = await r.listen();
  assert.equal(!first.ok && first.reason, "no_speech", "the same retry as Telugu: 'I couldn't hear, please say it again'");
  assert.deepEqual(await r.listen(), { ok: true, text: "yes" });
});

test("browser speech listens in Telugu by default, and in Indian English only when asked", async () => {
  for (const [opts, want] of [[{}, "te-IN"], [{ lang: "en-IN" as const }, "en-IN"]] as const) {
    const r = new BrowserRecognizer(opts);
    const p = r.listen();
    await flush();
    await flush();
    assert.equal(FakeSR.last?.lang, want);
    r.abort();
    await p;
  }
});
