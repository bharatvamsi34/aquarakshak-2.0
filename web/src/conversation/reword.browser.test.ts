// Stage three in the conversation hook: a reworded question is used only when it is on time, passes the checks
// and can be spoken; otherwise the fixed line. The past-incident lookup starts while the history is spoken.
// The real hook on a minimal hooks runtime, a fake voice and a fake server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { PondOverview } from "../../../shared/types.ts";
import type { Ctx } from "../../../shared/engine/conversation.ts";
import type { Line } from "../../../shared/speech/lines.ts";
import type { ListenResult, Recognizer, Speaker } from "../speech/types.ts";

register(new URL("../../test/fake-react-loader.mjs", import.meta.url));

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });

// ---- the server ----
let rewordReply: { status: number; body: unknown; delayMs: number } = { status: 200, body: {}, delayMs: 2 };
const calls: { path: string; at: number; body: unknown }[] = [];
const T0 = performance.now();
g.fetch = async (path: string, init?: RequestInit) => {
  calls.push({ path, at: performance.now() - T0, body: init?.body ? JSON.parse(String(init.body)) : null });
  const json = (status: number, body: unknown, delayMs = 2) =>
    new Promise<Response>((res, rej) => {
      const t = setTimeout(() => res(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })), delayMs);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        rej(new DOMException("aborted", "AbortError"));
      });
    });
  if (path === "/api/brain/understand") return json(503, { error: "off" });
  if (path === "/api/brain/recall") return json(200, { incident: null }, 50);
  if (path === "/api/brain/reword") return json(rewordReply.status, rewordReply.body, rewordReply.delayMs);
  return json(200, { id: 1 });
};

