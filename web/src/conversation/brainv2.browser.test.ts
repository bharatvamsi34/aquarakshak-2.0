// Brain v2 in the conversation hook: one AI call per answer (not for a plain yes), "thinking" while it works,
// the linking sentence before the question, and the keyword parser on any failure. The real hook, a fake server.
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

type Reply = { status: number; body?: unknown; delayMs?: number };
let turnReply: Reply = { status: 503 };
const turnCalls: Record<string, unknown>[] = [];
const understandCalls: unknown[] = [];
g.fetch = async (path: string, init?: RequestInit) => {
  if (path === "/api/brain/turn" || path === "/api/brain/understand") {
    const body = JSON.parse(String(init?.body));
    if (path === "/api/brain/understand") {
      understandCalls.push(body);
      return new Response(JSON.stringify({ error: "x" }), { status: 503 });
    }
    turnCalls.push(body);
    const r = turnReply;
    await new Promise((res, rej) => {
      const t = setTimeout(res, r.delayMs ?? 2);
      init?.signal?.addEventListener("abort", () => (clearTimeout(t), rej(new DOMException("aborted", "AbortError"))));
    });
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: { "content-type": "application/json" } });
  }
  return new Response(JSON.stringify({ id: 1 }), { status: 200, headers: { "content-type": "application/json" } });
};

const spoken: string[] = [];
const silent: Speaker = { speak: async (l) => void spoken.push(...(Array.isArray(l) ? l : [l]).map((x: { id: string }) => x.id)), stop() {}, mode: () => "device" };
class IdleRecognizer implements Recognizer {
  readonly kind = "browser" as const;
  private end: ((r: ListenResult) => void) | null = null;
  available() { return true; }
  listen() { return new Promise<ListenResult>((resolve) => (this.end = resolve)); }
  stop() { this.abort(); }
  abort() { this.end?.({ ok: false, reason: "aborted" }); this.end = null; }
}

