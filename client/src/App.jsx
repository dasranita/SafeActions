import { useCallback, useEffect, useState } from 'react';
import { api, getUserId, setUserId, inr, days } from './api.js';
import Chat from './Chat.jsx';

const RULES = {
  admin: 'Can change any candidate, including marking them hired.',
  recruiter: 'Can change candidates on jobs they own. Cannot mark anyone hired.',
  viewer: 'Read only. Cannot change anything.',
};

export default function App() {
  const [users, setUsers] = useState([]);
  const [me, setMe] = useState(null);
  const [health, setHealth] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [actions, setActions] = useState([]);
  const [audit, setAudit] = useState([]);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api.get('/users').then(setUsers);
    api.get('/health').then(setHealth);
  }, []);

  useEffect(() => {
    api.get('/me').then(setMe).catch(() => setUserId(2));
    api.get('/candidates').then(setCandidates);
    api.get('/actions').then(setActions);
    api.get('/audit').then(setAudit);
  }, [version]);

  if (!me) return <div className="boot">Loading…</div>;

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="logo">✓</span> Safe Actions <span className="sub">· HireTrack part 03</span></div>
        <div className="top-right">
          <label className="who">
            Signed in as
            <select value={getUserId()} onChange={(e) => { setUserId(e.target.value); refresh(); }}>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <span className={`role role-${me.role}`}>{me.role}</span>
        </div>
      </header>

      <main className="main">
        <section className="left">
          <div className="rule"><b>Your permissions:</b> {RULES[me.role]}</div>

          <h2>Candidates</h2>
          <table className="table">
            <thead>
              <tr><th>#</th><th>Name</th><th>Job (owner)</th><th>Stage</th><th>Notice</th><th>Expected</th><th>Notes</th><th>You can…</th></tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id} className={c.can_edit ? '' : 'locked'}>
                  <td className="muted">{c.id}</td>
                  <td className="strong">{c.name}</td>
                  <td>{c.job_title} <span className="muted small">({users.find((u) => u.id === c.job_owner_id)?.name.split(' ')[0]})</span></td>
                  <td><span className={`badge st-${c.stage}`}>{c.stage}</span></td>
                  <td>{days(c.notice_period_days)}</td>
                  <td>{inr(c.expected_salary)}</td>
                  <td className="notes small">{c.notes || <span className="muted">—</span>}</td>
                  <td className="small">
                    {c.can_edit
                      ? <span className="ok">edit · move to {c.next_stages.join(', ') || '—'}</span>
                      : <span className="muted">🔒 view only</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="two">
            <div>
              <h2>Your chatbot proposals</h2>
              <ul className="log">
                {actions.map((a) => (
                  <li key={a.id}>
                    <span className={`status s-${a.status}`}>{a.status}</span> {a.summary}
                    {a.status === 'failed' && <div className="small err">{a.result}</div>}
                  </li>
                ))}
                {!actions.length && <li className="muted">None yet. Ask the chatbot to change something.</li>}
              </ul>
            </div>
            <div>
              <h2>Audit log</h2>
              <ul className="log">
                {audit.map((a) => (
                  <li key={a.id} className="small">
                    <span className="muted">{new Date(a.at.replace(' ', 'T') + 'Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> <b>{a.user_name?.split(' ')[0]}</b> {a.action.replace('_', ' ')}{' '}
                    <span className="muted">{a.detail}</span>
                  </li>
                ))}
                {!audit.length && <li className="muted">No changes yet.</li>}
              </ul>
            </div>
          </div>
        </section>

        <Chat key={me.id} me={me} health={health} onChange={refresh} />
      </main>
    </div>
  );
}
