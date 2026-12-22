import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb, parseDgn } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const d = zlib.inflateSync(Buffer.from(cfb.tree.find((n) => n.fullPath.endsWith("Dgn^Nm/$20")).data.subarray(16)));
const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
let pos = 0; const recs = [];
while (pos + 20 <= d.length) {
  const ws = v.getUint32(pos + 8, true); if (!ws) break;
  if (d[pos + 4] === 95) {
    const id = v.getUint32(pos + 36, true), w13 = v.getUint32(pos + 52, true), w14 = v.getUint32(pos + 56, true), len = v.getUint32(pos + 60, true);
    recs.push({ pos, ws, id, w13: w13.toString(16), w14, len, raw: d.subarray(pos + 64, pos + 4 + ws * 2) });
  }
  pos += 4 + ws * 2;
}
const odd = recs.filter((r) => r.w14 !== 1);
console.log("records", recs.length, "w14 != 1:", odd.length);
for (const r of odd.slice(0, 4)) console.log(r.id, r.w13, r.w14, r.len, Buffer.from(r.raw).toString("hex").slice(0, 80));
const nonAscii = recs.filter((r) => [...r.raw].some((b) => b > 127));
console.log("non-ascii recs", nonAscii.length);
for (const r of nonAscii.slice(0, 3)) console.log(r.id, r.w13, r.w14, r.len, Buffer.from(r.raw).toString("hex").slice(0, 100));
const doc = await parseDgn(raw);
const cnt = new Map(); for (const e of doc.elements) cnt.set(e.level, (cnt.get(e.level) || 0) + 1);
const byId = new Map(recs.map((r) => [r.id, r]));
for (const [lv, n] of [...cnt].sort((a, b) => a[0] - b[0])) {
  const r = byId.get(lv);
  const name = r ? Buffer.from(r.raw.subarray(0, r.len)).toString("latin1") : "?";
  console.log("level", lv, "count", n, "name:", JSON.stringify(name), r ? `(rec id ${r.id} w13 ${r.w13})` : "(no rec)");
}
