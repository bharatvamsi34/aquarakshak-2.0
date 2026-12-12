// Sarvam is tested against a stand-in for the network: no key and no internet needed.
import { vfetch } from "./test-visitor.ts";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const FAKE_KEY = "test-key-not-real";
// real recordings: Chrome's MediaRecorder (2.4 s of Opus in WebM) and one of our MP3 clips (3.5 s)
const WEBM = new Uint8Array(readFileSync(new URL("./fixtures/chrome-opus-2.5s.webm", import.meta.url)));
const MP3 = new Uint8Array(readFileSync(new URL("../../web/public/audio/te/q_save.mp3", import.meta.url)));

async function withApp(key: string | null, fetchImpl: typeof fetch, fn: (base: string) => Promise<void>) {
  const config = { ...loadConfig(key ? { SARVAM_API_KEY: key } : {}), webDist: "does-not-exist" };
  const { app } = createApp({ db: openDb(":memory:"), config, fetchImpl });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

const noNetwork: typeof fetch = async () => {
  throw new Error("network must not be used");
};

test("without a key: speech routes say 'key not set', config shows browser speech, nothing breaks", async () => {
  await withApp(null, noNetwork, async (base) => {
    const c = (await (await vfetch(base + "/api/config")).json()) as { speechProvider: string; sarvamKeySet: boolean };
    assert.equal(c.speechProvider, "browser");
    assert.equal(c.sarvamKeySet, false);
    const tts = await vfetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "సరే" }) });
    assert.equal(tts.status, 503);
    assert.match(((await tts.json()) as { error: string }).error, /key not set/);
    assert.equal((await vfetch(base + "/health")).status, 200);
  });
});

test("with a key: STT proxies multipart te-IN to Sarvam and never exposes the key", async () => {
  const calls: { url: string; headers: Record<string, string>; form?: FormData }[] = [];
  const fake: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string>, form: init?.body as FormData });
    return new Response(JSON.stringify({ request_id: "r1", transcript: " ఆక్సిజన్ 2.8 ", language_code: "te-IN" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  await withApp(FAKE_KEY, fake, async (base) => {
    const c = await (await vfetch(base + "/api/config")).text();
    assert.ok(!c.includes(FAKE_KEY));
    assert.match(c, /"speechProvider":"sarvam"/);
    const res = await vfetch(base + "/api/speech/stt", { method: "POST", headers: { "content-type": "audio/webm;codecs=opus" }, body: WEBM });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: "ఆక్సిజన్ 2.8" });
    assert.equal(calls[0].url, "https://api.sarvam.ai/speech-to-text");
    assert.equal(calls[0].headers["api-subscription-key"], FAKE_KEY);
    assert.equal(calls[0].form?.get("language_code"), "te-IN");
    assert.equal(calls[0].form?.get("model"), "saaras:v4");
    assert.ok(calls[0].form?.get("file") instanceof Blob);
  });
});

test("with a key: TTS returns decoded audio, cached for repeated lines", async () => {
  let n = 0;
  let sent: Record<string, unknown> = {};
  const fake: typeof fetch = async (_url, init) => {
    n++;
    sent = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ audios: [Buffer.from("ID3-fake-mp3").toString("base64")] }), { status: 200 });
  };
  await withApp(FAKE_KEY, fake, async (base) => {
    const post = () => vfetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "ఎప్పటి నుంచి?" }) });
    const r1 = await post();
    assert.equal(r1.headers.get("content-type"), "audio/mpeg");
    assert.equal(Buffer.from(await r1.arrayBuffer()).toString(), "ID3-fake-mp3");
    await post();
    assert.equal(n, 1, "second identical line served from cache");
    assert.equal(sent.language_code, "te-IN");
    assert.equal(sent.text, "ఎప్పటి నుంచి?");
  });
});

test("Sarvam failure is reported as a clear error without upstream details", async () => {
  const fake: typeof fetch = async () => new Response(JSON.stringify({ error: { code: "rate_limit_exceeded_error", message: "secret detail" } }), { status: 429 });
  await withApp(FAKE_KEY, fake, async (base) => {
    const res = await vfetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "సరే" }) });
    assert.equal(res.status, 429);
    const body = (await res.json()) as { error: string };
    assert.ok(!body.error.includes("secret detail"));
  });
});

