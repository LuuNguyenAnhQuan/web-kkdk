import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
for (const f of ["DC99", "DC90", "DC106"]) {
  const raw = new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`));
  const cfb = readCfb(raw);
  const g = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2).sort((a, b) => Number(a.name.slice(1)) - Number(b.name.slice(1)));
  const hv = (n) => new DataView(n.data.buffer, n.data.byteOffset);
  const t3 = g.filter((n) => hv(n).getUint32(4, true) === 3).map((n) => `${n.name}(c${hv(n).getUint32(0, true)})`);
  const cnts = g.map((n) => hv(n).getUint32(0, true));
  const ah = cfb.tree.find((n) => /Dgn\^GA\/\^AH$/.test(n.fullPath));
  console.log(f, "streams", g.length, "type3:", t3.join(","), "last:", g.slice(-2).map((n) => `${n.name}:${n.size}`).join(" "), "maxCount", Math.max(...cnts), "^AH", hv(ah).getUint32(0, true), "models", cfb.tree.filter((n)=>/^Root Entry\/Dgn-Md\/[^/]+$/.test(n.fullPath)).length);
}
// DC99: tìm 28840, 163, 164, 735 trong luồng nhỏ (nén + thô)
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn")); const cfb = readCfb(raw);
for (const n of cfb.tree.filter((n) => n.objType === 2 && n.size > 0 && !/Dgn\^G\//.test(n.fullPath) && !/Dgn\^Nm\/\$/.test(n.fullPath))) {
  const variants = [["raw", n.data]];
  const zs = n.data.findIndex((b, i) => b === 0x78 && i < 24 && (n.data[i + 1] === 0x5e || n.data[i + 1] === 0x9c));
  if (zs >= 0) { try { variants.push(["inf", zlib.inflateSync(Buffer.from(n.data.subarray(zs)))]); } catch {} }
  for (const [tag, d] of variants) { const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let o = 0; o + 4 <= d.length; o++) { const x = v.getUint32(o, true); if ([28840, 163, 164, 735, 28841].includes(x)) console.log("  hit", n.fullPath.replace("Root Entry/", ""), tag, "off", o, "val", x); } }
}
