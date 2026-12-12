// Judge view (English): the toggle, no "Safety rules active" strip, and the "rule fired" line on the warning card. Rendered from the real components (see web/test/tsx-loader.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { assess } from "../../../shared/engine/guidance.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { JudgeToggle } = await import("../components/Judge.tsx");
const { GuidancePanel } = await import("../components/GuidancePanel.tsx");
const { JudgeContext, judgeKey, loadJudge, saveJudge } = await import("../judge.ts");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const LOW = assess({ param: "do", value: 2.8, unit: "mg/L", takenAt: "2026-11-30T09:00:00.000Z" });
const panel = (judge: boolean) =>
  plain(renderToString(h(JudgeContext.Provider, { value: judge }, h(GuidancePanel, { g: { reported: [], measured: [LOW], next: [], doLow: true } }))));

test("the toggle: a switch labelled 'Judge view (English labels)', off by default for every visitor and remembered per visitor", () => {
  const off = renderToString(h(JudgeToggle, { on: false, onChange: () => {} }));
  assert.match(off, /role="switch"/);
  assert.match(off, /aria-checked="false"/);
  assert.match(off, /Judge view \(English labels\)/);
  assert.match(renderToString(h(JudgeToggle, { on: true, onChange: () => {} })), /aria-checked="true"/);

  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const A = "a".repeat(32);
  const B = "b".repeat(32);
  assert.equal(loadJudge(store, A), false, "Telugu stays the default page");
  saveJudge(true, store, A);
  assert.equal(loadJudge(store, A), true);
  assert.equal(loadJudge(store, B), false, "another visitor is not affected");
  assert.equal(mem.get(judgeKey(A)), "1");
  saveJudge(false, store, A);
  assert.equal(loadJudge(store, A), false);
  assert.equal(loadJudge(null, A), false, "no storage: off");
});

test("the Safety rules strip is gone, with everything that only opened from it; so is the footer line on every screen", () => {
  const judgeSrc = readFileSync(new URL("../components/Judge.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.doesNotMatch(judgeSrc + app + css, /SafetyStrip|safety-strip|Safety rules active/);
  assert.doesNotMatch(app, /SafetyNotice|<footer/);
});

test("warning card: in Judge view a line says which rule fired and why; not in the Telugu view", () => {
  const judge = panel(true);
  const banner = judge.slice(judge.indexOf('class="urgent-banner"'), judge.indexOf("</div>", judge.indexOf('class="urgent-banner"')));
  assert.match(banner, /class="rule-fired"/);
  assert.match(banner, /Rule fired: the dissolved oxygen rule, one of the two verified rules \(MPEDA\)\. Why: the confirmed reading 2\.8 mg\/L is below 4 ppm/);
  assert.doesNotMatch(panel(false), /rule-fired|Rule fired/);
});

test("Judge view is display only: it never touches the voice, listening or demo mode", () => {
  for (const f of ["../judge.ts", "../components/Judge.tsx", "../mpedaRule.ts"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /speech\/|Recognizer|Speaker|setDemo|useConversation|fetch\(/, f);
  }
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  // the toggle only sets the Judge flag; the Conversation screen gets the same recognizer and speaker as before
  assert.match(app, /<JudgeToggle on=\{judge\} onChange=\{setJudge\} \/>/);
  assert.doesNotMatch(app, /judge[^\n]*(recognizer|speaker|setDemo)/i);
});

test("item 8: the card shows a pH reading's status and MPEDA's pH recommendation with its source, the way oxygen is shown", () => {
  const card = (judge: boolean, value: number) => {
    const r = assess({ param: "ph", value, unit: "pH", takenAt: "2026-11-30T09:00:00.000Z" });
    return plain(renderToString(h(JudgeContext.Provider, { value: judge }, h(GuidancePanel, { g: { reported: [], measured: [r], next: [], doLow: false } }))));
  };
  const out = card(true, 9);
  assert.match(out, /class="reading reading-ph_outside"/);
  assert.match(out, /7\.5–8\.3 పరిధి బయట<\/span> <span class="en">Outside MPEDA's 7\.5–8\.3 · AquaRakshak: watch, confirm with your technician<\/span>/);
  assert.match(out, /aria-label="MPEDA pH recommendation"/);
  assert.match(out, /<span lang="te">పీహెచ్ 7\.5 నుంచి 8\.3 మధ్య ఉండాలి\.<\/span><span class="en">Optimum pH 7\.5 to 8\.3\.<\/span>/);
  assert.match(out, /href="https:\/\/mpeda\.gov\.in\/\?page_id=728"[^>]*>.*Source: MPEDA Better Management Practices/);
  assert.doesNotMatch(out, /urgent-banner/, "pH never makes the card urgent");
  assert.match(card(false, 8), /7\.5–8\.3 పరిధి లోపల/);
  assert.doesNotMatch(panel(true), /MPEDA pH recommendation/, "no pH box without a pH reading");
});
