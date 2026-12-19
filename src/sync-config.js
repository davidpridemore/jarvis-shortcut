// Reads src/sync.local.txt (gitignored): where Jarvis gets its prompt and hears about new builds.
//   url: https://api.github.com/repos/you/jarvis-private/contents/jarvis.json   (or http://server:8765/jarvis.json)
//   token: yes        (optional: the phone asks once for a read-only GitHub token and sends it with the request)
//   install: http://100.x.y.z:8765/Jarvis.shortcut   (optional: where Safari downloads a new build)
// A file with just one address still works (the old format).
// Use a host that is always on: Shortcuts can't catch a failed download, so an unreachable server stops the run.
const fs = require('fs');
const path = require('path');
function readSyncConfig(srcDir) {
  const file = path.join(srcDir, 'sync.local.txt');
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8').trim();
  const cfg = {};
  if (/^https?:\/\/\S+$/.test(text)) cfg.url = text;
  else for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(url|token|install)\s*:\s*(\S+)\s*$/i);
    if (m) cfg[m[1].toLowerCase()] = m[2];
    else if (line.trim() && !line.trim().startsWith('#')) throw new Error('src/sync.local.txt: unknown line: ' + line);
  }
  if (!/^https?:\/\/\S+$/.test(cfg.url || '')) throw new Error('src/sync.local.txt needs a url: line with an http(s) address');
  cfg.token = /^(yes|true|github)$/i.test(cfg.token || '');
  cfg.install = cfg.install || new URL('Jarvis.shortcut', cfg.url).href;
  // a GitHub contents API address: publish.js pushes jarvis.json to that repo
  const gh = cfg.url.match(/^https:\/\/api\.github\.com\/repos\/([\w.-]+)\/([\w.-]+)\/contents\/(\S+?)(\?.*)?$/);
  if (gh) cfg.github = { owner: gh[1], repo: gh[2], path: gh[3] };
  cfg.key = [cfg.url, cfg.token ? 'token' : '', cfg.install].join(' ');   // what a build was made for
  return cfg;
}
module.exports = { readSyncConfig };
