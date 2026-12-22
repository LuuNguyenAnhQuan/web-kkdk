// Mọi thửa đều đặt được khối nhãn 6 dòng nằm trọn trong ranh (đọc file thật, không sửa).
import fs from "node:fs";
import assert from "node:assert/strict";
import { parseDgn } from "../public/dgn.js";
import { buildParcels } from "../public/thua.js";
import { exportDgnWithNodes, fitBlock } from "../public/dgnwrite.js";

const L = [[0, 0], [100, 0], [100, 20], [20, 20], [20, 100], [0, 100]];
const f = fitBlock(L, 2, 1, 1000);
for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
  const px = f.x + x * f.s * 0.999, py = f.y + y * f.s * 0.5 * 0.999;
  assert.ok(px >= 0 && py >= 0 && (px <= 20 || py <= 20) && px <= 100 && py <= 100, "khung ra ngoài thửa chữ L");
}
console.log("PASS thửa chữ L");

// Kiểm lại một khung chữ bằng cách rải điểm: trong ranh, ngoài các thửa nằm lọt bên trong.
const trong = (x, y, r) => r.reduce((o, a, i) => { const b = r[(i + 1) % r.length];
  return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !o : o; }, false);
function namTron(cx, cy, w, h, ring, holes) {
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const x = cx + (i / 10 - 0.5) * w * 0.99, y = cy + (j / 10 - 0.5) * h * 0.99;
    if (!trong(x, y, ring) || holes.some((r) => trong(x, y, r))) return false;
  }
  return true;
}
const ngoai = [[0, 0], [100, 0], [100, 100], [0, 100]], dao = [[20, 20], [80, 20], [80, 80], [20, 80]];
const d = fitBlock(ngoai, 2, 1, 1000, [dao]);
assert.ok(namTron(d.x, d.y, 2 * d.s, d.s, ngoai, [dao]), "chữ đè lên thửa đảo");
console.log("PASS thửa đảo");

const file = process.argv[2] || "C:/Users/Admin/Desktop/test/DC90.dgn";
const raw = new Uint8Array(fs.readFileSync(file));
const doc = await parseDgn(raw);
const { parcels } = buildParcels(doc);
const lines = ["90", "1234", "Chủ Thử Tên Dài Vừa", "Thôn Mẫu Số Một", "0900 000 000", "nguoithu"];
const t0 = Date.now();
const r = await exportDgnWithNodes(raw, parcels.map((p) => ({ x: p.pts[0][0], y: p.pts[0][1], lines, ring: p.pts })), { level: 62, uorPerMaster: doc.uorPerMaster });
assert.equal(r.count, parcels.length);
assert.equal(r.overflow, 0);
assert.equal(r.boxes.length, parcels.length);
const loi = r.boxes.filter((b) => !namTron(b.x, b.y, b.w, b.h, parcels[b.i].pts, b.holes)).length;
assert.equal(loi, 0, `${loi} khung chữ ra ngoài thửa`);
console.log("thửa có thửa lọt bên trong:", r.boxes.filter((b) => b.holes.length).length);
console.log("PASS", file.split("/").pop(), parcels.length, "thửa, chữ bé:", r.small, "ms", Date.now() - t0);
