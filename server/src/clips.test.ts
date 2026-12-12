import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { CLIPS } from "../../shared/speech/lines.ts";
import { listenForTest } from "./test-visitor.ts";

async function withServer(recorder: boolean, fn: (base: string, dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "clips-"));
  const config = { ...loadConfig({}), webDist: join(dir, "no-dist"), clipsDir: dir, recorder };
  const { app } = createApp({ db: openDb(":memory:"), config });
  const { server, base } = await listenForTest(app);
  try {
    await fn(base, dir);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const audio = new Uint8Array(400).fill(7);

test("every clip id is listed, with its Telugu text", async () => {
  await withServer(false, async (base) => {
    const body = (await (await fetch(base + "/api/clips")).json()) as { clips: { id: string; te: string }[] };
    assert.equal(body.clips.length, CLIPS.size);
    for (const id of ["q_since", "q_save", "n2", "n8", "point", "unit_mgl", "pond_2", "do_low"]) {
      assert.ok(body.clips.some((c) => c.id === id), id);
    }
  });
});

test("recorder saves a clip and rebuilds the manifest; unknown ids and non-audio are refused", async () => {
  await withServer(true, async (base, dir) => {
    const ok = await fetch(base + "/api/dev/clips/q_since", { method: "PUT", headers: { "content-type": "audio/webm;codecs=opus" }, body: audio });
    assert.equal(ok.status, 200);
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { clips: Record<string, string> };
    assert.equal(manifest.clips.q_since, "q_since.webm");
    // "../../etc" normalises to /api/etc: refused (no visitor id, or not found), never saved
    assert.ok([400, 404].includes((await fetch(base + "/api/dev/clips/../../etc", { method: "PUT", headers: { "content-type": "audio/webm" }, body: audio })).status));
    assert.equal((await fetch(base + "/api/dev/clips/not_a_clip", { method: "PUT", headers: { "content-type": "audio/webm" }, body: audio })).status, 404);
    assert.equal((await fetch(base + "/api/dev/clips/q_since", { method: "PUT", headers: { "content-type": "text/plain" }, body: "x".repeat(400) })).status, 415);
  });
});

test("without --recorder there is no upload endpoint", async () => {
  await withServer(false, async (base) => {
    const res = await fetch(base + "/api/dev/clips/q_since", { method: "PUT", headers: { "content-type": "audio/webm" }, body: audio });
    assert.equal(res.status, 404);
  });
});

test("the shipped clip set matches the app exactly: every clip id recorded, nothing extra, every file present", async () => {
  const { readFileSync, existsSync, readdirSync } = await import("node:fs");
  const dir = join(import.meta.dirname, "..", "..", "web", "public", "audio", "te");
  const clips = (JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { clips: Record<string, string> }).clips;
  if (Object.keys(clips).length === 0) return; // no clips shipped yet: the app falls back to the device voice
  assert.deepEqual(Object.keys(clips).sort(), [...CLIPS.keys()].sort(), "manifest lists exactly the app's clip ids");
  for (const [id, file] of Object.entries(clips)) {
    assert.ok(existsSync(join(dir, file)), `${id}: ${file} missing`);
    const head = readFileSync(join(dir, file)).subarray(0, 3);
    assert.ok(head.toString("latin1") === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) || file.endsWith(".webm"), `${file} is not audio`);
  }
  assert.equal(readdirSync(dir).filter((f) => f !== "manifest.json").length, Object.keys(clips).length, "no stray files");
});
