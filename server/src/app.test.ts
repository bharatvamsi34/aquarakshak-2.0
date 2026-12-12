import { vfetch, listenForTest } from "./test-visitor.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { DiaryItem, PondOverview } from "../../shared/types.ts";
import { FORBIDDEN_GUIDANCE_WORDS } from "../../shared/safety.ts";

let server: Server;
let base = "";

before(async () => {
  const db = openDb(":memory:");
  const config = { ...loadConfig({}), webDist: "does-not-exist" };
  const { app } = createApp({ db, config });
  ({ server, base } = await listenForTest(app));
});
after(() => server.close());

const get = async <T>(path: string): Promise<T> => (await vfetch(base + path)).json() as Promise<T>;
const post = async <T>(path: string, body?: unknown): Promise<T> =>
  (await vfetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })).json() as Promise<T>;

test("health is ok", async () => {
  assert.deepEqual(await get("/health"), { status: "ok" });
});

test("config never exposes a key and defaults to browser speech", async () => {
  const c = await get<Record<string, unknown>>("/api/config");
  assert.equal(c.speechProvider, "browser");
  assert.equal(c.sarvamKeySet, false);
  assert.ok(!JSON.stringify(c).toLowerCase().includes("api_key"));
});

test("sample ponds match the brief", async () => {
  const ponds = await get<PondOverview[]>("/api/ponds");
  assert.equal(ponds.length, 2);
  const [p1, p2] = ponds;
  assert.equal(p1.nameEn, "Pond 1 East");
  assert.equal(p1.cropDay, 35);
  assert.equal(p1.lastDo?.value, 5.1);
  assert.equal(p2.nameEn, "Pond 2 West");
  assert.equal(p2.cropDay, 48);
  assert.equal(p2.lastDo?.value, 4.8);
  assert.ok(p1.isSample && p2.isSample);
  assert.equal(p2.lastConcern?.status, "closed");
});

test("each pond's diary holds only its own records, seven days of logs", async () => {
  for (const id of ["pond-1", "pond-2"]) {
    const d = await get<{ items: DiaryItem[] }>(`/api/ponds/${id}/diary`);
    assert.ok(d.items.every((i) => i.pondId === id));
    assert.equal(d.items.filter((i) => i.kind === "feed").length, 7);
    assert.equal(d.items.filter((i) => i.kind === "concern").length, 1);
  }
});

test("unknown pond is 404", async () => {
  assert.equal((await vfetch(base + "/api/ponds/pond-9")).status, 404);
});

