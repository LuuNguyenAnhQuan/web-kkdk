import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const gs = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2 && n.size > 16);
const inf = (n) => zlib.inflateSync(Buffer.from(n.data.subarray(16)));
let shown = { 17: 0, 3: 0, 6: 0 };
const big = (v, o) => Number(v.getBigUint64(o, true));
for (const n of gs) {
  const d = inf(n); const v = new DataView(d.buffer, d.byteOffset, d.byteLength); let p = 0;
  while (p + 20 <= d.length) {
    const ws = v.getUint32(p + 8, true); if (!ws) break;
    const t = d[p + 4];
    if (shown[t] !== undefined && shown[t] < 2) {
      shown[t]++;
      console.log(`--- type ${t} level ${v.getUint32(p + 16, true)} ws ${ws} attrW ${v.getUint32(p + 12, true)}`);
      const rng = []; for (let o = 60; o < 108 && p + o + 8 <= d.length; o += 8) rng.push(big(v, p + o));
      console.log(" u64 @60..104:", rng.join(" "));
      if (t === 17) console.log(" origin", v.getFloat64(p + 156, true), v.getFloat64(p + 164, true), " dbl@116..148:", [116,124,132,140,148].map((o)=>v.getFloat64(p+o,true)), "u16@108..", [108,110,112,114,116].map((o)=>v.getUint16(p+o,true)));
      if (t === 3) console.log(" line", [108,116,124,132].map((o) => v.getFloat64(p + o, true)));
      if (t === 6) { console.log(" nv", v.getUint32(p + 108, true), "first", v.getFloat64(p + 116, true), v.getFloat64(p + 124, true)); }
      console.log(" hdr words 0-27:", Array.from({length: 28}, (_, i) => v.getUint32(p + i * 4, true).toString(16)).join(" "));
    }
    p += 4 + ws * 2;
  }
}
