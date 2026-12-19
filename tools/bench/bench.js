#!/usr/bin/env node
// Jarvis benchmark: sends Jarvis's real prompt with each test request to a model and checks the reply.
// Works with any OpenAI-compatible chat endpoint (Groq, OpenRouter, LM Studio, Gemini, Ollama's /v1)
// and with Ollama's native /api/chat (lets us set the context size).
//
//   node tools/bench/bench.js --url http://localhost:11434/api/chat --model gemma4:26b
//   GROQ_API_KEY=... node tools/bench/bench.js --url https://api.groq.com/openai/v1/chat/completions --model qwen/qwen3.8-27b --key-env GROQ_API_KEY
//
// Options: --prompt src/prompt.txt (default), --only 1-10 (case numbers), --ctx 16384 (Ollama), --delay 0 (ms between requests)
// Results go to tools/bench/results/<model>.json and a summary is printed.
const fs = require('fs');
const path = require('path');
const { CONTEXT, CASES } = require('./cases');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
if (!args.url || !args.model) { console.error('usage: bench.js --url URL --model MODEL [--key-env VAR] [--prompt FILE] [--only 1-10] [--ctx N] [--delay MS]'); process.exit(2); }
const root = path.join(__dirname, '..', '..');
const promptFile = args.prompt || path.join(root, 'src', 'prompt.txt');
const PROMPT = fs.readFileSync(promptFile, 'utf8').replace(/\r\n/g, '\n').trimEnd();
const key = args['key-env'] ? process.env[args['key-env']] : '';
const native = /\/api\/chat\/?$/.test(args.url);
const delay = +(args.delay || 0);
let pick = CASES.map((c, i) => i + 1);
if (args.only) { const [a, b] = args.only.split('-').map(Number); pick = pick.filter(n => n >= a && n <= (b || a)); }

const fill = (c) => PROMPT.replace(/\[(\w+)\]/g, (_, k) => {
  if (k === 'Dictated') return ' ' + c.said;
  if (k === 'History') return c.history || '';
  if (!(k in CONTEXT)) throw new Error('unknown placeholder ' + k);
  return CONTEXT[k];
});

async function ask(prompt) {
  const messages = [{ role: 'user', content: prompt }];
  const body = native
    ? { model: args.model, messages, stream: false, format: 'json', think: false, options: { num_ctx: +(args.ctx || 16384), temperature: 0 } }
    : { model: args.model, messages, temperature: 0, response_format: { type: 'json_object' } };
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  const t = Date.now();
  const r = await fetch(args.url, { method: 'POST', headers, body: JSON.stringify(body) });
  const raw = await r.text();
  const ms = Date.now() - t;
  if (!r.ok) return { ms, error: 'HTTP ' + r.status + ': ' + raw.slice(0, 300) };
  const j = JSON.parse(raw);
  const text = native ? j.message?.content : j.choices?.[0]?.message?.content;
  const tokens = native ? j.prompt_eval_count : j.usage?.prompt_tokens;
  return { ms, text: text || '', tokens };
}

// same tolerance as the phone: take the first {...} in the reply
const parse = (s) => { const m = s.match(/\{[\s\S]*\}/); if (!m) return null; try { return JSON.parse(m[0]); } catch { return null; } };
const asText = (v) => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(', ') : v == null ? '' : String(v);

function check(c, reply) {
  const fails = [];
  if (!reply) return ['no valid JSON'];
  const e = c.expect;
  if (!new RegExp('^(' + e.action + ')$').test(reply.action)) fails.push(`action ${reply.action} (want ${e.action})`);
  if (typeof reply.say !== 'string') fails.push('no say');
  if (e.lang && !new RegExp('^(' + e.lang + ')$').test(reply.lang)) fails.push(`lang ${reply.lang} (want ${e.lang})`);
  for (const [k, re] of Object.entries(e.fields || {})) {
    const v = asText(reply[k]);
    if (!new RegExp(re, 'i').test(v)) fails.push(`${k} "${v.slice(0, 60)}" (want /${re}/)`);
  }
  if (e.items && (!Array.isArray(reply.items) || reply.items.length !== e.items)) fails.push(`items ${JSON.stringify(reply.items)} (want ${e.items})`);
  if (e.parts && !(Array.isArray(reply.parts) && new Set(reply.parts.map(p => p.lang)).size > 1)) fails.push('no mixed-language parts');
  return fails;
}

(async () => {
  const results = [];
  let pass = 0, actionOk = 0, valid = 0, totalMs = 0;
  for (const n of pick) {
    const c = CASES[n - 1];
    let res;
    try { res = await ask(fill(c)); } catch (err) { res = { ms: 0, error: String(err.message || err) }; }
    const reply = res.error ? null : parse(res.text);
    const fails = res.error ? [res.error] : check(c, reply);
    if (reply) valid++;
    if (reply && new RegExp('^(' + c.expect.action + ')$').test(reply.action)) actionOk++;
    if (!fails.length) pass++;
    totalMs += res.ms;
    console.log(`${fails.length ? 'FAIL' : 'ok  '} ${String(n).padStart(2)} ${(res.ms / 1000).toFixed(1).padStart(5)}s  ${c.said}${fails.length ? '\n        ' + fails.join('; ') : ''}`);
    results.push({ n, said: c.said, ms: res.ms, tokens: res.tokens, pass: !fails.length, fails, reply: reply || res.text || null });
    if (delay) await new Promise(r => setTimeout(r, delay));
  }
  const N = pick.length;
  const summary = { model: args.model, url: args.url.replace(/\/\/[^/]*@/, '//'), prompt: path.basename(promptFile), cases: N, pass, actionOk, valid, avgSeconds: +(totalMs / N / 1000).toFixed(1), date: new Date().toISOString().slice(0, 10) };
  console.log(`\n${args.model}: ${pass}/${N} passed, right action ${actionOk}/${N}, valid JSON ${valid}/${N}, avg ${summary.avgSeconds}s`);
  const dir = path.join(__dirname, 'results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, (args.model + '__' + path.basename(promptFile, '.txt')).replace(/[^\w.-]+/g, '_') + '.json'), JSON.stringify({ summary, results }, null, 2) + '\n');
})();
