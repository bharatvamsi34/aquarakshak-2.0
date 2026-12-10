// Sample data, clearly labelled (is_sample = 1). Dates are placed relative to the demo "today",
// so the sample always reads as the last seven days. Values are illustrative, not real farm records.

import { type Db, inTransaction } from "./db.ts";
import { addDays, istTimestamp } from "./clock.ts";
import { classifyTechStep } from "../../shared/engine/aftercall.ts";

interface SamplePond {
  id: string;
  number: number;
  nameEn: string;
  nameTe: string;
  sideEn: string;
  sideTe: string;
  cropDay: number; // on the seed day
  feedKg: number[]; // oldest → newest, 7 days ending yesterday
  doMgL: number[]; // morning DO, 7 days ending yesterday
  ph: number[];
  concern: {
    daysAgo: number; symptoms: string[]; en: string; te: string; closedAfterDays: number;
    /** "Did the technician's steps help?", as answered at its follow-up. */
    helped?: boolean;
    /** What the technician said, in the farmer's words: that incident's history, for the AI brain's recall. */
    techSteps?: string[];
  };
}

export const SAMPLE_PONDS: SamplePond[] = [
  {
    id: "pond-1",
    number: 1,
    nameEn: "Pond 1 East",
    nameTe: "ఒకటో చెరువు (తూర్పు)",
    sideEn: "East",
    sideTe: "తూర్పు",
    cropDay: 35,
    feedKg: [18, 18.5, 19, 19.5, 20, 20, 20.5],
    doMgL: [5.4, 5.3, 5.2, 5.3, 5.2, 5.1, 5.1],
    ph: [7.9, 7.8, 7.9, 8.0, 7.9, 7.9, 8.0],
    concern: {
      daysAgo: 5,
      symptoms: ["leftover_feed"],
      en: "Some feed left in the check tray after the evening meal.",
      te: "సాయంత్రం మేత తర్వాత చెక్ ట్రేలో కొంత మేత మిగిలింది.",
      closedAfterDays: 1,
    },
  },
  {
    id: "pond-2",
    number: 2,
    nameEn: "Pond 2 West",
    nameTe: "రెండో చెరువు (పడమర)",
    sideEn: "West",
    sideTe: "పడమర",
    cropDay: 48,
    feedKg: [26, 26, 27, 27, 25, 24, 24],
    doMgL: [5.2, 5.0, 5.1, 4.9, 4.9, 4.8, 4.8],
    ph: [7.9, 8.0, 8.0, 8.1, 8.0, 8.1, 8.1],
    // a closed past incident, about six weeks before the demo date, with the technician's steps
    concern: {
      daysAgo: 42,
      symptoms: ["off_feed", "prawns_at_edge"],
      en: "Prawns off feed and gathering at the pond edge at dawn.",
      te: "రొయ్యలు మేత తినలేదు, తెల్లవారుజామున గట్టు దగ్గరకు వచ్చాయి.",
      closedAfterDays: 3,
      helped: true,
      techSteps: ["రాత్రంతా ఏరేటర్లు నడపండి", "రెండు రోజులు మేత సగం తగ్గించండి", "ఎకరానికి 2 లీటర్లు మందు చల్లండి"],
    },
  },
];

/** Insert one visitor's sample farm. The caller runs it inside a transaction, with the visitor row present. */
export function seedRows(db: Db, visitorId: string, today: string): void {
  const pond = db.prepare(
    "INSERT INTO ponds (visitor_id, id, number, name_en, name_te, side_en, side_te, stocking_date, is_sample) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)",
  );
  const feed = db.prepare("INSERT INTO feed_logs (visitor_id, pond_id, date, qty_kg, source, is_sample) VALUES (?, ?, ?, ?, 'sample', 1)");
  const reading = db.prepare(
    "INSERT INTO readings (visitor_id, pond_id, taken_at, param, value, unit, source, is_sample) VALUES (?, ?, ?, ?, ?, ?, 'sample', 1)",
  );
  const concern = db.prepare(
    "INSERT INTO concerns (visitor_id, pond_id, opened_at, status, symptoms, summary_en, summary_te, closed_at, is_sample, helped) VALUES (?, ?, ?, 'closed', ?, ?, ?, ?, 1, ?)",
  );
  const techStep = db.prepare(
    "INSERT INTO tech_steps (visitor_id, pond_id, concern_id, at, text, kind, done, done_at, is_sample) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)",
  );
  for (const p of SAMPLE_PONDS) {
    pond.run(visitorId, p.id, p.number, p.nameEn, p.nameTe, p.sideEn, p.sideTe, addDays(today, -p.cropDay));
    for (let i = 0; i < 7; i++) {
      const date = addDays(today, i - 7);
      feed.run(visitorId, p.id, date, p.feedKg[i]);
      reading.run(visitorId, p.id, istTimestamp(date, "06:00"), "do", p.doMgL[i], "mg/L");
      reading.run(visitorId, p.id, istTimestamp(date, "06:05"), "ph", p.ph[i], "pH");
    }
    const c = p.concern;
    const opened = addDays(today, -c.daysAgo);
    const closedAt = istTimestamp(addDays(opened, c.closedAfterDays), "09:00");
    const cid = Number(
      concern.run(visitorId, p.id, istTimestamp(opened, "18:30"), JSON.stringify(c.symptoms), c.en, c.te, closedAt, c.helped == null ? null : c.helped ? 1 : 0).lastInsertRowid,
    );
    // that incident's history: its action steps were done then, so none is an open checklist task
    (c.techSteps ?? []).forEach((text, i) => {
      const kind = classifyTechStep(text);
      techStep.run(visitorId, p.id, cid, istTimestamp(opened, `19:0${i}`), text, kind, kind === "action" ? 1 : 0, kind === "action" ? closedAt : null);
    });
  }
}

/** For tests and tools: a visitor with a fresh sample farm (replacing any farm it had). */
export function seedSample(db: Db, visitorId: string, today: string, now = Date.now()): void {
  inTransaction(db, () => {
    db.prepare("INSERT INTO visitors (id, created_at, last_seen, day_offset) VALUES (?, ?, ?, 0) ON CONFLICT(id) DO NOTHING").run(visitorId, now, now);
    db.prepare("DELETE FROM ponds WHERE visitor_id = ?").run(visitorId);
    seedRows(db, visitorId, today);
  });
}
