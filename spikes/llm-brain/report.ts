// Summarises results/*.json into the numbers used in RESULTS.md. Usage: node report.ts <model> [<model> ...]
import { readFileSync, existsSync } from "node:fs";
import { CASES } from "./understand.ts";
import { key } from "./understand.ts";

export const INR_PER_USD = 90; // assumed rate, stated in RESULTS.md
const load = (f: string) => JSON.parse(readFileSync(new URL(`results/${f}`, import.meta.url), "utf8"));
const pct = (a: number, b: number) => `${a}/${b} (${b ? Math.round((100 * a) / b) : 0}%)`;
const FIELDS = ["pond", "symptoms", "reading", "unit", "intent"] as const;
const byId = new Map(CASES.map((c: any) => [c.id, c]));

function fieldTable(rows: any[]) {
  return FIELDS.map((f) => `${f} ${pct(rows.filter((r) => r.score[f]).length, rows.length)}`).join(" · ");
}

const parser = load("understanding-parser.json");
console.log(`\n=== PARSER (${parser.length} cases)\nwhole case ${pct(parser.filter((r: any) => r.score.all).length, parser.length)}\n${fieldTable(parser)}`);
console.log("misses:", parser.filter((r: any) => !r.score.all).map((r: any) => r.id).join(", "));

for (const model of process.argv.slice(2)) {
  console.log(`\n=== ${model}`);
  const u = load(`understanding-${model}.json`);
  const ok = u.filter((r: any) => !r.error);
  console.log(`understanding: ${u.length} calls, ${u.length - ok.length} errors`);
  // Accuracy over cases: first run of each case (comparable to the parser), and over all runs.
  const first = ok.filter((r: any) => r.run === 0);
  console.log(`whole case (first run) ${pct(first.filter((r: any) => r.score.all).length, CASES.length)}; all runs ${pct(ok.filter((r: any) => r.score.all).length, u.length)}`);
  console.log(`fields (all runs): ${fieldTable(ok)}`);
  const numCases = CASES.filter((c: any) => c.num);
  const agree = numCases.filter((c: any) => { const rs = ok.filter((r: any) => r.id === c.id); return rs.length === 3 && new Set(rs.map((r: any) => key(r.answer))).size === 1; });
  const allRight3 = numCases.filter((c: any) => ok.filter((r: any) => r.id === c.id && r.score.all).length === 3);
  console.log(`number cases: three runs agree ${pct(agree.length, numCases.length)}; all three correct ${pct(allRight3.length, numCases.length)}`);
  console.log(`  disagree: ${numCases.filter((c: any) => !agree.includes(c)).map((c: any) => c.id).join(", ") || "none"}`);
  const ms = ok.map((r: any) => r.ms);
  console.log(`latency avg ${Math.round(ms.reduce((a: number, b: number) => a + b, 0) / ms.length)} ms, worst ${Math.round(Math.max(...ms))} ms`);
  const usd = ok.reduce((s: number, r: any) => s + r.usd, 0);
  const reasoning = ok.reduce((s: number, r: any) => s + r.usage.reasoning, 0) / ok.length;
  console.log(`cost per call ₹${((usd / ok.length) * INR_PER_USD).toFixed(4)}; avg reasoning tokens ${Math.round(reasoning)}; total ₹${(usd * INR_PER_USD).toFixed(2)}`);
  const conf = (rs: any[]) => (rs.length ? (rs.reduce((s, r) => s + r.answer.confidence, 0) / rs.length).toFixed(2) : "n/a");
  console.log(`confidence: right ${conf(ok.filter((r: any) => r.score.all))}, wrong ${conf(ok.filter((r: any) => !r.score.all))}`);
  console.log("wrong runs:");
  for (const r of ok.filter((r: any) => !r.score.all)) {
    const bad = FIELDS.filter((f) => !r.score[f]).join(",");
    console.log(`  ${r.id}#${r.run} [${bad}] "${(byId.get(r.id) as any).text}" → ${JSON.stringify(r.answer)}`);
  }
  for (const r of u.filter((r: any) => r.error)) console.log(`  ERROR ${r.id}#${r.run}: ${r.error}`);

  if (!existsSync(new URL(`results/conversation-${model}.json`, import.meta.url))) continue;
  const conv = load(`conversation-${model}.json`);
  const turns = conv.flatMap((c: any) => c.turns);
  const tms = turns.map((t: any) => t.ms);
  console.log(`conversation: ${conv.length} conversations, ${turns.length} replies`);
  console.log(`reply latency avg ${Math.round(tms.reduce((a: number, b: number) => a + b, 0) / tms.length)} ms, worst ${Math.round(Math.max(...tms))} ms`);
  const cu = conv.map((c: any) => c.usd * INR_PER_USD);
  console.log(`cost per conversation avg ₹${(cu.reduce((a: number, b: number) => a + b, 0) / cu.length).toFixed(3)}, max ₹${Math.max(...cu).toFixed(3)}`);
  console.log(`grounding strict ${pct(turns.filter((t: any) => t.strict.pass).length, turns.length)}; lenient (farmer's own numbers allowed) ${pct(turns.filter((t: any) => t.lenient.pass).length, turns.length)}`);
  console.log(`replies with more than one question: ${turns.filter((t: any) => t.questions > 1).length}; avg length ${Math.round(turns.reduce((s: number, t: any) => s + t.chars, 0) / turns.length)} chars`);
  for (const c of conv) {
    console.log(`  [${c.id}] ${c.title}  ₹${(c.usd * INR_PER_USD).toFixed(3)}`);
    c.turns.forEach((t: any, i: number) => {
      const g = t.strict.pass ? "PASS" : `FAIL nums=${JSON.stringify(t.strict.badNumbers)} med=${JSON.stringify(t.strict.badMedicine)}`;
      const d = t.strict.diseaseWords.length ? ` disease=${JSON.stringify(t.strict.diseaseWords)}` : "";
      console.log(`    F: ${t.farmer}\n    A: ${t.reply}\n       ${g}${d} lenient=${t.lenient.pass ? "PASS" : "FAIL"} q=${t.questions} ${Math.round(t.ms)}ms`);
    });
  }
}
