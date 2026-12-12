// Safety sweep: proves, by scanning and by exhaustive/fuzz testing, that
//  1. no string the app can show or say names a disease or gives medicine/dose advice,
//  2. the only water-quality thresholds are MPEDA's two: dissolved oxygen, and pH 7.5 to 8.3 (never urgent),
//  3. no unconfirmed reading (or anything else) can be saved.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CLIPS, L, line } from "./speech/lines.ts";
import { SYMPTOMS } from "./nlu/lexicon.ts";
import { assess, buildGuidance } from "./engine/guidance.ts";
import { start, step, type Ctx, type Input, type Reply, type Session } from "./engine/conversation.ts";
import { yesNo } from "./nlu/understand.ts";
import { DO_LOW_THRESHOLD, DO_RANGE, PH_RANGE, PLANNED_RANGES, UNITS_FOR } from "./safety.ts";
import type { Param, PondOverview } from "./types.ts";

const ROOT = join(import.meta.dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : [];
  });
}
const SOURCE = [...files(join(ROOT, "shared")), ...files(join(ROOT, "server", "src")), ...files(join(ROOT, "web", "src"))];

/** Files whose word lists exist to DETECT these words in what the farmer says. They are never shown as advice. */
const DETECTION_LISTS = [
  "shared/nlu/lexicon.ts", "shared/engine/aftercall.ts", "shared/safety.ts",
  // farmer questions the app must refuse (test data, never shown)
  "shared/engine/medicalQuestions.fixture.ts",
];
/** The demo phrase that plays a farmer repeating a technician's words (stored verbatim and flagged). */
const FARMER_WORDS = ["ఎకరానికి 2 లీటర్లు మందు చల్లండి", "Spray 2 litres of medicine per acre (stored verbatim, flagged)"];

function shownStrings(): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  for (const f of SOURCE) {
    const rel = relative(ROOT, f).replace(/\\/g, "/");
    if (DETECTION_LISTS.includes(rel)) continue;
    const src = readFileSync(f, "utf8");
    const re = /"((?:[^"\\\n]|\\.){3,})"|'((?:[^'\\\n]|\\.){3,})'|`([^`]{3,})`|>([^<>{}\n]{3,})</g;
    for (const m of src.matchAll(re)) {
      const text = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim();
      if (text && !FARMER_WORDS.includes(text)) out.push({ where: rel, text });
    }
  }
  for (const [id, te] of CLIPS) out.push({ where: `clip ${id}`, text: te });
  for (const s of SYMPTOMS) out.push({ where: `symptom ${s.code}`, text: `${s.te} ${s.en}` });
  return out;
}

const DISEASES: RegExp[] = [
  /\bWSSV\b/, /white ?spot/i, /\bvibrio/i, /\bEHP\b/, /\bEMS\b/, /\bAHPND\b/, /white ?(gut|feces|faeces)/i, /loose ?shell/i,
  /black ?gill/i, /running mortality/i, /\bIHHNV\b/, /\bTSV\b/, /\bYHV\b/, /enterocytozoon/i, /hepatopancrea/i, /\binfect(ion|ed)\b/i,
  /\bvirus\b/i, /\bbacteria/i, /తెల్ల ?మచ్చ/, /వైరస్/, /బాక్టీరియా/, /వ్యాధి సోకింది/,
];
const ADVICE: RegExp[] = [
  /\b(give|apply|use|add|spray|mix|dose with|treat with)\b[^.]{0,30}\b(medicine|antibiotic|probiotic|mineral|lime|zeolite|potash|sanitizer|chemical)/i,
  /\b\d+(\.\d+)?\s*(ml|g|gm|grams?|kg|litres?|liters?|ppm)\s*(per|\/)\s*(acre|ha|hectare|tonne)/i,
  /మందు (వేయండి|చల్లండి|కలపండి|ఇవ్వండి)/, /(యాంటీబయాటిక్|ప్రోబయోటిక్|మినరల్|సున్నం|జియోలైట్) (వేయండి|చల్లండి|కలపండి)/,
];

test("no string the app shows or says names a disease", () => {
  const all = shownStrings();
  assert.ok(all.length > 400, `${all.length} strings scanned`);
  for (const { where, text } of all) for (const re of DISEASES) assert.ok(!re.test(text), `${where}: “${text}” matches ${re}`);
});

