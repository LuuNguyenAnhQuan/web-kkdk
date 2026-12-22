import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
for (const f of ["DC99", "DC90", "DC106"]) {
  const raw = new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`));
  const cfb = readCfb(raw);
  const gs = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2 && n.size > 16);
  const pre = {}, fonts = {}; let maxId = 0, nonAscii = 0, ex = null;
  for (const n of gs) {
    const d = zlib.inflateSync(Buffer.from(n.data.subarray(16))); const v = new DataView(d.buffer, d.byteOffset, d.byteLength); let p = 0;
    while (p + 20 <= d.length) { const ws = v.getUint32(p + 8, true); if (!ws) break;
      const id = v.getUint32(p + 20, true) + v.getUint32(p + 24, true) * 4294967296; if (id > maxId) maxId = id;
      if (d[p + 4] === 17) { const clen = v.getUint16(p + 114, true); const key = Buffer.from(d.subarray(p + 174, p + 178)).toString("hex"); pre[key] = (pre[key] || 0) + 1;
        const fnt = v.getUint16(p + 108, true); fonts[fnt] = (fonts[fnt] || 0) + 1;
        const pl = d.subarray(p + 174, p + 174 + clen); if (pl.some((b) => b > 127)) { nonAscii++; if (!ex && pl[0]===0xff) ex = Buffer.from(pl).toString("hex"); } }
      p += 4 + ws * 2; }
  }
  console.log(f, "maxId", maxId, "hex", maxId.toString(16), "prefix", JSON.stringify(pre), "fonts", JSON.stringify(fonts), "nonAscii", nonAscii, "ex", ex);
  if (f === "DC99") {
    // tìm giá trị maxId trong các luồng nhỏ
    for (const n of cfb.tree.filter((n) => n.objType === 2 && n.size > 0 && n.size < 20000 && !/Dgn\^G\//.test(n.fullPath))) {
      let d; const zs = n.data.findIndex((b, i) => b === 0x78 && i < 24 && (n.data[i+1] === 0x5e || n.data[i+1] === 0x9c)); if (zs < 0) { d = n.data; } else { try { d = zlib.inflateSync(Buffer.from(n.data.subarray(zs))); } catch { d = n.data; } }
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      for (let o = 0; o + 4 <= d.length; o += 1) { const x = v.getUint32(o, true); if (x >= maxId - 2 && x <= maxId + 40) console.log("  hit", n.fullPath, "off", o, "val", x, x - maxId); }
    }
  }
}
