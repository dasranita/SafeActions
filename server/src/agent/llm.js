// Minimal client for any OpenAI-compatible chat completions API with tool
// calling: Groq (default, free tier), OpenAI, OpenRouter, a local Ollama...
// Plain fetch — no SDK — so it's obvious what is sent.

export function createLlm({
  apiKey = process.env.LLM_API_KEY,
  baseUrl = process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1',
  model = process.env.LLM_MODEL || 'openai/gpt-oss-120b',
} = {}) {
  return {
    configured: Boolean(apiKey),
    model,
    async chat({ messages, tools }) {
      if (!apiKey) {
        throw Object.assign(new Error('The assistant is not configured: set LLM_API_KEY in server/.env (a free Groq key works).'), { status: 503 });
      }
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', temperature: 0 }),
      });
      if (!res.ok) {
        const body = await res.text();
        let hint = '';
        if (res.status === 401) hint = ' Check LLM_API_KEY (Groq keys start with gsk_; an OpenAI sk- key needs LLM_BASE_URL=https://api.openai.com/v1).';
        if (res.status === 404) hint = ` Model "${model}" isn't available on ${baseUrl}. Set LLM_MODEL in server/.env to a model your provider lists (Groq: openai/gpt-oss-120b).`;
        if (res.status === 429) hint = ' Rate limit reached — wait a minute and try again.';
        console.error(`LLM API error ${res.status}: ${body.slice(0, 500)}`);
        throw Object.assign(new Error(`Assistant error (${res.status}).${hint}`), { status: 502 });
      }
      const data = await res.json();
      return data.choices[0].message; // { role, content, tool_calls? }
    },
  };
}
