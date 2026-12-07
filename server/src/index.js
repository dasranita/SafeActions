import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { openDb } from './db.js';
import { seed, DEFAULT_DB } from './seed.js';
import { createApp } from './app.js';
import { createLlm } from './agent/llm.js';
import { createDemoLlm } from './agent/demoLlm.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Load server/.env (KEY=value lines) without a dependency.
const envFile = path.resolve(here, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const db = openDb(process.env.DB_FILE || DEFAULT_DB);
if (seed(db)) console.log('First run: added demo users, jobs and candidates.');

// Real model if a key is set, otherwise the rule-based demo stand-in.
const llm = process.env.LLM_API_KEY ? createLlm() : createDemoLlm();
const app = createApp({ db, llm });

// After `npm run build`, serve the React app from the same port.
const dist = path.resolve(here, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Safe Actions API on http://localhost:${port}`);
  console.log(llm.demo ? 'Chatbot: DEMO MODE (no LLM_API_KEY) — simple commands only' : `Chatbot: ${llm.model}`);
});
