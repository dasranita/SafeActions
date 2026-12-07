// Tools the chatbot can call.
//
//   READ tools     – look at live data (so the bot knows who "Rahul" is).
//   PROPOSE tools  – only save a row in pending_actions. They NEVER change a
//                    candidate. The user approves or rejects it in the UI.
//
// Propose tools pre-check permissions so the bot can explain a "no" right
// away. The real check runs again when the user approves (actions.js).
import { listCandidates, getCandidate, validateFields, EDITABLE_FIELDS } from '../services.js';
import { STAGES, canTransition, nextStages } from '../stages.js';
import { canEditCandidate } from '../permissions.js';

const brief = (c) => ({
  id: c.id,
  name: c.name,
  job: c.job_title,
  stage: c.stage,
  allowed_next_stages: nextStages(c.stage),
  notice_period_days: c.notice_period_days,
  expected_salary_inr: c.expected_salary,
  location: c.location,
  notes: c.notes,
});

export const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'find_candidates',
      description: 'Look up candidates by name or email (leave q empty to list all). Use this to get the candidate id before proposing a change.',
      parameters: { type: 'object', properties: { q: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_stage_change',
      description: 'Propose moving a candidate to another hiring stage. Does NOT apply it — the user must approve it.',
      parameters: {
        type: 'object',
        properties: {
          candidate_id: { type: 'integer' },
          to_stage: { type: 'string', enum: STAGES },
          reason: { type: 'string' },
        },
        required: ['candidate_id', 'to_stage'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_candidate_update',
      description: 'Propose changing candidate fields and/or adding a note. Does NOT apply it — the user must approve it.',
      parameters: {
        type: 'object',
        properties: {
          candidate_id: { type: 'integer' },
          fields: {
            type: 'object',
            properties: {
              notice_period_days: { type: 'integer' },
              expected_salary: { type: 'integer', description: 'Annual INR' },
              location: { type: 'string' },
              phone: { type: 'string' },
              email: { type: 'string' },
            },
          },
          append_note: { type: 'string', description: 'Text to add to the notes' },
          reason: { type: 'string' },
        },
        required: ['candidate_id'],
      },
    },
  },
];

function saveProposal(db, user, type, payload, summary) {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO pending_actions (user_id, type, payload, summary) VALUES (?, ?, ?, ?)')
    .run(user.id, type, JSON.stringify(payload), summary);
  return { id: Number(lastInsertRowid), type, summary, payload, status: 'pending' };
}

const refuse = (msg) => ({ result: { error: `${msg} Do not retry or look for a workaround.` } });

export function makeTools(db, user) {
  return {
    find_candidates({ q }) {
      const rows = listCandidates(db, { q });
      return { result: { count: rows.length, candidates: rows.map(brief) } };
    },

    propose_stage_change({ candidate_id, to_stage, reason }) {
      const c = getCandidate(db, candidate_id);
      if (!canEditCandidate(db, user, c)) {
        return refuse(user.role === 'viewer' ? `${user.name} has read-only access.` : `${user.name} can only change candidates on jobs they own; ${c.name} is on ${c.job_title}.`);
      }
      if (to_stage === 'hired' && user.role !== 'admin') return refuse('Only an admin can mark a candidate as hired.');
      if (!STAGES.includes(to_stage)) return { result: { error: `Unknown stage ${to_stage}.` } };
      if (!canTransition(c.stage, to_stage)) {
        return { result: { error: `${c.name} is in ${c.stage}; allowed next stages are: ${nextStages(c.stage).join(', ') || 'none'}.` } };
      }
      const action = saveProposal(db, user, 'stage_change', { candidate_id: c.id, to_stage, reason: reason || null },
        `Move ${c.name} (#${c.id}) from ${c.stage} → ${to_stage}${reason ? ` — ${reason}` : ''}`);
      return { result: { proposed: true, action_id: action.id, summary: action.summary, note: 'Waiting for the user to approve. Nothing has changed yet.' }, action };
    },

    propose_candidate_update({ candidate_id, fields = {}, append_note, reason }) {
      const c = getCandidate(db, candidate_id);
      if (!canEditCandidate(db, user, c)) {
        return refuse(user.role === 'viewer' ? `${user.name} has read-only access.` : `${user.name} can only change candidates on jobs they own; ${c.name} is on ${c.job_title}.`);
      }
      const wanted = Object.fromEntries(Object.entries(fields).filter(([k, v]) => EDITABLE_FIELDS.includes(k) && k !== 'notes' && v !== undefined));
      let clean;
      try { clean = validateFields(wanted); } catch (err) { return { result: { error: err.message } }; }
      if (!Object.keys(clean).length && !append_note) return { result: { error: 'Nothing to change.' } };
      const parts = Object.entries(clean).map(([k, v]) => `${k}: ${c[k] ?? '—'} → ${v}`);
      if (append_note) parts.push(`add note "${append_note}"`);
      const action = saveProposal(db, user, 'candidate_update', { candidate_id: c.id, fields: clean, append_note: append_note || null, reason: reason || null },
        `Update ${c.name} (#${c.id}): ${parts.join('; ')}`);
      return { result: { proposed: true, action_id: action.id, summary: action.summary, note: 'Waiting for the user to approve. Nothing has changed yet.' }, action };
    },
  };
}
