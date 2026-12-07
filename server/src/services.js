// The only two ways candidate data can change: moveStage() and
// updateCandidate(). Both the normal UI routes AND approved chatbot actions
// call these, so the permission and stage checks can never be skipped.
import { tx, audit } from './db.js';
import { isStage, canTransition, nextStages } from './stages.js';
import { assertCanEditCandidate, assertCanMoveStage, assertCanAssignJob } from './permissions.js';

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}
export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.status = 404;
  }
}

// Fields that can be edited. Stage is NOT here: it has its own rules.
export const EDITABLE_FIELDS = ['email', 'phone', 'job_id', 'notice_period_days', 'expected_salary', 'location', 'notes'];

export function getCandidate(db, id) {
  const c = db
    .prepare('SELECT c.*, j.title AS job_title, j.owner_id AS job_owner_id FROM candidates c LEFT JOIN jobs j ON j.id = c.job_id WHERE c.id = ?')
    .get(Number(id));
  if (!c) throw new NotFoundError(`Candidate #${id} not found`);
  return c;
}

export function listCandidates(db, { q } = {}) {
  const like = q ? `%${String(q).toLowerCase()}%` : null;
  return db
    .prepare(
      `SELECT c.*, j.title AS job_title, j.owner_id AS job_owner_id FROM candidates c LEFT JOIN jobs j ON j.id = c.job_id
       ${like ? 'WHERE LOWER(c.name) LIKE ? OR LOWER(IFNULL(c.email, \'\')) LIKE ?' : ''} ORDER BY c.id`,
    )
    .all(...(like ? [like, like] : []));
}

export function validateFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!EDITABLE_FIELDS.includes(k)) throw new ValidationError(`Field "${k}" cannot be changed`);
    if (v === '' || v == null) { out[k] = null; continue; }
    if (['notice_period_days', 'expected_salary', 'job_id'].includes(k)) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) throw new ValidationError(`${k} must be a whole number ≥ 0`);
      out[k] = n;
    } else if (k === 'email') {
      const e = String(v).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) throw new ValidationError('Invalid email');
      out[k] = e;
    } else out[k] = String(v).trim();
  }
  return out;
}

export function updateCandidate(db, user, id, fields, via = 'ui') {
  const current = getCandidate(db, id);
  assertCanEditCandidate(db, user, current);
  const data = validateFields(fields);
  if ('job_id' in data) assertCanAssignJob(db, user, data.job_id);
  const cols = Object.keys(data);
  if (!cols.length) return current;
  try {
    db.prepare(`UPDATE candidates SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(
      ...cols.map((k) => data[k]),
      current.id,
    );
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) throw new ValidationError('Another candidate already has that email');
    throw err;
  }
  audit(db, user.id, 'update_candidate', { id: current.id, fields: cols, via });
  return getCandidate(db, current.id);
}

export function moveStage(db, user, id, toStage, via = 'ui') {
  const current = getCandidate(db, id);
  if (!isStage(toStage)) throw new ValidationError(`Unknown stage "${toStage}"`);
  assertCanMoveStage(db, user, current, toStage);
  if (current.stage === toStage) return current;
  if (!canTransition(current.stage, toStage)) {
    const allowed = nextStages(current.stage);
    throw new ValidationError(`Can't move from ${current.stage} to ${toStage}. Allowed: ${allowed.length ? allowed.join(', ') : 'none (final stage)'}`);
  }
  return tx(db, () => {
    db.prepare("UPDATE candidates SET stage = ?, updated_at = datetime('now') WHERE id = ?").run(toStage, current.id);
    db.prepare('INSERT INTO stage_history (candidate_id, from_stage, to_stage, changed_by, via) VALUES (?, ?, ?, ?, ?)').run(
      current.id, current.stage, toStage, user.id, via,
    );
    audit(db, user.id, 'move_stage', { id: current.id, from: current.stage, to: toStage, via });
    return getCandidate(db, current.id);
  });
}
