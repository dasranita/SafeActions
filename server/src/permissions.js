// "Only what the user may change": every rule lives here. The REST routes
// AND approved chatbot actions both go through these checks, so the chatbot
// can never do more than the user could do by clicking buttons.
//
//   admin     – can change any candidate, including marking them hired
//   recruiter – can change candidates on jobs THEY OWN; cannot mark hired
//   viewer    – read only

export class PermissionError extends Error {
  constructor(message) {
    super(message);
    this.status = 403;
  }
}

export function getUser(db, id) {
  if (!id) return null;
  return db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(Number(id)) || null;
}

function jobOwner(db, jobId) {
  if (jobId == null) return null;
  return db.prepare('SELECT owner_id FROM jobs WHERE id = ?').get(jobId)?.owner_id ?? null;
}

export function canEditCandidate(db, user, candidate) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'recruiter') return false;
  if (candidate.job_id == null) return true; // unassigned: any recruiter
  return jobOwner(db, candidate.job_id) === user.id;
}

export function canMoveTo(db, user, candidate, toStage) {
  if (!canEditCandidate(db, user, candidate)) return false;
  return toStage !== 'hired' || user.role === 'admin';
}

export function assertCanEditCandidate(db, user, candidate) {
  if (!canEditCandidate(db, user, candidate)) {
    throw new PermissionError(
      user?.role === 'viewer'
        ? 'Viewers have read-only access.'
        : `You can only change candidates on jobs you own (candidate #${candidate.id}).`,
    );
  }
}

export function assertCanMoveStage(db, user, candidate, toStage) {
  assertCanEditCandidate(db, user, candidate);
  if (toStage === 'hired' && user.role !== 'admin') {
    throw new PermissionError('Only an admin can mark a candidate as hired.');
  }
}

export function assertCanAssignJob(db, user, jobId) {
  if (user.role === 'admin' || jobId == null) return;
  if (jobOwner(db, jobId) !== user.id) {
    throw new PermissionError(`You can only move candidates to jobs you own (job #${jobId}).`);
  }
}
