import fs from "node:fs";
import zlib from "node:zlib";
import { readCfb } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
const raw = new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn"));
const cfb = readCfb(raw);
const hex = (u, n=64) => Buffer.from(u.subarray(0, n)).toString("hex").replace(/(..)/g, "$1 ");
const get = (re) => cfb.tree.filter((n) => re.test(n.fullPath) && n.objType === 2);
for (const n of get(/Dgn\^Nm\/\$\d+$/).slice(0, 4)) {
  console.log(n.fullPath, n.size, hex(n.data, 48));
  if (n.data[16] === 0x78) { const d = zlib.inflateSync(Buffer.from(n.data.subarray(16))); console.log("  inflated", d.length, hex(d, 96)); console.log("  utf16:", Buffer.from(d).toString("utf16le").replace(/[^\x20-\x7e\u00c0-\u1ef9]/g, ".").slice(0, 80)); }
}
for (const re of [/Dgn\^Ix\/Dgn~Mix$/, /Dgn~Mf$/, /Dgn~H$/, /Dgn\^C\/\$\d+$/, /Dgn\^CA\/\$\d+$/, /Dgn\^CA\/\^AH$/, /Dgn\^GA\/\^AH$/, /Dgn~Mh$/, /Dgn\^NmA\/\$\d+$/]) {
  for (const n of get(re)) { console.log(n.fullPath, n.size, hex(n.data, 40)); }
}
const g = get(/Dgn\^G\/\$\d+$/);
const names = g.map((n) => n.name).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
console.log("G streams", g.length, names.slice(0,3), names.slice(-3));
const last = g.find((n) => n.name === names[names.length-1]);
console.log("last", last.name, last.size, hex(last.data, 24));
const d = zlib.inflateSync(Buffer.from(last.data.subarray(16)));
console.log("last inflated", d.length, "declared", new DataView(last.data.buffer, last.data.byteOffset).getUint32(0,true), "hdr", hex(last.data, 16));
