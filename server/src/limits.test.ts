// Sarvam spending guards: per-visitor and per-IP rate limits, one global daily cap counted atomically,
// 30 s of audio read from the audio itself, and a text cap. Sarvam is faked: no key, no network, no credits.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, type Db } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { audioSeconds } from "./audio.ts";
import { DEFAULT_DAILY_CAP, ipKey, msUntilIstMidnight, PER_IP, PER_VISITOR, usedToday } from "./limits.ts";
import { MAX_STT_SECONDS, MAX_TTS_CHARS } from "../../shared/speech/limits.ts";
import { listenForTest } from "./test-visitor.ts";

const T0 = Date.parse("2026-11-30T04:30:00.000Z"); // 10 am IST
const MIN = 60_000;
const stops: Array<() => void> = [];
after(() => stops.forEach((s) => s()));

const id = (n: number) => n.toString(16).padStart(32, "0");
const WEBM_2S = readFileSync(new URL("./fixtures/chrome-opus-2.5s.webm", import.meta.url));
const MP3 = readFileSync(new URL("../../web/public/audio/te/q_save.mp3", import.meta.url));

/** A WebM like Chrome's (unknown-size Segment and Cluster) whose last Opus block starts at `seconds`. */
function webm(seconds: number): Buffer {
  const ms = Math.round(seconds * 1000);
  const tc = Buffer.from([0xe7, 0x84, (ms >>> 24) & 255, (ms >>> 16) & 255, (ms >>> 8) & 255, ms & 255]);
  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80]), // EBML header, empty
    Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // Segment, unknown size
    Buffer.from([0xec, 0x41, 0x2c]), Buffer.alloc(300), // Void padding
    Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // Cluster, unknown size
    tc,
    Buffer.from([0xa3, 0x84, 0x81, 0x00, 0x00, 0x80]), // SimpleBlock: track 1, +0 ms
  ]);
}

/** A WAV of `seconds` of 8 kHz 16-bit mono silence. */
function wav(seconds: number): Buffer {
  const data = Math.round(seconds * 16_000);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(36 + data, 4);
  h.write("WAVEfmt ", 8, "latin1");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(8000, 24);
  h.writeUInt32LE(16_000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "latin1");
  h.writeUInt32LE(data, 40);
  return Buffer.concat([h, Buffer.alloc(data)]);
}

async function start(opts: { cap?: number; trustProxy?: number; db?: Db; now?: () => number } = {}) {
  let sarvamCalls = 0;
  const fake: typeof fetch = async (url) => {
    sarvamCalls++;
    return String(url).endsWith("/speech-to-text")
      ? new Response(JSON.stringify({ transcript: "ఆక్సిజన్ 2.8" }), { status: 200 })
      : new Response(JSON.stringify({ audios: [Buffer.from("ID3").toString("base64")] }), { status: 200 });
  };
  const env: Record<string, string> = { SARVAM_API_KEY: "test-key-not-real" };
  if (opts.cap !== undefined) env.SARVAM_DAILY_CAP = String(opts.cap);
  if (opts.trustProxy) env.TRUST_PROXY = String(opts.trustProxy);
  const db = opts.db ?? openDb(":memory:");
  const { app, stop } = createApp({ db, config: { ...loadConfig(env), webDist: "does-not-exist" }, fetchImpl: fake, realNow: opts.now ?? (() => T0) });
  const { server, base } = await listenForTest(app);
  const close = () => {
    stop();
    server.close();
  };
  stops.push(close);
  const stt = (visitor: string, body: Uint8Array = WEBM_2S, headers: Record<string, string> = {}) =>
    fetch(base + "/api/speech/stt", { method: "POST", headers: { "content-type": "audio/webm;codecs=opus", "x-visitor-id": visitor, ...headers }, body: new Uint8Array(body) });
  const tts = (visitor: string, text: string, headers: Record<string, string> = {}) =>
    fetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json", "x-visitor-id": visitor, ...headers }, body: JSON.stringify({ text }) });
  return { db, stt, tts, calls: () => sarvamCalls, close };
}

// ---------- 1. rate limit per visitor id and per IP ----------

