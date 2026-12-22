import assert from "node:assert/strict";
import { snapPoint } from "../public/batdiem.js";
import { splitPolygon, ringArea } from "../public/hinhthua.js";
const segs = [[[0, 0], [100, 0]], [[50, -50], [50, 50]]];
assert.deepEqual(snapPoint([3, 2], segs, "key", 5).pt, [0, 0]);
assert.deepEqual(snapPoint([27, 1], segs, "near", 5).pt, [27, 0]);
assert.deepEqual(snapPoint([51, 2], segs, "inter", 5).pt, [50, 0]);
assert.deepEqual(snapPoint([49, 1], segs, "mid", 5).pt, [50, 0]);
assert.deepEqual(snapPoint([80, 2], segs, "perp", 5, [30, 40]).pt, [30, 0]);
assert.equal(snapPoint([3, 2], segs, "off", 5), null);
assert.equal(snapPoint([30, 30], segs, "key", 5), null);
// Đường cắt bắt đúng lên ranh (không thò ra ngoài) vẫn tách được.
const o = [5e8 + 0.3, 1.9e9 + 0.7], w = (p) => p.map(([x, y]) => [x + o[0], y + o[1]]);
const ring = w([[0, 0], [10000, 0], [10000, 10000], [0, 10000]]);
for (const line of [[[5000, 0], [5000, 10000]], [[0, 0], [10000, 10000]], [[2500, 0], [10000, 10000]], [[5000, 0], [5000, 11000]]]) {
  const parts = splitPolygon(ring, w(line), 1);
  assert.ok(Math.abs(parts.reduce((s, p) => s + ringArea(p), 0) - 1e8) < 1);
}
assert.throws(() => splitPolygon(ring, w([[5000, 0], [5000, 5000]]), 1));
// Điểm bắt lệch ranh vài cm vẫn tách được; lệch xa thì báo rõ cách ranh bao nhiêu.
const L = w([[0, 0], [10000, 0], [10000, 4000], [4000, 4000], [4000, 10000], [0, 10000]]);
for (const [r, line] of [[ring, [[10, 10], [10000, 10000]]], [ring, [[5000, 3], [5000, 10040]]], [L, [[4000, 4000], [0, 0]]], [L, [[4030, 3980], [2000, 0]]]]) {
  assert.equal(splitPolygon(r, w(line), 1).length, 2);
}
assert.throws(() => splitPolygon(ring, w([[5000, 500], [5000, 10000]]), 1), /cách ranh 0\.50 m/);
console.log("PASS bắt điểm và tách từ điểm trên ranh");
