import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const SUGGESTIONS = {
  admin: ['Mark Ananya as hired', 'Move Sneha to interview', 'Set notice of Divya to 30'],
  recruiter: ['Move Rahul to offer — cleared manager round', 'Mark Ananya as hired', 'Add note to Sneha: call back Monday', 'Set salary of Priya to 13 lpa'],
  viewer: ['Move Rahul to offer', 'List candidates'],
};

// The Approve / Reject card. Nothing changes until Approve is pressed, and
// the server checks permissions again when it is.
function ActionCard({ action, onDecided }) {
  const [state, setState] = useState(action.status);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const decide = async (verb) => {
    setBusy(true);
    try {
      await api.post(`/actions/${action.id}/${verb}`);
      setState(verb === 'confirm' ? 'applied' : 'rejected');
    } catch (e) {
      setState('failed');
      setMsg(e.message);
    } finally {
      setBusy(false);
      onDecided();
    }
  };

  return (
    <div className={`action action-${state}`}>
      <div className="action-title">Proposed change · needs your approval</div>
      <div>{action.summary}</div>
      {state === 'pending' ? (
        <div className="row">
          <button className="btn primary small" disabled={busy} onClick={() => decide('confirm')}>Approve</button>
          <button className="btn small" disabled={busy} onClick={() => decide('reject')}>Reject</button>
          <span className="muted small">Nothing has changed yet.</span>
        </div>
      ) : (
        <div className="action-state">
          {state === 'applied' && '✓ Applied'}
          {state === 'rejected' && 'Rejected: nothing changed'}
          {state === 'failed' && `✕ Not applied: ${msg}`}
        </div>
      )}
    </div>
  );
}

export default function Chat({ me, health, onChange }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || busy) return;
    setInput('');
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((m) => [...m, { role: 'user', content: message }]);
    setBusy(true);
    try {
      const r = await api.post('/chat', { message, history });
      setMessages((m) => [...m, { role: 'assistant', content: r.answer, actions: r.actions, trace: r.trace }]);
      if (r.actions.length) onChange();
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="chat">
      <div className="chat-head">
        <b>Assistant</b>
        <span className="muted small">acting as {me.name}</span>
      </div>
      {health?.demo && (
        <div className="banner">Demo mode: no API key, so I understand simple commands only. Add <code>LLM_API_KEY</code> in <code>server/.env</code> for free-form chat.</div>
      )}

      <div className="chat-body">
        {!messages.length && (
          <div className="suggest">
            <p className="muted small">Try:</p>
            {SUGGESTIONS[me.role].map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {messages.map((m, i) => (
          m.role === 'user' ? (
            <div key={i} className="msg user">{m.content}</div>
          ) : (
            <div key={i} className={`msg bot ${m.error ? 'error' : ''}`}>
              <div className="text">{m.content}</div>
              {m.actions?.map((a) => <ActionCard key={a.id} action={a} onDecided={onChange} />)}
              {m.trace?.length > 0 && (
                <details className="trace">
                  <summary>{m.trace.length} tool call{m.trace.length > 1 ? 's' : ''}</summary>
                  {m.trace.map((t, n) => (
                    <div key={n}><code>{t.tool}({JSON.stringify(t.args)})</code>{t.ok ? '' : <span className="err"> ✕ {t.error}</span>}</div>
                  ))}
                </details>
              )}
            </div>
          )
        ))}
        {busy && <div className="msg bot muted">Thinking…</div>}
        <div ref={end} />
      </div>

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. move Rahul to offer" />
        <button className="btn primary" disabled={busy || !input.trim()}>Send</button>
      </form>
    </aside>
  );
}
