// Kiểm phép tính của phần vẽ và đo. Chạy: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BOUNDARY_LEVELS, buildParcels } from "../app/lib/kkdk/thua.js";
import { addPoint, angleAt, azimuth, dms, finish, NEW_SKETCH, ortho, pathM, redo, selfCrosses, undo } from "../app/lib/sketch.ts";
import { createSnapIndex, findSnap } from "../app/lib/snap.ts";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} khác ${b}`);

test("đo dài, chu vi, phương vị, góc", () => {
  const square = [[0, 0], [10000, 0], [10000, 10000], [0, 10000]];
  near(pathM(square, 1000), 30);
  near(pathM(square, 1000, true), 40);
  near(azimuth([0, 0], [0, 5]), 0); // Bắc
  near(azimuth([0, 0], [5, 0]), 90); // Đông
  near(azimuth([0, 0], [-5, 0]), 270); // Tây
  near(angleAt([10, 0], [0, 0], [0, 10]), 90);
  near(angleAt([-1, 10], [0, 0], [1, 10]), 2 * Math.atan(0.1) * 180 / Math.PI); // góc vắt qua hướng Bắc
  assert.equal(dms(35.508333333), `35°30'30"`);
  assert.equal(dms(59.99999), `60°00'00"`); // không ra 59°59'60"
});

test("vùng tự cắt", () => {
  assert.equal(selfCrosses([[0, 0], [10, 0], [10, 10], [0, 10]]), false);
  assert.equal(selfCrosses([[0, 0], [10, 10], [10, 0], [0, 10]]), true);
});

test("giữ Shift: thẳng hoặc vuông góc với cạnh trước", () => {
  assert.deepEqual(ortho([[0, 0]], [10, 3]), [10, 0]);
  assert.deepEqual(ortho([[0, 0]], [3, 10]), [0, 10]);
  const [x, y] = ortho([[0, 0], [10, 10]], [21, 19]); // kéo dài cạnh 45 độ
  near(x, 20); near(y, 20);
  const [u, v] = ortho([[0, 0], [10, 10]], [5, 16]); // vuông góc với cạnh 45 độ
  near((u - 10) * 10 + (v - 10) * 10, 0);
});

test("thêm điểm, kết thúc, hoàn tác, làm lại", () => {
  let h = addPoint(addPoint(NEW_SKETCH, [0, 0], "length"), [1, 0], "length");
  assert.equal(addPoint(h, [1, 0], "length"), h); // bấm trùng điểm
  h = finish(h, "length");
  assert.equal(h.now.done, true);
  assert.equal(addPoint(h, [9, 9], "length").now.points.length, 1); // mở nét mới
  h = undo(undo(h));
  assert.equal(h.now.points.length, 1);
  assert.equal(redo(h).now.points.length, 2);
  assert.equal(addPoint(h, [5, 5], "length").future.length, 0); // vẽ tiếp thì bỏ phần làm lại
  assert.equal(undo(NEW_SKETCH), NEW_SKETCH);
  const area = [[0, 0], [9, 0], [9, 9], [0, 0]].reduce((s, p) => addPoint(s, p, "area"), NEW_SKETCH);
  assert.deepEqual([area.now.done, area.now.points.length], [true, 3]); // bấm lại điểm đầu thì khép vùng
  const angle = [[1, 0], [0, 0], [0, 1]].reduce((s, p) => addPoint(s, p, "angle"), NEW_SKETCH);
  assert.equal(angle.now.done, true);
});

test("lưới tìm điểm cho cùng kết quả với cách dò hết", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const paths = Array.from({ length: 800 }, (_, i) => {
    const x = rnd() * 1e6, y = rnd() * 1e6, long = i % 50 === 0 ? 8e5 : 2e4;
    return { pts: [[x, y], [x + (rnd() - 0.5) * long, y + (rnd() - 0.5) * long], [x, y + 500]], closed: i % 2 === 0, level: i % 3 };
  });
  const index = createSnapIndex(paths);
  const all = [];
  for (const { pts, closed, level } of paths) for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) if (level !== 1) all.push([pts[i], pts[(i + 1) % pts.length]]);
  let hits = 0;
  for (let i = 0; i < 400; i++) {
    const cursor = [rnd() * 1e6, rnd() * 1e6], tol = 12000;
    for (const mode of ["key", "near", "mid", "inter", "auto"]) {
      const a = findSnap(cursor, index(cursor, tol, new Set([1])), mode, tol, null), b = findSnap(cursor, all, mode, tol, null);
      if (b) hits++;
      assert.equal(a === null, b === null);
      if (a) near(Math.hypot(a.pt[0] - cursor[0], a.pt[1] - cursor[1]), Math.hypot(b.pt[0] - cursor[0], b.pt[1] - cursor[1]));
    }
  }
  assert.ok(hits > 100);
});

test("tự bắt: đỉnh trước, rồi giao điểm, trung điểm, trên cạnh", () => {
  const segs = [[[0, 0], [100, 0]], [[30, -50], [30, 50]]];
  const at = (p) => findSnap(p, segs, "auto", 5, null)?.type ?? null;
  assert.equal(at([1, 1]), "key");
  assert.equal(at([31, 1]), "inter");
  assert.equal(at([51, 2]), "mid");
  assert.equal(at([75, 2]), "near");
  assert.equal(at([75, 30]), null);
  // Chân vuông góc hạ từ điểm trước, chỉ bắt khi con trỏ ở gần chân.
  assert.equal(findSnap([71, 2], segs, "auto", 5, [70, 40]).type, "perp");
  assert.equal(findSnap([85, 2], segs, "auto", 5, [70, 40]).type, "near");
});

test("dựng thửa dùng cả ranh ở level chỉ giới đường và kênh mương", () => {
  assert.deepEqual(DEFAULT_BOUNDARY_LEVELS, [10, 21, 23, 31, 32, 38]);
  const line = (level, ...pts) => ({ id: level, level, pts, closed: false });
  const doc = { uorPerMaster: 1000, goxUor: 0, goyUor: 0, elements: [
    line(10, [0, 0], [10000, 0], [10000, 10000]), line(23, [10000, 10000], [0, 10000]), line(32, [0, 10000], [0, 0]),
  ] };
  assert.equal(buildParcels(doc).parcels.length, 1);
  assert.equal(buildParcels(doc, { boundaryLevels: [10, 31] }).parcels.length, 0);
});
