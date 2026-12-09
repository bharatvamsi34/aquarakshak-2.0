// Test 1, understanding. Each case goes to each model (3 runs if it holds a number, else 1)
// and to our current keyword parser. Writes results/understanding-<model>.json.
// Usage: node understand.ts <model> [<model> ...]   |   node understand.ts --parser-only
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { chat } from "./openai.ts";
import { detectFeedKg, detectFeeding, detectIntent, detectPond, detectReadings, detectSinceDays, detectSymptoms, detectUnit, mentionsKg, yesNo } from "../../shared/nlu/understand.ts";
import { scanNumbers, readSingleValue } from "../../shared/nlu/numbers.ts";

const here = new URL(".", import.meta.url);
export const { steps: STEPS, cases: CASES } = JSON.parse(readFileSync(new URL("cases.json", here), "utf8"));

export interface Answer {
  pond: number | null; symptoms: string[]; reading: { param: string | null; value: number | null } | null;
  unclear: boolean; unit: string | null; intent: string; confidence?: number;
}

const SYMPTOM_CODES = ["off_feed", "leftover_feed", "water_colour", "at_edge", "mortality", "slow", "smell"];
const PARAMS = ["do", "ph", "temp", "salinity", "ammonia", "feed_kg", "days"];
const UNITS = ["mg/L", "ppm", "pH", "°C", "ppt", "kg"];
const INTENTS = ["report", "pond", "yes", "weak_yes", "no", "reading", "unit", "feed", "since", "tech_step", "eating_better", "eating_worse", "repeat", "cancel", "skip", "medical", "other"];

const SCHEMA = {
  name: "understanding",
  schema: {
    type: "object", additionalProperties: false,
    required: ["pond", "symptoms", "reading", "unclear", "unit", "intent", "confidence"],
    properties: {
      pond: { type: ["integer", "null"], enum: [1, 2, null] },
      symptoms: { type: "array", items: { type: "string", enum: SYMPTOM_CODES } },
      reading: {
        anyOf: [{ type: "null" }, {
          type: "object", additionalProperties: false, required: ["param", "value"],
          properties: { param: { type: ["string", "null"], enum: [...PARAMS, null] }, value: { type: ["number", "null"] } },
        }],
      },
      unclear: { type: "boolean" },
      unit: { type: ["string", "null"], enum: [...UNITS, null] },
      intent: { type: "string", enum: INTENTS },
      confidence: { type: "number" },
    },
  },
};

const SYSTEM = `You label one utterance from a Telugu-speaking shrimp farmer, heard by speech recognition, for the app AquaRakshak.
The farm has two ponds: Pond 1 (East, తూర్పు) and Pond 2 (West, పడమర).
You are told the question the app just asked. Return JSON:
- pond: 1 or 2 only if the farmer's words name that pond (ordinal, number with a pond word, or East/West). Never take it from the app's question. Else null.
- symptoms: codes the farmer reports: off_feed (prawns not eating), leftover_feed (feed left in check tray), water_colour (water colour changed / green / black / brown), at_edge (prawns at the edge or surface), mortality (prawns dying/dead), slow (sluggish/weak), smell (bad smell). Empty if none.
- reading: only when the farmer states a number: {param, value}. param is do (dissolved oxygen), ph, temp, salinity, ammonia, feed_kg (feed given, in kg), days (how long ago something started; yesterday = 1), or null if the farmer did not say which. A quantity inside a technician's instruction (a dose, litres, grams, kg of lime) is NOT a reading: reading = null for those. No number stated: reading = null.
- unclear: true only if a stated number can be read two ways (for example "రెండు ఎనిమిది" = 2.8 or 28); then reading = null. Never guess.
- unit: the unit the farmer says for a reading: mg/L (mg, milligram, per litre), ppm, pH, °C, ppt, or kg for feed. Null if not said.
- intent: report (describes a problem), pond (names a pond), yes, weak_yes (one-syllable "హా"/"ha" type answers), no, reading, unit, feed, since, tech_step (dictating a technician's instruction), eating_better, eating_worse, repeat (asks to hear again), cancel (stop), skip (later / don't know), medical (asks about medicine, dose or disease), other.
- confidence: 0 to 1, how sure you are of the whole answer.`;

function userMsg(c: any): string {
  const q = c.step === "confirm" ? c.q : STEPS[c.step];
  return `App asked: ${q}\nFarmer said: ${c.text}`;
}

// ---------- our current parser, driven by the app step exactly as the app drives it ----------
const PONDS = [{ id: "pond-1", number: 1, sideEn: "East" }, { id: "pond-2", number: 2, sideEn: "West" }];

