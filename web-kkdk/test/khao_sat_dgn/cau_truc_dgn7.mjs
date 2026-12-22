import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const inf = (n) => zlib.inflateSync(Buffer.from(n.data.subarray(16 * (n.data[16] === 0x78 ? 1 : 0))));
const hex = (u, a = 0, b = u.length) => Buffer.from(u.subarray(a, b)).toString("hex").replace(/(.{8})/g, "$1 ");
// Bảng quản lý nhỏ
for (const re of [/Dgn~H$/, /Dgn~S$/, /Dgn~Mix$/, /Dgn~Mf$/, /Dgn~Mh$/]) {
  const n = cfb.tree.find((n) => re.test(n.fullPath));
  const start = n.data.findIndex((b, i) => b === 0x78 && (n.data[i + 1] === 0x5e || n.data[i + 1] === 0x9c || n.data[i+1]===0x01));
  try { const d = zlib.inflateSync(Buffer.from(n.data.subarray(start))); console.log(n.name, "raw", n.size, "zstart", start, "inflated", d.length, "\n  ", hex(d, 0, Math.min(d.length, 160))); }
  catch (e) { console.log(n.name, "err", e.message, hex(n.data, 0, 40)); }
}
// Luồng G: so khớp số khai báo với số phần tử thực
let declared = 0, parsed = 0, deletedN = 0;
const gs = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2);
let sample = null;
for (const n of gs) {
  if (n.size <= 16) continue;
  const d = inf(n); const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  declared += new DataView(n.data.buffer, n.data.byteOffset).getUint32(0, true);
  let pos = 0;
  while (pos + 20 <= d.length) { const ws = v.getUint32(pos + 8, true); if (!ws) break; parsed++; if (d[pos + 5] & 0x80) deletedN++;
    if (!sample && d[pos + 4] === 17 && v.getUint32(pos + 16, true) === 13) sample = { d, pos, ws }; pos += 4 + ws * 2; }
}
console.log("declared", declared, "parsed", parsed, "deleted", deletedN);
const { d, pos, ws } = sample; const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
const el = d.subarray(pos, pos + 4 + ws * 2);
console.log("TEXT sample ws", ws, "attrW", v.getUint32(pos + 12, true), "total bytes", el.length);
console.log(hex(el));
// doubles trong vùng tiêu đề
const ev = new DataView(el.buffer, el.byteOffset, el.byteLength);
for (let o = 4; o + 8 <= el.length && o < 200; o += 4) { const f = ev.getFloat64(o, true); if (Number.isFinite(f) && Math.abs(f) > 1e-3 && Math.abs(f) < 1e12 && o % 4 === 0) process.stdout.write(`@${o}:${f.toExponential(4)}  `); }
console.log();
// thống kê chữ
const stat = { prefix: {}, font: {}, link: 0, n: 0 };
for (const n of gs) { if (n.size <= 16) continue; const dd = inf(n); const vv = new DataView(dd.buffer, dd.byteOffset, dd.byteLength); let p = 0;
  while (p + 20 <= dd.length) { const w = vv.getUint32(p + 8, true); if (!w) break;
    if (dd[p + 4] === 17 && !(dd[p + 5] & 0x80)) { stat.n++; const clen = vv.getUint16(p + 110, true); const font = vv.getUint32(p + 108 - 4 + 4 -0, true);
      const pre = Buffer.from(dd.subarray(p + 170, p + 174)).toString("hex"); stat.prefix[pre.slice(0, 8)] = (stat.prefix[pre.slice(0,8)]||0)+1;
      const f = vv.getUint32(p + 108, true); stat.font[f] = (stat.font[f]||0)+1; if (vv.getUint32(p + 12, true)*2 > 170 + clen + 2) stat.link++; }
    p += 4 + w * 2; } }
console.log(JSON.stringify(stat));
