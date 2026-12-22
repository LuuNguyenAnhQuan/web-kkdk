import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const c = cfb.tree.find((n) => /Dgn\^C\/\$1$/.test(n.fullPath));
const h = new DataView(c.data.buffer, c.data.byteOffset);
console.log("hdr", h.getUint32(0, true), h.getUint32(4, true), "size", c.size);
const d = zlib.inflateSync(Buffer.from(c.data.subarray(16)));
const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
console.log("inflated", d.length);
const hexw = (o, n) => Array.from({ length: n }, (_, i) => v.getUint32(o + i * 4, true).toString(16).padStart(8, "0")).join(" ");
console.log("first 64B:", hexw(0, 16));
// bản ghi 4B prefix + element? Kiểm tra dạng phần tử
let pos = 0, k = 0; const types = {};
while (pos + 20 <= d.length) { const ws = v.getUint32(pos + 8, true); if (!ws) break; const t = d[pos + 4]; types[t] = (types[t] || 0) + 1; if (k < 3) console.log(" el@", pos, "type", t, "ws", ws, hexw(pos, Math.min(14, ws / 2 + 1))); pos += 4 + ws * 2; k++; }
console.log("elements", k, JSON.stringify(types), "end", pos, "of", d.length);
console.log("around 65366:", hexw(65366 - 32, 20));
console.log("around 93105:", hexw(93105 - 32, 20));
