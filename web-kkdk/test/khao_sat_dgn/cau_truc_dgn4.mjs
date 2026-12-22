import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const inf = (n) => (n.data && n.data.length > 18 && n.data[16] === 0x78 ? zlib.inflateSync(Buffer.from(n.data.subarray(16))) : null);
const dvo = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function elems(d) {
  const v = dvo(d); const out = []; let pos = 0;
  while (pos + 20 <= d.length) { const off = pos + 4; const ws = v.getUint32(off + 4, true); if (!ws) break;
    out.push({ pos, type: d[off], flags: d[off+1], ws, level: v.getUint32(off + 12, true), id: v.getUint32(off+16,true) }); pos += 4 + ws * 2; }
  return out;
}
function utf16runs(d, minLen = 3) {
  const res = []; let cur = "";
  for (let i = 0; i + 1 < d.length; i += 2) { const c = d[i] | (d[i+1] << 8);
    if ((c >= 0x20 && c < 0x7f) || (c >= 0xc0 && c < 0x1ef9 && c !== 0xfffe)) cur += String.fromCharCode(c); else { if (cur.length >= minLen) res.push(cur); cur = ""; } }
  if (cur.length >= minLen) res.push(cur); return res;
}
for (const n of cfb.tree.filter((n) => /Dgn\^Nm\/\$\d+$/.test(n.fullPath) && n.objType === 2)) {
  const d = inf(n); if (!d) continue;
  const es = elems(d); const byType = {};
  for (const e of es) byType[e.type] = (byType[e.type] || 0) + 1;
  console.log(n.name, "elements", es.length, JSON.stringify(byType), "strings:", JSON.stringify(utf16runs(d).slice(0, 30)));
}
