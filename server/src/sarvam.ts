// Sarvam AI speech, called only from the server so the key never reaches the browser.
// API details read from the official docs on 28 Nov 2026:
//   STT  POST https://api.sarvam.ai/speech-to-text   multipart: file, model, mode, language_code, keyterms
//   TTS  POST https://api.sarvam.ai/text-to-speech   JSON: text, language_code, model, speaker, pace, output_audio_codec
//   Auth header: api-subscription-key. TTS returns { audios: [base64] }. REST STT accepts up to 30 s of audio.

import { HttpError } from "./errors.ts";

const BASE = "https://api.sarvam.ai";

export interface SarvamOptions {
  apiKey: string;
  sttModel?: string;
  ttsModel?: string;
  ttsSpeaker?: string;
  /** Judge view's English voice (bulbul:v4-flash personas are per language: an "_en_" one for en-IN). */
  ttsSpeakerEn?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** The languages the speech routes accept: Telugu (the default, for farmers) and Indian English (Judge view's English mic). */
export type SpeechLang = "te-IN" | "en-IN";
/** The language asked for, or Telugu: anything else is never passed on to Sarvam. */
export const speechLang = (raw: unknown): SpeechLang => (raw === "en-IN" ? "en-IN" : "te-IN");

/** Farm words to bias recognition (saaras:v4 keyterms, max 50). */
export const KEYTERMS = ["DO", "pH", "ppm", "mg per litre", "check tray", "aerator", "feed", "oxygen", "Vannamei", "pond", "tank", "salinity", "ammonia"];

async function call(o: SarvamOptions, path: string, init: RequestInit): Promise<Response> {
  const f = o.fetchImpl ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 20_000);
  try {
    const res = await f(BASE + path, { ...init, headers: { ...(init.headers ?? {}), "api-subscription-key": o.apiKey }, signal: ctl.signal });
    if (!res.ok) {
      let code = "";
      try {
        const body = (await res.json()) as { error?: { code?: string; message?: string } };
        code = body.error?.code ?? "";
      } catch {
        /* not JSON */
      }
      // Never echo upstream bodies or headers: they could contain request details.
      const status = res.status === 429 ? 429 : res.status === 402 ? 402 : 502;
      throw new HttpError(status, `Sarvam ${path} failed (${res.status}${code ? ` ${code}` : ""})`);
    }
    return res;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, `Sarvam ${path} unreachable`);
  } finally {
    clearTimeout(timer);
  }
}

export async function sarvamStt(o: SarvamOptions, audio: Buffer, contentType: string, lang: SpeechLang = "te-IN"): Promise<string> {
  const form = new FormData();
  const type = contentType.split(";")[0].trim() || "audio/webm";
  const EXT: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/x-m4a": "m4a", "audio/mp4": "m4a", "audio/x-wav": "wav", "audio/wave": "wav" };
  const ext = EXT[type] ?? (type.split("/")[1]?.replace("x-", "") || "webm");
  form.append("file", new Blob([new Uint8Array(audio)], { type }), `speech.${ext}`);
  form.append("model", o.sttModel ?? "saaras:v4");
  form.append("mode", "transcribe");
  form.append("language_code", lang);
  form.append("keyterms", JSON.stringify(KEYTERMS));
  const res = await call(o, "/speech-to-text", { method: "POST", body: form });
  const body = (await res.json()) as { transcript?: unknown };
  return typeof body.transcript === "string" ? body.transcript.trim() : "";
}

/** Judge view's English voice when none is set: the en-IN persona Sarvam's own docs use as their example. */
export const DEFAULT_EN_SPEAKER = "simran_en_customer";

export async function sarvamTts(o: SarvamOptions, text: string, lang: SpeechLang = "te-IN"): Promise<Buffer> {
  const en = lang === "en-IN";
  const res = await call(o, "/text-to-speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: lang,
      model: o.ttsModel ?? "bulbul:v4-flash",
      speaker: en ? (o.ttsSpeakerEn ?? DEFAULT_EN_SPEAKER) : (o.ttsSpeaker ?? "kavitha_te_conversation"),
      pace: 0.95,
      output_audio_codec: "mp3",
      // Our Telugu lines already spell numbers out as Telugu words; do not let the service re-normalise them.
      // The English lines carry digits ("2.8 mg/L"): Sarvam reads those out in English.
      enable_preprocessing: en,
    }),
  });
  const body = (await res.json()) as { audios?: unknown };
  if (!Array.isArray(body.audios) || body.audios.length === 0) throw new HttpError(502, "Sarvam returned no audio");
  return Buffer.concat(body.audios.map((a) => Buffer.from(String(a), "base64")));
}

/** Small in-memory cache: the app repeats the same questions, so this saves credits and time. */
export class TtsCache {
  private map = new Map<string, Buffer>();
  private max: number;
  constructor(max = 400) {
    this.max = max;
  }
  get(k: string) {
    return this.map.get(k);
  }
  set(k: string, v: Buffer) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value!);
    this.map.set(k, v);
  }
}
