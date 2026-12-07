// Tests for "03 Safe actions". The model is replaced by a scripted fake so
// the tests are fast, free and deterministic. What's tested is OUR code:
// proposals never change data, approval re-checks permissions, and only
// the person who asked can approve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { runAgent } from '../src/agent/agent.js';
import { confirmAction, rejectAction } from '../src/actions.js';
import { getCandidate } from '../src/services.js';
import { createDemoLlm, parseIntent } from '../src/agent/demoLlm.js';

const ADMIN = { id: 1, name: 'Asha (Admin)', role: 'admin' };
const RAVI = { id: 2, name: 'Ravi (Recruiter)', role: 'recruiter' }; // owns Backend + Frontend
const MEERA = { id: 3, name: 'Meera (Recruiter)', role: 'recruiter' }; // owns Data Analyst
const VIEWER = { id: 4, name: 'Vik (Viewer)', role: 'viewer' };

function freshDb() {
  const db = openDb(':memory:');
  seed(db);
  return db;
}
const idOf = (db, name) => db.prepare('SELECT id FROM candidates WHERE name = ?').get(name).id;
const pendingCount = (db) => db.prepare("SELECT COUNT(*) AS n FROM pending_actions WHERE status = 'pending'").get().n;

// Fake model: plays back tool calls, then a final sentence.
function scripted(steps) {
  let i = 0;
  return {
    model: 'fake',
    async chat() {
      const s = steps[i++];
      if (typeof s === 'string') return { role: 'assistant', content: s };
      return { role: 'assistant', content: null, tool_calls: s.map(([name, args], n) => ({ id: `c${i}${n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) };
    },
  };
}

test('a proposal changes NOTHING until it is approved', async () => {
  const db = freshDb();
  const rahul = idOf(db, 'Rahul Verma');
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_stage_change', { candidate_id: rahul, to_stage: 'offer' }]], 'Waiting for your approval.']), message: 'move rahul to offer' });

  assert.equal(out.actions.length, 1);
  assert.equal(getCandidate(db, rahul).stage, 'interview'); // unchanged

  confirmAction(db, RAVI, out.actions[0].id);
  assert.equal(getCandidate(db, rahul).stage, 'offer');
  assert.equal(db.prepare('SELECT via FROM stage_history WHERE candidate_id = ? ORDER BY id DESC').get(rahul).via, 'assistant');
});

test('a rejected proposal is never applied', async () => {
  const db = freshDb();
  const priya = idOf(db, 'Priya Sharma');
  const out = await runAgent({ db, user: ADMIN, llm: scripted([[['propose_candidate_update', { candidate_id: priya, fields: { notice_period_days: 45 } }]], 'Proposed.']), message: 'x' });
  rejectAction(db, ADMIN, out.actions[0].id);
  assert.equal(getCandidate(db, priya).notice_period_days, 0);
  assert.throws(() => confirmAction(db, ADMIN, out.actions[0].id), /already rejected/);
});

test('an action can only be approved once', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: ADMIN, llm: scripted([[['propose_candidate_update', { candidate_id: 1, append_note: 'hi' }]], 'ok']), message: 'x' });
  confirmAction(db, ADMIN, out.actions[0].id);
  assert.throws(() => confirmAction(db, ADMIN, out.actions[0].id), /already applied/);
});

test('recruiter cannot propose changes to another recruiter\'s candidate', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: MEERA, llm: scripted([[['propose_stage_change', { candidate_id: idOf(db, 'Rahul Verma'), to_stage: 'offer' }]], 'Not allowed.']), message: 'x' });
  assert.equal(out.actions.length, 0);
  assert.match(out.trace[0].error, /jobs they own/);
  assert.equal(pendingCount(db), 0);
});

test('recruiter cannot get a "hired" move through the chatbot', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_stage_change', { candidate_id: idOf(db, 'Ananya Iyer'), to_stage: 'hired' }]], 'Only admins.']), message: 'x' });
  assert.equal(out.actions.length, 0);
  assert.match(out.trace[0].error, /Only an admin/);
});

test('viewer cannot propose anything', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: VIEWER, llm: scripted([[['propose_candidate_update', { candidate_id: 1, append_note: 'x' }]], 'Read only.']), message: 'x' });
  assert.equal(out.actions.length, 0);
  assert.match(out.trace[0].error, /read-only/);
});

test('invalid stage jumps are refused before a proposal is made', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_stage_change', { candidate_id: idOf(db, 'Mohammed Faiz'), to_stage: 'offer' }]], 'Not allowed.']), message: 'x' });
  assert.equal(out.actions.length, 0);
  assert.match(out.trace[0].error, /allowed next stages are: screening/);
});

test('permissions are checked AGAIN at approval time', async () => {
  const db = freshDb();
  const rahul = idOf(db, 'Rahul Verma');
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_candidate_update', { candidate_id: rahul, append_note: 'Call back Monday' }]], 'Proposed.']), message: 'x' });
  db.prepare('UPDATE jobs SET owner_id = 3 WHERE id = 1').run(); // Ravi loses the job before approving

  assert.throws(() => confirmAction(db, RAVI, out.actions[0].id), /jobs you own/);
  assert.equal(db.prepare('SELECT status FROM pending_actions WHERE id = ?').get(out.actions[0].id).status, 'failed');
  assert.equal(getCandidate(db, rahul).notes, null);
});

test('stage changed by someone else in the meantime → approval fails safely', async () => {
  const db = freshDb();
  const rahul = idOf(db, 'Rahul Verma');
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_stage_change', { candidate_id: rahul, to_stage: 'offer' }]], 'ok']), message: 'x' });
  db.prepare("UPDATE candidates SET stage = 'rejected' WHERE id = ?").run(rahul);
  assert.throws(() => confirmAction(db, RAVI, out.actions[0].id), /Can't move from rejected to offer/);
  assert.equal(getCandidate(db, rahul).stage, 'rejected');
});

test('only the user who asked can approve', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: RAVI, llm: scripted([[['propose_candidate_update', { candidate_id: 1, append_note: 'x' }]], 'ok']), message: 'x' });
  assert.throws(() => confirmAction(db, ADMIN, out.actions[0].id), /your own chat/);
});

test('demo mode understands simple commands', () => {
  assert.deepEqual(parseIntent('move Rahul to offer'), { kind: 'stage', name: 'Rahul', stage: 'offer', reason: undefined });
  assert.equal(parseIntent('mark Priya Sharma as hired').stage, 'hired');
  assert.equal(parseIntent('reject Faiz').stage, 'rejected');
  assert.deepEqual(parseIntent('add note to Sneha: call back Monday'), { kind: 'note', name: 'Sneha', note: 'call back Monday' });
  assert.deepEqual(parseIntent('set notice of Divya to 30').fields, { notice_period_days: 30 });
  assert.deepEqual(parseIntent('set salary of Rahul to 15 lpa').fields, { expected_salary: 1500000 });
  assert.equal(parseIntent('what is the weather'), null);
});

test('demo mode runs the full flow through the real tools', async () => {
  const db = freshDb();
  const out = await runAgent({ db, user: RAVI, llm: createDemoLlm(), message: 'move Rahul to offer' });
  assert.equal(out.actions.length, 1);
  assert.match(out.answer, /Nothing has changed yet/);
  const denied = await runAgent({ db, user: RAVI, llm: createDemoLlm(), message: 'mark Ananya as hired' });
  assert.equal(denied.actions.length, 0);
  assert.match(denied.answer, /Only an admin/);
});

test('over HTTP: chat → someone else cannot confirm → owner confirms', async () => {
  const db = freshDb();
  const app = createApp({ db, llm: createDemoLlm() });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, url, uid, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-User-Id': String(uid) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try {
    const chat = await call('POST', '/chat', 2, { message: 'add note to Rahul: prefers hybrid' });
    const id = chat.body.actions[0].id;
    assert.equal((await call('POST', `/actions/${id}/confirm`, 4)).status, 403);
    const ok = await call('POST', `/actions/${id}/confirm`, 2);
    assert.equal(ok.status, 200);
    assert.match(ok.body.candidate.notes, /prefers hybrid/);
    // direct (non-chat) route enforces the same rules
    assert.equal((await call('POST', `/candidates/${idOf(db, 'Rahul Verma')}/stage`, 3, { stage: 'offer' })).status, 403);
    assert.equal((await call('GET', '/candidates', 3)).body.find((c) => c.name === 'Rahul Verma').can_edit, false);
  } finally {
    server.close();
  }
});
