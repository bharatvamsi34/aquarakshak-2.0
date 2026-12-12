// Live testing, fix 4: the three technician steps in the demo data carry a hand-written English meaning for
// Judge view; a step a visitor saves live never does. The Telugu words stay the stored record.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { vfetch, listenForTest, TEST_VISITOR } from "./test-visitor.ts";
import { incidentCandidates, askCandidates } from "./brain/memory.ts";
import type { DiaryItem } from "../../shared/types.ts";

let server: Server;
let base = "";
const db = openDb(":memory:");
before(async () => {
  const { app } = createApp({ db, config: { ...loadConfig({}), webDist: "does-not-exist" } });
  ({ server, base } = await listenForTest(app));
});
after(() => server.close());
const get = async <T>(path: string): Promise<T> => (await vfetch(base + path)).json() as Promise<T>;
const post = (path: string, body: unknown) => vfetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const MEANINGS: Record<string, string> = {
  "రాత్రంతా ఏరేటర్లు నడపండి": "Run the aerators all night",
  "రెండు రోజులు మేత సగం తగ్గించండి": "Cut the feed by half for two days",
  "ఎకరానికి 2 లీటర్లు మందు చల్లండి": "Spray 2 litres of medicine per acre",
};
type Step = { id: number; text: string; kind: string; meaningEn: string | null };

test("fix 4: the demo data's three steps have their hand-written English meaning; the Telugu words are unchanged", async () => {
  const steps = await get<Step[]>("/api/ponds/pond-2/tech-steps");
  const sample = steps.filter((s) => s.text in MEANINGS);
  assert.equal(sample.length, 3);
  for (const s of sample) assert.equal(s.meaningEn, MEANINGS[s.text], s.text);
  assert.equal(sample.find((s) => s.meaningEn === "Spray 2 litres of medicine per acre")?.kind, "medicine", "the medicine step stays flagged");
  // the diary and the incident recall carry the same meanings
  const diary = (await get<{ items: DiaryItem[] }>("/api/ponds/pond-2/diary")).items;
  assert.ok(diary.some((d) => d.kind === "technician"));
  const tech = diary.filter((d) => d.kind === "technician").map((d) => d.data as { text: string; meaningEn: string | null });
  for (const t of tech) assert.equal(t.meaningEn, MEANINGS[t.text] ?? null, t.text);
  const inc = incidentCandidates(db, TEST_VISITOR).find((i) => i.pondId === "pond-2");
  assert.deepEqual(inc?.steps.map((s) => s.meaningEn), Object.values(MEANINGS));
});

test("fix 4: a step saved live, even with the same Telugu words, has no translation", async () => {
  for (const text of ["రాత్రంతా ఏరేటర్లు నడపండి", "రేపు ఉదయం నీళ్లు మార్చండి", "ఎకరానికి 2 లీటర్లు మందు చల్లండి"]) {
    assert.equal((await post("/api/ponds/pond-1/tech-steps", { text })).status, 201, text);
  }
  const live = (await get<Step[]>("/api/ponds/pond-1/tech-steps")).filter((s) => s.text in MEANINGS || s.text.startsWith("రేపు"));
  assert.ok(live.length >= 3);
  for (const s of live) assert.equal(s.meaningEn, null, s.text);
  for (const r of askCandidates(db, TEST_VISITOR, [{ id: "pond-1" }, { id: "pond-2" }] as never).values()) {
    if (r.kind === "tech") assert.equal(r.meaningEn ?? null, r.pondId === "pond-2" ? MEANINGS[r.text] ?? null : null, r.text);
  }
});

test("fix 4: the meanings are never sent to the AI: what the model sees of a step is its Telugu words only", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("./brain/memory.ts", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("function recordForModel"), src.indexOf("}\n}", src.indexOf("function recordForModel")));
  assert.ok(fn.includes("words: r.text"));
  assert.ok(!fn.includes("meaning"), "recordForModel never sends the meaning");
  assert.ok(!src.slice(src.indexOf("export async function findIncident"), src.indexOf("// ---------- \"Ask about my ponds\"")).includes("steps"), "the recall prompt sends no steps");
});