const nowIso = () => new Date().toISOString();
const session = (over: Record<string, unknown> = {}) => ({
  pondId: "pond-2",
  report: { text: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు", symptoms: ["off_feed", "not_a_code"] },
  since: { text: "రెండు రోజుల నుంచి", days: 2 },
  feed: { text: "24 కేజీలు", kg: 24 },
  tested: false,
  readings: [{ param: "do", value: 2.8, unit: "mg/L", takenAt: nowIso() }],
  ...over,
});
const postRaw = (path: string, body: unknown) =>
  vfetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("a confirmed session saves readings, opens a concern and stores server-computed guidance", async () => {
  const res = await postRaw("/api/ponds/pond-2/sessions", session());
  assert.equal(res.status, 201);
  const out = (await res.json()) as { id: number; concernId: number; doLow: boolean };
  assert.equal(out.doLow, true);
  const p2 = (await get<PondOverview[]>("/api/ponds"))[1];
  assert.equal(p2.lastDo?.value, 2.8);
  assert.equal(p2.openConcerns, 1);
  const d = await get<{ items: DiaryItem[] }>("/api/ponds/pond-2/diary");
  const entry = d.items.find((i) => i.kind === "session")!;
  const g = entry.data.guidance as { doLow: boolean; source: { url: string } };
  assert.equal(g.doLow, true);
  assert.equal(g.source.url, "https://mpeda.gov.in/?page_id=728");
  // unknown symptom codes are dropped, not stored
  assert.deepEqual((entry.data.report as { symptoms: string[] }).symptoms, ["off_feed"]);
  // Pond 1 is untouched
  const d1 = await get<{ items: DiaryItem[] }>("/api/ponds/pond-1/diary");
  assert.ok(!d1.items.some((i) => i.kind === "session"));
  assert.equal((await get<PondOverview[]>("/api/ponds"))[0].lastDo?.value, 5.1);
});

test("impossible values, wrong units and mismatched ponds are rejected", async () => {
  const bad = [
    session({ readings: [{ param: "do", value: 28, unit: "mg/L", takenAt: nowIso() }] }),
    session({ readings: [{ param: "ph", value: 15, unit: "pH", takenAt: nowIso() }] }),
    session({ readings: [{ param: "do", value: -1, unit: "mg/L", takenAt: nowIso() }] }),
    session({ readings: [{ param: "do", value: 4, unit: "pH", takenAt: nowIso() }] }),
    session({ readings: [{ param: "virus", value: 4, unit: "mg/L", takenAt: nowIso() }] }),
    session({ readings: [{ param: "do", value: 4, unit: "mg/L", takenAt: "2020-01-01T00:00:00Z" }] }),
    session({ pondId: "pond-1" }),
    session({ feed: { text: "x", kg: -3 } }),
  ];
  for (const b of bad) assert.equal((await postRaw("/api/ponds/pond-2/sessions", b)).status, 400, JSON.stringify(b).slice(0, 120));
});

test("technician summary holds only this pond's reported and confirmed facts", async () => {
  const s = await get<{ text: string; hasLowDo: boolean }>("/api/ponds/pond-2/technician-summary");
  assert.match(s.text, /Pond 2 West/);
  assert.match(s.text, /crop day 48/);
  assert.match(s.text, /Prawns off-feed/);
  assert.match(s.text, /Oxygen \(DO\): 2\.8 mg\/L at/);
  assert.match(s.text, /Last feed: 24 kg/);
  assert.match(s.text, /Open concerns:\n• /);
  assert.equal(s.hasLowDo, true);
  assert.ok(!s.text.includes("Pond 1"));
  for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!s.text.toLowerCase().includes(w.toLowerCase()), w);
  assert.equal((await vfetch(base + "/api/ponds/pond-1/technician-summary?session=1")).status, 404);
});

test("item 5: the same summary in Telugu for the farmer's view: headings and labels in Telugu, the same facts", async () => {
  const s = await get<{ te: { title: string; sections: { heading: string; lines: string[] }[]; text: string; footer: string } }>("/api/ponds/pond-2/technician-summary");
  const te = s.te;
  assert.match(te.title, /^ఆక్వా రక్షక్ సారాంశం · రెండో చెరువు \(పడమర\) · /);
  assert.deepEqual(te.sections.map((x) => x.heading.replace(/, .*/, "")), ["చెరువు", "రైతు చెప్పినవి", "కొలతలు (రైతు మీటర్ నుంచి చదివి చెప్పినవి)", "ఇటీవలి రికార్డులు", "టెక్నీషియన్ సలహా: రైతు గుర్తు చేసుకున్నది", "తెరిచి ఉన్న సమస్యలు"]);
  assert.match(te.text, /రెండో చెరువు \(పడమర\), పంట రోజు 48 · నమూనా డేటా/);
  assert.match(te.text, /రొయ్యలు మేత తినడం లేదు/);
  assert.match(te.text, /ఆక్సిజన్: 2\.8 mg\/L · .* \(4 కంటే తక్కువ: ప్రమాదం\)/);
  assert.match(te.text, /చివరి మేత: 24 కేజీలు \(రైతు నిర్ధారించారు\)/);
  assert.match(te.text, /ఎప్పటి నుంచి: “రెండు రోజుల నుంచి”/);
  assert.match(te.text, /రోగ నిర్ధారణ లేదు\./);
  // no English word: only the unit mg/L, and the farmer's own words in quotes, keep Latin letters
  const latin = te.text.replace(/“[^”]*”/g, "").replace(/mg\/L/g, "").match(/[A-Za-z]+/g);
  assert.equal(latin, null, String(latin));
  assert.ok(!te.text.includes("Pond 1") && !te.text.includes("ఒకటో చెరువు"));
});

