// Configuration comes only from environment variables. Nothing secret is ever sent to the browser:
// the client learns only whether a key is set.

import { resolve } from "node:path";
import { DEFAULT_BRAIN_DAILY_CAP, DEFAULT_DAILY_CAP } from "./limits.ts";
import { phoneConfigFrom, type PhoneConfig } from "./phone/twilio.ts";

export interface ServerConfig {
  port: number;
  dbPath: string;
  webDist: string;
  sarvamApiKey: string | null;
  sarvamTtsModel?: string;
  sarvamTtsSpeaker?: string;
  /** Judge view's English voice (SARVAM_TTS_SPEAKER_EN); default simran_en_customer. */
  sarvamTtsSpeakerEn?: string;
  speechProvider: "browser" | "sarvam";
  /** Local clip recording (npm run record). Off in Docker. */
  recorder: boolean;
  clipsDir: string;
  /** Most Sarvam requests (listening + speaking) per IST day, for the whole server. 0 turns Sarvam off. */
  sarvamDailyCap: number;
  /** How many proxies sit in front of the server (Render: 1). Needed to see the visitor's real IP. */
  trustProxy: number;
  /** OpenAI key for the AI brain. Read only here; never sent to the browser or logged. */
  openaiApiKey: string | null;
  openaiModel: string;
  /** Most AI brain calls per IST day, for the whole server. Separate from the Sarvam cap. 0 turns the brain off. */
  brainDailyCap: number;
  /** A brain call that takes longer is abandoned and the keyword parser is used. */
  brainTimeoutMs: number;
  /** Stage three, natural voice: the model may reword a few fixed questions. On by default when the key is set. */
  brainNaturalVoice: boolean;
  /** Brain v2 (one AI call per answer, the app asks only what is missing) or the old flow, while the key is set. */
  brainFlow: "v1" | "v2";
  /** Brain v2: one turn call that takes longer is abandoned, and the keyword parser decides. */
  brainTurnTimeoutMs: number;
  /** The phone line (prototype): all five Twilio and phone settings, or null, and then /phone answers 503.
   *  The auth token is read only here; never sent to the browser or logged. */
  phone?: PhoneConfig | null;
}

export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";
export const BRAIN_TIMEOUT_MS = 6_000;
/** Brain v2 shows "thinking" for at most 7 seconds (a long answer took more than 4 in testing). */
export const BRAIN_TURN_TIMEOUT_MS = 7_000;

const intEnv = (v: string | undefined, def: number) => {
  const n = Number((v ?? "").trim());
  return (v ?? "").trim() !== "" && Number.isInteger(n) && n >= 0 ? n : def;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = []): ServerConfig {
  const key = env.SARVAM_API_KEY?.trim() || null;
  const wanted = (env.SPEECH_PROVIDER ?? "").trim().toLowerCase();
  // Sarvam is used only when its key is present; otherwise the browser provider is the safe default.
  const speechProvider = wanted === "browser" ? "browser" : key ? "sarvam" : "browser";
  return {
    port: Number(env.PORT) || 8080,
    dbPath: env.DB_PATH || resolve(env.DATA_DIR || "data", "aquarakshak.sqlite"),
    webDist: env.WEB_DIST || resolve("web", "dist"),
    sarvamApiKey: key,
    sarvamTtsModel: env.SARVAM_TTS_MODEL?.trim() || undefined,
    sarvamTtsSpeaker: env.SARVAM_TTS_SPEAKER?.trim() || undefined,
    sarvamTtsSpeakerEn: env.SARVAM_TTS_SPEAKER_EN?.trim() || undefined,
    speechProvider,
    recorder: argv.includes("--recorder"),
    clipsDir: env.CLIPS_DIR || resolve("web", "public", "audio", "te"),
    sarvamDailyCap: intEnv(env.SARVAM_DAILY_CAP, DEFAULT_DAILY_CAP),
    trustProxy: intEnv(env.TRUST_PROXY, 0),
    openaiApiKey: env.OPENAI_API_KEY?.trim() || null,
    openaiModel: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    brainDailyCap: intEnv(env.BRAIN_DAILY_CAP, DEFAULT_BRAIN_DAILY_CAP),
    brainTimeoutMs: BRAIN_TIMEOUT_MS,
    brainNaturalVoice: !/^(0|false|off|no)$/i.test(env.BRAIN_NATURAL_VOICE?.trim() ?? ""),
    brainFlow: /^v1$/i.test(env.BRAIN_FLOW?.trim() ?? "") ? "v1" : "v2",
    brainTurnTimeoutMs: BRAIN_TURN_TIMEOUT_MS,
    phone: phoneConfigFrom(env),
  };
}
