// The redesign of the inner screens: Ponds, the pond diary, the technician summary, What the technician said.
// Look and structure only. Telugu mode shows no English, the Telugu text is at least 16 px, targets at least 48 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { DiaryItem, PondOverview } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { Entry } = await import("./Diary.tsx");
const { AfterCallIntro } = await import("./AfterCallIntro.tsx");
const { PondCard } = await import("../components/PondCard.tsx");

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const theme = read("../theme.css");
const noop = () => {};

/** What Telugu mode shows: every element with the class "en" removed (CSS hides them), then the tags. */
const teluguView = (html: string) => {
  let out = html.replace(/<!-- -->/g, "");
  for (let i = 0; i < 6; i++) out = out.replace(/<(span|p) class="en[^"]*"[^>]*>(?:(?!<(span|p)[ >])[\s\S])*?<\/\1>/g, "");
  return out.replace(/<[^>]+>/g, " ");
};
/** English words left, apart from units of measure, which stay as on the meter. */
const english = (html: string) => [...new Set(teluguView(html).match(/[A-Za-z][A-Za-z/]*/g) ?? [])].filter((w) => !["mg/L", "ppm"].includes(w));

const at = "2026-11-30T14:41:00.000Z";
const item = (kind: DiaryItem["kind"], data: Record<string, unknown>, isSample = false) => ({ at, kind, pondId: "pond-2", isSample, data }) as DiaryItem;
const ITEMS: DiaryItem[] = [
  item("feed", { qtyKg: 24 }),
  item("reading", { param: "do", value: 2.8, unit: "mg/L", source: "farmer" }),
  item("reading", { param: "ph", value: 8.1, unit: "pH" }, true),
  item("concern", { status: "open", summaryTe: "రొయ్యలు మేత తినడం లేదు", summaryEn: "Prawns off-feed", followups: [{ at, feedingImproved: true, closed: true }] }),
  item("session", { id: 7, report: { text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed"] }, guidance: { doLow: true, next: [{ te: "ఏరేటర్లు నడపండి", en: "Run the aerators" }] }, readings: [{ param: "do", value: 2.8, unit: "mg/L", takenAt: at }] }),
  item("followup", { feedingImproved: false, closed: false, readings: [], concern: { openedAt: at, summaryTe: "మేత తినడం లేదు", summaryEn: "Off-feed" } }),
  item("technician", { text: "ఎకరానికి 2 లీటర్లు మందు చల్లండి", kind: "medicine" }),
];

test("pond diary: every kind of entry is Telugu only in Telugu mode, and keeps its English for Judge view", () => {
  for (const it of ITEMS) {
    const html = renderToString(h("li", null, h(Entry, { item: it, onSummary: noop })));
    assert.deepEqual(english(html), [], `${it.kind}: no English in Telugu mode`);
    assert.match(html, /class="en/, `${it.kind}: an English line for Judge view`);
  }
  const reading = renderToString(h(Entry, { item: ITEMS[1], onSummary: noop })).replace(/<!-- -->/g, "");
  assert.match(reading, /ఆక్సిజన్ 2\.8 mg\/L/, "oxygen named in Telugu");
  assert.match(reading, /4 కంటే తక్కువ: ప్రమాదం · రైతు చెప్పింది, మీటర్ నుంచి చదివి/, "the status and the source, in Telugu");
  assert.match(reading, /DO 2\.8 mg\/L · .*: Below 4 mg\/L \(MPEDA\) · told by the farmer, read from the meter/, "Judge view keeps the reading and its status");
  const medicine = renderToString(h(Entry, { item: ITEMS[6], onSummary: noop })).replace(/<!-- -->/g, "");
  assert.match(medicine, /<span class="entry-flag" lang="te"><svg class="icon[^"]*"[^>]*>.*?<\/svg> ?టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి/, "the medicine flag in Telugu too, with the warning icon (not a text symbol)");
  assert.doesNotMatch(medicine, /⚠/);
});

test("pond card and After the call intro: no English in Telugu mode", () => {
  const p = { id: "pond-2", number: 2, nameTe: "రెండో చెరువు", nameEn: "Pond 2", cropDay: 48, openConcerns: 1, lastDo: { value: 2.8, unit: "mg/L", takenAt: at }, lastFeed: { date: "2026-11-29", qtyKg: 24 }, lastConcern: null } as unknown as PondOverview;
  assert.deepEqual(english(renderToString(h(PondCard, { pond: p, today: "2026-11-30", onOpen: noop }))), []);
  assert.deepEqual(english(renderToString(h(AfterCallIntro, { onStart: noop }))), []);
});

test("diary: one back pill, the pond's number and name, the summary as the main button; a day's entries in one card", () => {
  const src = read("./Diary.tsx");
  assert.match(src, /<BackButton te="చెరువులు" en="Ponds" onClick=\{onBack\} \/>/);
  assert.match(src, /className="diary-head"/);
  assert.match(src, /className="primary-btn summary-btn" onClick=\{\(\) => onSummary\(null\)\}/);
  assert.match(src, /<ul className="day-card">/);
  assert.doesNotMatch(src, /❓|⚠|↳|›/, "no emoji or text symbols: line icons");
  // one sample-data note at the top instead of a badge on every row, and a loading state instead of a blank page
  assert.doesNotMatch(src, /SampleBadge/);
  assert.match(src, /\{data\.items\.some\(\(it\) => it\.isSample\) && \(\s*<p className="sample-note te-pair" role="note">/);
  assert.match(src, /\{!data && !err && <DiaryLoading \/>\}/);
  assert.match(read("../components/BackButton.tsx"), /className="back-pill"/);
});

test("summary: the message first, then Share and Copy at the bottom; a loading state while it is made", () => {
  const src = read("./Summary.tsx");
  assert.ok(src.indexOf('<article className={`summary-card') < src.indexOf('className="summary-actions"'), "the message comes before the buttons");
  assert.doesNotMatch(src, /<details/, "not folded away");
  assert.match(src, /<span className="te" lang="te">పంపే సందేశం<\/span>/, "the label (the farmer's view shows the message in Telugu: item 5)");
  assert.match(src, /<div className="summary-loading" role="status" aria-busy="true">/);
  assert.match(src, /<BackButton te="వెనక్కి" en="Back" onClick=\{onBack\} \/>/);
});

test("inner screens: Telugu mode hides the English, Judge view hides the Telugu, and only the four text sizes", () => {
  assert.match(theme, /\.app-root:not\(\.judge\) \.en:not\(\.recorder \.en\),\s*\.demo-layer:not\(\.judge\) \.en \{ display: none !important; \}/);
  assert.match(theme, /\.app-root\.judge \[lang="te"\],\s*\.demo-layer\.judge \[lang="te"\] \{ display: none !important; \}/);
  // the one exception: the chat keeps the spoken Telugu small under each English line; the farmer's own words always show
  assert.match(theme, /\.app-root\.judge :is\(\.bubble \.line, \.current-q\) > \[lang="te"\],\s*\.app-root\.judge \.bubble \.said,\s*\.app-root\.judge \.farmer-words \{ display: block !important; \}/);
  const css = read("../styles.css");
  const layer = css.slice(css.indexOf("   Ponds\n") >= 0 ? css.indexOf("   Ponds\n") : css.indexOf("   Ponds\r\n"), css.indexOf("   Demo control:"));
  assert.ok(layer.length > 100, "the inner-screen part of the stylesheet");
  const sizes = new Set([...layer.matchAll(/font-size: ([^;!}]+)/g)].map((m) => m[1].trim()));
  for (const sz of sizes) assert.ok(["var(--fs-note)", "var(--fs-body)", "var(--fs-title)", "var(--fs-head)"].includes(sz), sz);
});