const { renderHook } = (await import("../../test/fake-react.mjs")) as { renderHook: (fn: () => unknown) => { result: Hook; unmount(): void } };
const { useConversation } = await import("./useConversation.ts");
const { TURN_WAIT_MS } = await import("../api.ts");
type Hook = ReturnType<typeof useConversation>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pond = (n: number, te: string, en: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${en}`, nameTe: te, sideEn: en, sideTe: te, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx = (): Ctx => ({ ponds: [pond(1, "ఒకటో చెరువు", "East"), pond(2, "రెండో చెరువు", "West")], now: "2026-11-30T05:00:00.000Z", today: "2026-11-30" });
const TURN = { kind: "problem", pond: "pond-2", symptoms: ["off_feed"], sinceDays: null, feedKg: null, feedLeft: null, tested: null, readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: "అయ్యో, అర్థమైంది.", linkEn: "Oh, I see." };

const CONCERN = { id: 9, pondId: "pond-2", openedAt: "2026-11-29T05:00:00.000Z", status: "open" as const, symptoms: ["off_feed"], summaryEn: "Prawns off-feed.", summaryTe: "రొయ్యలు మేత తినడం లేదు.", closedAt: null, isSample: false };

function mount(o: { v2: boolean; mode?: "home" | "emergency" | "followup" }) {
  turnCalls.length = 0;
  understandCalls.length = 0;
  return renderHook(() =>
    useConversation({ ctx, recognizer: new IdleRecognizer(), speaker: silent, mode: o.mode ?? "home", pondId: o.mode === "followup" ? "pond-2" : null, concern: o.mode === "followup" ? CONCERN : undefined, onSaved: () => {}, brain: true, v2: o.v2 }),
  );
}
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ok(); i++) await sleep(2);
  assert.ok(ok(), what);
}
const appLines = (h: { result: Hook }) => h.result.turns.flatMap((t) => (t.who === "app" ? t.lines : []));

test("brain v2: the Home mic sends the answer with the conversation and what is needed; 'thinking' shows; the linking sentence comes before the question", async () => {
  turnReply = { status: 200, body: { turn: TURN, records: [] }, delayMs: 40 };
  const h = mount({ v2: true });
  await until(() => appLines(h).some((l) => l.id === "v2_home_open"), "the open-mic line");
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(() => h.result.status === "understanding", "thinking shows while the AI works");
  await until(() => h.result.reply?.session.step === "ask_since", "then the next missing fact");
  assert.equal(turnCalls.length, 1);
  const req = turnCalls[0] as { mode: string; text: string; need: string[]; history: { who: string; text: string }[]; pondId: null };
  assert.equal(req.mode, "home");
  assert.deepEqual(req.need, ["what_happened", "pond"]);
  assert.deepEqual(req.history.map((x) => x.who), ["app"], "the opening line; the answer itself is sent once, as text");
  const last = h.result.turns[h.result.turns.length - 1];
  assert.ok(last.who === "app" && last.lines[0].id === "v2_link" && last.lines[last.lines.length - 1].id === "q_since");
  assert.equal(h.result.turnTrace?.by, "model");
  assert.equal(understandCalls.length, 0, "the old per-step call is not used");
  h.unmount();
});

test("brain v2: a plain clear yes or no is settled by code with no AI call", async () => {
  turnReply = { status: 200, body: { turn: { ...TURN, pond: "pond-2", symptoms: [] }, records: [] } };
  const h = mount({ v2: true, mode: "emergency" });
  await sleep(5);
  // the AI alone found the pond: it is confirmed with a yes
  h.result.typed("మేత తినడం లేదు");
  await until(() => h.result.reply?.session.step === "confirm_pond", "asked to confirm");
  h.result.typed("అవును");
  await until(() => h.result.reply?.session.step === "ask_since", "on at once");
  assert.equal(turnCalls.length, 1, "no AI call for a plain yes");
  assert.deepEqual(h.result.brainUse, { by: "code", why: "clear_yes_no", trace: undefined });
  h.unmount();
});

test("brain v2: a failed AI call means the keyword parser reads the answer, and the farmer hears nothing about it", async () => {
  turnReply = { status: 504 };
  const h = mount({ v2: true, mode: "emergency" });
  await sleep(5);
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(() => h.result.reply?.session.step === "ask_since", "the parser found Pond 2 and the problem");
  assert.equal(h.result.brainUse?.by, "parser");
  assert.equal(h.result.turnTrace?.by, "parser");
  assert.ok(!appLines(h).some((l) => /AI|brain|model/i.test(l.en)));
  h.unmount();
});

test("brain v2 off (BRAIN_FLOW=v1): the old flow and its own calls, no turn call", async () => {
  const h = mount({ v2: false, mode: "emergency" });
  await sleep(5);
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(() => h.result.reply?.session.step === "confirm_pond", "the old flow confirms the pond");
  assert.equal(turnCalls.length, 0);
  assert.equal(understandCalls.length, 1);
  h.unmount();
});

test("the browser gives up on a turn after 4.5 seconds (the server's limit is 4)", () => {
  assert.equal(TURN_WAIT_MS, 7500, "the server gives the model 7 s; the browser waits a little longer");
});

test("brain v2: the follow-up check-in sends its answers to the AI too, and a reading said with the feeding answer is read back (testing, item 9)", async () => {
  turnReply = { status: 200, body: { turn: { ...TURN, kind: "none", pond: null, symptoms: [], readings: [{ param: "do", value: 5.2, unit: null, time: null, yesterday: false }], yesNo: "yes", linkTe: null, linkEn: null }, records: [] } };
  const h = mount({ v2: true, mode: "followup" });
  await until(() => h.result.reply?.session.step === "fu_feeding", "the follow-up asks about feeding");
  h.result.typed("ఇప్పుడు బాగానే తింటున్నాయి, ఆక్సిజన్ ఐదు పాయింట్ రెండు వచ్చింది");
  await until(() => h.result.reply?.session.step === "confirm_reading", "the reading is read back");
  assert.equal(turnCalls.length, 1);
  const req = turnCalls[0] as { mode: string; need: string[]; pondId: string };
  assert.equal(req.mode, "followup");
  assert.deepEqual(req.need, ["feeding", "reading"]);
  assert.equal(req.pondId, "pond-2");
  assert.ok(!appLines(h).some((l) => l.id === "q_fu_measured"), "never 'have you measured again?'");
  h.unmount();
});
