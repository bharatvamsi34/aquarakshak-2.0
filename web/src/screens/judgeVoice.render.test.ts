// Judge view: the labels are English, the voice stays Telugu. Testers spoke English and were not understood, so
// Judge view says so, offers sample answers at every step, and points to them after a retry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, PondOverview } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { JudgeToggle, VoiceNotice, VOICE_NOTICE, RETRY_HINT } = await import("../components/Judge.tsx");
const { Home } = await import("./Home.tsx");
const { JudgeContext } = await import("../judge.ts");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const noop = () => {};
const pond: PondOverview = {
  id: "pond-1", number: 1, nameEn: "Pond 1", nameTe: "చెరువు 1", sideEn: "East", sideTe: "తూర్పు", cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
};
const config: AppConfig = { speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder: false };
const home = (judge: boolean) =>
  plain(renderToString(h(JudgeContext.Provider, { value: judge }, h(Home, {
    config, ponds: [pond], followups: [], selectedPondId: null, onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0,
    onFollowUp: noop, onResetDemo: noop, onNextDay: noop, onPrevDay: noop, busy: false,
  }))));
const conversation = readFileSync(new URL("./Conversation.tsx", import.meta.url), "utf8");

test("1. the toggle is named Judge view (English labels)", () => {
  const html = renderToString(h(JudgeToggle, { on: false, onChange: noop }));
  assert.match(html, />Judge view \(English labels\)</);
});

test("2. Judge view: a compact notice at the top of Home, with the exact words; not in Telugu mode", () => {
  assert.equal(VOICE_NOTICE, "Built for Telugu-speaking farmers. Don't speak Telugu? Switch the mic to English, type in English, or tap a sample answer.");
  const on = home(true);
  assert.ok(on.includes(VOICE_NOTICE));
  assert.ok(on.indexOf("voice-notice") < on.indexOf("demo-date"), "at the top, above the demo date");
  assert.doesNotMatch(home(false), /voice-notice|Built for Telugu-speaking farmers/);
  assert.match(plain(renderToString(h(VoiceNotice))), /^<div class="voice-notice" role="note">/);
});

test("2. Judge view: the same notice at the top of the conversation screen", () => {
  // at the top of the chat, the first thing in it; the answer panel is below the chat, so it never covers it
  const inner = conversation.slice(conversation.indexOf('<div className="convo-inner">'));
  assert.match(inner, /^<div className="convo-inner">\s*\{judge && <VoiceNotice \/>\}/);
  assert.ok(conversation.indexOf("<VoiceNotice />") < conversation.indexOf("ref={dockRef}>"));
});

test("3. Judge view: the step's sample answers in the panel just under the question card; tapped as in demo mode; the mic stays", () => {
  const dock = conversation.slice(conversation.indexOf("ref={dockRef}>"));
  const samples = dock.indexOf("samples-open-btn");
  const card = dock.indexOf('className={`current-q');
  const mic = dock.indexOf('className={`mic-mid');
  assert.ok(card > 0 && card < samples, "the Sample answers button is under the question card");
  assert.ok(samples < mic, "the mic is still there, below");
  assert.match(conversation, /const judgePhrases = judgeSamples\(s\?\.step, judge, done, c\.used, c\.reply\?\.buttons \?\? \[\]\);/);
  // each shows the English meaning (Judge view shows English only), and tapping answers through demo mode's own path
  assert.match(dock, /<span className="en">\{ph\.en\}<\/span>\s*<span lang="te">\{ph\.te\}<\/span>/);
  assert.match(conversation, /c\.demoSay\(te, en\)/, "the same call as demo mode: labelled as tapped, not spoken");
  assert.match(dock, /Choose a sample answer to continue/);
  // the mic is never switched off for Judge view: tapping only stops a listen in progress, so the answers cannot cross
  assert.doesNotMatch(conversation, /setDemo\(true\)[^\n]*judge|judge[^\n]*setDemo\(true\)/);
  assert.match(readFileSync(new URL("../conversation/useConversation.ts", import.meta.url), "utf8"), /const demoSay = \(text: string, en\?: string\) => \{\s*if \(blocked\(text\)\) return;\s*unpause\(\);\s*interrupt\(\);/);
  // no second block of sample sentences anywhere (Telugu mode has none)
  assert.doesNotMatch(conversation, /c\.demo && !judge/);
});

test("4. Judge view: after 'not understood' or 'not heard', the hint to tap a sample answer", () => {
  assert.match(conversation, /placeholder=\{judge \? "Type in Telugu or English" : "ఇక్కడ టైప్ చేయండి"\}/, "the typing box says English is fine too; Telugu mode unchanged");
  assert.equal(RETRY_HINT, "Don't speak Telugu? Switch the mic to English, type in English, or tap a sample answer below.");
  assert.match(conversation, /const retried = judge && !done && [^\n]*isRetry\(lastApp\.lines\);/);
  assert.match(conversation, /\{retried && \(\s*<div className="judge-retry" role="note">\s*<span className="en">\{RETRY_HINT\}<\/span>/);
  // the hint is in the transcript, so the sample answers in the dock are below it
  assert.ok(conversation.indexOf("judge-retry") < conversation.indexOf("ref={dockRef}>"));
});

test("5. README: the Judge view section says the same", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  const section = readme.slice(readme.indexOf("## For judges: English view"), readme.indexOf("\n## ", readme.indexOf("## For judges: English view") + 5));
  assert.match(section, /Judge view \(English labels\)/);
  assert.ok(section.replace(/\s+/g, " ").includes(VOICE_NOTICE));
  assert.match(section, /Sample answers at every step/);
  assert.match(section, /main flow, the follow-up and After the call/);
  assert.match(section, /labelled as tapped, not spoken/);
  assert.match(section, /The microphone stays on\./);
  assert.ok(section.replace(/\s+/g, " ").includes(`"${RETRY_HINT}"`));
});