test("credits run out (402) and Sarvam unreachable: clear errors, and the app keeps working", async () => {
  const cases: Array<[typeof fetch, number]> = [
    [async () => new Response(JSON.stringify({ error: { code: "insufficient_quota_error" } }), { status: 402 }), 402],
    [async () => { throw new TypeError("getaddrinfo ENOTFOUND api.sarvam.ai"); }, 502],
    [async () => new Response("<html>bad gateway</html>", { status: 503 }), 502],
  ];
  for (const [fake, want] of cases) {
    await withApp(FAKE_KEY, fake, async (base) => {
      const tts = await vfetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "సరే" }) });
      assert.equal(tts.status, want);
      const stt = await vfetch(base + "/api/speech/stt", { method: "POST", headers: { "content-type": "audio/mpeg" }, body: MP3 });
      assert.equal(stt.status, want);
      // everything else still works
      assert.equal((await vfetch(base + "/health")).status, 200);
      assert.equal((await vfetch(base + "/api/ponds")).status, 200);
    });
  }
});

test("an MP3 sent for listening is uploaded to Sarvam as .mp3", async () => {
  let fileName = "";
  const fake: typeof fetch = async (_url, init) => {
    fileName = ((init?.body as FormData).get("file") as File).name;
    return new Response(JSON.stringify({ transcript: "x" }), { status: 200 });
  };
  await withApp(FAKE_KEY, fake, async (base) => {
    await vfetch(base + "/api/speech/stt", { method: "POST", headers: { "content-type": "audio/mpeg" }, body: MP3 });
    assert.equal(fileName, "speech.mp3");
  });
});

test("Judge view's English mic: the same STT route with ?lang=en-IN asks Sarvam for Indian English; anything else stays Telugu", async () => {
  const langs: unknown[] = [];
  const fake: typeof fetch = async (_url, init) => {
    langs.push((init?.body as FormData).get("language_code"));
    return new Response(JSON.stringify({ transcript: " Oxygen is 2.8. " }), { status: 200 });
  };
  await withApp(FAKE_KEY, fake, async (base) => {
    const post = (q: string) => vfetch(base + "/api/speech/stt" + q, { method: "POST", headers: { "content-type": "audio/webm;codecs=opus" }, body: WEBM });
    const res = await post("?lang=en-IN");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: "Oxygen is 2.8." });
    await post("");
    await post("?lang=hi-IN");
    await post("?lang=en-US");
    assert.deepEqual(langs, ["en-IN", "te-IN", "te-IN", "te-IN"]);
  });
});

test("Judge view's English mic: when English speech-to-text fails, the route fails the same way as Telugu (the app then asks again)", async () => {
  for (const [status, want] of [[500, 502], [429, 429]] as const) {
    const fake: typeof fetch = async () => new Response("{}", { status });
    await withApp(FAKE_KEY, fake, async (base) => {
      const te = await vfetch(base + "/api/speech/stt", { method: "POST", headers: { "content-type": "audio/mpeg" }, body: MP3 });
      const en = await vfetch(base + "/api/speech/stt?lang=en-IN", { method: "POST", headers: { "content-type": "audio/mpeg" }, body: MP3 });
      assert.equal(te.status, want);
      assert.equal(en.status, want);
    });
  }
  // no key: English is refused exactly as Telugu, and nothing is sent anywhere
  await withApp(null, noNetwork, async (base) => {
    const en = await vfetch(base + "/api/speech/stt?lang=en-IN", { method: "POST", headers: { "content-type": "audio/mpeg" }, body: MP3 });
    assert.equal(en.status, 503);
  });
});

test("Judge view's English voice: lang en-IN asks Sarvam for English with an English persona; Telugu is sent exactly as before", async () => {
  const sent: Record<string, unknown>[] = [];
  const fake: typeof fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ audios: [Buffer.from("ID3-fake-mp3").toString("base64")] }), { status: 200 });
  };
  await withApp(FAKE_KEY, fake, async (base) => {
    const post = (body: object) => vfetch(base + "/api/speech/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ text: "Okay." })).status, 200);
    assert.equal((await post({ text: "Okay.", lang: "en-IN" })).status, 200);
    await post({ text: "Okay.", lang: "en-IN" });
    await post({ text: "Okay.", lang: "fr-FR" });
    assert.equal(sent.length, 2, "Telugu and English are cached apart; an unknown language is Telugu (already cached)");
    assert.deepEqual([sent[0].language_code, sent[0].speaker, sent[0].enable_preprocessing], ["te-IN", "kavitha_te_conversation", false]);
    assert.deepEqual([sent[1].language_code, sent[1].speaker, sent[1].enable_preprocessing], ["en-IN", "simran_en_customer", true]);
  });
  // SARVAM_TTS_SPEAKER_EN chooses another English voice
  const config = { ...loadConfig({ SARVAM_API_KEY: FAKE_KEY, SARVAM_TTS_SPEAKER_EN: "neha_en_customer" }), webDist: "does-not-exist" };
  assert.equal(config.sarvamTtsSpeakerEn, "neha_en_customer");
  assert.equal(loadConfig({}).sarvamTtsSpeakerEn, undefined);
});