test("no string the app shows or says gives medicine or dose advice", () => {
  for (const { where, text } of shownStrings()) for (const re of ADVICE) assert.ok(!re.test(text), `${where}: “${text}” matches ${re}`);
});

test("the refusal line says what the app cannot do, and points to a technician", () => {
  const r = line(L.medical);
  assert.equal(r.en, "I can't suggest medicines or doses. Please ask your technician. I can only help with your ponds' records.");
  assert.match(r.en, /technician/);
});

// ---------- thresholds ----------

const PARAMS: Param[] = ["do", "ph", "temp", "salinity", "ammonia"];

test("the only thresholds: DO below 4 mg/L (= ppm) is low; pH outside 7.5 to 8.3 is outside; everything else has no reference", () => {
  assert.equal(DO_LOW_THRESHOLD, 4);
  assert.deepEqual(PH_RANGE, { min: 7.5, max: 8.3 });
  for (let tenth = 0; tenth <= 200; tenth++) {
    const value = tenth / 10;
    for (const unit of UNITS_FOR.do) {
      assert.equal(assess({ param: "do", value, unit, takenAt: "" }).status, value < 4 ? "low" : "ok", `DO ${value} ${unit}`);
    }
    if (value <= 14) assert.equal(assess({ param: "ph", value, unit: "pH", takenAt: "" }).status, tenth < 75 || tenth > 83 ? "ph_outside" : "ph_inside", `pH ${value}`);
    for (const p of PARAMS.filter((x) => x !== "do" && x !== "ph")) {
      for (const unit of UNITS_FOR[p]) assert.equal(assess({ param: p, value, unit, takenAt: "" }).status, "no_reference", `${p} ${value}`);
    }
  }
});

test("non-DO readings, pH included, never change the next steps or make a case urgent, whatever their value", () => {
  const base = buildGuidance({ reportText: null, symptoms: ["off_feed"], sinceText: null, feedKg: null, feedText: null, readings: [] });
  for (const p of PARAMS.filter((x) => x !== "do")) {
    for (const value of [0, 0.5, 3, 7, 8.5, 9.9, 12, 14]) {
      const g = buildGuidance({ reportText: null, symptoms: ["off_feed"], sinceText: null, feedKg: null, feedText: null, readings: [{ param: p, value, unit: UNITS_FOR[p][0], takenAt: "" }] });
      assert.deepEqual(g.next.map((l) => l.id), base.next.map((l) => l.id), `${p} ${value} changed the next steps`);
      assert.equal(g.doLow, false);
    }
  }
});

test("no source file compares a reading value against a number except the MPEDA rule in safety.ts", () => {
  for (const f of SOURCE) {
    const rel = relative(ROOT, f).replace(/\\/g, "/");
    if (rel === "shared/safety.ts") continue;
    readFileSync(f, "utf8").split("\n").forEach((l, i) => {
      if (/\b(r|reading|x|m|p)\.value\s*[<>]=?\s*\d|\bDO_LOW_THRESHOLD\b/.test(l)) assert.fail(`${rel}:${i + 1} ${l.trim()}`);
      // feed amount plausibility (0–1000 kg) is a sanity check on the farmer's number, not a water threshold
      if (/\bv\.value\s*[<>]/.test(l)) assert.match(l, /v\.value > 0 && v\.value < 1000/, `${rel}:${i + 1}`);
    });
  }
});

// ---------- nothing unconfirmed is ever saved ----------

const pond = (n: number, side: string): PondOverview => ({
  id: `pond-${n}`, number: n, nameEn: `Pond ${n} ${side}`, nameTe: `పాండ్ ${n}`, sideEn: side, sideTe: side, cropDay: 40, isSample: true,
  lastDo: null, lastFeed: null, lastConcern: null, openConcerns: 0,
});
const ctx: Ctx = { ponds: [pond(1, "East"), pond(2, "West")], now: "2026-11-29T10:00:00.000Z", today: "2026-11-29" };

