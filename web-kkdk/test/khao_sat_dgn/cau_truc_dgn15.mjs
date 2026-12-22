import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
for (const f of ["DC99", "DC90", "DC106"]) {
  const cfb = readCfb(new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`)));
  const g = cfb.tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2).sort((a, b) => Number(a.name.slice(1)) - Number(b.name.slice(1)));
  const hv = (n) => new DataView(n.data.buffer, n.data.byteOffset);
  const nonEmpty = g.filter((n) => n.size > 16);
  const idxLast = Number(nonEmpty[nonEmpty.length - 1].name.slice(1));
  const ah = hv(cfb.tree.find((n) => /Dgn\^GA\/\^AH$/.test(n.fullPath))).getUint32(0, true);
  const ahC = hv(cfb.tree.find((n) => /Dgn\^CA\/\^AH$/.test(n.fullPath))).getUint32(0, true);
  const gaStreams = cfb.tree.filter((n) => /Dgn\^GA\//.test(n.fullPath)).map((n) => n.name);
  // phần tử cuối cùng của trang cuối: id
  const emptyNames = g.filter((n) => n.size <= 16).map((n) => n.name.slice(1)).join(",");
  console.log(f, "streams", g.length, "non-empty", nonEmpty.length, "lastNonEmpty idx", idxLast, "^AH(GA)", ah, "^AH(CA)", ahC, "GA entries", gaStreams.join("|"));
  console.log("   empty pages:", emptyNames.slice(0, 200));
  // đếm phần tử trong các trang đến ^AH và sau ^AH
  let upto = 0, after = 0;
  for (const n of g) { const c = hv(n).getUint32(0, true); if (Number(n.name.slice(1)) <= ah) upto += c; else after += c; }
  console.log("   elements in pages <= ^AH:", upto, " after:", after);
}
