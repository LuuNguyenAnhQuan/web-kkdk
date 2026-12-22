import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const gs = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2 && n.size > 16);
const combo = new Map();
const big = (v, o) => Number(v.getBigUint64(o, true));
for (const n of gs) {
  const d = zlib.inflateSync(Buffer.from(n.data.subarray(16))); const v = new DataView(d.buffer, d.byteOffset, d.byteLength); let p = 0;
  while (p + 20 <= d.length) { const ws = v.getUint32(p + 8, true); if (!ws) break;
    if (d[p + 4] === 17) {
      const ox = v.getFloat64(p + 156, true), oy = v.getFloat64(p + 164, true);
      const lowx = big(v, p + 60), lowy = big(v, p + 68), dx = big(v, p + 84), dy = big(v, p + 92);
      const len = v.getFloat64(p + 132, true), h = v.getFloat64(p + 140, true), f1 = v.getFloat64(p + 116, true), f2 = v.getFloat64(p + 124, true), f3 = v.getFloat64(p+148,true);
      const clen = v.getUint16(p + 114, true), j = v.getUint16(p + 112, true), lv = v.getUint32(p + 16, true);
      const key = [lv, j, Math.round(f1), Math.round(f2), Math.round(h), Math.round(f3), Math.round(ox - lowx), Math.round(oy - lowy), Math.round(dy / h * 100) / 100].join(",");
      const c = combo.get(key) || { n: 0, ex: null }; c.n++; if (!c.ex) c.ex = { clen, len: Math.round(len), dx, dy, ws, attrW: v.getUint32(p + 12, true) }; combo.set(key, c);
    }
    p += 4 + ws * 2; } }
console.log("lv,just,f1,f2,h,f3(@148),ox-lowx,oy-lowy,dy/h  => n  example");
for (const [k, c] of [...combo].sort((a, b) => b[1].n - a[1].n).slice(0, 14)) console.log(k, "=>", c.n, JSON.stringify(c.ex));
