// Ghi ranh tách/gộp vào bản sao DGN thật (không sửa file gốc): node test/test_ranhdgn.mjs file.dgn [ra.dgn]
import fs from "node:fs";
import assert from "node:assert/strict";
import { parseDgn } from "../public/dgn.js";
import { exportDgnWithBoundaries } from "../public/dgnwrite.js";
import { splitPolygon, mergePolygons, ringArea } from "../public/hinhthua.js";
import { buildParcels } from "../public/thua.js";

const file = process.argv[2] || "C:/Users/Admin/Desktop/test/DC90.dgn";
const raw = new Uint8Array(fs.readFileSync(file));
const doc = await parseDgn(raw);
const square = doc.elements.filter((e) => e.level === 10 && e.pts?.length > 1);
assert.ok(square.length);

// Lấy các vùng thửa như ứng dụng đang dựng.
const { parcels } = buildParcels(doc);
const big = parcels.filter((p) => p.pts.length >= 3).sort((a, b) => b.area - a.area);
let split;
for (const p of big.slice(20)) {
  const [x0, y0, x1, y1] = p.bbox, my = (y0 + y1) / 2;
  try { split = { p, rings: splitPolygon(p.pts, [[x0 - 5000, my], [x1 + 5000, my]], 1) }; break; } catch { /* thử thửa khác */ }
}
const shape = (no, ring) => ({ no, ring, area: ringArea(ring) });
const s = { id: 1, data: { before: [shape("a", split.p.pts)], after: split.rings.map((r, i) => shape(String(i), r)) } };
const r1 = await exportDgnWithBoundaries(raw, [s], { uorPerMaster: doc.uorPerMaster });
const d1 = await parseDgn(r1.bytes);
assert.equal(r1.removed, 0);
assert.ok(r1.added >= 1);
assert.equal(d1.elements.length, doc.elements.length + r1.added);
assert.equal(d1.stats.parsed, doc.stats.parsed + r1.added);
console.log("PASS tách: thêm", r1.added, "đường");
assert.ok(d1.elements.some((e) => e.level === 10 && e.color === 3 && e.weight === 1), "đường cắt phải màu đỏ, weight 1");

// Gộp lại hai mảnh vừa tách: đường cắt vừa thêm phải biến mất.
const m = { id: 2, data: { before: s.data.after, after: [shape("0", split.p.pts)] } };
const r2 = await exportDgnWithBoundaries(r1.bytes, [m], { uorPerMaster: doc.uorPerMaster });
const d2 = await parseDgn(r2.bytes);
assert.equal(d2.elements.length, doc.elements.length);
console.log("PASS tách rồi gộp: xoá", r2.removed, "thêm", r2.added);

// Gộp hai thửa kề nhau có sẵn.
let merged;
for (let i = 0; i < parcels.length && !merged; i++) for (let j = i + 1; j < parcels.length; j++) {
  try { merged = { a: parcels[i], b: parcels[j], ring: mergePolygons([parcels[i].pts, parcels[j].pts], 1) }; break; } catch { /* không kề */ }
}
const g = { id: 3, data: { before: [shape("a", merged.a.pts), shape("b", merged.b.pts)], after: [shape("a", merged.ring)] } };
const r3 = await exportDgnWithBoundaries(raw, [g], { uorPerMaster: doc.uorPerMaster });
await parseDgn(r3.bytes);
assert.ok(r3.removed >= 1, r3.warnings.join());
console.log("PASS gộp: xoá", r3.removed, "thêm", r3.added, r3.warnings);
// Cạnh chung là một phần của đường dài: phần còn giữ phải còn sống trong file.
let found = 0;
// Lọc trước bằng hình học: đường ranh có đoạn nằm trên cả hai thửa và đoạn nằm ngoài.
const on = (p, ring) => ring.some((u, k) => { const v = ring[(k + 1) % ring.length], dx = v[0] - u[0], dy = v[1] - u[1];
  const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - u[0] - dx * t, p[1] - u[1] - dy * t) <= 50; });
const paths = square.filter((e) => e.pts.length > 3);
for (let n = 0; n < paths.length && found < 2; n++) {
  const mids = paths[n].pts.slice(1).map((q, k) => [(q[0] + paths[n].pts[k][0]) / 2, (q[1] + paths[n].pts[k][1]) / 2]);
  const owners = mids.map((m) => parcels.map((p, i) => (m[0] >= p.bbox[0] - 50 && m[0] <= p.bbox[2] + 50 && on(m, p.pts) ? i : -1)).filter((i) => i >= 0));
  const k = owners.findIndex((o) => o.length === 2);
  if (k < 0 || !owners.some((o) => !o.includes(owners[k][0]) || !o.includes(owners[k][1]))) continue;
  const [i, j] = owners[k];
  let ring;
  try { ring = mergePolygons([parcels[i].pts, parcels[j].pts], 1); } catch { continue; }
  const c = { id: 1, data: { before: [shape("a", parcels[i].pts), shape("b", parcels[j].pts)], after: [shape("a", ring)] } };
  const r = await exportDgnWithBoundaries(raw, [c], { uorPerMaster: doc.uorPerMaster });
  if (!r.added || !r.removed) continue;
  const d = await parseDgn(r.bytes);
  assert.equal(d.elements.length, doc.elements.length - r.removed + r.added);
  assert.equal(d.stats.deleted, doc.stats.deleted + r.removed);
  found++;
}
assert.ok(found, "không có ca cắt một phần");
console.log("PASS gộp cắt một phần:", found, "ca");
// Cắt một phần linestring đã có trong file: phần còn giữ không được mang cờ xoá.
{
  const [x0, y0, x1, y1] = split.p.bbox, cy = (y0 + y1) / 2;
  const rings = splitPolygon(split.p.pts, [[x0 - 5000, cy], [(x0 + x1) / 2, cy + 500], [x1 + 5000, cy]], 1);
  const before = rings.map((r, i) => shape(String(i), r));
  const one = await exportDgnWithBoundaries(raw, [{ id: 1, data: { before: s.data.before, after: before } }], { uorPerMaster: doc.uorPerMaster });
  const d1 = await parseDgn(one.bytes), cut = d1.elements.at(-1).pts;
  assert.equal(cut.length, 3);
  const keep = [cut[0], cut[1], [cut[0][0], cut[0][1] - 100000]]; // ranh mới giả chỉ giữ đoạn đầu
  const two = await exportDgnWithBoundaries(one.bytes, [{ id: 2, data: { before, after: [shape("0", keep)] } }], { uorPerMaster: doc.uorPerMaster });
  const d2 = await parseDgn(two.bytes);
  assert.ok(two.removed >= 1 && two.added >= 1);
  assert.equal(d2.elements.length, d1.elements.length - two.removed + two.added);
  console.log("PASS cắt một phần linestring: phần giữ lại còn sống");
}
if (process.argv[3]) {
  const all = await exportDgnWithBoundaries(raw, [s, { ...g, id: 2 }], { uorPerMaster: doc.uorPerMaster });
  fs.writeFileSync(process.argv[3], all.bytes);
  const mid = (r) => r.reduce((a, p) => [a[0] + p[0] / r.length, a[1] + p[1] / r.length], [0, 0]).map(Math.round);
  console.log("đã ghi", process.argv[3], "tâm tách", mid(split.p.pts), "tâm gộp", mid(merged.ring), "UOR/m", doc.uorPerMaster);
}
