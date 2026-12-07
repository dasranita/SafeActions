// Approve / reject changes the assistant proposed.
// Confirming re-runs the normal service functions, so the same permission
// and stage rules apply as if the user had clicked the button themselves —
// checked again *now*, not when the assistant proposed it.
import { moveStage, updateCandidate, getCandidate, NotFoundError } from './services.js';
import { PermissionError } from './permissions.js';
import { audit } from './db.js';

function load(db, user, id) {
  const a = db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(Number(id));
  if (!a) throw new NotFoundError(`Action #${id} not found`);
  if (a.user_id !== user.id) throw new PermissionError('You can only approve changes proposed in your own chat.');
  if (a.status !== 'pending') throw Object.assign(new Error(`Action #${id} is already ${a.status}.`), { status: 409 });
  return { ...a, payload: JSON.parse(a.payload) };
}

function finish(db, id, status, result) {
  db.prepare("UPDATE pending_actions SET status = ?, result = ?, decided_at = datetime('now') WHERE id = ?").run(status, result, id);
  return db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(id);
}

export function confirmAction(db, user, id) {
  const a = load(db, user, id);
  try {
    let candidate;
    if (a.type === 'stage_change') {
      candidate = moveStage(db, user, a.payload.candidate_id, a.payload.to_stage, 'assistant');
    } else if (a.type === 'candidate_update') {
      const fields = { ...a.payload.fields };
      if (a.payload.append_note) {
        const current = getCandidate(db, a.payload.candidate_id);
        fields.notes = [current.notes, a.payload.append_note].filter(Boolean).join(' | ');
      }
      candidate = updateCandidate(db, user, a.payload.candidate_id, fields, 'assistant');
    } else throw new Error(`Unknown action type ${a.type}`);
    audit(db, user.id, 'confirm_action', { action: a.id });
    return { action: finish(db, a.id, 'applied', 'Applied'), candidate };
  } catch (err) {
    // Record why it failed (e.g. permission revoked, stage changed meanwhile).
    finish(db, a.id, 'failed', err.message);
    throw err;
  }
}

export function rejectAction(db, user, id) {
  const a = load(db, user, id);
  audit(db, user.id, 'reject_action', { action: a.id });
  return { action: finish(db, a.id, 'rejected', 'Rejected by user') };
}
