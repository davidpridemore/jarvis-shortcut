// Signs what's on a GitHub branch (default main) as the "machines" release. The computers' nightly update
// (tools/machines/*/update.*) only installs a "machines" tag signed by a key in their allowed_signers file.
//   npm run release:machines            signs origin/main with ~/.ssh/jarvis_signing
//   npm run release:machines -- dev     signs origin/dev (experimental) instead
//   JARVIS_SIGNING_KEY=path npm run ...   another key (its .pub must be in the computers' allowed_signers)
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const key = process.env.JARVIS_SIGNING_KEY || path.join(os.homedir(), '.ssh', 'jarvis_signing');
if (!fs.existsSync(key + '.pub')) {
  console.error(`No signing key at ${key}. Make one with: ssh-keygen -t ed25519 -f "${key}"`);
  console.error('and add its .pub line to tools/machines/allowed_signers and to each computer\'s allowed_signers.');
  process.exit(1);
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

const branch = process.argv[2] || 'main';
if (!/^[\w./-]+$/.test(branch)) { console.error('Bad branch name: ' + branch); process.exit(1); }
git('fetch', '--quiet', 'origin', branch);
const commit = git('rev-parse', 'origin/' + branch);
const subject = git('log', '-1', '--format=%s', commit);
git('-c', 'gpg.format=ssh', '-c', `user.signingkey=${key}.pub`,
  'tag', '--force', '--sign', '-m', `machines release (${branch}): ${subject}`, 'machines', commit);
git('push', '--quiet', '--force', 'origin', 'refs/tags/machines');
console.log(`Signed and pushed: machines -> ${commit.slice(0, 7)} ${subject}`);
console.log('The computers pick it up tonight at 4:17 (or run their update.sh / "Jarvis update" task now).');
