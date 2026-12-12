// Finale, item 4: Sarvam's Telugu voice speaks a long line one sentence at a time, in order; the pause button stops
// it at once. Sarvam, playback and the fallback voice are faked.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Line } from "../../../shared/speech/lines.ts";
import type { Speaker } from "./types.ts";

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
let hold = false;
let held: (() => void) | null = null;
const played: string[] = [];
g.Audio = class {
  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onpause: (() => void) | null = null;
  constructor(s: string) { this.src = s; }
  play() {
    played.push(this.src);
    if (hold) held = () => this.onended?.();
    else queueMicrotask(() => this.onended?.());
    return Promise.resolve();
  }
  pause() { this.onpause?.(); }
};
URL.createObjectURL = () => "blob:sarvam";
URL.revokeObjectURL = () => {};
const posts: string[] = [];
g.fetch = async (_url: string, init: { body: string }) => {
  posts.push((JSON.parse(init.body) as { text: string }).text);
  return new Response(new Blob(["mp3"]), { status: 200 });
};
const { SarvamSpeaker } = await import("./sarvam.ts");

class Fallback implements Speaker {
  said: Line[] = [];
  async speak(lines: Line[]) { this.said.push(...lines); }
  stop() {}
  mode() { return "partial-clips" as const; }
  speaksFully() { return false; }
}

const TEXT =
  "రెండో చెరువు (పడమర) సారాంశం. సమస్య: రొయ్యలు రెండు రోజుల నుంచి మేత తినడం లేదు, గట్టు దగ్గరకు వస్తున్నాయి. ఆక్సిజన్ 2.8 mg/L, ఈ ఉదయం: నాలుగు కంటే తక్కువ. " +
  "మేత: 30 కేజీలు, ఈ రోజు. తర్వాత చేయాల్సినవి: ఏరేటర్లు ఇప్పుడే నడపండి, తర్వాతి మేత తర్వాత ట్రే చూడండి, ఈ రోజే మీ టెక్నీషియన్‌కు ఫోన్ చేయండి.";
const SUMMARY: Line = { id: "summary", te: TEXT, en: "", parts: [{ te: TEXT }] };

beforeEach(() => {
  posts.length = 0;
  played.length = 0;
  hold = false;
  held = null;
});

test("item 4: Sarvam's Telugu voice: a long summary is one request per sentence, played in order; nothing is lost", async () => {
  const fb = new Fallback();
  const s = new SarvamSpeaker(fb);
  await s.speak([SUMMARY]);
  assert.ok(posts.length >= 4, `${posts.length} requests`);
  assert.equal(posts.join(" "), TEXT.replace(/\s+/g, " ").trim());
  assert.equal(played.length, posts.length);
  assert.equal(fb.said.length, 0, "no fallback: before, a line this long was refused and went to the clips");
});

test("item 4: the pause button stops Sarvam's long summary at once: no later sentence is fetched or played", async () => {
  hold = true;
  const s = new SarvamSpeaker(new Fallback());
  const p = s.speak([SUMMARY]);
  while (!held) await new Promise((r) => setTimeout(r, 1));
  s.stop();
  await p;
  assert.equal(posts.length, 1);
  assert.equal(played.length, 1);
});
