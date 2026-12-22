// Kiểm hàm thuần của đợt 2: nét chấm, màu gốc, đường song song, ốp bản đồ, ghép tên GTP, CSV log.
import assert from "node:assert/strict";
import { lineDash, lineWidth, lineCap, elementColor, offsetPath, lookupLineStyle } from "../public/symbology.js";
import { createOverlay, setLevels, setLocked, overlayLevels, converter } from "../public/oplop.js";
import { findGtp } from "../public/chonfile.js";
import { historyCsv } from "../public/log.js";

const qh = { kind: "stroke", strokes: [{ length: 0.01, dash: true, startWidth: 0.2, endWidth: 0.2 }, { length: 1.3, dash: false, startWidth: 0, endWidth: 0 }] };
for (const ppm of [2, 5, 20, 100]) {
  assert.equal(lineCap(qh), "round");
  assert.ok(lineWidth(0, qh, ppm) >= 2, "chấm đủ to ở " + ppm);
  assert.ok(lineWidth(0, qh, ppm) >= 0.2 * ppm - 1e-9);
}
assert.ok(lineDash(-48, qh, 100).length === 2);
const tuong = { kind: "stroke", strokes: [{ length: 1.5, dash: true, startWidth: 0 }, { length: 0.8, dash: false, startWidth: 0 }] };
assert.equal(lineCap(tuong), "butt");
assert.equal(lineWidth(0, tuong, 100), 1);

assert.equal(elementColor(["#ffffff"], 0, true), "#ffffff");
assert.equal(elementColor(["#ffffff"], 0, false), "#000000");
assert.equal(elementColor([null, "#FF0000"], 1, true), "#ff0000");

assert.deepEqual(offsetPath([[0, 0], [10, 0]], 2), [[0, 2], [10, 2]]);
assert.deepEqual(offsetPath([[0, 0], [10, 0], [10, 10]], -1)[1], [11, -1]);
assert.equal(lookupLineStyle(-5, new Map([[-5, "a"]]), { styles: { a: [{ kind: "compound", parts: [{ offset: 1, strokes: [] }] }] } }).reason, null);
assert.equal(lookupLineStyle(-5, new Map([[-5, "a"]]), { styles: { a: [{ kind: "compound" }] } }).reason, "compound");

const doc = (levels, upm, gox) => ({ elements: levels.map((level) => ({ level })), levels: [], uorPerMaster: upm, goxUor: gox, goyUor: 0 });
const shared = new Set();
const a = createOverlay("a", doc([1, 2], 1000, 0), shared), b = createOverlay("b", doc([2, 3], 1000, 0), shared);
setLocked(b, true, shared);
setLevels([a, b], shared, [2], false);
assert.ok(a.hidden.has(2) && !b.hidden.has(2) && shared.has(2), "file khoá giữ nguyên level");
setLocked(b, false, shared);
assert.ok(b.hidden.has(2), "mở khoá thì theo bảng chung");
assert.deepEqual(overlayLevels([a, b]).map(([l]) => l), [1, 2, 3]);
// Cùng một điểm thực địa (5 m, 7 m) ở file đơn vị và gốc khác nhau.
const map = converter(doc([], 100, 1000), doc([], 1000, -500));
assert.deepEqual(map(1000 + 5 * 100, 7 * 100), [-500 + 5 * 1000, 7 * 1000]);

assert.equal(findGtp("DC90.DGN", ["dc99.gtp", "Dc90.GTP"]), "Dc90.GTP");
assert.equal(findGtp("Tờ 1.dgn", ["Tờ 1.gtp".normalize("NFD")]), "Tờ 1.gtp".normalize("NFD"));
assert.equal(findGtp("a.dgn", ["b.gtp"]), null);

const csv = historyCsv("x-1", [{ parcel_no: "1", at: 0, username: "u", by_name: "=cmd", field: "reg_type", old_value: "", new_value: "moi" }]);
assert.ok(csv.startsWith("\ufeff") && csv.includes('"\'=cmd"') && csv.includes('"Cấp mới"'));
console.log("PASS: đợt 2 (nét chấm, màu gốc, đường song song, ốp bản đồ, ghép GTP, CSV)");
