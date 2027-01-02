// Sends Jarvis' current prompts and the newest build id where the phone reads them (src/sync.local.txt):
// a private GitHub repo (git push, with your usual git login) or your server (tools/server, over SSH).
// The signed Jarvis.shortcut goes to your server, where Safari downloads it from (skipped if the server is off).
// Usage: node tools/publish.js [user@host]   (npm run publish; the server is remembered in src/publish.local.txt)
// Run it after editing a prompt (no rebuild needed: the phone picks it up on its next run), or after
// npm run build && npm run sign (the phone then offers the new version once a day until you install it).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkPromptVars, promptFileName } = require('../src/prompt-vars');
const { readSyncConfig } = require('../src/sync-config');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const build = path.join(root, 'build');
const die = msg => { console.error(msg); process.exit(1); };
const readSrc = f => fs.readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n').trimEnd();

// where to send it
const targetFile = path.join(src, 'publish.local.txt');
let target = process.argv[2] || (fs.existsSync(targetFile) ? fs.readFileSync(targetFile, 'utf8').trim() : '');

// what the phone uses (baked into the build from src/sync.local.txt)
const sync = readSyncConfig(src);
if (!sync) die('Write src/sync.local.txt first (see src/sync-config.js).');

// the build the phone should have: build/Jarvis.build.txt is written by build.js, the .shortcut by sign.js
const files = {};
const buildTxt = path.join(build, 'Jarvis.build.txt');
const signed = path.join(build, 'Jarvis.shortcut');
if (!fs.existsSync(buildTxt) || !fs.existsSync(signed)) die('No build yet: run npm run build && npm run sign first.');
const [buildId, builtFor = ''] = fs.readFileSync(buildTxt, 'utf8').split('\n').map(s => s.trim());
if (builtFor !== sync.key) die(`build/Jarvis.shortcut was built ${builtFor ? 'for ' + builtFor : 'without src/sync.local.txt'}; run npm run build && npm run sign again.`);
if (fs.statSync(signed).mtimeMs < fs.statSync(buildTxt).mtimeMs) die('build/Jarvis.shortcut is older than the last build: run npm run sign first.');
files['Jarvis.shortcut'] = fs.readFileSync(signed);

// the prompts, checked the same way build.js checks them
const promptFile = promptFileName(src);
const prompt = readSrc(promptFile), lite = readSrc('prompt.lite.txt'), locally = readSrc('prompt.locally.txt');
checkPromptVars(prompt, promptFile); checkPromptVars(lite, 'prompt.lite.txt'); checkPromptVars(locally, 'prompt.locally.txt');
const info = { build: buildId, shortcut: sync.install, published: new Date().toISOString(), prompt, lite, locally };
files['jarvis.json'] = Buffer.from(JSON.stringify(info, null, 1));
console.log(`prompt: src/${promptFile} (${prompt.length} chars), lite: ${lite.length} chars, locally: ${locally.length} chars, build: ${buildId}`);

// a plain ustar archive, so this needs no tar program
const tar = Buffer.concat([...Object.entries(files).flatMap(([name, data]) => {
  const h = Buffer.alloc(512);
  const put = (s, off, len) => h.write(s, off, len, 'ascii');
  put(name, 0, 100); put('0000644\0', 100, 8); put('0000000\0', 108, 8); put('0000000\0', 116, 8);
  put(data.length.toString(8).padStart(11, '0') + '\0', 124, 12);
  put(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 12);
  put('        ', 148, 8); put('0', 156, 1); put('ustar\0' + '00', 257, 8);
  let sum = 0; for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return [h, data, Buffer.alloc((512 - data.length % 512) % 512)];
}), Buffer.alloc(1024)]);

// 1. the server: the signed build for Safari (and jarvis.json, if the phone reads it from there)
if (!/^[\w.-]+@[\w.-]+$/.test(target)) {
  if (!sync.github) die('Usage: node tools/publish.js user@host   (your server, e.g. its Tailscale name)');
}
let uploaded = false;
if (/^[\w.-]+@[\w.-]+$/.test(target)) {
fs.writeFileSync(targetFile, target + '\n');
const key = path.join(os.homedir(), '.ssh', 'jarvis_publish');
const setupHelp = () => `On the server, run (as your normal user, no sudo):\n  bash tools/server/install.sh "${fs.readFileSync(key + '.pub', 'utf8').trim()}"`;
if (!fs.existsSync(key)) {
  fs.mkdirSync(path.dirname(key), { recursive: true });
  const kg = spawnSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', 'jarvis-publish', '-f', key], { stdio: 'inherit' });
  if (kg.status !== 0) die('ssh-keygen failed; is the OpenSSH client installed?');
  die('Made a publish key.\n' + setupHelp() + '\nThen run this again.');
}
const r = spawnSync('ssh', ['-i', key, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', target],
  { input: tar, stdio: ['pipe', 'inherit', 'inherit'] });
if (r.status !== 0) {
  const msg = `Couldn't reach ${target} (ssh exit ${r.status}); Jarvis.shortcut was not uploaded. If the server is off, run this again later. Otherwise: ${setupHelp()}`;
  if (!sync.github) die(msg);
  console.warn(msg);
} else uploaded = true;
}

// 2. jarvis.json to the private GitHub repo (the phone reads it there, so it works with every PC off).
// Without the upload above, the phone isn't told about the new build (Safari would get the old one).
if (sync.github) {
  const repoDir = path.join(build, 'sync-repo');
  const git = (args, opts = {}) => spawnSync('git', ['-C', repoDir, ...args], { stdio: 'inherit', ...opts });
  const remote = process.env.JARVIS_SYNC_REMOTE || `https://github.com/${sync.github.owner}/${sync.github.repo}.git`;
  // this folder only mirrors the repo: start from what GitHub has (the repo may still be empty)
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    fs.mkdirSync(repoDir, { recursive: true });
    git(['init', '--quiet']); git(['remote', 'add', 'origin', remote]);
  }
  if (git(['fetch', '--quiet', 'origin'], { stdio: ['ignore', 'inherit', 'inherit'] }).status !== 0) die(`Couldn't reach ${remote}. Does the repo exist, and can git on this PC log in to GitHub?`);
  if (git(['rev-parse', '--verify', '--quiet', 'origin/main'], { stdio: 'ignore' }).status === 0) git(['checkout', '--quiet', '-B', 'main', 'origin/main']);
  else git(['checkout', '--quiet', '--orphan', 'main']);
  const dest = path.join(repoDir, sync.github.path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = uploaded ? info : Object.fromEntries(Object.entries(info).filter(([k]) => k !== 'build' && k !== 'shortcut'));
  if (!uploaded) console.warn('GitHub: publishing the prompts only; run this again when the server is on to offer the new build.');
  fs.writeFileSync(dest, JSON.stringify(out, null, 1));
  git(['add', '--', sync.github.path]);
  if (git(['diff', '--cached', '--quiet']).status === 0) console.log('GitHub: jarvis.json unchanged');
  else {
    git(['-c', 'user.name=jarvis-publish', '-c', 'user.email=jarvis-publish@localhost', 'commit', '--quiet', '-m', uploaded ? `Publish build ${buildId}` : 'Publish prompts']);
    if (git(['push', '--quiet', 'origin', 'HEAD:main']).status !== 0) die('git push failed: nothing reached the phone.');
    console.log(`GitHub: published jarvis.json to ${sync.github.owner}/${sync.github.repo}` + (uploaded ? ` (build ${buildId})` : ' (prompts only)'));
  }
}

