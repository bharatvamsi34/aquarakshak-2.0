// Live testing, fix 6: "Compare both ponds" fetches the latest oxygen of every pond, as "which pond has lower
// oxygen" does; the records are this visitor's own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { vfetch, listenForTest, TEST_VISITOR } from "./test-visitor.ts";
import { questionRecords } from "./brain/turn.ts";
import * as repo from "./repo.ts";

let server: Server;
let base = "";
const db = openDb(":memory:");
before(async () => {
  const { app } = createApp({ db, config: { ...loadConfig({}), webDist: "does-not-exist" } });
  ({ server, base } = await listenForTest(app));
  await vfetch(base + "/api/ponds"); // the visitor's sample farm
});
after(() => server.close());

test("fix 6: a comparison with nothing named fetches both ponds' oxygen readings", () => {
  const today = "2099-01-01";
  const ponds = repo.listPonds(db, TEST_VISITOR, today);
  assert.equal(ponds.length, 2);
  for (const [q, text] of [
    [{ kind: "compare", param: null, ponds: ["pond-1", "pond-2"], recordIds: [] }, "Compare both ponds"],
    [{ kind: "compare", param: null, ponds: [], recordIds: [] }, "compare the ponds"],
    [{ kind: "records", param: null, ponds: [], recordIds: [] }, "Compare both ponds"],
  ] as const) {
    const recs = questionRecords(db, TEST_VISITOR, ponds, today, q as never, text);
    assert.ok(recs.length > 0, text);
    assert.ok(recs.every((r) => r.kind === "reading" && r.param === "do"), text);
    assert.deepEqual([...new Set(recs.map((r) => r.pondId))].sort(), ["pond-1", "pond-2"], text);
  }
  // a question that names its reading is unchanged
  const ph = questionRecords(db, TEST_VISITOR, ponds, today, { kind: "compare", param: "ph", ponds: ["pond-1", "pond-2"], recordIds: [] }, "compare pH");
  assert.ok(ph.length > 0 && ph.every((r) => r.kind === "reading" && r.param === "ph"));
});
