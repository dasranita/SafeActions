// SQLite through Node's built-in driver (node:sqlite, Node >= 22.13).
// No native build step and no database server to install.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  role  TEXT NOT NULL CHECK (role IN ('admin', 'recruiter', 'viewer'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id        INTEGER PRIMARY KEY,
  title     TEXT NOT NULL,
  owner_id  INTEGER REFERENCES users(id)   -- the recruiter responsible for this job
);

CREATE TABLE IF NOT EXISTS candidates (
  id                 INTEGER PRIMARY KEY,
  name               TEXT NOT NULL,
  email              TEXT UNIQUE,
  phone              TEXT,
  job_id             INTEGER REFERENCES jobs(id),
  stage              TEXT NOT NULL DEFAULT 'applied',
  notice_period_days INTEGER,
  expected_salary    INTEGER,
  location           TEXT,
  notes              TEXT,
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stage_history (
  id            INTEGER PRIMARY KEY,
  candidate_id  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  from_stage    TEXT,
  to_stage      TEXT NOT NULL,
  changed_by    INTEGER REFERENCES users(id),
  via           TEXT NOT NULL DEFAULT 'ui',       -- 'ui' or 'assistant'
  changed_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Changes the chatbot has PROPOSED. Nothing here touches candidate data
-- until the same user approves it via POST /api/actions/:id/confirm.
CREATE TABLE IF NOT EXISTS pending_actions (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  type        TEXT NOT NULL,                     -- 'stage_change' | 'candidate_update'
  payload     TEXT NOT NULL,                     -- JSON
  summary     TEXT NOT NULL,                     -- human-readable, shown on the card
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'rejected', 'failed')),
  result      TEXT,                              -- why it failed, if it did
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at  TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id       INTEGER PRIMARY KEY,
  user_id  INTEGER,
  action   TEXT NOT NULL,
  detail   TEXT,
  at       TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function audit(db, userId, action, detail) {
  db.prepare('INSERT INTO audit_log (user_id, action, detail) VALUES (?, ?, ?)').run(
    userId ?? null,
    action,
    detail == null ? null : JSON.stringify(detail),
  );
}