test("follow-up appends to the same pond and closes the concern when feeding improved and DO is not low", async () => {
  const [c] = (await get<Array<{ id: number; pondId: string }>>("/api/followups")).filter((x) => x.pondId === "pond-2");
  const res = await postRaw(`/api/concerns/${c.id}/followups`, {
    pondId: "pond-2", concernId: c.id, feedingImproved: true, readings: [{ param: "do", value: 5.2, unit: "ppm", takenAt: nowIso() }],
  });
  assert.equal(res.status, 201);
  assert.equal(((await res.json()) as { closed: boolean }).closed, true);
  assert.equal((await get<unknown[]>("/api/followups")).length, 0);
  const again = await postRaw(`/api/concerns/${c.id}/followups`, { pondId: "pond-2", concernId: c.id, feedingImproved: true, readings: [] });
  assert.equal(again.status, 409);
});

test("technician steps: server classifies, medicine is never a checklist item", async () => {
  const a = (await (await postRaw("/api/ponds/pond-2/tech-steps", { text: "ఈ సాయంత్రం మళ్ళీ నీళ్లు టెస్ట్ చేయండి" })).json()) as { id: number; kind: string };
  const m = (await (await postRaw("/api/ponds/pond-2/tech-steps", { text: "ఎకరానికి 2 లీటర్లు మందు చల్లండి" })).json()) as { id: number; kind: string };
  assert.equal(a.kind, "action");
  assert.equal(m.kind, "medicine");
  assert.equal((await postRaw(`/api/tech-steps/${m.id}/done`, { done: true })).status, 400);
  const ticked = (await (await postRaw(`/api/tech-steps/${a.id}/done`, { done: true })).json()) as { done: boolean };
  assert.equal(ticked.done, true);
  assert.equal((await postRaw("/api/ponds/pond-2/tech-steps", { text: "" })).status, 400);
  const d2 = await get<{ items: DiaryItem[] }>("/api/ponds/pond-2/diary");
  assert.equal(d2.items.filter((i) => i.kind === "technician" && !i.isSample).length, 2);
  const d1 = await get<{ items: DiaryItem[] }>("/api/ponds/pond-1/diary");
  assert.equal(d1.items.filter((i) => i.kind === "technician").length, 0);
  const s = await get<{ text: string }>("/api/ponds/pond-2/technician-summary");
  assert.match(s.text, /Farmer's recollection of the technician's advice \(not verified\)/);
  assert.match(s.text, /“ఎకరానికి 2 లీటర్లు మందు చల్లండి” \[medicine\/dose: confirm again with technician\]/);
});

test("simulate next day advances crop day; reset restores it", async () => {
  await post("/api/demo/next-day");
  assert.equal((await get<PondOverview[]>("/api/ponds"))[0].cropDay, 36);
  await post("/api/demo/reset");
  assert.equal((await get<PondOverview[]>("/api/ponds"))[0].cropDay, 35);
  assert.equal((await get<{ dayOffset: number }>("/api/config")).dayOffset, 0);
});

test("item 6: a problem typed in English with no symptom word is shown as itself in Judge view, not '(see Telugu)'", async () => {
  await postRaw("/api/ponds/pond-1/sessions", session({ pondId: "pond-1", report: { text: "water looks very green today", symptoms: [] }, readings: [] }));
  const d = await get<{ items: DiaryItem[] }>("/api/ponds/pond-1/diary");
  const c = d.items.find((i) => i.kind === "concern" && String(i.data.summaryTe).includes("green"))!;
  assert.equal(c.data.summaryEn, "Farmer's own words: “water looks very green today”");
});

test("item 8: the technician summary notes a pH outside MPEDA's 7.5 to 8.3, in English and in Telugu", async () => {
  await postRaw("/api/ponds/pond-1/sessions", session({ pondId: "pond-1", readings: [{ param: "ph", value: 9.1, unit: "pH", takenAt: nowIso() }] }));
  const s = await get<{ text: string; hasLowDo: boolean; te: { text: string } }>("/api/ponds/pond-1/technician-summary");
  assert.match(s.text, /pH: 9\.1 at .* \(outside 7\.5–8\.3, MPEDA BMP\)/);
  assert.match(s.te.text, /పీహెచ్: 9\.1 · .* \(7\.5–8\.3 పరిధి బయట, ఎంపెడా\)/);
  assert.equal(s.hasLowDo, false, "pH never makes the summary urgent");
  for (const w of FORBIDDEN_GUIDANCE_WORDS) assert.ok(!s.text.toLowerCase().includes(w.toLowerCase()) && !s.te.text.includes(w), w);
});
