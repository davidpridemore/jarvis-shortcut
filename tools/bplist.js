// Minimal binary plist (bplist00) parser -> JSON. Usage: node bplist.js in.plist out.json
const fs = require('fs');
function parse(buf) {
  const t = buf.length - 32;
  const offSize = buf[t + 6], refSize = buf[t + 7];
  const numObjs = Number(buf.readBigUInt64BE(t + 8));
  const top = Number(buf.readBigUInt64BE(t + 16));
  const tableOff = Number(buf.readBigUInt64BE(t + 24));
  const uint = (pos, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + buf[pos + i]; return v; };
  const offsets = []; for (let i = 0; i < numObjs; i++) offsets.push(uint(tableOff + i * offSize, offSize));
  function lenAt(pos, low) {
    if (low !== 0xF) return [low, pos + 1];
    const m = buf[pos + 1]; const n = 1 << (m & 0xF);
    return [uint(pos + 2, n), pos + 2 + n];
  }
  function obj(i) {
    const pos = offsets[i], m = buf[pos], hi = m >> 4, lo = m & 0xF;
    switch (hi) {
      case 0x0: return lo === 8 ? false : lo === 9 ? true : null;
      case 0x1: { const n = 1 << lo; return n === 8 ? Number(buf.readBigInt64BE(pos + 1)) : uint(pos + 1, n); }
      case 0x2: return lo === 2 ? buf.readFloatBE(pos + 1) : buf.readDoubleBE(pos + 1);
      case 0x3: return { $date: new Date((buf.readDoubleBE(pos + 1) + 978307200) * 1000).toISOString() };
      case 0x4: { const [n, s] = lenAt(pos, lo); return { $data: buf.slice(s, s + n).toString('base64') }; }
      case 0x5: { const [n, s] = lenAt(pos, lo); return buf.toString('latin1', s, s + n); }
      case 0x6: { const [n, s] = lenAt(pos, lo); const b = Buffer.from(buf.slice(s, s + n * 2)); b.swap16(); return b.toString('utf16le'); }
      case 0x8: return { $uid: uint(pos + 1, lo + 1) };
      case 0xA: { const [n, s] = lenAt(pos, lo); const a = []; for (let k = 0; k < n; k++) a.push(obj(uint(s + k * refSize, refSize))); return a; }
      case 0xD: { const [n, s] = lenAt(pos, lo); const o = {};
        for (let k = 0; k < n; k++) o[obj(uint(s + k * refSize, refSize))] = obj(uint(s + (n + k) * refSize, refSize)); return o; }
      default: throw new Error('unknown marker ' + m.toString(16));
    }
  }
  return obj(top);
}
const out = parse(fs.readFileSync(process.argv[2]));
fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
