// The chatbot loop: ask the model, run the tools it calls, repeat until it
// answers in plain text. Any proposals created along the way are returned
// so the UI can show Approve / Reject cards.
import { TOOL_SCHEMAS, makeTools } from './tools.js';

const MAX_STEPS = 6;

function systemPrompt(user) {
  return `You are the recruiting assistant in a hiring tracker.
You are talking to ${user.name} (role: ${user.role}).

Rules:
1. To change anything, call propose_stage_change or propose_candidate_update. These DO NOT change data:
   they create a request the user must approve. Always say the change is waiting for approval. Never claim it was done.
2. Use find_candidates first to get the right candidate id. If several match, ask which one.
3. If a tool returns a permission error, explain it plainly and stop. Do not try another way.
4. Only use facts from tool results. If you don't know, say so.
5. Be brief.`;
}

export async function runAgent({ db, user, llm, history = [], message }) {
  const tools = makeTools(db, user);
  const actions = [];
  const trace = [];
  const messages = [
    { role: 'system', content: systemPrompt(user) },
    ...history.slice(-10).map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) })),
    { role: 'user', content: message },
  ];

  for (let step = 0; step < MAX_STEPS; step++) {
    const reply = await llm.chat({ messages, tools: TOOL_SCHEMAS, user });
    messages.push({ role: 'assistant', content: reply.content ?? '', ...(reply.tool_calls?.length ? { tool_calls: reply.tool_calls } : {}) });

    if (!reply.tool_calls?.length) {
      return { answer: (reply.content || '').trim() || "I don't know.", actions, trace };
    }

    for (const call of reply.tool_calls) {
      const name = call.function?.name;
      let args = {};
      let output;
      try {
        args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
        if (!tools[name]) throw new Error(`Unknown tool ${name}`);
        const r = tools[name](args);
        if (r.action) actions.push(r.action);
        output = r.result;
      } catch (err) {
        output = { error: err.message };
      }
      trace.push({ tool: name, args, ok: !output?.error, error: output?.error });
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(output) });
    }
  }
  return { answer: 'I stopped after too many steps. Please rephrase.', actions, trace };
}
