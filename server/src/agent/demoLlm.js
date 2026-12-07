// DEMO MODE — used only when no LLM_API_KEY is set.
//
// A tiny rule-based stand-in for the language model. It speaks the same
// "tool calling" format as a real model, so the SAME agent loop, tools,
// permission checks and approve/reject flow run as with Groq/OpenAI. Only
// the language understanding is simplified. Understands, for example:
//   move Rahul to offer          mark Priya as hired       reject Faiz
//   add note to Sneha: call back Monday
//   set notice of Divya to 30    set salary of Rahul to 15 lpa
//   who can I edit?

const STAGE_WORDS = { hire: 'hired', hired: 'hired', reject: 'rejected', rejected: 'rejected', withdraw: 'withdrawn', withdrawn: 'withdrawn' };

export function parseIntent(text) {
  const t = text.trim().replace(/[.!?]+$/, '');
  let m;
  if ((m = t.match(/^(?:please\s+)?(?:move|advance|put)\s+(.+?)\s+(?:to|into)\s+(?:the\s+)?(applied|screening|interview|offer|hired|rejected|withdrawn)(?:\s+stage)?\b(?:\s*[-—,:]\s*(.+))?/i))) {
    return { kind: 'stage', name: m[1], stage: m[2].toLowerCase(), reason: m[3] };
  }
  if ((m = t.match(/^(?:please\s+)?mark\s+(.+?)\s+as\s+(applied|screening|interview|offer|hired|rejected|withdrawn)\b(?:\s*[-—,:]\s*(.+))?/i))) {
    return { kind: 'stage', name: m[1], stage: m[2].toLowerCase(), reason: m[3] };
  }
  if ((m = t.match(/^(?:please\s+)?(hire|reject|withdraw)\s+(.+?)(?:\s*[-—,:]\s*(.+))?$/i))) {
    return { kind: 'stage', name: m[2], stage: STAGE_WORDS[m[1].toLowerCase()], reason: m[3] };
  }
  if ((m = t.match(/^(?:please\s+)?(?:add\s+(?:a\s+)?note\s+(?:to|for|on)|note\s+(?:for|on))\s+(.+?)\s*[:\-—]\s*(.+)$/i))) {
    return { kind: 'note', name: m[1], note: m[2] };
  }
  if ((m = t.match(/^(?:please\s+)?(?:set|change|update)\s+(?:the\s+)?notice(?:\s+period)?\s+(?:of|for)\s+(.+?)\s+to\s+(\d+)/i))) {
    return { kind: 'field', name: m[1], fields: { notice_period_days: Number(m[2]) } };
  }
  if ((m = t.match(/^(?:please\s+)?(?:set|change|update)\s+(?:the\s+)?(?:expected\s+)?(?:salary|ctc)\s+(?:of|for)\s+(.+?)\s+to\s+([\d.,]+)\s*(lpa|l|lakhs?)?/i))) {
    const n = Number(m[2].replace(/,/g, ''));
    return { kind: 'field', name: m[1], fields: { expected_salary: Math.round(m[3] ? n * 100000 : n) } };
  }
  if ((m = t.match(/^(?:please\s+)?(?:set|change|update)\s+(?:the\s+)?(?:location|city)\s+(?:of|for)\s+(.+?)\s+to\s+(.+)$/i))) {
    return { kind: 'field', name: m[1], fields: { location: m[2] } };
  }
  if (/\b(list|show|who)\b.*\b(candidates|edit|change|can i)\b/i.test(t)) return { kind: 'list' };
  return null;
}

const HELP = `I'm running in demo mode (no LLM_API_KEY set), so I understand simple commands like:
• move Rahul to offer
• mark Priya as hired
• add note to Sneha: call back Monday
• set notice of Divya to 30
• set salary of Rahul to 15 lpa
• list candidates
Add a Groq or OpenAI key in server/.env for free-form chat.`;

const call = (name, args) => ({
  role: 'assistant',
  content: null,
  tool_calls: [{ id: `demo_${name}_${Date.now()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});
const say = (content) => ({ role: 'assistant', content });

export function createDemoLlm() {
  return {
    configured: true,
    demo: true,
    model: 'demo (rule-based)',
    async chat({ messages, user }) {
      const lastUser = messages.map((m, i) => [m, i]).filter(([m]) => m.role === 'user').at(-1);
      const intent = parseIntent(lastUser[0].content);
      const toolResults = messages.slice(lastUser[1] + 1).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));

      if (!intent) return say(HELP);

      if (intent.kind === 'list') {
        if (!toolResults.length) return call('find_candidates', {});
        const { candidates } = toolResults[0];
        return say(
          `Here are the candidates (you are ${user.name}):\n` +
            candidates.map((c) => `• #${c.id} ${c.name} — ${c.job}, ${c.stage}`).join('\n') +
            `\n\nRecruiters can change candidates on their own jobs; only admins can hire; viewers can't change anything.`,
        );
      }

      // Step 1: find the candidate.
      if (toolResults.length === 0) return call('find_candidates', { q: intent.name });

      // Step 2: propose the change.
      if (toolResults.length === 1) {
        const { candidates } = toolResults[0];
        if (!candidates.length) return say(`I couldn't find a candidate called "${intent.name}".`);
        if (candidates.length > 1) return say(`More than one candidate matches "${intent.name}": ${candidates.map((c) => c.name).join(', ')}. Which one?`);
        const c = candidates[0];
        if (intent.kind === 'stage') return call('propose_stage_change', { candidate_id: c.id, to_stage: intent.stage, reason: intent.reason });
        if (intent.kind === 'note') return call('propose_candidate_update', { candidate_id: c.id, append_note: intent.note });
        return call('propose_candidate_update', { candidate_id: c.id, fields: intent.fields });
      }

      // Step 3: explain the outcome.
      const r = toolResults[1];
      if (r.error) return say(`I can't do that: ${r.error.replace(/ Do not retry.*$/, '')}`);
      return say(`I've prepared this change: ${r.summary}\n\nNothing has changed yet — approve or reject it below.`);
    },
  };
}
