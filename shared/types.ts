// Types shared by the server API and the web app.

export type Param = "do" | "ph" | "temp" | "salinity" | "ammonia";
export type Unit = "mg/L" | "ppm" | "pH" | "°C" | "ppt";

export interface Pond {
  id: string;
  number: number;
  nameEn: string;
  nameTe: string;
  sideEn: string;
  sideTe: string;
  cropDay: number;
  isSample: boolean;
}

export interface Reading {
  id: number;
  pondId: string;
  takenAt: string; // ISO date-time
  param: Param;
  value: number;
  unit: Unit;
  source: "sample" | "farmer";
  isSample: boolean;
}

export interface FeedLog {
  id: number;
  pondId: string;
  date: string; // YYYY-MM-DD
  qtyKg: number;
  isSample: boolean;
}

export interface Concern {
  id: number;
  pondId: string;
  openedAt: string;
  status: "open" | "closed";
  symptoms: string[];
  summaryEn: string;
  summaryTe: string;
  closedAt: string | null;
  isSample: boolean;
  /** "Did the technician's steps help?", as the farmer answered at a follow-up. Null: not asked or not known. */
  helped?: boolean | null;
  /** How many technician steps were saved for this concern (sent with open follow-ups). */
  techSteps?: number;
}

export interface PondOverview extends Pond {
  lastDo: Reading | null;
  lastFeed: FeedLog | null;
  lastConcern: Concern | null;
  openConcerns: number;
}

export interface AppConfig {
  speechProvider: "browser" | "sarvam";
  sarvamKeySet: boolean;
  today: string; // demo date, YYYY-MM-DD
  dayOffset: number;
  /** The clip recorder is on (npm run record, the developer's own machine). Never on the live site. */
  recorder: boolean;
  /** The AI brain has a key on the server. The key itself never leaves the server. */
  brainKeySet?: boolean;
  /** The model the brain uses, when the key is set. */
  brainModel?: string | null;
  /** Natural voice (stage three) is on: the key is set and BRAIN_NATURAL_VOICE is not turned off. */
  brainNaturalVoice?: boolean;
  /** Which flow runs while the key is set: "v2" (brain v2, the default) or "v1" (the old flow). Null with no key. */
  brainFlow?: "v1" | "v2" | null;
  /** The phone line's settings are all set on the server (the "Call my phone" button shows). Never the settings. */
  phoneLine?: boolean;
}

export interface DiaryItem {
  at: string;
  kind: "feed" | "reading" | "concern" | "session" | "followup" | "technician";
  pondId: string;
  isSample: boolean;
  data: Record<string, unknown>;
}
