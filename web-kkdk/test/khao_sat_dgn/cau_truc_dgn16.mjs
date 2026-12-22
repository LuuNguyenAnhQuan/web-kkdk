import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const cfb = readCfb(new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn")));
const g = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2 && n.size > 16);
const hex = (u) => Buffer.from(u).toString("hex").replace(/(.{8})/g, "$1 ");
for (const n of [g[0], g[1], g[g.length - 2], g[g.length - 1]]) {
  const d = zlib.inflateSync(Buffer.from(n.data.subarray(16)));
  console.log(n.name, "hdr:", hex(n.data.subarray(0, 16)), "inflated", d.length, "=0x" + d.length.toString(16), "zlib hdr", hex(n.data.subarray(16, 18)), "size", n.size);
}
// các luồng Dgn^C, CA: header 16B?
for (const n of cfb.tree.filter((n) => /Dgn\^(C|CA|Nm|NmA)\/\$\d+$/.test(n.fullPath) && n.size > 16).slice(0, 5)) console.log(n.fullPath.replace("Root Entry/", ""), hex(n.data.subarray(0, 16)));
