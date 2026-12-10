// The phone-test changes to the screens, checked by rendering the real components to HTML
// (React's renderToString; .tsx is transpiled by web/test/tsx-loader.mjs with the project's TypeScript).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, Concern, PondOverview } from "../../../shared/types.ts";
import { assess } from "../../../shared/engine/guidance.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { Home } = await import("./Home.tsx");
const { Entry } = await import("./Diary.tsx");
const { BottomNav } = await import("../components/BottomNav.tsx");
const nav = await import("../nav.ts");
const { GuidancePanel } = await import("../components/GuidancePanel.tsx");
const { TECH_LABEL, READING_SOURCE } = await import("../../../shared/engine/aftercall.ts");

const pond = (n: number): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n}`, nameTe: `చెరువు ${n}`, sideEn: "East", sideTe: "తూర్పు", cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const config = (recorder: boolean): AppConfig => ({ speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder });
const noop = () => {};
const home = (over: { recorder?: boolean; followups?: Concern[] } = {}) =>
  renderToString(h(Home, {
    config: config(over.recorder ?? false), ponds: [pond(1), pond(2)], followups: over.followups ?? [], selectedPondId: null,
    onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0, onFollowUp: noop, 
    onResetDemo: noop, onNextDay: noop, onPrevDay: noop, busy: false,
  }));
const before = (html: string, marker: string) => html.slice(0, html.indexOf(marker));
const inside = (html: string, open: string, close: string) => {
  const a = html.indexOf(open);
  return html.slice(a, html.indexOf(close, a));
};

// ---- 2. Demo tools ----

test("Home, top to bottom: greeting, the big mic, three action cards, Today, Needs attention; no demo tools on Home", () => {
  const html = home();
  const order = ['class="hello"', "mic-big", "Report a problem", "Ask about my ponds", "What the technician said", 'aria-label="Today"', 'aria-label="Needs attention"'];
  const at = order.map((m) => html.indexOf(m));
  for (let i = 0; i < at.length; i++) assert.ok(at[i] >= 0, order[i]);
  assert.deepEqual([...at].sort((x, y) => x - y), at, "in this order");
  assert.equal((html.match(/class="action-card"/g) ?? []).length, 3, "three action cards");
  // no pond cards and no Open diary buttons on Home
  assert.doesNotMatch(html, /pond-card|diary-btn|Open diary|Your ponds/);
  // the demo tools are in the Demo control now: no date arrows, Reset, sample note or status badges on Home
  assert.doesNotMatch(html, /date-arrow|Reset demo|reset-btn|Demo tools|Sample data|class="badge/);
  assert.doesNotMatch(html, /Simulate next day|next-day-btn/);
  assert.doesNotMatch(html, /<details/);
  // Today: the demo date as plain text, one line per pond
  assert.match(inside(html, 'aria-label="Today"', "</section>"), /30 Nov/);
  assert.equal((html.match(/class="today-pond"/g) ?? []).length, 2);
});

const concern = (id: number, pondId: string, openedAt: string): Concern => ({
  id, pondId, openedAt, status: "open", symptoms: [], summaryEn: `Off-feed ${id}`, summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false,
});

test("Needs attention: an amber block with a count, one card per pond with its name and Check in now; a quiet all-clear line when nothing is due", () => {
  const clear = home();
  assert.match(inside(clear, 'aria-label="Needs attention"', "</section>"), /All clear: no follow-up due today./);
  assert.doesNotMatch(clear, /count-badge|Check in now/);
  const html = home({ followups: [concern(1, "pond-2", "2026-11-28T09:00:00.000Z"), concern(2, "pond-1", "2026-11-29T09:00:00.000Z"), concern(3, "pond-2", "2026-11-29T05:00:00.000Z")] });
  const block = inside(html, 'aria-label="Needs attention"', "</section>");
  assert.match(html, /<section class="attention " aria-label="Needs attention">/, "the amber block (not the quiet one)");
  assert.match(clear, /<section class="attention clear" aria-label="Needs attention">/);
  assert.match(block, /class="count-badge"[^>]*>2</, "two ponds");
  assert.equal((block.match(/Check in now/g) ?? []).length, 2, "one card per pond");
  assert.ok(block.indexOf("Pond 1") < block.indexOf("Pond 2"), "in pond order");
  assert.match(block, /Off-feed 3/, "pond 2: its most recent follow-up");
  assert.doesNotMatch(block, /Off-feed 1/);
  assert.doesNotMatch(block, /All clear/);
});

test("Needs attention: reported today points to the forward arrow; reported after the selected date is not due, so not offered", () => {
  const today = concern(1, "pond-2", "2026-11-30T09:00:00.000Z");
  const html = home({ followups: [today] });
  assert.match(inside(html, "followup-hint", "</div>"), /tap the → arrow on the demo date at the top/);
  assert.doesNotMatch(html, /Check in now|checkin-btn/, "reported today: only the hint, not due yet");
  const later = concern(2, "pond-2", "2026-12-02T09:00:00.000Z");
  const h2 = home({ followups: [later] });
  assert.doesNotMatch(h2, /Check in now/);
  assert.match(h2, /All clear/);
  const h3 = home({ followups: [concern(3, "pond-2", "2026-11-28T09:00:00.000Z")] });
  assert.doesNotMatch(h3, /followup-hint/, "due: no hint");
  assert.match(h3, /Check in now/);
});

// ---- 3. Check in now, tabs, the Ponds tab ----

/** Every element in a React element tree (function components are not expanded). */
function walk(el: unknown, out: { type: unknown; props: Record<string, unknown> }[] = []) {
  if (Array.isArray(el)) el.forEach((x) => walk(x, out));
  else if (el && typeof el === "object" && "props" in el) {
    const e = el as { type: unknown; props: Record<string, unknown> };
    out.push(e);
    walk(e.props.children, out);
  }
  return out;
}

test("Check in now opens the follow-up for that card's own pond", () => {
  const c1 = concern(7, "pond-1", "2026-11-29T09:00:00.000Z");
  const c2 = concern(8, "pond-2", "2026-11-28T09:00:00.000Z");
  const asked: Concern[] = [];
  const tree = Home({
    config: config(false), ponds: [pond(1), pond(2)], followups: [c2, c1], selectedPondId: "pond-1",
    onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0, onFollowUp: (c) => asked.push(c),
    onResetDemo: noop, onNextDay: noop, onPrevDay: noop, busy: false,
  });
  const buttons = walk(tree).filter((e) => e.props.className === "primary-btn checkin-btn");
  assert.equal(buttons.length, 2);
  // the second card is Pond 2 (pond order), even though Pond 1 is the chosen pond
  (buttons[1].props.onClick as () => void)();
  assert.deepEqual(asked.map((c) => c.id), [8]);
  const opened = nav.followUp(nav.initialNav({ name: "home" }), 42, asked[0]);
  assert.equal(opened.view.name, "conversation");
  assert.equal(opened.convo?.mode, "followup");
  assert.equal(opened.convo?.pondId, "pond-2", "the card's pond, not the chosen one");
  assert.equal(opened.convo?.concern?.id, 8);
});

test("switching tabs does not restart or erase a conversation in progress", () => {
  let n = nav.mic(nav.initialNav({ name: "home" }), 1, "pond-2");
  const convo = n.convo;
  assert.equal(n.view.name, "conversation");
  for (const t of ["ponds", "home", "aftercall", "home"] as const) {
    n = nav.tab(n, t, "pond-2");
    assert.notEqual(n.view.name, "conversation");
    assert.equal(n.convo, convo, `still the same conversation after the ${t} tab`);
    assert.ok(nav.inProgress(n));
  }
  // Home's mic goes back to it: same conversation (same key), not a new one
  n = nav.mic(n, 2, "pond-1");
  assert.equal(n.view.name, "conversation");
  assert.equal(n.convo, convo);
  assert.equal(n.convo?.key, 1);
  // After the call in progress: its tab goes back to it, not to the intro
  let a = nav.open(nav.initialNav({ name: "home" }), { key: 5, mode: "aftercall", pondId: "pond-1", listenFirst: false });
  a = nav.tab(nav.tab(a, "home", null), "aftercall", null);
  assert.equal(a.view.name, "conversation");
  assert.equal(a.convo?.key, 5);
  // once finished, leaving lets it go; the next mic tap starts a new report
  let d = nav.setDone(nav.mic(nav.initialNav({ name: "home" }), 9, null), true);
  d = nav.tab(d, "ponds", null);
  assert.equal(d.convo, null);
  assert.equal(nav.mic(d, 10, null).convo?.key, 10);
  // the app keeps the conversation mounted (hidden) while another tab shows, and pauses its mic and voice
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /<div className="convo-host" hidden=\{!showingConvo\}>\s*<Conversation\s+key=\{navState\.convo\.key\}/);
  assert.match(app, /recognizer=\{convoSpeech\.recognizer\}\s+speaker=\{convoSpeech\.speaker\}/);
  assert.match(app, /else convoSpeech\.pause\(\);/);
});

test("the Ponds tab always opens the pond list, never a pond's diary directly", () => {
  // from Home, from a pond's diary, from its summary, with a pond chosen: always the list
  const starts: import("../nav.ts").View[] = [{ name: "home" }, { name: "diary", pondId: "pond-2" }, { name: "summary", pondId: "pond-2", diaryId: 3 }, { name: "afterIntro", pondId: "pond-2" }];
  for (const v of starts) {
    const n = nav.tab(nav.initialNav(v), "ponds", "pond-2");
    assert.deepEqual(n.view, { name: "ponds" }, v.name);
    assert.equal(nav.navTab(n), "ponds");
  }
  assert.equal(nav.navTab(nav.initialNav({ name: "diary", pondId: "pond-2" })), "ponds", "a diary belongs to the Ponds tab");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /diaryPick|DiaryPicker/);
  assert.match(app, /onBack=\{\(\) => setScreen\(\{ name: "ponds" \}\)\}/, "the diary's back goes to the list");
});

test("Ponds tab: one tappable card per pond with its facts and Open diary, no Sample badge, then a disabled Add pond card", async () => {
  const { Ponds } = await import("./Ponds.tsx");
  const p2 = { ...pond(2), openConcerns: 1, lastDo: { value: 2.8, unit: "mg/L", takenAt: "2026-11-29T04:00:00.000Z" }, lastFeed: { date: "2026-11-29", qtyKg: 24 } } as unknown as PondOverview;
  const p1 = { ...pond(1), lastDo: { value: 5.1, unit: "mg/L", takenAt: "2026-11-29T04:00:00.000Z" } } as unknown as PondOverview;
  const html = renderToString(h(Ponds, { ponds: [p1, p2], today: "2026-11-30", onOpen: noop })).replace(/<!-- -->/g, "");
  assert.match(html, /<h2 class="te-pair section-title"><span class="te" lang="te">చెరువులు<\/span><span class="en" lang="en">Ponds<\/span><\/h2>/);
  const cards = html.split('<button type="button" class="pond-card"').slice(1);
  assert.equal(cards.length, 2, "one card per pond");
  for (const c of cards) {
    assert.match(c, /Crop day/);
    assert.match(c, /Last DO/);
    assert.match(c, /Last feed/);
    assert.match(c, /Open diary<\/span><span class="chevron" aria-hidden="true">›<\/span>/, "Open diary with a chevron inside the card");
  }
  assert.match(cards[0], /class="do-state ok"/);
  assert.match(cards[1], /class="do-state low"/);
  assert.match(cards[1], /1 open concern/);
  assert.doesNotMatch(cards[0], /open concern/);
  assert.doesNotMatch(html, /Sample data|sample-badge/i, "no Sample badge on the cards");
  assert.match(html, /class="pond-card add-pond" disabled=""[^>]*>.*Add pond, coming soon/);
  assert.ok(html.indexOf("add-pond") > html.lastIndexOf('class="pond-card"'), "after the pond cards");
  // the whole card is the button: tapping it opens that pond's diary
  const opened: string[] = [];
  const tree = Ponds({ ponds: [p1, p2], today: "2026-11-30", onOpen: (id) => opened.push(id) });
  const cardEls = walk(tree).filter((e) => typeof e.type === "function" && (e.type as { name: string }).name === "PondCard");
  (cardEls[1].props.onOpen as () => void)();
  assert.deepEqual(opened, ["pond-2"]);
});

test("pond card, tidied: name on one line, the concern chip under it, one row of label/value/unit, the oxygen state on its own line, one-line dates in the page's language", async () => {
  const { PondCard } = await import("../components/PondCard.tsx");
  const { JudgeContext } = await import("../judge.ts");
  const p = { ...pond(2), openConcerns: 1, lastDo: { value: 3.2, unit: "mg/L", takenAt: "2026-11-30T08:47:00.000Z" }, lastFeed: { date: "2026-11-29", qtyKg: 24 } } as unknown as PondOverview;
  const card = (judge: boolean) =>
    renderToString(h(JudgeContext.Provider, { value: judge }, h(PondCard, { pond: p, today: "2026-11-30", onOpen: noop }))).replace(/<!-- -->/g, "");
  const te = card(false);
  // the name, then the chip on its own line (outside the head)
  const head = inside(te, 'class="pond-head"', 'class="concern-chip"');
  assert.match(head, /class="pond-name"/);
  assert.doesNotMatch(head, /open concern/);
  assert.ok(te.indexOf("concern-chip") < te.indexOf("pond-facts"), "the chip comes before the numbers");
  // the row: only labels, values and units
  const row = inside(te, '<dl class="pond-facts">', "</dl>");
  assert.equal((row.match(/<dd>/g) ?? []).length, 3);
  assert.doesNotMatch(row, /ppm or more|Below 4 ppm|నవంబర్|Nov|later-dated/, "no status or dates inside the row");
  assert.match(row, /3\.2 <small>mg\/L<\/small>/);
  assert.match(row, /24 <small><span lang="te">కేజీ<\/span><span class="en">kg<\/span><\/small>/, "kg in Telugu, with the English unit for Judge view");
  // the oxygen state: a full-width line after the row
  assert.match(te, /<\/dl><div class="do-state low">/);
  assert.match(te, /Oxygen: Below 4 ppm/);
  // dates: one line each, Telugu only in Telugu mode, English only in Judge view
  const dates = inside(te, 'class="pond-dates"', "</ul>");
  assert.equal((dates.match(/class="date-line"/g) ?? []).length, 2);
  assert.match(dates, /చివరి ఆక్సిజన్: 30 నవంబర్/);
  assert.match(dates, /చివరి మేత: 29 నవంబర్/);
  assert.doesNotMatch(dates, /Nov|Last|DO/, "no English in the Telugu dates");
  const jd = inside(card(true), 'class="pond-dates"', "</ul>");
  assert.match(jd, /Last DO: 30 Nov/);
  assert.match(jd, /Last feed: 29 Nov/);
  assert.doesNotMatch(jd, /నవంబర్|చివరి|ఆక్సిజన్/);
});

test("one section heading style on every screen", () => {
  const files = ["screens/Home.tsx", "screens/Ponds.tsx", "screens/Diary.tsx", "screens/Summary.tsx", "screens/AfterCallIntro.tsx", "components/TechChecklist.tsx"];
  for (const file of files) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const heads = src.match(/<(h2|Te as="h2"|h3 className="te-pair)[^>]*>/g) ?? [];
    const sections = heads.filter((x) => !/^<h3 className="te-pair">/.test(x) || x.includes("section-title"));
    assert.ok(sections.length > 0, file);
    for (const x of sections.filter((x) => x.startsWith("<h2") || x.startsWith('<Te as="h2"'))) assert.match(x, /section-title/, `${file}: ${x}`);
  }
  assert.match(readFileSync(new URL("../components/TechChecklist.tsx", import.meta.url), "utf8"), /<h3 className="te-pair section-title">/);
});

test("a short fade between screens (about 150 ms), switched off for reduced motion", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.screen \{ animation: screen-in 150ms ease-out; \}/);
  assert.match(css, /@keyframes screen-in \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.screen \{ animation: none; \}/);
});

test("README: no Diary tab or Simulate next day left", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  assert.doesNotMatch(readme, /Simulate next day|Diary tab/i);
  assert.match(readme, /చెరువులు \/ Ponds/);
});

test("bottom navigation: only Home and Ponds (చెరువులు), with the current screen marked; After the call opens from Home", () => {
  const html = renderToString(h(BottomNav, { active: "ponds", onTab: noop }));
  for (const label of ["Home", "హోమ్", "Ponds", "చెరువులు"]) assert.match(html, new RegExp(`>${label}<`));
  assert.equal((html.match(/class="nav-tab/g) ?? []).length, 2, "two tabs");
  assert.doesNotMatch(html, /After the call|కాల్ తర్వాత|Diary|డైరీ/);
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(html, /class="nav-tab active"[^>]*aria-current="page"[^>]*>.*?Ponds/);
  // While After the call shows, Home is the tab marked
  const after = renderToString(h(BottomNav, { active: "aftercall", onTab: noop }));
  assert.match(after, /class="nav-tab active"[^>]*aria-current="page"[^>]*>.*?Home/);
  assert.equal(nav.navTab(nav.initialNav({ name: "home" })), "home");
  assert.equal(nav.navTab(nav.initialNav({ name: "summary", pondId: "pond-1", diaryId: null })), "ponds");
  assert.equal(nav.navTab(nav.open(nav.initialNav({ name: "home" }), { key: 1, mode: "aftercall", pondId: null, listenFirst: false })), "aftercall");
  assert.equal(nav.navTab(nav.open(nav.initialNav({ name: "home" }), { key: 1, mode: "emergency", pondId: null, listenFirst: false })), null);
});

test("every screen or tab change scrolls to the top", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /useLayoutEffect\(\(\) => \{\s*if \(screen\.name === "conversation"\)[^\n]*\n\s*else window\.scrollTo\(0, 0\);/);
  assert.match(app, /\}, \[viewKey\]\);/);
});

// ---- 4. the clip recorder link ----

test("Demo control: the Record Telugu voice clips link shows only in recorder mode, never on the live site; never on Home", async () => {
  const { DemoSheet } = await import("../components/DemoControl.tsx");
  const sheet = (recorder: boolean) =>
    renderToString(h(DemoSheet, { config: config(recorder), sarvamDown: false, busy: false, onPrevDay: noop, onNextDay: noop, onResetDemo: noop, onClose: noop }));
  assert.doesNotMatch(sheet(false), /Record Telugu voice clips|#\/record/);
  assert.match(sheet(true), /Record Telugu voice clips/);
  assert.doesNotMatch(home({ recorder: true }), /Record Telugu voice clips|#\/record/);
});

// ---- 5. wording ----

test("warning: MPEDA's recommended range and AquaRakshak's own urgent label are shown separately", () => {
  const reading = { param: "do" as const, value: 2.8, unit: "mg/L" as const, takenAt: "2026-11-30T09:00:00.000Z" };
  const html = renderToString(h(GuidancePanel, { g: { reported: [], measured: [assess(reading)], next: [], doLow: true } }));
  const label = inside(html, 'class="urgent-banner"', "</div>").replace(/<!-- -->/g, "");
  const mpeda = inside(html, 'class="mpeda-box"', "</div>");
  assert.match(label, /AquaRakshak urgent label/);
  assert.match(label, /Your reading 2\.8 mg\/L is below MPEDA(&#x27;|')s 4 ppm, so AquaRakshak marks it urgent/);
  assert.doesNotMatch(label, /MPEDA recommendation|4–6/);
  assert.match(mpeda, /MPEDA recommendation/);
  assert.match(mpeda, /4–6 ppm \(mg\/L\) recommended; aeration advised below 4 ppm/);
  assert.match(mpeda, /href="https:\/\/mpeda\.gov\.in/);
  assert.doesNotMatch(mpeda, /AquaRakshak/);
  assert.match(html.replace(/<!-- -->/g, ""), /Readings: told by the farmer, read from the meter/);
  // DO not low: no urgent label, the MPEDA range is still shown
  const ok = renderToString(h(GuidancePanel, { g: { reported: [], measured: [assess({ ...reading, value: 5.1 })], next: [], doLow: false } }));
  assert.doesNotMatch(ok, /urgent-banner/);
  assert.match(ok, /MPEDA recommendation/);
});

test("diary wording: readings 'told by the farmer, read from the meter'; After the call 'farmer's recollection ... not verified'", () => {
  const reading = renderToString(h(Entry, { item: { at: "2026-11-30T09:00:00.000Z", kind: "reading", pondId: "pond-2", isSample: false, data: { param: "do", value: 2.8, unit: "mg/L", source: "farmer" } }, onSummary: noop }));
  assert.match(reading, /told by the farmer, read from the meter/);
  assert.doesNotMatch(reading, /confirmed by farmer/);
  const step = renderToString(h(Entry, { item: { at: "2026-11-30T09:00:00.000Z", kind: "technician", pondId: "pond-2", isSample: false, data: { text: "ఏరేటర్ నడపండి", kind: "action" } }, onSummary: noop }));
  assert.match(step, /Farmer(&#x27;|')s recollection of the technician(&#x27;|')s advice, not verified/);
  assert.doesNotMatch(step, /Technician said|independently/);
  assert.equal(TECH_LABEL.en, "Farmer's recollection of the technician's advice, not verified");
  assert.equal(READING_SOURCE.en, "told by the farmer, read from the meter");
});

test("pond card: a last reading or feed dated after the selected demo date is marked later-dated", async () => {
  const { PondCard } = await import("../components/PondCard.tsx");
  const p = { ...pond(2), lastDo: { value: 2.8, unit: "mg/L", takenAt: "2026-12-02T04:00:00.000Z" }, lastFeed: { date: "2026-11-29", qtyKg: 24 } } as unknown as PondOverview;
  const at = (today: string) => renderToString(h(PondCard, { pond: p, today, onOpen: noop }));
  assert.equal((at("2026-11-30").match(/Later-dated/g) ?? []).length, 1, "only the reading dated after 30 Nov");
  assert.equal((at("2026-12-02").match(/Later-dated/g) ?? []).length, 0, "nothing later than 2 Dec");
});
