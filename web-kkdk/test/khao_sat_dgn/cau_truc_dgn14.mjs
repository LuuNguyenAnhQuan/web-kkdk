import fs from "node:fs";
import { parseDgn, pointInPolygon } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
import { buildParcels } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/thua.js";
const doc = await parseDgn(new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.dgn")));
const res = buildParcels(doc);
const cen = (pts) => { let x = 0, y = 0; for (const [a, b] of pts) { x += a; y += b; } return [x / pts.length, y / pts.length]; };
const byLen = {};
for (const e of doc.elements) {
  if (e.type !== 17 || e.level !== 13 || !/^\d+$/.test(e.text)) continue;
  const [x, y] = e.origin;
  const p = res.parcels.find((q) => x >= q.bbox[0] && x <= q.bbox[2] && y >= q.bbox[1] && y <= q.bbox[3] && pointInPolygon(x, y, q.pts));
  if (!p) continue;
  const [cx, cy] = cen(p.pts);
  (byLen[e.text.length] = byLen[e.text.length] || { dx: [], dy: [] }); byLen[e.text.length].dx.push(x - cx); byLen[e.text.length].dy.push(y - cy);
}
const med = (a) => [...a].sort((u, v) => u - v)[a.length >> 1];
for (const [k, v] of Object.entries(byLen)) console.log("chữ số", k, "n", v.dx.length, "median(ox-cx)", Math.round(med(v.dx)), "median(oy-cy)", Math.round(med(v.dy)));
