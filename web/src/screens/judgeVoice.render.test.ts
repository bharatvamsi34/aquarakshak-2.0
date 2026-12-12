// Judge view: the labels are English, the voice stays Telugu. Testers spoke English and were not understood, so
// Judge view says so, offers sample responses at every step, and points to them after a retry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, PondOverview } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { JudgeToggle, RETRY_HINT } = await import("../components/Judge.tsx");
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

test("2. Judge view has no banner on Home or in the conversation", () => {
  for (const html of [home(true), home(false)]) assert.doesNotMatch(html, /voice-notice|Built for Telugu-speaking farmers/);
  assert.doesNotMatch(conversation, /VoiceNotice|voice-notice|Built for Telugu-speaking farmers/);
  assert.doesNotMatch(readFileSync(new URL("../components/Judge.tsx", import.meta.url), "utf8"), /Built for Telugu-speaking farmers/);
});

test("3. Judge view: the step's sample responses in the panel just under the question card; tapped as in demo mode; the mic stays", () => {
  const dock = conversation.slice(conversation.indexOf("ref={dockRef}>"));
  const samples = dock.indexOf("samples-open-btn");
  const card = dock.indexOf('className={`current-q');
  const mic = dock.indexOf('className={`mic-mid');
  assert.ok(card > 0 && card < samples, "the Sample responses button is under the question card");
  assert.ok(samples < mic, "the mic is still there, below");
  assert.match(conversation, /const judgePhrases = judgeSamples\(s\?\.step, judge, done, c\.used, c\.reply\?\.buttons \?\? \[\]\);/);
  // each shows the English meaning (Judge view shows English only), and tapping answers through demo mode's own path
  assert.match(dock, /<span className="en">\{ph\.en\}<\/span>\s*<span lang="te">\{ph\.te\}<\/span>/);
  assert.match(conversation, /c\.demoSay\(te, en\)/, "the same call as demo mode: labelled as tapped, not spoken");
  assert.match(dock, /Choose a sample response to continue/);
  // the mic is never switched off for Judge view: tapping only stops a listen in progress, so the answers cannot cross
  assert.doesNotMatch(conversation, /setDemo\(true\)[^\n]*judge|judge[^\n]*setDemo\(true\)/);
  assert.match(readFileSync(new URL("../conversation/useConversation.ts", import.meta.url), "utf8"), /const demoSay = \(text: string, en\?: string\) => \{\s*if \(blocked\(text\)\) return;\s*unpause\(\);\s*interrupt\(\);/);
  // no second block of sample sentences anywhere (Telugu mode has none)
  assert.doesNotMatch(conversation, /c\.demo && !judge/);
});

test("4. Judge view: after 'not understood' or 'not heard', the hint to tap a sample response", () => {
  assert.match(conversation, /placeholder=\{judge \? "Type here" : "ఇక్కడ టైప్ చేయండి"\}/, "Judge view: 'Type here'; Telugu mode unchanged");
  assert.equal(RETRY_HINT, "Type your answer, or tap a sample response below.");
  assert.match(conversation, /const retried = judge && !done && [^\n]*isRetry\(lastApp\.lines\);/);
  assert.match(conversation, /\{retried && \(\s*<div className="judge-retry" role="note">\s*<span className="en">\{RETRY_HINT\}<\/span>/);
  // the hint is in the transcript, so the sample responses in the dock are below it
  assert.ok(conversation.indexOf("judge-retry") < conversation.indexOf("ref={dockRef}>"));
});

test("5. README: the Judge view section says the same", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  const section = readme.slice(readme.indexOf("## For judges: English view"), readme.indexOf("\n## ", readme.indexOf("## For judges: English view") + 5));
  assert.match(section, /Judge view \(English labels\)/);
  assert.doesNotMatch(section, /Built for Telugu-speaking farmers/);
  assert.match(section, /"Type here"/);
  assert.match(section, /Sample responses at every step/);
  assert.match(section, /main flow, the follow-up and After the call/);
  assert.match(section, /labelled as tapped, not spoken/);
  assert.match(section, /The microphone stays on\./);
  assert.ok(section.replace(/\s+/g, " ").includes(`"${RETRY_HINT}"`));
});

test("3. the samples are called 'Sample responses' everywhere: no 'Sample answers' left on screen or in the README", () => {
  assert.match(conversation, /Sample responses \(\{judgePhrases\.length\}\)/);
  const files = [
    ...["./Conversation.tsx", "./Home.tsx", "../components/Judge.tsx", "../conversation/judgeSamples.ts", "../conversation/useConversation.ts", "../styles.css"].map((f) => new URL(f, import.meta.url)),
    new URL("../../../README.md", import.meta.url),
  ];
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), /sample answer/i, String(f));
});

test("item 5: the summary screen shows the Telugu summary in the farmer's view and the English one in Judge view; it shares what it shows", () => {
  const summary = readFileSync(new URL("./Summary.tsx", import.meta.url), "utf8");
  assert.match(summary, /const shown = s \? \(judge \? \{ title: s\.title, sections: s\.sections, text: s\.text \} : s\.te\) : null;/);
  assert.match(summary, /<h3>\{shown\.title\}<\/h3>\s*\{shown\.sections\.map/);
  assert.match(summary, /navigator\.clipboard\.writeText\(shown!\.text\)/);
  assert.match(summary, /navigator\.share\(\{ title: shown!\.title, text: shown!\.text \}\)/);
  assert.match(summary, /\{judge \? "No diagnosis\. Guidance is demonstrative until reviewed by a qualified expert\." : s\.te\.footer\}/);
  assert.doesNotMatch(summary, /ఇంగ్లీషులో/, "the label no longer says the message is in English");
});
