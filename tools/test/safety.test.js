// npm test: what counts as "yes" before something is sent, and what a shutdown delay does.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { YES_PATTERN } = require('../../src/confirm');

// Shortcuts ignores case and reads (?i) itself; JavaScript wants both as flags
const saysYes = answer => new RegExp(YES_PATTERN.replace('(?i)', ''), 'iu').test(answer);

test('a clear yes sends', () => {
  for (const a of ['Yes', 'yes.', 'Yeah, send it', 'OK', 'okay please', 'Yes please, thanks!', 'Sure', 'Oh yes', 'Send it now', "That’s right", 'Go ahead', 'Ja', 'Ja, bitte',
    'Schick es ab', 'Ja, schick’s', 'Passt', 'Sí', 'Sí, envíalo', 'Claro que sí', 'Vale, mándalo'])
    assert.ok(saysYes(a), a);
});

test('anything else does not', () => {
  for (const a of ['', 'No', "OK don't send it", 'God no', 'Send it to Max instead', 'Yes but change late to early', 'Okay wait', 'Sure not', 'Go back', 'Please', 'Thanks',
    'No thanks', 'Yes no', 'Ja nein', 'Ja, aber nicht jetzt', 'Schick es nicht', 'Sí, pero no', 'Vale no', 'Jacket', 'Sending', 'Yesterday'])
    assert.ok(!saysYes(a), a);
});

test('shutdown delay on Linux', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-'));
  fs.writeFileSync(path.join(dir, 'sudo'), '#!/bin/sh\necho "$*" >> "$SUDO_LOG"\n', { mode: 0o755 });
  const log = path.join(dir, 'log');
  const run = value => {
    fs.writeFileSync(log, '');
    // the phone sends find, title, year and value, one per line
    const r = spawnSync('bash', [path.join(__dirname, '../machines/linux/commands/_power'), 'h', '\n\n\n' + value], { encoding: 'utf8', env: { ...process.env, PATH: dir + ':' + process.env.PATH, SUDO_LOG: log } });
    return { said: r.stdout.trim(), sudo: fs.readFileSync(log, 'utf8').trim() };
  };
  for (const v of ['', '0', 'now']) assert.strictEqual(run(v).said, 'Shutting down now.', v);
  for (const [v, m] of [['10', 10], ['010', 10], ['in 10 minutes', 10], ['1 hour', 60], ['2 Stunden', 120], ['1', 1], ['99999999999999999999', 10080]])
    assert.strictEqual(run(v).sudo, `-n /usr/sbin/shutdown -h +${m}`, v);
  for (const v of ['an hour', '1.5 hours', '-5', '1 hour 30 minutes', '23:00', 'half an hour', 'ten', '10 seconds']) {
    const r = run(v);
    assert.strictEqual(r.sudo, '', v);
    assert.match(r.said, /^I didn't understand the delay/, v);
  }
});

test('a Jellyfin stop that hangs still answers the phone within seconds', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-jf-'));
  const sudo = body => fs.writeFileSync(path.join(dir, 'sudo'), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  const run = () => execFileSync('python3', [path.join(__dirname, '..', 'machines', 'linux', 'jellyfin.py'), 'stop'],
    { env: { ...process.env, PATH: dir + ':' + process.env.PATH }, encoding: 'utf8', timeout: 14000 }).trim();
  sudo('exit 0'); assert.strictEqual(run(), 'Jellyfin is stopped.');
  sudo('exit 1'); assert.strictEqual(run(), "I couldn't stop Jellyfin.");
  sudo('sleep 20; touch "' + dir + '/done"'); assert.match(run(), /still stopping/);
});
