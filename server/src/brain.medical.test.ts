// Finale fix, on the server: a medicine, dose, treatment or disease question is refused by code and never sent to
// the AI brain (with a fake model, which counts every call). The technician's own words still are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { BrainClient, BrainRequest } from "./brain/client.ts";
import { listenForTest } from "./test-visitor.ts";
import { QUESTIONS_EN, QUESTIONS_TE } from "../../shared/engine/medicalQuestions.fixture.ts";

const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TURN = {
  kind: "technician", pond: "pond-2", symptoms: [], sinceDays: null, feedKg: null, feedLeft: null, tested: null,
  readings: [], yesNo: null, cannotMeasure: null, steps: [], question: null, linkTe: null, linkEn: null,
};

async function serve() {
  const seen: BrainRequest[] = [];
  const client: BrainClient = { async complete(req) { seen.push(req); return JSON.stringify(TURN); } };
  const { app, stop } = createApp({ db: openDb(":memory:"), config: { ...loadConfig({}), webDist: "does-not-exist" }, brainClient: client });
  const { server, base } = await listenForTest(app);
  const call = (path: string, body: unknown) =>
    fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-visitor-id": A }, body: JSON.stringify(body) });
  return { call, seen, close: () => (stop(), server.close()) };
}

test("the server never sends a medicine question to the AI: not in a turn, not in Ask, not in the old understanding step", async () => {
  const s = await serve();
  try {
    for (const text of [...QUESTIONS_EN, ...QUESTIONS_TE]) {
      for (const mode of ["home", "ask", "report", "daily", "followup"]) {
        assert.equal((await s.call("/api/brain/turn", { mode, text })).status, 422, `${mode}: ${text}`);
      }
      const ask = await s.call("/api/brain/ask", { text, pondId: "pond-2" });
      assert.equal(ask.status, 200, text);
      assert.deepEqual(((await ask.json()) as { result: { records: unknown[] } }).result.records, [], `${text}: no records`);
      assert.equal((await s.call("/api/brain/understand", { step: "report", text })).status, 422, text);
    }
    assert.equal(s.seen.length, 0, "the model was never called");
  } finally {
    s.close();
  }
});

test("the technician's own words still reach the AI: After the call, and 'the technician said' at the Home mic", async () => {
  const s = await serve();
  try {
    assert.equal((await s.call("/api/brain/turn", { mode: "technician", text: "టెక్నీషియన్ రాత్రి 200 ml మందు వేయమన్నారు", pondId: "pond-2" })).status, 200);
    assert.equal((await s.call("/api/brain/turn", { mode: "home", text: "The technician told me to give the antibiotic tonight" })).status, 200);
    assert.equal(s.seen.length, 2);
  } finally {
    s.close();
  }
});
