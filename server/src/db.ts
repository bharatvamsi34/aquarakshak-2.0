import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Every farm record belongs to one anonymous demo visitor (a random 128-bit id kept in the browser).
// Deleting a visitor deletes all of its data through ON DELETE CASCADE.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS visitors (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  day_offset INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ponds (
  visitor_id TEXT NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  number INTEGER NOT NULL,
  name_en TEXT NOT NULL,
  name_te TEXT NOT NULL,
  side_en TEXT NOT NULL,
  side_te TEXT NOT NULL,
  stocking_date TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (visitor_id, id),
  UNIQUE (visitor_id, number)
);
CREATE TABLE IF NOT EXISTS feed_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  pond_id TEXT NOT NULL,
  date TEXT NOT NULL,
  qty_kg REAL NOT NULL,
  source TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (visitor_id, pond_id) REFERENCES ponds(visitor_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  pond_id TEXT NOT NULL,
  taken_at TEXT NOT NULL,
  param TEXT NOT NULL,
  value REAL NOT NULL,
  unit TEXT NOT NULL,
  source TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (visitor_id, pond_id) REFERENCES ponds(visitor_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS concerns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  pond_id TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  symptoms TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  summary_te TEXT NOT NULL,
  closed_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (visitor_id, pond_id) REFERENCES ponds(visitor_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS diary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  pond_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  concern_id INTEGER REFERENCES concerns(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (visitor_id, pond_id) REFERENCES ponds(visitor_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS tech_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  pond_id TEXT NOT NULL,
  concern_id INTEGER REFERENCES concerns(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('action', 'medicine')),
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  FOREIGN KEY (visitor_id, pond_id) REFERENCES ponds(visitor_id, id) ON DELETE CASCADE
);
-- Sarvam requests per IST day, for the global daily cap (server-wide, not per visitor).
CREATE TABLE IF NOT EXISTS sarvam_usage (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL
);
-- AI brain calls per IST day, for its own global daily cap.
CREATE TABLE IF NOT EXISTS brain_usage (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visitors_last_seen ON visitors(last_seen);
CREATE INDEX IF NOT EXISTS idx_feed_pond ON feed_logs(visitor_id, pond_id, date);
CREATE INDEX IF NOT EXISTS idx_readings_pond ON readings(visitor_id, pond_id, param, taken_at);
CREATE INDEX IF NOT EXISTS idx_concerns_pond ON concerns(visitor_id, pond_id, status);
CREATE INDEX IF NOT EXISTS idx_concerns_open ON concerns(visitor_id, status, opened_at);
CREATE INDEX IF NOT EXISTS idx_diary_pond ON diary(visitor_id, pond_id, at);
CREATE INDEX IF NOT EXISTS idx_diary_concern ON diary(concern_id);
CREATE INDEX IF NOT EXISTS idx_tech_pond ON tech_steps(visitor_id, pond_id, at);
CREATE INDEX IF NOT EXISTS idx_tech_concern ON tech_steps(concern_id);
`;

/** Tables from before visitors existed (one shared farm). Dropped on the first start after the change. */
const OLD_SHARED_TABLES = ["tech_steps", "diary", "concerns", "readings", "feed_logs", "ponds"];

function dropOldSharedTables(db: DatabaseSync): void {
  const cols = db.prepare("PRAGMA table_info(ponds)").all() as Array<{ name: string }>;
  if (cols.length === 0 || cols.some((c) => c.name === "visitor_id")) return;
  db.exec("PRAGMA foreign_keys = OFF;");
  for (const t of OLD_SHARED_TABLES) db.exec(`DROP TABLE IF EXISTS ${t};`);
  db.exec("DELETE FROM meta WHERE key IN ('day_offset', 'seeded_on');");
  db.exec("PRAGMA foreign_keys = ON;");
}

export type Db = DatabaseSync;

/** Columns added after the first release, added in place to an existing database file. */
const ADDED_COLUMNS: Array<[table: string, column: string, definition: string]> = [
  // "did the technician's steps help?", answered at a follow-up: 1 yes, 0 no, NULL not asked or not known
  ["concerns", "helped", "INTEGER"],
  // sample technician steps (seed data), labelled like every other sample record
  ["tech_steps", "is_sample", "INTEGER NOT NULL DEFAULT 0"],
];

function addColumns(db: DatabaseSync): void {
  for (const [table, column, definition] of ADDED_COLUMNS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  dropOldSharedTables(db);
  db.exec(SCHEMA);
  addColumns(db);
  return db;
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function inTransaction<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
