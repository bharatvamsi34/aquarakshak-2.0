// The conversation hook with the AI brain: a plain yes or no never waits for the model, the screen shows
// "understanding" while it does wait, and any failure (no key, timeout, error) quietly uses the keyword parser.
// The real hook on a minimal hooks runtime, a silent voice, and a fake server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { PondOverview } from "../../../shared/types.ts";
import type { Ctx } from "../../../shared/engine/conversation.ts";
import type { ListenResult, Recognizer, Speaker } from "../speech/types.ts";

register(new URL("../../test/fake-react-loader.mjs", import.meta.url));

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });

// ---- the server ----
type BrainReply = { status: number; body?: unknown; delayMs?: number };
let brainReply: BrainReply = { status: 503, body: { error: "AI brain: key not set" } };
const brainCalls: { text: string; step: string }[] = [];
g.fetch = async (path: string, init?: RequestInit) => {
  if (path === "/api/brain/understand") {
    brainCalls.push(JSON.parse(String(init?.body)));
    const r = brainReply;
    await new Promise((res, rej) => {
      const t = setTimeout(res, r.delayMs ?? 2);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        rej(new DOMException("aborted", "AbortError"));
      });
    });
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: { "content-type": "application/json" } });
  }
  return new Response(JSON.stringify({ id: 1 }), { status: 200, headers: { "content-type": "application/json" } });
};

const silent: Speaker = { speak: async () => {}, stop() {}, mode: () => "device" };
class IdleRecognizer implements Recognizer {
  readonly kind = "browser" as const;
  private end: ((r: ListenResult) => void) | null = null;
  available() { return true; }
  listen() {
    return new Promise<ListenResult>((resolve) => (this.end = resolve));
  }
  stop() { this.abort(); }
  abort() {
    this.end?.({ ok: false, reason: "aborted" });
    this.end = null;
  }
}

const { renderHook } = (await import("../../test/fake-react.mjs")) as { renderHook: (fn: () => unknown) => { result: Hook; unmount(): void } };
const { useConversation } = await import("./useConversation.ts");
const { BRAIN_WAIT_MS } = await import("../api.ts");
type Hook = ReturnType<typeof useConversation>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pond = (n: number, te: string, en: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${en}`, nameTe: te, sideEn: en, sideTe: te, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx = (): Ctx => ({ ponds: [pond(1, "ఒకటో చెరువు", "East"), pond(2, "రెండో చెరువు", "West")], now: "2026-11-30T05:00:00.000Z", today: "2026-11-30" });

function mount(brain: boolean) {
  brainCalls.length = 0;
  return renderHook(() =>
    useConversation({ ctx, recognizer: new IdleRecognizer(), speaker: silent, mode: "emergency", pondId: null, listenFirst: false, onSaved: () => {}, brain }),
  );
}
async function until(h: { result: Hook }, ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await sleep(2);
  assert.ok(ok(), what);
}
const NONE = { pond: null, symptoms: [], param: null, reading: null, unit: null, yesNo: null };

test("no key: no model call at all, the parser reads every answer, as before", async () => {
  const h = mount(false);
  await sleep(5);
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(h, () => h.result.reply?.session.step === "confirm_pond", "the parser found Pond 2");
  assert.equal(brainCalls.length, 0);
  assert.deepEqual(h.result.brainUse, { by: "parser", why: "no_key", trace: undefined });
  h.unmount();
});

test("a plain clear yes goes straight on without a model call; an answer with more in it is sent", async () => {
  brainReply = { status: 200, body: { understood: { ...NONE, pond: "pond-2", symptoms: ["off_feed"] } } };
  const h = mount(true);
  await sleep(5);
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(h, () => h.result.reply?.session.step === "confirm_pond", "asked to confirm the pond");
  assert.deepEqual(brainCalls, [{ text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", step: "report" }]);
  assert.equal(h.result.brainUse?.by, "model");
  h.result.typed("అవును");
  await until(h, () => h.result.reply?.session.step === "ask_since", "went on at once");
  assert.equal(brainCalls.length, 1, "no model call for a plain yes");
  assert.deepEqual(h.result.brainUse, { by: "code", why: "clear_yes_no", trace: undefined });
  h.unmount();
});

test("while the model works the status is 'understanding', and the mic waits", async () => {
  brainReply = { status: 200, body: { understood: { ...NONE, pond: "pond-2" } }, delayMs: 60 };
  const h = mount(true);
  await sleep(5);
  h.result.typed("రెండో tank లో నీళ్ల colour మారింది");
  await until(h, () => h.result.status === "understanding", "the understanding state shows");
  h.result.micTap();
  await sleep(1);
  assert.equal(h.result.status, "understanding", "a mic tap does not throw the answer away");
  await until(h, () => h.result.reply?.session.step === "confirm_pond", "then the reply");
  assert.notEqual(h.result.status, "understanding");
  h.unmount();
});

test("a model that times out: the parser is used quietly, nothing is said about it", async () => {
  brainReply = { status: 504, body: { error: "AI brain timed out" } };
  const h = mount(true);
  await sleep(5);
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(h, () => h.result.reply?.session.step === "confirm_pond", "the parser found Pond 2");
  assert.deepEqual(h.result.brainUse, { by: "parser", why: "timeout", trace: undefined });
  const appSaid = h.result.turns.filter((t) => t.who === "app").flatMap((t) => (t.who === "app" ? t.lines.map((l) => l.en) : []));
  assert.ok(!appSaid.some((l) => /AI|brain|model/i.test(l)), "the farmer hears nothing about the AI");
  h.unmount();
});

test("the browser gives up on its own after a little over six seconds", async (t) => {
  assert.equal(BRAIN_WAIT_MS, 6500);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  brainReply = { status: 200, body: { understood: NONE }, delayMs: 60_000 };
  const { api } = await import("../api.ts");
  const p = api.understand("రెండో tank", "report");
  t.mock.timers.tick(BRAIN_WAIT_MS + 1);
  assert.deepEqual(await p, { ok: false, why: "timeout" });
});

test("server errors and limits are quiet fallbacks too", async () => {
  const { api } = await import("../api.ts");
  for (const [status, why] of [[503, "no_key"], [429, "limit"], [502, "error"], [500, "error"]] as const) {
    brainReply = { status };
    assert.deepEqual(await api.understand("x", "report"), { ok: false, why });
  }
});
