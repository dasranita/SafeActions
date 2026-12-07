import express from 'express';
import { getUser, canEditCandidate, canMoveTo } from './permissions.js';
import { STAGES, nextStages } from './stages.js';
import { listCandidates, getCandidate, moveStage, updateCandidate, ValidationError } from './services.js';
import { runAgent } from './agent/agent.js';
import { confirmAction, rejectAction } from './actions.js';

/** db and llm are passed in so tests can use an in-memory DB and a fake model. */
export function createApp({ db, llm }) {
  const app = express();
  app.use(express.json());

  // Demo "login": the UI sends the chosen user as X-User-Id. Every write is
  // checked against THIS user's role on the server — never trust the UI.
  app.use('/api', (req, res, next) => {
    req.user = getUser(db, req.get('X-User-Id'));
    if (!req.user && !['/users', '/health'].includes(req.path)) return res.status(401).json({ error: 'Pick a user first.' });
    next();
  });

  const h = (fn) => async (req, res, next) => {
    try {
      res.json(await fn(req, res));
    } catch (err) {
      next(err);
    }
  };

  app.get('/api/health', h(() => ({ ok: true, model: llm.model, demo: Boolean(llm.demo) })));
  app.get('/api/users', h(() => db.prepare('SELECT id, name, role FROM users ORDER BY id').all()));
  app.get('/api/me', h((req) => req.user));
  app.get('/api/stages', h(() => STAGES));

  // Candidates, with what THIS user is allowed to do to each one, so the
  // UI can show it. (The server still checks again on every change.)
  app.get('/api/candidates', h((req) =>
    listCandidates(db).map((c) => ({
      ...c,
      can_edit: canEditCandidate(db, req.user, c),
      next_stages: nextStages(c.stage).filter((s) => canMoveTo(db, req.user, c, s)),
    })),
  ));
  app.get('/api/candidates/:id/history', h((req) =>
    db.prepare('SELECT s.*, u.name AS changed_by_name FROM stage_history s LEFT JOIN users u ON u.id = s.changed_by WHERE candidate_id = ? ORDER BY s.id')
      .all(getCandidate(db, req.params.id).id),
  ));

  // Normal (non-chatbot) changes — same services, same checks.
  app.post('/api/candidates/:id/stage', h((req) => moveStage(db, req.user, req.params.id, req.body.stage)));
  app.patch('/api/candidates/:id', h((req) => updateCandidate(db, req.user, req.params.id, req.body)));

  // Chatbot
  app.post('/api/chat', h((req) => {
    const message = String(req.body.message || '').trim();
    if (!message) throw new ValidationError('Message is required');
    return runAgent({ db, user: req.user, llm, history: Array.isArray(req.body.history) ? req.body.history : [], message });
  }));

  // Safe actions: list / approve / reject the chatbot's proposals
  app.get('/api/actions', h((req) =>
    db.prepare('SELECT * FROM pending_actions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id)
      .map((a) => ({ ...a, payload: JSON.parse(a.payload) })),
  ));
  app.post('/api/actions/:id/confirm', h((req) => confirmAction(db, req.user, req.params.id)));
  app.post('/api/actions/:id/reject', h((req) => rejectAction(db, req.user, req.params.id)));

  app.get('/api/audit', h(() =>
    db.prepare('SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 30').all(),
  ));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : err.message });
  });
  return app;
}