test(`per visitor: ${PER_VISITOR[0].limit} Sarvam requests a minute and ${PER_VISITOR[1].limit} a day, then 429 with Retry-After`, async () => {
  let now = T0;
  const s = await start({ now: () => now });
  for (let i = 0; i < PER_VISITOR[0].limit; i++) assert.equal((await s.stt(id(1))).status, 200, `request ${i + 1}`);
  const limited = await s.stt(id(1));
  assert.equal(limited.status, 429);
  const wait = Number(limited.headers.get("retry-after"));
  assert.ok(wait > 0 && wait <= 60, `retry-after ${wait}`);
  assert.match(((await limited.json()) as { error: string }).error, /limit reached/);
  assert.equal(s.calls(), PER_VISITOR[0].limit, "the refused request never reached Sarvam");
  assert.equal((await s.stt(id(2))).status, 200, "another visitor is not affected");
  // the minute passes; then the daily limit
  let sent = 0;
  while (sent < PER_VISITOR[1].limit) {
    now += MIN;
    for (let i = 0; i < PER_VISITOR[0].limit && sent < PER_VISITOR[1].limit; i++, sent++) assert.equal((await s.tts(id(3), `వాక్యం ${sent}`)).status, 200);
  }
  now += MIN;
  const day = await s.tts(id(3), "ఇంకొకటి");
  assert.equal(day.status, 429);
  assert.ok(Number(day.headers.get("retry-after")) > 60, "the daily limit waits longer than a minute");
});

test(`per IP: ${PER_IP[0].limit} a minute however many visitor ids are invented; the IP comes from the proxy only when trusted`, async () => {
  const s = await start({ trustProxy: 1 });
  const from = (ip: string) => ({ "x-forwarded-for": ip });
  let ok = 0;
  for (let i = 0; i < PER_IP[0].limit; i++) if ((await s.stt(id(100 + i), WEBM_2S, from("203.0.113.7"))).status === 200) ok++;
  assert.equal(ok, PER_IP[0].limit);
  assert.equal((await s.stt(id(999), WEBM_2S, from("203.0.113.7"))).status, 429, "a fresh visitor id does not get round it");
  assert.equal((await s.stt(id(998), WEBM_2S, from("198.51.100.4"))).status, 200, "another address is not affected");
  // IPv6: one user's /64 counts as one address
  assert.equal(ipKey("2001:db8:1:2:aaaa::1"), ipKey("2001:db8:1:2:bbbb:cccc:dddd:eeee"));
  assert.notEqual(ipKey("2001:db8:1:2::1"), ipKey("2001:db8:1:3::1"));
  assert.equal(ipKey("::ffff:203.0.113.7"), "203.0.113.7");
  s.close();

  // without TRUST_PROXY a forged X-Forwarded-For is ignored: every request counts against the real address
  const t = await start();
  for (let i = 0; i < PER_IP[0].limit; i++) await t.stt(id(200 + i), WEBM_2S, from(`10.0.0.${i}`));
  assert.equal((await t.stt(id(300), WEBM_2S, from("10.9.9.9"))).status, 429);
});

// ---------- 2. one global daily cap, atomic, independent of visitor ids ----------

test("global daily cap: exactly the cap reaches Sarvam even with many visitors at once; it holds until IST midnight", async () => {
  let now = T0;
  const s = await start({ cap: 5, trustProxy: 1, now: () => now });
  // 20 requests at the same moment, each from a new visitor id and a new address
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => s.stt(id(500 + i), WEBM_2S, { "x-forwarded-for": `192.0.2.${i}` })));
  const codes = results.map((r) => r.status);
  assert.equal(codes.filter((c) => c === 200).length, 5);
  assert.equal(codes.filter((c) => c === 429).length, 15);
  assert.equal(s.calls(), 5, "Sarvam was called exactly 5 times");
  assert.equal(usedToday(s.db, now), 5);
  const wait = Number(results.find((r) => r.status === 429)!.headers.get("retry-after"));
  assert.equal(wait, Math.ceil(msUntilIstMidnight(now) / 1000), "wait until midnight");
  // speaking shares the same cap
  assert.equal((await s.tts(id(600), "కొత్త వాక్యం", { "x-forwarded-for": "192.0.2.200" })).status, 429);
  // the next IST day starts afresh
  now = T0 + 14 * 3600_000; // past midnight IST
  assert.equal((await s.stt(id(601), WEBM_2S, { "x-forwarded-for": "192.0.2.201" })).status, 200);
});

