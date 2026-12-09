// Spending guards for the Sarvam speech endpoints. The live link is public and the Sarvam credit is small
// (₹100), so every call to Sarvam passes three checks:
//   1. a rate limit per anonymous visitor id and per IP address (in memory, per minute and per day)
//   2. one global daily cap for the whole server, counted atomically in SQLite, independent of visitor ids
//      (anyone can invent ids), and kept across restarts
//   3. size limits: listening audio at most 30 s, read from the audio itself; speaking text capped
// When a limit is reached the server answers 429 with Retry-After, and the app falls back to browser
// listening, the device voice and the recorded clips, exactly as when Sarvam itself fails.

import type { Db } from "./db.ts";
import { istDate } from "./clock.ts";

export interface Window {
  limit: number;
  ms: number;
}

/** Per visitor: one farmer. A full Pond 2 conversation is about 12 Sarvam turns. */
export const PER_VISITOR: Window[] = [
  { limit: 15, ms: 60_000 },
  { limit: 150, ms: 86_400_000 },
];
/** Per IP: higher, because farmers on one Wi-Fi or one mobile carrier can share an address. */
export const PER_IP: Window[] = [
  { limit: 30, ms: 60_000 },
  { limit: 300, ms: 86_400_000 },
];
export const DEFAULT_DAILY_CAP = 500;
/** AI brain calls per IST day for the whole server: about ₹22 a day at the cost measured in the spike. */
export const DEFAULT_BRAIN_DAILY_CAP = 2000;

/** Each paid service keeps its own daily count. */
export type UsageTable = "sarvam_usage" | "brain_usage";

/** Fixed-window counters in memory. Lost on restart, which is fine: the daily cap below is not. */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  private windows: Window[];
  private lastPrune = 0;

  constructor(windows: Window[]) {
    this.windows = windows;
  }

  /** Count one request for `key`. Returns 0 if allowed, else the milliseconds until it would be. */
  take(key: string, now: number): number {
    this.prune(now);
    let wait = 0;
    const slots = this.windows.map((w) => {
      const k = `${w.ms}|${key}`;
      let s = this.hits.get(k);
      if (!s || now - s.start >= w.ms) s = { start: now, n: 0 };
      if (s.n >= w.limit) wait = Math.max(wait, s.start + w.ms - now);
      return [k, s] as const;
    });
    if (wait) return wait;
    for (const [k, s] of slots) this.hits.set(k, { start: s.start, n: s.n + 1 });
    return 0;
  }

  private prune(now: number) {
    if (now - this.lastPrune < 60_000) return;
    this.lastPrune = now;
    const longest = Math.max(...this.windows.map((w) => w.ms));
    for (const [k, s] of this.hits) if (now - s.start >= longest) this.hits.delete(k);
  }
}

/** The key for an IP address. IPv6 is grouped by /64, since one user can hold a whole /64. */
export function ipKey(ip: string | undefined): string {
  const a = (ip ?? "unknown").replace(/^::ffff:/, "");
  if (!a.includes(":")) return a;
  const parts = a.split("::");
  const head = parts[0].split(":").filter(Boolean);
  const tail = parts.length > 1 ? parts[1].split(":").filter(Boolean) : [];
  const full = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return full.slice(0, 4).join(":") + "::/64";
}

/**
 * Take one request from today's global budget. One SQL statement, so two requests can never both take
 * the last slot. The day is the real IST date (not the demo clock). Returns false when the cap is reached.
 */
export function takeDaily(db: Db, cap: number, now: number, table: UsageTable = "sarvam_usage"): boolean {
  if (cap <= 0) return false;
  const row = db
    .prepare(
      `INSERT INTO ${table} (day, count) VALUES (?, 1)
       ON CONFLICT(day) DO UPDATE SET count = count + 1 WHERE count < ?
       RETURNING count`,
    )
    .get(istDate(now), cap) as { count: number } | undefined;
  return row !== undefined;
}

export function usedToday(db: Db, now: number, table: UsageTable = "sarvam_usage"): number {
  const row = db.prepare(`SELECT count FROM ${table} WHERE day = ?`).get(istDate(now)) as { count: number } | undefined;
  return row ? Number(row.count) : 0;
}

/** Milliseconds until the next IST midnight, when the daily cap resets. */
export function msUntilIstMidnight(now: number): number {
  const ist = now + 330 * 60_000;
  return 86_400_000 - (ist % 86_400_000);
}