/** A voice that takes `ms` per line and remembers what it said, and when. */
function voice(ms: number, freeText = true) {
  const said: { id: string; te: string; end: number }[] = [];
  const s: Speaker = {
    async speak(lines: Line[]) {
      for (const l of lines) {
        await new Promise((r) => setTimeout(r, ms));
        said.push({ id: l.id, te: l.te, end: performance.now() - T0 });
      }
    },
    stop() {},
    mode: () => (freeText ? "device" : "clips"),
    ...(freeText ? { speaksFreeText: () => true } : {}),
  };
  return { s, said };
}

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
const { REWORD_WAIT_MS } = await import("../../../shared/brain/reword.ts");
type Hook = ReturnType<typeof useConversation>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pond = (n: number, te: string, en: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${en}`, nameTe: te, sideEn: en, sideTe: te, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx = (): Ctx => ({ ponds: [pond(1, "ఒకటో చెరువు", "East"), pond(2, "రెండో చెరువు", "West")], now: "2026-11-30T05:00:00.000Z", today: "2026-11-30", brain: true });

function mount(speaker: Speaker, naturalVoice = true) {
  calls.length = 0;
  return renderHook(() =>
    useConversation({ ctx, recognizer: new IdleRecognizer(), speaker, mode: "emergency", pondId: null, listenFirst: false, onSaved: () => {}, brain: true, naturalVoice }),
  );
}
async function until(ok: () => boolean, what: string, ms = 3000) {
  const end = performance.now() + ms;
  while (!ok() && performance.now() < end) await sleep(5);
  assert.ok(ok(), what);
}

/** Report on Pond 2, confirm it: the app then recalls (nothing found) and asks "since when?", a rewordable question. */
async function toSince(h: { result: Hook }, said: { id: string }[]) {
  await until(() => said.some((x) => x.id === "ask_report"), "asked for the report");
  h.result.typed("రెండో చెరువులో రొయ్యలు మేత తినడం లేదు");
  await until(() => h.result.reply?.session.step === "confirm_pond", "asked to confirm the pond");
  await sleep(30);
  h.result.typed("అవును");
  await until(() => h.result.reply?.session.step === "ask_since", "went on to 'since when?'");
}
const lastLine = (h: { result: Hook }) => {
  const t = [...h.result.turns].reverse().find((x) => x.who === "app");
  return t && t.who === "app" ? t.lines[t.lines.length - 1] : null;
};

const GOOD = { ok: true, te: "సరే, అర్థమైంది. ఇది ఎప్పటి నుంచి జరుగుతోంది?", en: "Okay, I understand. Since when has this been happening?", tries: 1, fails: [] };

test("a rewording that passed the checks and came in time is spoken, and marked with the line it replaced", async () => {
  rewordReply = { status: 200, body: GOOD, delayMs: 20 };
  const { s, said } = voice(5);
  const h = mount(s);
  await toSince(h, said);
  await until(() => h.result.rewords.length === 1, "one rewording event");
  assert.equal(h.result.rewords[0].outcome, "used");
  await until(() => said.some((x) => x.id === "q_since~reworded"), "the reworded line was spoken");
  const l = lastLine(h);
  assert.equal(l?.te, GOOD.te);
  assert.equal(l?.reworded?.fromId, "q_since");
  assert.equal(l?.reworded?.fromTe, "ఎప్పటి నుంచి?");
  // it was asked for the fixed question's id and the farmer's last words that said something (not the plain "yes")
  assert.deepEqual(calls.find((c) => c.path === "/api/brain/reword")?.body, { id: "q_since", farmer: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు" });
  h.unmount();
});

test("a late rewording is not waited for: the fixed line within the time limit", async () => {
  rewordReply = { status: 200, body: GOOD, delayMs: 4000 };
  const { s, said } = voice(1);
  const h = mount(s);
  await toSince(h, said);
  await sleep(300);
  assert.equal(h.result.status, "speaking", "while it waits, the screen never looks ready for an answer");
  await until(() => said.some((x) => x.id === "q_since"), "the fixed line was spoken", 3000);
  const asked = calls.find((c) => c.path === "/api/brain/reword")!.at;
  const spoken = said.find((x) => x.id === "q_since")!.end;
  assert.ok(spoken - asked < REWORD_WAIT_MS + 300, `spoken ${Math.round(spoken - asked)} ms after the request`);
  assert.equal(h.result.rewords[0].outcome, "late");
  assert.equal(lastLine(h)?.reworded, undefined);
  h.unmount();
});

test("the rewording is asked for while the earlier lines are still spoken, so a slow voice hides the wait", async () => {
  rewordReply = { status: 200, body: GOOD, delayMs: 1200 };
  const { s, said } = voice(400);
  const h = mount(s);
  await toSince(h, said);
  await until(() => said.some((x) => x.id.startsWith("q_since")), "the question was spoken", 6000);
  assert.ok(said.some((x) => x.id === "q_since~reworded"), "used: it arrived while the history was spoken");
  h.unmount();
});

test("the server's checks failed twice, or the browser's own check fails: the fixed line", async () => {
  for (const body of [{ ok: false, tries: 2, fails: ["number", "missing_key"] }, { ...GOOD, te: "సరే. రెండు రోజుల నుంచా?" }]) {
    rewordReply = { status: 200, body, delayMs: 5 };
    const { s, said } = voice(1);
    const h = mount(s);
    await toSince(h, said);
    await until(() => said.some((x) => x.id === "q_since"), "the fixed line was spoken");
    assert.equal(h.result.rewords[0].outcome, "failed_checks");
    assert.equal(lastLine(h)?.te, "ఎప్పటి నుంచి?");
    h.unmount();
  }
});

test("switch off, or a device that can only play recorded clips: no rewording request, the fixed line", async () => {
  rewordReply = { status: 200, body: GOOD, delayMs: 5 };
  for (const [v, on] of [[voice(1), false], [voice(1, false), true]] as const) {
    const h = mount(v.s, on);
    await toSince(h, v.said);
    await until(() => v.said.some((x) => x.id === "q_since"), "the fixed line was spoken");
    assert.equal(calls.filter((c) => c.path === "/api/brain/reword").length, 0);
    assert.deepEqual(h.result.rewords.map((e) => e.outcome), on ? ["no_voice"] : []);
    h.unmount();
  }
});

test("the past-incident lookup starts while the pond history is still being spoken", async () => {
  rewordReply = { status: 503, body: {}, delayMs: 2 };
  const { s, said } = voice(200);
  const h = mount(s);
  await toSince(h, said);
  await until(() => said.some((x) => x.id === "q_since"), "asked 'since when?'", 6000);
  const recallAt = calls.find((c) => c.path === "/api/brain/recall")!.at;
  // the lines spoken after the pond was confirmed and before "since when?": the pond history
  const confirmed = said.findIndex((x) => x.id.startsWith("confirm_pond"));
  const history = said.slice(confirmed + 1, said.findIndex((x) => x.id === "q_since"));
  assert.ok(history.length >= 2, `history lines: ${history.map((x) => x.id).join(", ")}`);
  assert.ok(recallAt < history[history.length - 1].end - 150, `lookup at ${Math.round(recallAt)} ms, history spoken until ${Math.round(history[history.length - 1].end)} ms`);
  h.unmount();
});