test("the daily count survives a restart; SARVAM_DAILY_CAP=0 turns Sarvam off; the default is safe", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aquarakshak-cap-"));
  const file = join(dir, "data.sqlite");
  try {
    let s = await start({ cap: 2, db: openDb(file) });
    assert.equal((await s.stt(id(1))).status, 200);
    assert.equal((await s.stt(id(2))).status, 200);
    s.close();
    s.db.close();
    s = await start({ cap: 2, db: openDb(file) });
    assert.equal((await s.stt(id(3))).status, 429, "a restart does not reset the cap");
    s.close();
    s.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const off = await start({ cap: 0 });
  assert.equal((await off.stt(id(1))).status, 429);
  assert.equal(off.calls(), 0);
  assert.equal(loadConfig({}).sarvamDailyCap, DEFAULT_DAILY_CAP);
  assert.equal(loadConfig({ SARVAM_DAILY_CAP: "lots" }).sarvamDailyCap, DEFAULT_DAILY_CAP, "a bad value falls back to the safe default");
  assert.equal(loadConfig({ SARVAM_DAILY_CAP: "-5" }).sarvamDailyCap, DEFAULT_DAILY_CAP);
  assert.equal(loadConfig({ SARVAM_DAILY_CAP: "400" }).sarvamDailyCap, 400);
});

// ---------- 4. audio length from the audio itself; text cap ----------

test("listening audio: at most 30 s, measured from the audio itself, whatever the browser claims", async () => {
  assert.ok(Math.abs(audioSeconds(WEBM_2S)! - 2.36) < 0.1, "Chrome's real 2.5 s WebM recording");
  assert.ok(Math.abs(audioSeconds(MP3)! - 3.5) < 0.05);
  assert.ok(Math.abs(audioSeconds(webm(29))! - 29) < 0.1);
  assert.ok(Math.abs(audioSeconds(wav(31))! - 31) < 0.01);
  assert.equal(audioSeconds(Buffer.alloc(1000)), null);

  const s = await start();
  assert.equal((await s.stt(id(1), webm(MAX_STT_SECONDS - 1))).status, 200);
  assert.equal((await s.stt(id(1), webm(MAX_STT_SECONDS + 1))).status, 413);
  assert.equal((await s.stt(id(1), wav(31), { "content-type": "audio/mpeg" })).status, 413, "a wrong content type does not hide the length");
  assert.equal((await s.stt(id(1), wav(5), { "content-type": "audio/wav" })).status, 200);
  assert.equal((await s.stt(id(1), Buffer.alloc(5000, 7))).status, 415, "not audio: refused");
  assert.equal((await s.stt(id(1), Buffer.alloc(1_100_000, 1))).status, 413, "over 1 MB: refused before reading");
  assert.equal(s.calls(), 2, "only the two acceptable recordings reached Sarvam");
});

test(`speaking text: at most ${MAX_TTS_CHARS} characters; a repeated line comes from the cache and costs nothing`, async () => {
  const s = await start({ cap: 3 });
  assert.equal((await s.tts(id(1), "అ".repeat(MAX_TTS_CHARS))).status, 200);
  assert.equal((await s.tts(id(1), "అ".repeat(MAX_TTS_CHARS + 1))).status, 413);
  assert.equal(s.calls(), 1);
  for (let i = 0; i < 5; i++) assert.equal((await s.tts(id(1), "అ".repeat(MAX_TTS_CHARS))).status, 200);
  assert.equal(s.calls(), 1, "cached: no Sarvam call");
  assert.equal(usedToday(s.db, T0), 1, "cached: not counted against the daily cap");
});

test("the chosen numbers: 150 a day per visitor, 300 a day per IP, 500 a day for the server; per-minute limits unchanged", async () => {
  assert.deepEqual(PER_VISITOR.map((w) => [w.limit, w.ms]), [[15, MIN], [150, 86_400_000]]);
  assert.deepEqual(PER_IP.map((w) => [w.limit, w.ms]), [[30, MIN], [300, 86_400_000]]);
  assert.equal(DEFAULT_DAILY_CAP, 500);

  // the per-IP day limit holds across many visitor ids, minute after minute
  let now = T0;
  const s = await start({ trustProxy: 1, now: () => now });
  const ip = { "x-forwarded-for": "203.0.113.50" };
  let ok = 0;
  for (let m = 0; ok < PER_IP[1].limit; m++) {
    now = T0 + m * MIN;
    for (let i = 0; i < PER_IP[0].limit && ok < PER_IP[1].limit; i++) {
      assert.equal((await s.stt(id(10_000 + ok), WEBM_2S, ip)).status, 200);
      ok++;
    }
  }
  now += MIN;
  const r = await s.stt(id(99_999), WEBM_2S, ip);
  assert.equal(r.status, 429, "the 301st request from one address in a day");
  assert.ok(Number(r.headers.get("retry-after")) > 60);
  assert.equal((await s.stt(id(99_998), WEBM_2S, { "x-forwarded-for": "203.0.113.51" })).status, 200);
});
