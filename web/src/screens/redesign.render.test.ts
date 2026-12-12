// The December redesign of Home and the conversation: two tabs, three action cards, one Info control in the top bar,
// one accent colour, the bundled Telugu typeface, 48 px targets, chat bubbles, Telugu only in Telugu mode.
// Rendered from the real components (see web/test/tsx-loader.mjs) and read from the real stylesheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig, Concern, PondOverview } from "../../../shared/types.ts";
import type { Session } from "../../../shared/engine/conversation.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { Home } = await import("./Home.tsx");
const { TurnView } = await import("./Conversation.tsx");
const { DemoSheet } = await import("../components/DemoControl.tsx");

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const noop = () => {};
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const theme = read("../theme.css");
const app = read("../App.tsx");

const pond = (n: number, lastDo: number | null): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n}`, nameTe: `చెరువు ${n}`, sideEn: "East", sideTe: "తూర్పు", cropDay: 40, isSample: true,
  lastDo: lastDo === null ? null : { value: lastDo, unit: "mg/L", takenAt: "2026-11-30T04:00:00.000Z" }, lastFeed: null, lastConcern: null, openConcerns: 0,
} as unknown as PondOverview);
const config = (over: Partial<AppConfig> = {}): AppConfig => ({ speechProvider: "browser", sarvamKeySet: false, today: "2026-11-30", dayOffset: 0, recorder: false, ...over });
const homeProps = (over: Record<string, unknown> = {}) => ({
  config: config(), ponds: [pond(1, 5.1), pond(2, 2.8)], followups: [] as Concern[], selectedPondId: null,
  onMic: noop, onAfterCall: noop, onChecklist: noop, openTasks: 0, onFollowUp: noop, ...over,
});
const home = (over: Record<string, unknown> = {}) => plain(renderToString(h(Home, homeProps(over))));
const sheet = (over: Partial<AppConfig> = {}, sarvamDown = false) =>
  plain(renderToString(h(DemoSheet, { config: config(over), sarvamDown, busy: false, onPrevDay: noop, onNextDay: noop, onResetDemo: noop, onClose: noop })));

/** The HTML with every English gloss removed (Telugu mode hides class="en"). */
const teluguView = (html: string) => {
  let out = html;
  // remove <span class="en ...">…</span>, innermost first
  for (let i = 0; i < 6; i++) out = out.replace(/<span class="en[^"]*"[^>]*>(?:(?!<span)[\s\S])*?<\/span>/g, "");
  return out.replace(/<[^>]+>/g, " ");
};

test("the top bar: the brand, then the Judge switch next to one Info button; no sample note or status badges in the page", () => {
  const bar = app.slice(app.indexOf('<header className="topbar">'), app.indexOf("</header>"));
  assert.ok(bar.indexOf("<JudgeToggle on={judge} onChange={setJudge} />") < bar.indexOf("<DemoControl"), "Judge, then Info");
  assert.doesNotMatch(app, /sample-banner|ProviderBadges/);
  assert.doesNotMatch(app, /onResetDemo=\{resetDemo\}\s*onNextDay|<Home[^>]*onResetDemo/);
});

test("About sheet: the sample note, the (hidden) date with its arrows, Reset and the status badges are all in it", () => {
  const html = sheet();
  assert.match(html, /role="dialog" aria-label="About this app"/);
  for (const part of ["Sample data: these ponds and records are illustrative", 'aria-label="Demo date"', "Reset demo", "Browser speech", "Sarvam: key not set", "AI brain: key not set"]) {
    assert.ok(html.includes(part), part);
  }
  // the arrows: back disabled at the real today, forward enabled; a day ahead, back is enabled
  assert.match(html, /class="date-arrow" disabled=""[^>]*aria-label="Back one day/);
  assert.doesNotMatch(html, /aria-label="Forward one day"[^>]*disabled/);
  assert.doesNotMatch(sheet({ today: "2026-12-01", dayOffset: 1 }), /class="date-arrow" disabled=""[^>]*aria-label="Back one day/);
  // Sarvam down shows here too
  assert.match(sheet({ speechProvider: "sarvam", sarvamKeySet: true }, true), /Sarvam unavailable/);
});

test("Home: three action cards; Ask is offered only with the AI brain; the technician card opens the intro, or goes back to one in progress", () => {
  const off = home();
  assert.match(off, /<button type="button" class="action-card" disabled=""[^>]*>.*?Ask about my ponds/);
  assert.match(off, /Only when the AI brain is on/);
  assert.doesNotMatch(home({ onAsk: noop }), /class="action-card" disabled=""/);
  // Home has no hooks of its own, so it can be called directly and its card handlers read
  const calls: string[] = [];
  const cards = (over: Record<string, unknown>) => {
    const out: { props: Record<string, unknown> }[] = [];
    const walk = (el: unknown) => {
      if (Array.isArray(el)) el.forEach(walk);
      else if (el && typeof el === "object" && "props" in el) {
        const e = el as { type: unknown; props: Record<string, unknown> };
        if (typeof e.type === "function" && (e.type as { name: string }).name === "ActionCard") out.push(e);
        walk(e.props.children);
      }
    };
    walk(Home(homeProps({ onMic: () => calls.push("mic"), onAfterCall: () => calls.push("intro"), onAsk: () => calls.push("ask"), ...over })));
    return out;
  };
  for (const c of cards({})) (c.props.onClick as () => void)();
  assert.deepEqual(calls, ["mic", "ask", "intro"], "Report = the mic; Ask; the technician card = the After the call intro");
  calls.length = 0;
  (cards({ afterCallInProgress: true })[2].props.onClick as () => void)();
  assert.deepEqual(calls, ["mic"], "an After the call conversation in progress: back to it, as the mic does");
  assert.match(app, /afterCallInProgress=\{nav\.inProgress\(navState\) && navState\.convo\?\.mode === "aftercall"\}/);
});

test("Home, Today: one line per pond with its crop day and its latest oxygen, coloured by the MPEDA rule", () => {
  const html = home();
  const today = html.slice(html.indexOf('aria-label="Today"'), html.indexOf('aria-label="Needs attention"'));
  // Telugu mode reads "ఆక్సిజన్", Judge view "DO"
  assert.match(today, /class="today-do ok"[^>]*>.*?<span lang="te">ఆక్సిజన్<\/span><span class="en">DO<\/span> 5\.1 <small>mg\/L<\/small>/);
  assert.match(today, /class="today-do low"[^>]*>.*?<span lang="te">ఆక్సిజన్<\/span><span class="en">DO<\/span> 2\.8 <small>mg\/L<\/small>/);
  assert.match(today, /పంట రోజు 40/);
  // the checklist card, only once the chosen pond has open tasks
  assert.doesNotMatch(today, /checklist-card/);
  assert.match(home({ selectedPondId: "pond-1", openTasks: 2 }), /class="checklist-card"/);
});

test("Telugu only in Telugu mode: every English word on Home and in a farmer's bubble is a gloss the Telugu view hides", () => {
  // Telugu mode hides every English gloss, on every screen and in the Demo sheet
  assert.match(theme, /\.app-root:not\(\.judge\) \.en:not\(\.recorder \.en\),\s*\.demo-layer:not\(\.judge\) \.en \{ display: none !important; \}/);
  const due = { id: 1, pondId: "pond-2", openedAt: "2026-11-28T09:00:00.000Z", status: "open", symptoms: [], summaryEn: "Off-feed", summaryTe: "మేత తినడం లేదు", closedAt: null, isSample: false } as Concern;
  for (const html of [home(), home({ followups: [due] }), home({ onAsk: noop, selectedPondId: "pond-1", openTasks: 2 })]) {
    // left after hiding the glosses: Telugu, digits, and the unit mg/L
    const words = teluguView(html).match(/[A-Za-z][A-Za-z/]*/g) ?? [];
    assert.deepEqual([...new Set(words)].filter((w) => w !== "mg/L"), [], "no English left in Telugu mode");
  }
  const turn = { id: 3, who: "farmer" as const, text: "అవును", source: "typed" as const, before: { step: "confirm_pond" } as unknown as Session, gloss: "Yes" };
  const bubble = plain(renderToString(h(TurnView, { turn, judge: false, editable: true, editing: null, onEdit: noop, onCancelEdit: noop, onSubmitEdit: noop })));
  assert.deepEqual(teluguView(bubble).match(/[A-Za-z]+/g) ?? [], [], "the farmer's bubble and its Edit button are Telugu");
  assert.match(bubble, /సరిచేయండి/);
});

test("one accent colour, the bundled Telugu typeface (no font from the internet)", () => {
  assert.match(theme, /--accent: #0e7c86;/);
  assert.match(theme, /--brand: var\(--accent\);\s*--brand-2: var\(--accent\);/);
  assert.match(theme, /--listen: var\(--accent\);/, "listening uses the accent too");
  assert.match(theme, /font-family: "Noto Sans Telugu Variable",/);
  const main = read("../main.tsx");
  assert.match(main, /import "@fontsource-variable\/noto-sans-telugu\/wght\.css";\s*import "\.\/styles\.css";\s*import "\.\/theme\.css";/);
  const pkg = JSON.parse(read("../../package.json"));
  assert.ok(pkg.dependencies["@fontsource-variable/noto-sans-telugu"], "the font is a dependency, built into dist");
  const sources = [read("../../index.html"), read("../styles.css"), theme, ...readdirSync(new URL("..", import.meta.url), { recursive: true })
    .filter((f) => /\.(tsx|ts|css)$/.test(String(f)) && !/\.test\.ts$/.test(String(f)))
    .map((f) => read(`../${String(f).replace(/\\/g, "/")}`))];
  for (const src of sources) assert.doesNotMatch(src, /fonts\.googleapis|fonts\.gstatic/);
});

test("touch targets: every control is at least 44 px to the touch (a smaller control has an invisible ::after around it)", () => {
  const css = read("../styles.css");
  const rule = (head: string) => {
    const at = css.indexOf(`\n${head} {`);
    assert.ok(at >= 0, head);
    return css.slice(at, css.indexOf("}", at));
  };
  const px = (body: string, prop: string) => {
    const m = new RegExp(`(?:^|[\\s;{])${prop}: (\\d+px|var\\(--tap\\))`).exec(body)?.[1];
    return !m ? 0 : m === "var(--tap)" ? 44 : Number(m.replace("px", ""));
  };
  assert.match(theme, /--tap: 44px;/);
  /** The touch height: the rule's height plus what its ::after adds above and below. */
  const touch = (head: string, prop = "min-height") => {
    const own = Math.max(px(rule(head), prop), px(rule(head), "height"));
    const afterHead = head.split(", ").map((x) => `${x}::after`).join(", ");
    const at = css.indexOf(`${afterHead} {`);
    if (at < 0) return own;
    const inset = /inset: -(\d+)px/.exec(css.slice(at, css.indexOf("}", at)))?.[1];
    return own + 2 * Number(inset ?? 0);
  };
  for (const head of [".judge-toggle, .demo-chip", ".action-card", ".checklist-card", ".nav-tab", ".bubble.farmer .edit-btn", ".row-mini button",
    ".type-row input", '.type-row button[type="submit"]', ".type-btn", ".big-btn", ".sample-answer", ".link-btn", ".primary-btn, .secondary-btn",
    ".back-pill", ".tick", ".sheet-close", ".date-arrow", ".mic-mid", ".entry-summary-btn", ".aftercall-intro .start-btn", ".today-pond"]) {
    assert.ok(touch(head) >= 44, `${head}: ${touch(head)} px`);
  }
  assert.doesNotMatch(css + theme, /safety-strip/, "the Safety rules strip is gone");
});

test("text sizes: four only (12, 14, 16 and 18 px), set once in the theme and used by name", () => {
  assert.match(theme, /--fs-note: 12px;[^\n]*\n\s*--fs-body: 14px;[^\n]*\n\s*--fs-title: 16px;[^\n]*\n\s*--fs-head: 18px;/);
  assert.match(theme, /font-size: var\(--fs-body\);/, "body text is 14 px");
  // every font size in the stylesheet is one of the four (or 0 / inherit)
  const css = read("../styles.css");
  const sizes = new Set((css.match(/font-size: ([^;!}]+)/g) ?? []).map((x) => x.replace("font-size: ", "").trim()));
  for (const sz of sizes) assert.ok(["var(--fs-note)", "var(--fs-body)", "var(--fs-title)", "var(--fs-head)", "0", "inherit"].includes(sz), sz);
});

test("the conversation is a chat: the assistant on the left with its mark, the farmer on the right in the accent colour", () => {
  const css = read("../styles.css");
  const conversation = read("./Conversation.tsx");
  // the assistant: a row with the app's logo (the same mark as the top bar), then the bubble
  assert.match(css, /\.bubble-row\.app \{ display: flex; align-items: flex-start;/);
  assert.match(conversation, /<span className="bubble-avatar" aria-hidden="true">\s*<LogoIcon size=\{16\} \/>/);
  assert.match(css, /\.bubble-avatar \{[^}]*background: var\(--accent\);/);
  // the farmer: on the right, solid accent colour, no dashed border
  assert.match(css, /\.bubble\.farmer \{\s*align-self: flex-end;[^}]*background: var\(--accent\); color: #fff;/);
  assert.doesNotMatch(css, /\.bubble\.farmer[^{]*\{[^}]*dashed/, "no dashed farmer bubble");
  // the reworded mark and the AI panels are still there, for Judge view
  assert.match(conversation, /<RewordMark l=\{currentQ\} judge=\{judge\} \/>/);
  assert.match(conversation, /<RewordMark l=\{l\} judge=\{judge\} \/>/);
  assert.match(conversation, /\{judge && \(\s*<div className="convo-info">\s*<BrainPanel /, "the AI panel, in Judge view only");
  assert.match(conversation, /<NaturalVoicePanel/);
});

test("Judge view: a free-text answer kept in the farmer's own words is tagged so, not 'not understood by the app'", async () => {
  const { wordsKept } = await import("./Conversation.tsx");
  const farmer = (step: string, gloss: string) => ({ who: "farmer", gloss, before: { step } }) as any;
  const app = (ids: string[]) => ({ who: "app", lines: ids.map((id) => ({ id })) }) as any;
  // "since last night" at the since-when question: the app went on to the next question
  assert.equal(wordsKept(farmer("ask_since", "not understood by the app"), app(["heardOk", "qFeed"])), true);
  // the same words where the app asked again: still "not understood"
  assert.equal(wordsKept(farmer("ask_since", "not understood by the app"), app(["not_understood"])), false);
  assert.equal(wordsKept(farmer("ask_pond", "not understood by the app"), app(["qSince"])), false, "a pond answer is never kept as words");
  assert.equal(wordsKept(farmer("ask_since", "understood: number 2"), app(["qFeed"])), false, "an understood answer keeps its gloss");
  const src = readFileSync(new URL("./Conversation.tsx", import.meta.url), "utf8");
  assert.match(src, /saved in the farmer's own words/);
});

test("Judge view (round 3, item 9): an answer the app used is never tagged 'not understood'; one it asked again for still is", async () => {
  const { usedAnswer } = await import("./Conversation.tsx");
  const farmer = (step: string, gloss: string) => ({ who: "farmer", gloss, before: { step } }) as any;
  const app = (ids: string[]) => ({ who: "app", lines: ids.map((id) => ({ id })) }) as any;
  assert.equal(usedAnswer(farmer("v2_history", "not understood by the app"), app(["ok", "q_feed"])), true, "read by the AI and used");
  for (const id of ["not_understood", "not_heard", "ambiguous", "need_clear_yes"]) {
    assert.equal(usedAnswer(farmer("ask_tested", "not understood by the app"), app([id])), false, id);
  }
  assert.equal(usedAnswer(farmer("ask_tested", "understood: no"), app(["ok"])), false, "an understood answer keeps its gloss");
  const src = readFileSync(new URL("./Conversation.tsx", import.meta.url), "utf8");
  assert.match(src, /props\.used \? "used by the app"/);
});

test("the medicine refusal after a report: the screen keeps the report's own question; a refusal alone shows the question asked again", async () => {
  const { currentQuestion } = await import("./Conversation.tsx");
  const L = (id: string) => ({ id }) as any;
  assert.equal(currentQuestion([L("v2_confirm_reading"), L("medical_refusal")])?.id, "v2_confirm_reading");
  assert.equal(currentQuestion([L("medical_refusal"), L("ask_q")])?.id, "ask_q");
  assert.equal(currentQuestion([L("ok"), L("q_feed")])?.id, "q_feed");
  assert.equal(currentQuestion([])?.id, undefined);
});

test("Home (round 3, item 4): a paused conversation offers two choices, continue it or start a new one; a new one discards it unsaved", async () => {
  const calls: string[] = [];
  const html = home({ convoInProgress: true, onStartNew: noop });
  assert.match(html, /A conversation is paused\./);
  assert.match(html, /Continue it/);
  assert.match(html, /Start a new one/);
  assert.match(html, /nothing from it is saved/);
  assert.doesNotMatch(home(), /Start a new one/, "nothing paused: no choices");
  // the two buttons call the mic (continue) and start-new
  const found: { onClick: () => void; label: string }[] = [];
  const walk = (el: unknown): void => {
    if (Array.isArray(el)) el.forEach(walk);
    else if (el && typeof el === "object" && "props" in el) {
      const e = el as { type: unknown; props: Record<string, unknown> };
      if (e.type === "button" && typeof e.props.onClick === "function" && String(e.props.className).match(/primary-btn|secondary-btn/)) found.push({ onClick: e.props.onClick as () => void, label: String(e.props.className) });
      walk(e.props.children);
    }
  };
  walk(Home(homeProps({ convoInProgress: true, onMic: () => calls.push("continue"), onStartNew: () => calls.push("new") }) as never));
  found.forEach((b) => b.onClick());
  assert.deepEqual(calls, ["continue", "new"]);
  // start new: the paused one is discarded (not saved), and a new conversation opens
  const nav = await import("../nav.ts");
  const paused = { ...nav.initialNav({ name: "home" }), convo: { key: 1, mode: "emergency" as const, pondId: "pond-1", listenFirst: false } };
  const n = nav.startNew(paused, 2, null, true);
  assert.equal(n.convo?.key, 2);
  assert.equal(n.convo?.mode, "home");
  assert.deepEqual(n.view, { name: "conversation" });
  assert.match(app, /onStartNew=\{\(\) => \{[\s\S]*?clearConvo\(\);[\s\S]*?nav\.startNew\(/, "its saved copy is cleared; nothing is sent to the server");
});

test("conversation (round 3, item 10): the guidance card's next steps are shown in the card only, not again as chat lines", async () => {
  const { cardLineIds } = await import("./Conversation.tsx");
  const { L, line } = await import("../../../shared/speech/lines.ts");
  const ids = cardLineIds([line(L.stepCheckTray), line(L.stepTech)]);
  const turn = { id: 1, who: "app", lines: [L.heardOk, L.nextHead, L.stepCheckTray, L.stepTech, L.qSave].map(line) } as any;
  const bubble = plain(renderToString(h(TurnView, { turn, judge: false, editable: false, editing: null, onEdit: noop, onCancelEdit: noop, onSubmitEdit: noop, hideIds: ids })));
  assert.doesNotMatch(bubble, /What to check or do next|check tray|qualified aquaculture/);
  assert.match(bubble, /Okay\./);
  assert.match(bubble, /Shall I save/);
  assert.equal(cardLineIds(null).size, 0, "no card shown: every line stays in the chat");
  const src = read("./Conversation.tsx");
  assert.match(src, /const inCard = cardLineIds\(guidanceShown \?/);
});

test("item 7: the Demo sheet hides the demo date row and the line about moving the date; Reset demo stays", () => {
  const html = sheet();
  const row = html.slice(html.indexOf('<div class="demo-date-row" hidden'), html.indexOf("reset-btn"));
  assert.ok(row.length > 0, "the row is still rendered, hidden");
  assert.match(row, /class="demo-date"/, "the date and its arrows are inside the hidden row");
  assert.match(row, /Move the date with/, "and so is the line under it");
  assert.match(html, /<button type="button" class="reset-btn"/);
  assert.ok(html.indexOf("reset-btn") > html.indexOf("demo-date-row"), "Reset demo is outside the hidden row");
});

test("Info button: an info icon then the word, Info in Judge view and సమాచారం in Telugu; no Demo label left", () => {
  const src = read("../components/DemoControl.tsx");
  const chip = src.slice(src.indexOf('className={`demo-chip'), src.indexOf("</button>", src.indexOf('className={`demo-chip')));
  assert.match(chip, /<InfoIcon size=\{18\} \/>\s*<span lang="te">సమాచారం<\/span>\s*<span className="en">Info<\/span>/);
  assert.doesNotMatch(chip, /డెమో|>Demo</);
});

test("About this app: the six parts in order, numbers from the rules' own constants, Reset demo at the very bottom", async () => {
  const { DO_RANGE, PH_RANGE, PLANNED_RANGES, MPEDA_SOURCE, DO_LOW_THRESHOLD } = await import("../../../shared/safety.ts");
  assert.equal(DO_LOW_THRESHOLD, DO_RANGE.min, "the warning threshold is the range's minimum");
  const html = sheet();
  assert.match(html, /<h2 class="te-pair"><span class="te" lang="te">ఈ యాప్ గురించి<\/span><span class="en">About this app<\/span><\/h2>/);
  const parts = [
    "Sample data: these ponds and records are illustrative",
    "Rules live in this app",
    `Dissolved oxygen: ${DO_RANGE.min} to ${DO_RANGE.max} ppm recommended, the app warns below ${DO_RANGE.min}.`,
    `pH: ${PH_RANGE.min} to ${PH_RANGE.max} recommended, the app says watch outside this range.`,
    "Coming next",
    `Salinity: ${PLANNED_RANGES.salinity.min} to ${PLANNED_RANGES.salinity.max} ppt`,
    `Total alkalinity: ${PLANNED_RANGES.alkalinity.min} to ${PLANNED_RANGES.alkalinity.max} ppm`,
    "More rules are sourced from MPEDA and will go live only after an expert's review.",
    `href="${MPEDA_SOURCE.url}"`,
    "Source: MPEDA Better Management Practices",
    'class="demo-status"',
    'class="reset-btn"',
  ];
  let at = -1;
  for (const part of parts) {
    const i = html.indexOf(part);
    assert.ok(i > at, `in order: ${part}`);
    at = i;
  }
  assert.equal(parts[2], "Dissolved oxygen: 4 to 6 ppm recommended, the app warns below 4.");
  assert.equal(parts[3], "pH: 7.5 to 8.3 recommended, the app says watch outside this range.");
  // each live row has a Live tag, each planned row a Planned tag
  assert.equal((html.match(/class="rule-tag live"><span lang="te">అమలులో<\/span><span class="en">Live<\/span>/g) ?? []).length, 2);
  assert.equal((html.match(/class="rule-tag planned"><span lang="te">ప్రణాళికలో<\/span><span class="en">Planned<\/span>/g) ?? []).length, 2);
  // Reset demo is the last thing in the sheet; the title and close sit outside the scrolling body
  assert.match(html, /class="reset-btn"[\s\S]*?<\/button><\/div><\/section>$/);
  assert.ok(html.indexOf('class="sheet-close"') < html.indexOf('class="demo-sheet-body"'));
  // the Telugu view has a Telugu line for every part
  const te = teluguView(html);
  for (const line of ["ఈ యాప్‌లో పనిచేస్తున్న నియమాలు", "కరిగిన ఆక్సిజన్: 4 నుంచి 6 ppm ఉండాలి. 4 కంటే తక్కువైతే యాప్ హెచ్చరిస్తుంది.",
    "పీహెచ్: 7.5 నుంచి 8.3 ఉండాలి. ఈ పరిధి బయట ఉంటే, జాగ్రత్తగా గమనించమని యాప్ చెబుతుంది.", "త్వరలో", "లవణీయత: 10 నుంచి 25 ppt",
    "మొత్తం క్షారత: 100 నుంచి 200 ppm", "మరిన్ని నియమాలు ఎంపెడా నుంచి తీసుకుంటాం. నిపుణుల సమీక్ష తర్వాతే అవి అమలులోకి వస్తాయి.",
    "మూలం: ఎంపెడా ఉత్తమ యాజమాన్య పద్ధతులు"]) assert.ok(te.includes(line), line);
  assert.doesNotMatch(te, /Rules live|Coming next|Planned|Live\b/);
});

test("About sheet fits any phone: at most 85% of the screen, a fixed head, the body scrolls inside", () => {
  const css = read("../styles.css");
  const rule = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));
  assert.match(rule(".demo-sheet"), /max-height: 85vh; max-height: 85dvh; overflow: hidden; display: flex; flex-direction: column/);
  assert.match(rule(".demo-sheet-head"), /flex: none/);
  assert.match(rule(".demo-sheet-body"), /min-height: 0; overflow-y: auto/);
});

test("spacing pass: one scale (8, 12, 16, 24 px); cards 16 px inside and 12 px apart; grouped buttons 12 px apart", () => {
  const css = read("../styles.css");
  const rule = (sel: string) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    return css.slice(at, css.indexOf("}", at));
  };
  const card16 = /padding: calc\(var\(--sp-4\) \+ var\(--nudge\)\) var\(--sp-4\) calc\(var\(--sp-4\) - var\(--nudge\)\)/;
  for (const sel of [".action-card", ".checklist-card", ".all-clear", ".followup-card", ".convo-paused", ".pond-card", ".summary-card", ".sample-note", ".demo-note", ".rule-row"]) {
    assert.match(rule(sel), card16, `${sel}: 16 px inside`);
  }
  for (const sel of [".actions", ".followups", ".pond-list", ".rule-list", ".diary", ".convo-paused-choices", ".big-buttons", ".done-actions", ".diary-actions", ".summary-actions"]) {
    assert.match(rule(sel), /gap: var\(--sp-3\)/, `${sel}: 12 px apart`);
  }
  // the Today rows: 16 px all round, the name kept on one line, the pill wrapping under it, every row as tall as the tallest
  assert.match(rule(".today-ponds"), /display: grid; grid-auto-rows: 1fr;/);
  assert.match(rule(".today-pond"), /display: flex; flex-wrap: wrap;[\s\S]*padding: calc\(var\(--sp-4\) \+ var\(--nudge\)\) var\(--sp-4\) calc\(var\(--sp-4\) - var\(--nudge\)\)/);
  assert.match(css, /\.today-pond-name > :is\(\[lang="te"\], \.en\) \{[^}]*white-space: nowrap;/);
  // the conversation panel: 16 px all round, 12 px between its parts; the mic row on one centre line
  assert.match(rule(".dock"), /gap: var\(--sp-3\);[\s\S]*padding: var\(--sp-4\) var\(--gutter\) calc\(var\(--sp-4\) \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(rule(".mic-row"), /align-items: center;/);
  // screens: no 20 px step left
  assert.match(rule(".screen"), /gap: var\(--sp-4\); padding: var\(--sp-4\) var\(--gutter\) var\(--sp-6\);/);
});
