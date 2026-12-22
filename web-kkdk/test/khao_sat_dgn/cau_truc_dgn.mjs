import fs from "node:fs";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const dv = new DataView(raw.buffer);
console.log("sector", 1<<dv.getUint16(30,true), "mini", 1<<dv.getUint16(32,true), "cutoff", dv.getUint32(56,true), "fatSecs", dv.getUint32(44,true), "difatSecs", dv.getUint32(72,true), "size", raw.length);
const rows = {};
for (const n of cfb.tree) {
  const key = n.fullPath.replace(/\$\d+$/, "$N").replace(/Dgn-Md\/[^/]+/, "Dgn-Md/<m>");
  rows[key] = rows[key] || { n: 0, bytes: 0, type: n.objType };
  rows[key].n++; rows[key].bytes += n.size;
}
for (const [k, v] of Object.entries(rows)) console.log(v.type, v.n, v.bytes, k);
console.log("models:", cfb.tree.filter(n=>/^Root Entry\/Dgn-Md\/[^/]+$/.test(n.fullPath)).map(n=>n.name));
