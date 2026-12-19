// Sends Jarvis' current prompts, and the newest signed build, to your server (tools/server).
// Usage: node tools/publish.js [user@host]   (npm run publish; the address is remembered in src/publish.local.txt)
// Run it after editing a prompt (no rebuild needed: the phone picks it up on its next run), or after
// npm run build && npm run sign (the phone then offers the new version once a day until you install it).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkPromptVars, promptFileName } = require('../src/prompt-vars');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const build = path.join(root, 'build');
const die = msg => { console.error(msg); process.exit(1); };
const readSrc = f => fs.readFileSync(path.join(src, f), 'utf8').replace(/\r\n/g, '\n').trimEnd();

// where to send it
const targetFile = path.join(src, 'publish.local.txt');
let target = process.argv[2] || (fs.existsSync(targetFile) ? fs.readFileSync(targetFile, 'utf8').trim() : '');
if (!/^[\w.-]+@[\w.-]+$/.test(target)) die('Usage: node tools/publish.js user@host   (your server, e.g. its Tailscale name)');
fs.writeFileSync(targetFile, target + '\n');

// the address the phone uses (baked into the build from src/sync.local.txt)
const syncFile = path.join(src, 'sync.local.txt');
if (!fs.existsSync(syncFile)) die('Put the server address in src/sync.local.txt first, e.g. http://100.x.y.z:8765/jarvis.json (tools/server/install.sh prints it).');
const syncUrl = fs.readFileSync(syncFile, 'utf8').trim();

// the build the phone should have: build/Jarvis.build.txt is written by build.js, the .shortcut by sign.js
const files = {};
const buildTxt = path.join(build, 'Jarvis.build.txt');
const signed = path.join(build, 'Jarvis.shortcut');
if (!fs.existsSync(buildTxt) || !fs.existsSync(signed)) die('No build yet: run npm run build && npm run sign first.');
const [buildId, builtUrl = ''] = fs.readFileSync(buildTxt, 'utf8').split('\n').map(s => s.trim());
if (builtUrl !== syncUrl) die(`build/Jarvis.shortcut was built ${builtUrl ? 'for ' + builtUrl : 'without src/sync.local.txt'}; run npm run build && npm run sign again.`);
if (fs.statSync(signed).mtimeMs < fs.statSync(buildTxt).mtimeMs) die('build/Jarvis.shortcut is older than the last build: run npm run sign first.');
files['Jarvis.shortcut'] = fs.readFileSync(signed);

// the prompts, checked the same way build.js checks them
const promptFile = promptFileName(src);
const prompt = readSrc(promptFile), lite = readSrc('prompt.lite.txt');
checkPromptVars(prompt, promptFile); checkPromptVars(lite, 'prompt.lite.txt');
const info = { build: buildId, shortcut: new URL('Jarvis.shortcut', syncUrl).href, published: new Date().toISOString(), prompt, lite };
files['jarvis.json'] = Buffer.from(JSON.stringify(info, null, 1));
console.log(`prompt: src/${promptFile} (${prompt.length} chars), lite: ${lite.length} chars, build: ${buildId}`);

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

// the publish key: on the server it may only run receive.sh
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
if (r.status !== 0) die(`Couldn't publish to ${target} (ssh exit ${r.status}). Is the server set up? ${setupHelp()}`);