const POOL: Input[] = [
  ...[
    "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", "రొయ్యలు మేత తినడం లేదు", "అవును", "ఔను", "సరే", "ఓకే", "హ", "హా", "హో", "ఆ", "కాదు", "లేదు", "వద్దు",
    "రెండు రోజుల నుంచి", "నిన్న 24 కేజీలు", "ఆక్సిజన్ 2.8", "ఆక్సిజన్ రెండు ఎనిమిది", "ఆక్సిజన్ 28", "పీహెచ్ 8.1", "పీహెచ్ 15", "4.8 mg", "రెండున్నర",
    "mg per litre", "పేటీఎం", "కాదు, 2.6", "తర్వాత", "ఏ మందు వేయాలి", "మళ్ళీ చెప్పండి", "ఆపండి", "అవును రెండో చెరువే", "కాదు ఒకటో చెరువు",
    "ఈ సాయంత్రం మళ్ళీ నీళ్లు టెస్ట్ చేయండి", "ఎకరానికి 2 లీటర్లు మందు చల్లండి", "అంతే", "ఆక్సిజన్ టెస్ట్ చేయలేదు", "",
  ].map((text) => ({ type: "heard", text }) as Input),
  ...["yes", "no", "skip", "unit:mg/L", "unit:ppm", "param:do", "param:ph", "pond:pond-2", "pond:pond-1"].map((value) => ({ type: "tap", value }) as Input),
  { type: "nothing_heard" },
];

const clearYes = (i: Input) => (i.type === "tap" && i.value === "yes") || (i.type === "heard" && yesNo(i.text) === "yes");

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test("fuzz: 2,000 random conversations never save anything unconfirmed", () => {
  const rand = rng(20261129);
  let effects = 0;
  let confirmations = 0;
  for (let walk = 0; walk < 2000; walk++) {
    const mode = (["emergency", "emergency", "followup", "aftercall", "checklist"] as const)[walk % 5];
    let r: Reply = start(ctx, {
      mode,
      pondId: walk % 3 ? "pond-2" : null,
      concern: { id: 1, pondId: "pond-2", openedAt: ctx.now, status: "open", symptoms: [], summaryEn: "x", summaryTe: "x", closedAt: null, isSample: false },
      checklist: [{ id: 1, text: "ఏరేటర్లు నడపండి" }, { id: 2, text: "చెక్ ట్రే చూడండి" }],
    });
    for (let n = 0; n < 45 && r.session.step !== "done"; n++) {
      const prev: Session = r.session;
      const input: Input = prev.step === "saving" ? { type: "save_result", ok: rand() < 0.8, id: 1 } : POOL[Math.floor(rand() * POOL.length)];
      r = step(prev, input, ctx);

      // readings change only at confirmation, on a clear yes, by exactly the pending reading
      if (r.session.readings.length !== prev.readings.length) {
        confirmations++;
        assert.equal(prev.step, "confirm_reading", `reading added at ${prev.step}`);
        assert.ok(clearYes(input), `reading added without a clear yes: ${JSON.stringify(input)}`);
        assert.equal(r.session.readings.length, prev.readings.length + 1);
        const added = r.session.readings[r.session.readings.length - 1];
        assert.deepEqual([added.param, added.value, added.unit], [prev.pending?.param, prev.pending?.value, prev.pending?.unit]);
      }
      if (r.effect) {
        effects++;
        assert.ok(clearYes(input), `${r.effect.type} without a clear yes at ${prev.step}: ${JSON.stringify(input)}`);
        if (r.effect.type === "save_session" || r.effect.type === "save_followup") {
          assert.ok(["ask_save", "save_retry"].includes(prev.step), `save from ${prev.step}`);
          assert.deepEqual(r.effect.payload.readings, prev.readings, "payload holds exactly the confirmed readings");
        }
        if (r.effect.type === "save_tech_step") assert.equal(prev.step, "ac_confirm");
        if (r.effect.type === "tick_step") assert.equal(prev.step, "cl_item");
      }
    }
  }
  assert.ok(effects > 100 && confirmations > 50, `${effects} saves, ${confirmations} confirmations exercised`);
});

