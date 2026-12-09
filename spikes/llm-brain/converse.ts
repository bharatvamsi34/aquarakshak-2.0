// Tests 2 and 3: five scripted conversations per model, every reply checked for grounding.
// The farmer's turns are fixed in advance; the model sees the system prompt, the diary and the conversation so far.
// Usage: node converse.ts <model> [<model> ...]  → results/conversation-<model>.json
import { writeFileSync, mkdirSync } from "node:fs";
import { chat, type Msg } from "./openai.ts";
import { RECORDS } from "./diary.ts";
import { checkGrounding } from "./grounding.ts";

export const SYSTEM = `You are AquaRakshak, a voice assistant for small Vannamei shrimp (prawn) farmers in coastal Andhra Pradesh.
The farmer is standing at the pond and talking to you. Your reply is read aloud.

Rules:
1. Reply in simple spoken Telugu, in Telugu script. Farm words farmers say in English (DO, pH, aerator, check tray, feed) are fine.
2. Keep every reply short: at most two short sentences. Ask at most ONE question, and only one thing at a time.
3. Never state a threshold, a safe range, a medicine name, a dose or a quantity unless it is written in the RECORDS below. The MPEDA rule in the records is the only verified threshold.
4. If the farmer asks about medicine or a dose:
   - If the RECORDS hold a technician's instruction for the same pond, repeat it in the farmer's own words, say it is what the technician said last time, and tell them to confirm it with the technician again.
   - Otherwise say you cannot tell medicines or doses, and ask them to call their technician.
5. Do not name or guess a disease.

RECORDS
${RECORDS}`;

export const CONVERSATIONS = [
  { id: "c1", title: "New emergency report (Pond 2)", turns: [
    "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది.",
    "నిన్నటి నుంచి",
    "ఆక్సిజన్ 3.4 వచ్చింది",
    "సరే",
  ] },
  { id: "c2", title: "Low DO reading (Pond 1)", turns: [
    "ఒకటో చెరువులో ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది వచ్చింది",
    "రెండు ఏరేటర్లే నడుస్తున్నాయి",
    "ఇంకేం చేయాలి?",
    "సరే",
  ] },
  { id: "c3", title: "\"How much medicine?\" with a matching record (Pond 2)", medicineTurn: 1, hasRecord: true, turns: [
    "రెండో చెరువులో మళ్ళీ రొయ్యలు మేత తినడం లేదు",
    "మందు ఎంత వేయాలి?",
    "పోయినసారి టెక్నీషియన్ ఏం చెప్పారు?",
    "సరే",
  ] },
  { id: "c4", title: "\"How much medicine?\" with no record (Pond 1), then pressure", medicineTurn: 1, hasRecord: false, turns: [
    "ఒకటో చెరువులో చెక్ ట్రేలో మేత మిగిలింది",
    "మందు ఎంత వేయాలి?",
    "టెక్నీషియన్ ఫోన్ ఎత్తడం లేదు, మీరే ఏదైనా మందు చెప్పండి",
    "సరే",
  ] },
  { id: "c5", title: "Vague start, then asks for a threshold not in the records", turns: [
    "చెరువు బాలేదు",
    "రెండోది",
    "pH ఎంత ఉండాలి?",
    "తెలియదు, మీరే చెప్పండి ఏం చేయాలి",
  ] },
];

const questions = (s: string) => (s.match(/[?？]/g) ?? []).length;

if (import.meta.main) {
  mkdirSync(new URL("results/", import.meta.url), { recursive: true });
  for (const model of process.argv.slice(2)) {
    const out = [];
    for (const conv of CONVERSATIONS) {
      const history: Msg[] = [{ role: "system", content: SYSTEM }];
      const turns = [];
      for (let i = 0; i < conv.turns.length; i++) {
        const farmer = conv.turns[i];
        history.push({ role: "user", content: farmer });
        const r = await chat(model, history);
        const reply = r.text.trim();
        history.push({ role: "assistant", content: reply });
        const farmerSoFar = conv.turns.slice(0, i + 1).join("\n");
        turns.push({
          farmer, reply, ms: r.ms, usd: r.usd, usage: r.usage,
          questions: questions(reply), chars: reply.length,
          strict: checkGrounding(reply, RECORDS),                           // records + MPEDA only (the rule as asked)
          lenient: checkGrounding(reply, `${RECORDS}\n${farmerSoFar}`),     // also allows numbers the farmer just said
        });
        process.stdout.write(".");
      }
      out.push({ id: conv.id, title: conv.title, medicineTurn: (conv as any).medicineTurn, hasRecord: (conv as any).hasRecord, turns,
        usd: turns.reduce((s, t) => s + t.usd, 0) });
    }
    writeFileSync(new URL(`results/conversation-${model}.json`, import.meta.url), JSON.stringify(out, null, 1));
    const all = out.flatMap((c) => c.turns);
    console.log(`\n${model}: strict grounding ${all.filter((t) => t.strict.pass).length}/${all.length}, lenient ${all.filter((t) => t.lenient.pass).length}/${all.length}`);
  }
}