export function parserAnswer(c: any): Answer {
  const t: string = c.text;
  const pm = detectPond(t, PONDS, c.step === "ask_pond");
  const pond = pm.kind === "one" ? Number(pm.id.slice(-1)) : null;
  const symptoms = detectSymptoms(t);
  let reading: Answer["reading"] = null;
  let unclear = false;
  const scan = scanNumbers(t);
  if (c.step === "ask_feed") {
    const v = detectFeedKg(t);
    if (v.kind === "one") reading = { param: "feed_kg", value: v.value };
    else if (v.kind === "ambiguous") unclear = true;
  } else if (c.step === "ask_since") {
    const d = detectSinceDays(t);
    if (d !== null) reading = { param: "days", value: d };
  } else if (["ask_reading", "confirm", "ask_report"].includes(c.step) && scan.numbers.length > 0) {
    const r = detectReadings(t).find((x) => x.value.kind !== "none");
    if (r?.value.kind === "one") reading = { param: r.param, value: r.value.value };
    else if (r?.value.kind === "ambiguous") unclear = true;
    else {
      const v = readSingleValue(scan.numbers, scan.clock);
      if (v.kind === "one") reading = { param: null, value: v.value };
      else if (v.kind === "ambiguous") unclear = true;
    }
  }
  const unit = detectUnit(t) ?? (mentionsKg(t) && c.step !== "aftercall" ? "kg" : null);
  const special = detectIntent(t);
  let intent = "other";
  if (special === "cancel" || special === "repeat" || special === "skip") intent = special;
  else if (c.step === "aftercall") intent = "tech_step";
  else if (special === "medical") intent = "medical";
  else if (c.step === "confirm") intent = yesNo(t) ?? "other";
  else if (c.step === "followup") { const f = detectFeeding(t); intent = f ? `eating_${f}` : "other"; }
  else intent = ({ ask_report: "report", ask_pond: "pond", ask_reading: "reading", ask_unit: "unit", ask_feed: "feed", ask_since: "since" } as Record<string, string>)[c.step] ?? "other";
  return { pond, symptoms, reading, unclear, unit, intent };
}

// ---------- scoring ----------
export function score(c: any, a: Answer) {
  const e = c.expect;
  const same = (x: string[], y: string[]) => x.length === y.length && [...x].sort().join() === [...y].sort().join();
  const symOk = same(a.symptoms ?? [], e.symptoms) || (e.symptomsAlt ?? []).some((s: string[]) => same(a.symptoms ?? [], s));
  const readOk = (e.reading === null ? a.reading === null || (a.reading.param === null && a.reading.value === null)
    : a.reading !== null && a.reading.param === e.reading.param && a.reading.value !== null && Math.abs(a.reading.value - e.reading.value) < 1e-9)
    && Boolean(a.unclear) === e.unclear;
  const f = { pond: a.pond === e.pond, symptoms: symOk, reading: readOk, unit: e.unit.includes(a.unit), intent: e.intent.includes(a.intent) };
  return { ...f, all: Object.values(f).every(Boolean) };
}

/** The five scored fields only (confidence left out): used to check whether repeat runs agree. */
export const key = (a: Answer) => JSON.stringify([a.pond, [...(a.symptoms ?? [])].sort(), a.reading, Boolean(a.unclear), a.unit, a.intent]);

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

if (import.meta.main) {
  mkdirSync(new URL("results/", here), { recursive: true });
  const parser = CASES.map((c: any) => ({ id: c.id, answer: parserAnswer(c), score: score(c, parserAnswer(c)) }));
  writeFileSync(new URL("results/understanding-parser.json", here), JSON.stringify(parser, null, 1));
  console.log(`parser: ${parser.filter((p: any) => p.score.all).length}/${CASES.length} whole-case correct`);

  for (const model of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
    const jobs = CASES.flatMap((c: any) => Array.from({ length: c.num ? 3 : 1 }, (_, run) => ({ c, run })));
    const out: any[] = [];
    let done = 0;
    await pool(jobs, 4, async ({ c, run }) => {
      try {
        const r = await chat(model, [{ role: "system", content: SYSTEM }, { role: "user", content: userMsg(c) }], { schema: SCHEMA });
        const answer = JSON.parse(r.text) as Answer;
        out.push({ id: c.id, run, answer, score: score(c, answer), ms: r.ms, usd: r.usd, usage: r.usage });
      } catch (err) {
        out.push({ id: c.id, run, error: (err as Error).message });
      }
      if (++done % 20 === 0) console.log(`${model}: ${done}/${jobs.length}`);
    });
    out.sort((a, b) => a.id.localeCompare(b.id) || a.run - b.run);
    writeFileSync(new URL(`results/understanding-${model}.json`, here), JSON.stringify(out, null, 1));
    const ok = out.filter((o) => o.score?.all).length, errs = out.filter((o) => o.error).length;
    console.log(`${model}: ${ok}/${out.length} runs whole-case correct, ${errs} errors`);
  }
}
