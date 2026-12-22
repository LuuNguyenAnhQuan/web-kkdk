import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const inf = (n) => (n.data && n.data.length > 18 && n.data[16] === 0x78 ? zlib.inflateSync(Buffer.from(n.data.subarray(16))) : null);
const dvo = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
// 1. Bảng Nm
const nm = cfb.tree.filter((n) => /Dgn\^Nm\/\$\d+$/.test(n.fullPath) && n.objType === 2);
for (const n of nm) {
  const d = inf(n);
  const h = dvo(n.data);
  console.log(n.name, "size", n.size, "hdr u32:", h.getUint32(0, true), h.getUint32(4, true), "inflated", d ? d.length : 0);
}
const d1 = inf(nm.find((n) => n.name === "$1"));
let pos = 0, k = 0;
while (pos + 20 <= d1.length && k < 40) {
  const v = dvo(d1);
  const off = pos + 4;
  const type = d1[off], ws = v.getUint32(off + 4, true);
  console.log("el@", pos, "type", type, "flags", d1[off + 1].toString(16), "ws", ws, "level", v.getUint32(off + 12, true));
  if (!ws) break;
  pos += 4 + ws * 2; k++;
}
// chuỗi UTF-16 trong $1
const s = Buffer.from(d1).toString("utf16le");
const m = s.match(/[\p{L}\p{N}_ .\-]{3,}/gu);
console.log("strings:", JSON.stringify((m || []).slice(0, 60)));
// 2. Luồng G
const g = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2).sort((a, b) => Number(a.name.slice(1)) - Number(b.name.slice(1)));
let rows = [];
for (const n of g) {
  const d = inf(n);
  const h = dvo(n.data);
  rows.push([n.name, n.size, h.getUint32(0, true), h.getUint32(4, true), d ? d.length : 0]);
}
console.log("G: name size hdr0 hdr4 inflated");
console.log(rows.slice(0, 4).join("\n")); console.log("..."); console.log(rows.slice(-6).join("\n"));
console.log("max inflated", Math.max(...rows.map((r) => r[4])), "min nonzero", Math.min(...rows.filter((r)=>r[4]).map((r) => r[4])));
