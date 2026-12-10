// After the call: an intro screen first, nothing spoken or heard until Start; the Checklist tile only when there is a checklist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, PondOverview } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { AfterCallIntro } = await import("./AfterCallIntro.tsx");
const { Home } = await import("./Home.tsx");
const nav = await import("../nav.ts");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");

test("After the call intro: title, one sentence, three steps, the safety line, then Start", () => {
  let started = 0;
  const html = plain(renderToString(h(AfterCallIntro, { onStart: () => started++ })));
  assert.match(html, /What did the technician say\?/);
  assert.match(html, /This saves what the technician told the farmer on the phone\./);
  assert.equal((html.match(/<li>/g) ?? []).length, 3);
  for (const step of ["Say each step.", "Hear it read back.", "Confirm it."]) assert.ok(html.includes(step), step);
  assert.match(html, /farmer's recollection, not verified/);
  assert.match(html, /Medicine or dose steps are saved in the farmer's exact words, flagged, and never put on the checklist\./);
  assert.match(html, /class="primary-btn start-btn"[^>]*>.*Start<\/span><\/button>/);
  assert.equal(started, 0, "nothing starts on render");
});

test("After the call intro never speaks or listens: the conversation opens only from Start", () => {
  const src = readFileSync(new URL("./AfterCallIntro.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /speech\/|Recognizer|Speaker|useConversation|fetch\(|useEffect/);
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  // the Home tile and the tab both open the intro, not the conversation
  assert.equal((app.match(/onAfterCall=\{\(\) => setScreen\(\{ name: "afterIntro", pondId: selectedPondId \}\)\}/g) ?? []).length, 1);
  assert.deepEqual(nav.tab(nav.initialNav({ name: "home" }), "aftercall", "pond-2").view, { name: "afterIntro", pondId: "pond-2" });
  assert.match(app, /<AfterCallIntro onStart=\{\(\) => openConversation\("aftercall"/);
  assert.equal(nav.navTab(nav.initialNav({ name: "afterIntro", pondId: null })), "aftercall");
});

const pond = (n: number): PondOverview => ({
  id: `pond-${n}`, nameTe: `చెరువు ${n}`, nameEn: `Pond ${n}`, cropDay: 40, areaAcres: 1, stockingDate: "2026-10-01",
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
} as PondOverview);
const config: AppConfig = { speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder: false } as AppConfig;
const noop = () => {};
const home = (selectedPondId: string | null, openTasks: number) =>
  plain(renderToString(h(Home, {
    config, ponds: [pond(1)], followups: [], selectedPondId, onMic: noop, onAfterCall: noop, onChecklist: noop,
    openTasks, onFollowUp: noop, onResetDemo: noop, onNextDay: noop, onPrevDay: noop, busy: false,
  })));

test("Home: the Checklist tile is hidden until the chosen pond has a checklist", () => {
  assert.doesNotMatch(home(null, 0), /Choose a pond first|Tick tasks by voice/);
  assert.doesNotMatch(home("pond-1", 0), /Tick tasks by voice/);
  assert.match(home("pond-1", 2), /<svg class="icon"[^>]*>.*?<\/svg><span class="checklist-text"><span lang="te">చెక్‌లిస్ట్ \(2\)<\/span>.*Tick tasks by voice/);
  assert.doesNotMatch(home("pond-1", 2), /✓/, "an icon, not a text symbol");
});
