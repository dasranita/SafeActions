// Demo data: one user per role, two recruiters who each own jobs, and
// a few candidates spread across those jobs so permissions are visible.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

export const DEFAULT_DB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'safe-actions.db');

export function seed(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;

  const users = [
    [1, 'Asha (Admin)', 'admin'],
    [2, 'Ravi (Recruiter)', 'recruiter'],
    [3, 'Meera (Recruiter)', 'recruiter'],
    [4, 'Vik (Viewer)', 'viewer'],
  ];
  users.forEach((u) => db.prepare('INSERT INTO users (id, name, role) VALUES (?, ?, ?)').run(...u));

  const jobs = [
    [1, 'Backend Engineer', 2], // Ravi
    [2, 'Frontend Developer', 2], // Ravi
    [3, 'Data Analyst', 3], // Meera
  ];
  jobs.forEach((j) => db.prepare('INSERT INTO jobs (id, title, owner_id) VALUES (?, ?, ?)').run(...j));

  const candidates = [
    // name, email, phone, job, stage, notice, salary, location
    ['Priya Sharma', 'priya.sharma@gmail.com', '+919876543210', 1, 'interview', 0, 1200000, 'Bengaluru'],
    ['Rahul Verma', 'rahul.verma@outlook.com', '+919876543211', 1, 'interview', 14, 1400000, 'Bengaluru'],
    ['Ananya Iyer', 'ananya.iyer@yahoo.in', '+919876543212', 2, 'offer', 30, 1800000, 'Bengaluru'],
    ['Mohammed Faiz', null, '+919876543213', 2, 'applied', 30, 600000, 'Kolkata'],
    ['Sneha Das', 'sneha.das@gmail.com', '+919876543214', 3, 'screening', 60, 850000, 'Kolkata'],
    ['Divya Reddy', 'divya.reddy@gmail.com', '+919876543218', 3, 'screening', 14, 750000, 'Hyderabad'],
  ];
  const ins = db.prepare(
    'INSERT INTO candidates (name, email, phone, job_id, stage, notice_period_days, expected_salary, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const hist = db.prepare("INSERT INTO stage_history (candidate_id, from_stage, to_stage, changed_by, via) VALUES (?, NULL, ?, 1, 'seed')");
  for (const c of candidates) {
    const { lastInsertRowid } = ins.run(...c);
    hist.run(lastInsertRowid, c[4]);
  }
  return true;
}

// `npm run seed` → wipe and re-seed
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.env.DB_FILE || DEFAULT_DB;
  fs.rmSync(file, { force: true });
  seed(openDb(file));
  console.log(`Reset ${file}`);
}
