// Conversation layout, from phone testing: the answer panel's order, a two-line tapped answer, no Demo mode link,
// a one-line status, no repeated choices, the After the call intro, a fixed head and panel with only the chat
// scrolling, the progress line, no large gaps, and the same-day follow-up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, Concern, PondOverview } from "../../../shared/types.ts";
import type { Session } from "../../../shared/engine/conversation.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { TurnView } = await import("./Conversation.tsx");
const { Home } = await import("./Home.tsx");
const { JudgeContext } = await import("../judge.ts");
const { judgeSamples } = await import("../conversation/judgeSamples.ts");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const noop = () => {};
const conversation = readFileSync(new URL("./Conversation.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const dock = conversation.slice(conversation.indexOf("ref={dockRef}>"));

test("1. Judge view: the question, then 'Choose a sample answer to continue' chips, then the mic with its status, then one small Type button", () => {
  const order = ['className={`current-q', "big-buttons", "Choose a sample answer to continue", 'className="mic-row"', 'className="type-row"'].map((x) => dock.indexOf(x));
  assert.ok(order.every((x) => x > 0), "all five are in the panel");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in this order");
  // chips: at least 44 px tall, English, wrapping onto rows, no sideways scrolling
  assert.match(css, /\.judge-samples-list \{ display: flex; flex-wrap: wrap;/);
  assert.match(css, /\.sample-answer \{\s*flex: 0 1 auto; max-width: 100%; min-height: var\(--tap\);/);
  assert.match(css, /\.sample-answer \.en \{ font-size: var\(--fs-body\); font-weight: 700;/);
});

const before = (o: Partial<Session> = {}) => ({ step: "confirm_pond", ...o }) as unknown as Session;
const demoTurn = { id: 3, who: "farmer" as const, text: "అవును", source: "demo" as const, before: before(), gloss: "Yes" };

test("2. Judge view: a tapped answer is two lines (English, Telugu) with one small Tapped tag and no Edit; Telugu mode unchanged", () => {
  const props = { turn: demoTurn, editable: true, editing: null, onEdit: noop, onCancelEdit: noop, onSubmitEdit: noop };
  const judge = plain(renderToString(h(TurnView, { ...props, judge: true })));
  assert.match(judge, /^<div class="bubble farmer src-demo tapped"><span class="tapped-line"><span class="en tapped-en">Yes<\/span><span class="tapped-tag">Tapped<\/span><\/span><span class="said" lang="te">అవును<\/span><\/div>$/);
  assert.equal((judge.match(/Tapped/g) ?? []).length, 1);
  assert.doesNotMatch(judge, /Edit|edit-btn|demo mode/);
  // Telugu mode: as before (the source label and Edit)
  const te = plain(renderToString(h(TurnView, { ...props, judge: false })));
  assert.match(te, /tapped sample phrase \(demo mode\), not spoken/);
  assert.match(te, /class="edit-btn"/);
});

test("3. no Demo mode link and no sample-sentences button, in either mode: sample answers are for Judge view only", () => {
  assert.doesNotMatch(conversation, />\s*Demo mode\s*<|నమూనా వాక్యాలు|demo-phrase/);
  assert.match(conversation, /const judgePhrases = judgeSamples\(s\?\.step, judge, done, c\.used, c\.reply\?\.buttons \?\? \[\]\);/);
});

test("4. the status sits beside the mic, full width of the row, one short line in both modes", () => {
  assert.match(dock, /<div className="mic-row">\s*<button[\s\S]*?className=\{`mic-mid \$\{micState\}`\}[\s\S]*?<div className=\{`mic-status \$\{micState\}`\} role="status">/);
  assert.match(css, /\.mic-row \{ display: flex; align-items: center;/);
  assert.match(css, /\.mic-status \{\s*flex: 1; min-width: 0; min-height: var\(--tap\);/);
  // while the app speaks, the status says so; the sentence itself is only in the chat, not repeated in the panel
  assert.match(conversation, /const showCard = [^\n]*!speaking/);
});

test("5. steps that already show answer buttons do not repeat them as sample chips", () => {
  const units = [{ te: "ఎం జి పర్ లీటర్", en: "mg/L" }, { te: "పి పి ఎం", en: "ppm" }];
  assert.deepEqual(judgeSamples("ask_unit", true, false, [], units), [], "the unit step: only the mg/L and ppm buttons");
  const yesNo = [{ te: "అవును", en: "Yes" }, { te: "కాదు", en: "No" }];
  assert.deepEqual(judgeSamples("confirm_reading", true, false, [], yesNo).map((p) => p.en), ["No, 2.6 (correction)"], "only what the buttons do not offer");
  assert.equal(judgeSamples("ask_unit", true, false).length, 2, "no buttons: the chips");
  assert.match(conversation, /judgeSamples\(s\?\.step, judge, done, c\.used, c\.reply\?\.buttons \?\? \[\]\)/);
});

test("6. After the call intro: room after Start so it never covers the safety note (both modes); Start stays above the bottom bar", () => {
  assert.match(css, /\n\.aftercall-intro \{[^}]*padding-bottom: 64px; \}/, "both modes");
  assert.doesNotMatch(css, /\.judge \.aftercall-intro/);
  assert.match(css, /\.aftercall-intro \.start-btn \{\s*position: sticky; bottom: calc\(var\(--nav-h, 64px\) \+ var\(--sp-3\)\);[^}]*min-height: 48px;/);
});

test("7. the conversation fills the screen: the pond and progress fixed at the top, only the chat scrolls, the answer panel fixed at the bottom (no bottom bar)", () => {
  assert.match(css, /\.app-root\.in-convo \{ height: 100vh; height: 100dvh; min-height: 0; overflow: hidden; padding-bottom: 0; \}/);
  assert.match(css, /\.convo-head \{\s*flex: none;/);
  assert.match(css, /\.convo-scroll \{ flex: 1; min-height: 0; overflow-y: auto;/);
  assert.match(css, /\.dock \{\s*flex: none;/);
  assert.match(conversation, /<div className=\{`dock \$\{done \? "done" : ""\} \$\{speaking \? "is-speaking" : ""\}`\} ref=\{dockRef\}>/);
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /\{!showingConvo && \(\s*<BottomNav/, "no bottom bar over the answer panel");
  // the newest message is scrolled into view whenever the chat or the panel changes size
  assert.match(conversation, /new ResizeObserver\(/);
});

test("8. the progress: one line with the step (Judge view: 'Step N of 7 · name' in English) and a thin seven-part bar", () => {
  assert.match(conversation, /`Step \$\{stage \+ 1\} of \$\{STAGES\.length\} · \$\{stageEn\(STAGES\[stage\]\.en\)\}`/);
  assert.match(conversation, /<span className="stage-now">/);
  assert.match(css, /\.stages li > \* \{ display: none; \}/);
  assert.match(css, /\.stages li\.now \{ background: var\(--accent\); \}/);
});

test("9. no large empty gaps between messages: one gap on the spacing scale", () => {
  assert.match(css, /\.convo-inner \{ display: flex; flex-direction: column; gap: var\(--sp-3\);/);
  assert.match(css, /\.transcript \{ display: flex; flex-direction: column; gap: var\(--sp-3\); \}/);
});

const pond: PondOverview = {
  id: "pond-2", number: 2, nameEn: "Pond 2", nameTe: "చెరువు 2", sideEn: "West", sideTe: "పడమర", cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 1,
};
const config: AppConfig = { speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder: false };
const concern = (openedAt: string): Concern => ({ id: 1, pondId: "pond-2", openedAt, status: "open", symptoms: [], summaryEn: "Off-feed", summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false });
const home = (judge: boolean, c: Concern) =>
  plain(renderToString(h(JudgeContext.Provider, { value: judge }, h(Home, {
    config, ponds: [pond], followups: [c], selectedPondId: null, onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0,
    onFollowUp: noop, onResetDemo: noop, onNextDay: noop, onPrevDay: noop, busy: false,
  }))));

test("10. a concern reported on the same day shows only the hint, no Check in now, in both modes", () => {
  const today = concern("2026-11-30T09:00:00.000Z");
  const judge = home(true, today);
  // the arrow is the line icon, not a text symbol
  assert.match(judge, /tap the <svg class="icon inline"[^>]*>.*?<\/svg> arrow on the demo date at the top/);
  assert.doesNotMatch(judge, /Check in now|checkin-btn/);
  const te = home(false, today);
  assert.match(te, /తేదీలో <svg class="icon inline"[^>]*>.*?<\/svg> బాణం నొక్కండి/);
  assert.doesNotMatch(te, /Check in now|checkin-btn/, "Telugu mode too");
  // a concern from an earlier day: Check in now in both
  assert.match(home(true, concern("2026-11-28T09:00:00.000Z")), /Check in now/);
  assert.match(home(false, concern("2026-11-28T09:00:00.000Z")), /Check in now/);
});
