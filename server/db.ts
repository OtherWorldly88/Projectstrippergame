// Built-in SQLite (Node 22.13+): no native add-on to compile, so `npm install` works without build tools.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { DATA_DIR, DB_FILE, UPLOAD_DIR } from "./config.js";

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const raw = new DatabaseSync(DB_FILE);
raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

export const db = Object.assign(raw, {
  /** Same shape as better-sqlite3's transaction(): returns a function that runs fn atomically. */
  transaction<T>(fn: () => T) {
    return () => {
      raw.exec("BEGIN");
      try {
        const out = fn();
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    };
  },
});

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL,
  dob TEXT NOT NULL,
  age_attested_at TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  last_refill TEXT,
  -- performer identity/age verification: none | pending | approved | rejected
  verify_status TEXT NOT NULL DEFAULT 'none',
  verify_provider TEXT,
  verify_ref TEXT,
  legal_name TEXT,
  on_stage INTEGER NOT NULL DEFAULT 0,
  show_tips INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- status: pending (awaiting moderation) | approved | rejected | reported (hidden pending review) | removed
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  performer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier INTEGER NOT NULL,
  threshold INTEGER NOT NULL,
  file TEXT,
  mime TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  consent_text TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  consent_ip TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  ended_by INTEGER REFERENCES users(id),
  results TEXT
);

CREATE TABLE IF NOT EXISTS votes (
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  voter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  division TEXT NOT NULL,
  category TEXT NOT NULL,
  performer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (round_id, voter_id, division, category)
);

-- Player-suggested party cards; only 'approved' ones enter the deck.
CREATE TABLE IF NOT EXISTS custom_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target TEXT,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Lightweight migrations for databases created by earlier versions.
function addColumn(table: string, col: string, def: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn("users", "division", "TEXT");
addColumn("users", "vote_opt_out", "TEXT NOT NULL DEFAULT '[]'");
addColumn("users", "avatar", "TEXT");
addColumn("photos", "pos", "INTEGER NOT NULL DEFAULT 0"); // order within a tier (0 = the photo the tier shows first)
addColumn("users", "demo_set", "INTEGER"); // the demo performer whose AI-generated set this player uses at the card table
addColumn("users", "stage_room", "TEXT"); // the hosted game whose stage they are on
addColumn("tips", "round_id", "INTEGER REFERENCES rounds(id)");
addColumn("photos", "kind", "TEXT NOT NULL DEFAULT 'set'"); // set = a performer's tiered photos; grade = put up only for the Report Card game

export type User = {
  id: number;
  username: string;
  pw_hash: string;
  dob: string;
  is_admin: number;
  points: number;
  last_refill: string | null;
  verify_status: "none" | "pending" | "approved" | "rejected";
  verify_provider: string | null;
  verify_ref: string | null;
  legal_name: string | null;
  on_stage: number;
  stage_room: string | null;
  show_tips: number;
  banned: number;
  division: string | null;
  vote_opt_out: string;
  avatar: string | null;
  demo_set: number | null;
};

export type Photo = {
  id: number;
  performer_id: number;
  tier: number;
  threshold: number;
  file: string | null;
  mime: string;
  status: "pending" | "approved" | "rejected" | "reported" | "removed";
  created_at: string;
};

export function audit(actorId: number | null, action: string, target?: string, details?: unknown) {
  db.prepare("INSERT INTO audit_log (actor_id, action, target, details) VALUES (?, ?, ?, ?)").run(
    actorId,
    action,
    target ?? null,
    details === undefined ? null : JSON.stringify(details),
  );
}
