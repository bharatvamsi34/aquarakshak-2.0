// Judge view's mic switch, on Home only: English (the default in Judge view) or Telugu. Outside Judge view nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, PondOverview } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { MicLangSwitch } = await import("../components/Judge.tsx");
const { Home } = await import("./Home.tsx");
const { JudgeContext, MicLangContext, effectiveMicLang, loadMicLang, saveMicLang, micLangKey } = await import("../judge.ts");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const noop = () => {};
const pond: PondOverview = {
  id: "pond-1", number: 1, nameEn: "Pond 1", nameTe: "చెరువు 1", sideEn: "East", sideTe: "తూర్పు", cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
};
const config: AppConfig = { speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder: false };
const wrap = (judge: boolean, lang: "te" | "en", el: ReturnType<typeof h>) =>
  plain(renderToString(h(JudgeContext.Provider, { value: judge }, h(MicLangContext.Provider, { value: { lang, set: noop } }, el))));
const home = (judge: boolean, lang: "te" | "en" = "te") =>
  wrap(judge, lang, h(Home, { config, ponds: [pond], followups: [], selectedPondId: null, onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0, onFollowUp: noop }));
const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

test("the switch shows only in Judge view, with Telugu chosen by default", () => {
  assert.equal(wrap(false, "te", h(MicLangSwitch)), "", "the farmer's view has no switch");
  assert.equal(wrap(false, "en", h(MicLangSwitch)), "", "not even if English was chosen earlier in Judge view");
  const on = wrap(true, "te", h(MicLangSwitch));
  assert.match(on, /role="radiogroup" aria-label="Microphone language"/);
  assert.match(on, /role="radio" aria-checked="true" class="on">Telugu</);
  assert.match(on, /role="radio" aria-checked="false" class="">English</);
  assert.match(wrap(true, "en", h(MicLangSwitch)), /aria-checked="true" class="on">English</);
});

test("Home: the switch is beside the big mic in Judge view; the farmer's Home is unchanged", () => {
  const j = home(true);
  assert.ok(j.indexOf("mic-big") < j.indexOf("mic-lang") && j.indexOf("mic-lang") < j.indexOf("mic-hint"), "right under the mic");
  assert.doesNotMatch(home(false), /mic-lang|Microphone language/);
  assert.doesNotMatch(home(false, "en"), /mic-lang/);
});

test("the mic's language: English by default in Judge view, Telugu if chosen there, always Telugu outside it; remembered per visitor", () => {
  assert.equal(effectiveMicLang(false, "en"), "te");
  assert.equal(effectiveMicLang(false, "te"), "te");
  assert.equal(effectiveMicLang(true, "te"), "te");
  assert.equal(effectiveMicLang(true, "en"), "en");
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  assert.equal(loadMicLang(store, "v1"), "en", "English by default (in Judge view)");
  saveMicLang("te", store, "v1");
  assert.equal(m.get(micLangKey("v1")), "te");
  assert.equal(loadMicLang(store, "v1"), "te");
  assert.equal(loadMicLang(store, "v2"), "en", "another visitor starts in English");
  assert.equal(loadMicLang(null, "v1"), "en", "no storage: English");
  // the farmer's view is always Telugu, whatever the default
  assert.equal(effectiveMicLang(false, loadMicLang(store, "v2")), "te");
});

test("the conversation screen has no language switch (it is on Home only); the mic's label and status follow the language", () => {
  const c = read("./Conversation.tsx");
  assert.ok(!c.includes("MicLangSwitch"), "no switch on the conversation screen");
  assert.match(c, /judge \? \(micLang === "en" \? "Speak in English" : "Speak in Telugu"\) : "Speak"/);
  assert.match(c, /`Tap the mic and speak \$\{micLang === "en" \? "English" : "Telugu"\}`/);
  // English speech-to-text failed: after the same retry line, the typing box opens
  assert.match(c, /if \(retried && micLang === "en"\) setShowType\(true\);/);
});

test("App: English is used only when Judge view is on and English was chosen, through the same Sarvam route, falling back to browser English", () => {
  const a = read("../App.tsx");
  assert.match(a, /const englishMic = effectiveMicLang\(judge, micLang\) === "en";/);
  assert.match(a, /new SarvamRecognizer\(\{ lang: "en-IN" \}\), browserEnglish/);
  assert.match(a, /new BrowserRecognizer\(\{ lang: "en-IN" \}\)/);
  assert.match(a, /const recognizer: Recognizer = englishMic \? \(useSarvam \? sarvamEnglish : browserEnglish\) : useSarvam \? sarvamWithFallback : browserRecognizer;/);
  // the Telugu recognizers are built exactly as before
  assert.match(a, /new FallbackRecognizer\(new SarvamRecognizer\(\), browserRecognizer,/);
  assert.match(a, /const browserRecognizer = useMemo\(\(\) => new BrowserRecognizer\(\), \[\]\);/);
});

test("App: English replies are spoken only when the mic is set to English in Judge view; otherwise the Telugu voice, as before", () => {
  const a = read("../App.tsx");
  assert.match(a, /new EnglishSpeaker\(speaker, \{ sarvam: useSarvam,/);
  assert.match(a, /const voice: Speaker \| null = englishMic && englishSpeaker \? englishSpeaker : speaker;/);
  assert.match(a, /speech\.current = \{ recognizer, speaker: voice \};/);
  // the Telugu speaker is built exactly as before
  assert.match(a, /setSpeaker\(useSarvam \? new SarvamSpeaker\(localSpeaker, \(\) => setTtsDown\(true\), \{ onRecover: \(\) => setTtsDown\(false\) \}\) : localSpeaker\);/);
  // the on-screen text is unchanged: the conversation screen still shows each line's Telugu and English
  const c = read("./Conversation.tsx");
  assert.match(c, /<span lang="te">\{currentQ\.te\}<\/span>\s*<span className="en">\{currentQ\.en\}<\/span>/);
  assert.match(c, /\(micLang === "en" \? VOICE_LABEL_EN : VOICE_LABEL\)\[p\.speaker\.mode\(\)\]/);
});

test("Judge view with the mic in English shows English only: the Telugu lines are hidden; with Telugu chosen they show as before", () => {
  const a = read("../App.tsx");
  assert.match(a, /\$\{englishMic \? "english-only" : ""\}/);
  const css = read("../styles.css");
  assert.match(css, /\.app-root\.judge\.english-only \[lang="te"\]:not\(\.said\):not\(\.farmer-words\) \{ display: none !important; \}/);
  // english-only needs Judge view and English: the farmer's view never gets it
  assert.match(a, /const englishMic = effectiveMicLang\(judge, micLang\) === "en";/);
});
