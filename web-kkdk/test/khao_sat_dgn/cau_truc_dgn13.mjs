import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const c = cfb.tree.find((n) => /Dgn\^C\/\$1$/.test(n.fullPath));
const d = zlib.inflateSync(Buffer.from(c.data.subarray(16)));
const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
let pos = 0, k = 0; const sizes = {};
const rows = [];
while (pos + 20 <= d.length) { const ws = v.getUint32(pos + 8, true); if (!ws) break;
  const t = d[pos + 4]; sizes[ws] = (sizes[ws] || 0) + 1; rows.push({ k, pos, t, ws, id: v.getUint32(pos + 20, true), lvl: v.getUint32(pos + 16, true) }); pos += 4 + ws * 2; k++; }
console.log("ws distribution", JSON.stringify(sizes));
console.log("ids", rows.slice(0, 5).map((r) => r.id.toString(16)).join(" "), "...", rows.slice(-3).map((r) => r.id.toString(16)).join(" "));
// các phần tử chứa dãy 0x9b.. :
const big = rows.filter((r) => r.pos <= 65366 && 65366 < r.pos + 4 + r.ws * 2)[0];
console.log("element holding offset 65366:", JSON.stringify(big));
// chuỗi UTF-16
const s = []; let cur = "";
for (let i = 0; i + 1 < d.length; i += 2) { const ch = d[i] | (d[i + 1] << 8); if (ch >= 0x20 && ch < 0x7f) cur += String.fromCharCode(ch); else { if (cur.length >= 4) s.push(cur); cur = ""; } }
console.log("strings:", s.slice(0, 20));
// Phần tử 66 lớn: in cấu trúc
const e66 = rows.filter((r) => r.t === 66).sort((a, b) => b.ws - a.ws)[0];
console.log("largest 66:", JSON.stringify(e66));
const hexw = (o, n) => Array.from({ length: n }, (_, i) => v.getUint32(o + i * 4, true).toString(16).padStart(8, "0")).join(" ");
console.log(hexw(e66.pos, 40));
const e0 = rows.filter((r) => r.t === 66)[1]; console.log("66 #2", JSON.stringify(e0)); console.log(hexw(e0.pos, 40));
