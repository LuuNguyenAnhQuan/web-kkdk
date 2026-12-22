import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const inf = (n) => zlib.inflateSync(Buffer.from(n.data.subarray(16)));
const dvo = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const d = inf(cfb.tree.find((n) => n.fullPath.endsWith("Dgn^Nm/$20")));
const v = dvo(d); let pos = 0, i = 0;
const hex = (u) => Buffer.from(u).toString("hex").replace(/(.{8})/g, "$1 ");
while (pos + 20 <= d.length) {
  const off = pos + 4; const ws = v.getUint32(off + 4, true); if (!ws) break;
  const type = d[off];
  const body = d.subarray(pos, pos + 4 + ws * 2);
  const txt = Buffer.from(body).toString("utf16le").replace(/[^\x20-\x7e\u00c0-\u1ef9]/g, "").slice(0, 40);
  if (i < 6 || type !== 95 || i % 15 === 0) console.log(i, "type", type, "ws", ws, "txt:", JSON.stringify(txt), "\n   ", hex(body.subarray(0, Math.min(body.length, 120))));
  pos += 4 + ws * 2; i++;
}
