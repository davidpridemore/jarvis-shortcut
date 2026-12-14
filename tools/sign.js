// Signs an unsigned shortcut plist with the Cherri Playground's signing service
// (https://playground.cherrilang.org) and saves the signed .shortcut file.
// Usage: node tools/sign.js build/Jarvis.plist build/Jarvis.shortcut [Name]
// The plist is uploaded to a third-party server for signing.
const fs = require('fs');
const [, , inPath, outPath, name = 'Jarvis'] = process.argv;
if (!inPath || !outPath) { console.error('usage: node tools/sign.js in.plist out.shortcut [Name]'); process.exit(1); }
const BASE = 'https://playground.cherrilang.org';

(async () => {
  const page = await fetch(BASE + '/', { headers: { 'User-Agent': 'jarvis-shortcut-builder' } });
  const cookies = page.headers.getSetCookie().map(c => c.split(';')[0]);
  const xsrf = cookies.find(c => c.startsWith('XSRF-TOKEN='));
  if (!xsrf) throw new Error('no XSRF-TOKEN cookie from playground');
  const res = await fetch(BASE + '/sign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest',
      'X-XSRF-TOKEN': decodeURIComponent(xsrf.slice('XSRF-TOKEN='.length)), Cookie: cookies.join('; '),
      Referer: BASE + '/', Origin: BASE, 'User-Agent': 'jarvis-shortcut-builder',
    },
    body: JSON.stringify({ name, data: fs.readFileSync(inPath, 'utf8') }),
  });
  if (!res.ok) throw new Error(`sign failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  const path = (await res.text()).replace(/^"|"$/g, '').replace(/\\\//g, '/');
  const file = await fetch(BASE + path);
  if (!file.ok) throw new Error(`download failed: HTTP ${file.status}`);
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 4).toString() !== 'AEA1') throw new Error('downloaded file is not a signed shortcut (no AEA1 header)');
  fs.writeFileSync(outPath, buf);
  console.log(`signed: ${outPath} (${buf.length} bytes)`);
})().catch(e => { console.error(e.message); process.exit(1); });