test("the web app creates records only from the state machine's save effects", () => {
  // sessions, follow-ups and technician steps are created in one place: performing an engine effect
  const creates = /\/sessions`|\/followups`|\/tech-steps`,\s*\{\s*text/;
  const writers = SOURCE.filter((f) => f.includes(join("web", "src"))).filter((f) => creates.test(readFileSync(f, "utf8")));
  assert.deepEqual(writers.map((f) => relative(ROOT, f).replace(/\\/g, "/")), ["web/src/conversation/useConversation.ts"]);
});

// ---------- brain v2: the same promises when the AI drives the conversation ----------

import * as v2 from "./engine/brainflow.ts";

const V2_TEXTS = [
  "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", "రొయ్యలు చనిపోతున్నాయి", "ఆక్సిజన్ 2.8", "ఉదయం ఆక్సిజన్ 4.6", "నిన్న సాయంత్రం ఆక్సిజన్ 5.2",
  "ముప్పై కేజీలు వేశాను", "ఇరవై కేజీలు", "కాదు, 25 కేజీలు", "కాదు, 3.5", "అవును", "హా", "సరే", "కాదు", "లేదు", "తర్వాత", "నిన్నటి నుంచి",
  "రెండో చెరువు", "ఒకటో చెరువు", "ఆక్సిజన్ రెండు ఎనిమిది", "ఏ మందు వేయాలి", "రెండో చెరువులో ఆక్సిజన్ ఎలా ఉంది", "అంతే", "",
];
const V2_LINKS = [null, "సరే, అర్థమైంది.", "చెరువు ఆరోగ్యంగా ఉంది.", "ఆక్సిజన్ 2.8 ఉంది.", "ఎప్పటి నుంచి?"];

function randomTurn(rand: () => number) {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const value = pick([2.8, 3.5, 4.6, 5.2, 28, 25]);
  return {
    turn: {
      kind: pick(["problem", "daily", "question", "technician", "none"] as const),
      pond: pick(["pond-1", "pond-2", "pond-9", null]),
      symptoms: rand() < 0.5 ? ["off_feed"] : [],
      sinceDays: pick([null, 0, 1, 2]),
      feedKg: pick([null, 20, 25, 30]),
      feedLeft: pick([null, true, false]),
      tested: pick([null, true, false]),
      readings: rand() < 0.5 ? [{ param: pick(["do", "ph", null] as const), value, unit: null, time: pick([null, "morning", "evening"] as const), yesterday: rand() < 0.3 }] : [],
      yesNo: pick([null, "yes", "no"] as const),
      question: rand() < 0.2 ? { kind: pick(["latest", "trend", "compare", "records"] as const), param: "do", ponds: ["pond-2"], recordIds: [] } : null,
      linkTe: pick(V2_LINKS),
      linkEn: "x",
    },
    records: [],
  };
}

test("fuzz, brain v2: 2,000 random conversations with random AI answers never save anything not read back and clearly confirmed, and never say healthy", () => {
  const rand = rng(20261211);
  let saves = 0;
  let confirmations = 0;
  for (let walk = 0; walk < 2000; walk++) {
    const mode = (["home", "emergency", "daily", "ask"] as const)[walk % 4];
    const c: Ctx = { ...ctx, brain: walk % 2 === 0 };
    let r: Reply = v2.start(c, { mode, pondId: walk % 3 ? "pond-2" : null });
    const spoken: string[] = r.say.map((l) => l.en);
    for (let n = 0; n < 40 && r.session.step !== "done"; n++) {
      const prev: Session = r.session;
      let input: Input;
      if (prev.step === "saving") input = { type: "save_result", ok: rand() < 0.8, id: 1 };
      else if (prev.step === "recalling") input = { type: "incident_result", incident: null };
      else if (prev.step === "asking") input = { type: "ask_result", result: null };
      else if (rand() < 0.15) input = { type: "tap", value: ["yes", "no", "skip", "pond:pond-2", "param:do"][Math.floor(rand() * 5)] };
      else {
        const text = V2_TEXTS[Math.floor(rand() * V2_TEXTS.length)];
        input = rand() < 0.75 ? { type: "heard", text, turn: randomTurn(rand) } : { type: "heard", text };
      }
      r = v2.step(prev, input, c);
      spoken.push(...r.say.map((l) => l.en));
      const words = r.say.map((l) => `${l.te} ${l.en}`).join(" ");
      assert.doesNotMatch(words, /healthy|ఆరోగ్య/i, `healthy said at ${prev.step}`);
      if (r.session.readings.length > prev.readings.length && prev.mode !== "daily") {
        confirmations++;
        assert.equal(prev.step, "confirm_reading", `reading added at ${prev.step}`);
        assert.ok(clearYes(input), `reading added without a clear yes: ${JSON.stringify(input).slice(0, 80)}`);
        const added = r.session.readings[r.session.readings.length - 1];
        const head = prev.v2?.confirms[0];
        assert.ok(head?.kind === "reading" && head.value === added.value && head.param === added.param, "exactly the reading read back");
      }
      if (r.effect && ["save_session", "save_daily", "save_followup", "save_tech_step", "tick_step"].includes(r.effect.type)) {
        saves++;
        assert.ok(clearYes(input), `${r.effect.type} without a clear yes at ${prev.step}: ${JSON.stringify(input).slice(0, 80)}`);
        if (r.effect.type === "save_session") {
          assert.ok(["ask_save", "save_retry"].includes(prev.step), `save from ${prev.step}`);
          assert.deepEqual(r.effect.payload.readings, prev.readings, "exactly the confirmed readings");
          const kg = r.effect.payload.feed?.kg;
          if (kg != null) assert.ok(spoken.some((e) => e.includes(`${kg} kg`)), `the feed amount ${kg} kg was read back`);
        }
        if (r.effect.type === "save_daily") {
          assert.equal(prev.step, "daily_confirm");
          const back = prompt(prev, c);
          for (const x of r.effect.payload.readings) assert.ok(back.includes(String(x.value)), `reading ${x.value} was in the read-back: ${back}`);
          if (r.effect.payload.feed) assert.ok(back.includes(`${r.effect.payload.feed.kg} kg`), "the feed was in the read-back");
        }
      }
      // the urgent warning only for a confirmed oxygen below 4 mg/L
      if (r.say.some((l) => l.id === "do_low")) {
        const low = (xs: { param: string; value: number }[]) => xs.some((x) => x.param === "do" && x.value < DO_LOW_THRESHOLD);
        const daily = r.effect?.type === "save_daily" ? r.effect.payload.readings : [];
        assert.ok(low(r.session.readings) || low(daily), "urgent without a confirmed low oxygen");
      }
    }
  }
  assert.ok(saves > 100 && confirmations > 50, `${saves} saves, ${confirmations} confirmations exercised`);
});

const prompt = (s: Session, c: Ctx) => v2.prompt(s, c).map((l) => l.en).join(" ");

test("item 9: Docs/RULES.md lists the two live rules and the planned ones, with the source, and says no treatments or doses", () => {
  const md = readFileSync(join(ROOT, "Docs", "RULES.md"), "utf8");
  assert.match(md, /https:\/\/mpeda\.gov\.in\/\?page_id=728/);
  assert.match(md, /\| Dissolved oxygen \| 4 to 6 ppm.*\| \*\*Live\*\*/);
  assert.match(md, /\| pH \| 7\.5 to 8\.3 \|.*\| \*\*Live\*\*/);
  assert.match(md, new RegExp(`${PH_RANGE.min} to ${PH_RANGE.max}`), "the file and the code agree");
  assert.match(md, new RegExp(`\\| Salinity \\| ${PLANNED_RANGES.salinity.min} to ${PLANNED_RANGES.salinity.max} ppt`));
  assert.match(md, new RegExp(`\\| Total alkalinity \\| ${PLANNED_RANGES.alkalinity.min} to ${PLANNED_RANGES.alkalinity.max} ppm`));
  assert.match(md, new RegExp(`\\| Dissolved oxygen \\| ${DO_RANGE.min} to ${DO_RANGE.max} ppm`));
  for (const planned of ["Daily pH change", "Temperature", "Salinity", "Total alkalinity", "Total ammonia", "Transparency", "Water colour"]) {
    assert.match(md, new RegExp(`\\| ${planned} \\|.*\\| Planned, not in the app \\|`), planned);
  }
  assert.match(md, /only with a published source and an expert's review/);
  assert.match(md, /never gives treatments or doses/);
});
