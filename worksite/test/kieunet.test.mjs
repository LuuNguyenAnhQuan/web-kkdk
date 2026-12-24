import test from "node:test";
import assert from "node:assert/strict";
import { shapesOf } from "../app/lib/kkdk/kieunet.js";
import { lookupLineStyle, readDrawLinks, readSymbology, BY_LEVEL, BY_CELL } from "../app/lib/kkdk/symbology.js";
import { drawOrder } from "../app/lib/kkdk/dgn.js";

const ink = { style: -1, weight: 0, color: 0 };
const dash = (length, on) => ({ length, dash: on, start: 0, end: 0 });
const line = (pts, parts, { symbols = [], ...more } = {}) => ({ pts, closed: false, effectiveSymbology: ink, linePattern: { parts, symbols }, ...more });
const spans = (e) => shapesOf(e, 1000).lines.map((l) => [l.pts[0][0], l.pts[l.pts.length - 1][0]].map((v) => Math.round(v)));

test("gạch theo mét, nhân tỷ lệ và khoảng dời của đối tượng", () => {
  const parts = [{ offset: 0, strokes: [dash(2, true), dash(1, false)] }], pts = [[0, 0], [9000, 0]];
  assert.deepEqual(spans(line(pts, parts)), [[0, 2000], [3000, 5000], [6000, 8000]]);
  assert.deepEqual(spans(line(pts, parts, { styleScale: 2 })), [[0, 4000], [6000, 9000]]);
  assert.deepEqual(spans(line(pts, parts, { styleShift: 1 })), [[0, 1000], [2000, 4000], [5000, 7000], [8000, 9000]]);
});

test("kiểu nét lưu trong file: mỗi cạnh bắt đầu và kết thúc bằng gạch", () => {
  const parts = [{ offset: 0, uor: true, fit: true, strokes: [dash(600, true), dash(400, false)] }];
  assert.deepEqual(spans(line([[0, 0], [2800, 0]], parts)), [[0, 700], [1100, 1700], [2100, 2800]]);
  const corner = [[0, 0], [2200, 0], [2200, 3200]];
  const bends = (more) => shapesOf(line(corner, parts, more), 1000).lines.filter((l) => l.pts.length === 3).length;
  assert.equal(bends(), 0);
  assert.equal(bends({ styleThrough: true }), 1); // một gạch đi qua góc
});

test("ký hiệu nằm giữa gạch, theo tỷ lệ; gạch hở vẽ hai mép", () => {
  const symbols = [[{ center: [0, 0], r: 0.5, fill: true, weight: 0 }]];
  const mark = [{ offset: 0, hidden: true, strokes: [dash(4, true)], marks: [{ symbol: 0, at: 3, stroke: 0 }] }];
  assert.deepEqual(shapesOf(line([[0, 0], [8000, 0]], mark, { symbols }), 1000).discs.map((d) => [d.x, d.r]), [[2000, 500], [6000, 500]]);
  const open = [{ offset: 0, strokes: [{ length: 2, dash: true, start: 1, end: 1, open: true }, dash(1, false)] }];
  assert.deepEqual(shapesOf(line([[0, 0], [2000, 0]], open), 1000).lines.map((l) => l.pts[0][1]).sort((a, b) => a - b), [-500, 500]);
});

test("tra kiểu nét: định nghĩa trong file, kiểu chuẩn, thư viện", () => {
  const names = new Map([[-1, "Continuous"], [-2, "DGN Style 2"], [-3, "DGN Style 3"], [-4, "{Tuong Nha}"], [-5, "la"]]);
  names.own = new Map([[-2, { offset: 0, strokes: [] }]]);
  const catalog = { styles: { "{tuong nha}": [{ offset: 0, strokes: [] }] }, symbols: [] };
  assert.equal(lookupLineStyle(-1, names, catalog).code, 0);
  assert.equal(lookupLineStyle(-2, names, catalog).pattern.parts.length, 1);
  assert.equal(lookupLineStyle(-3, names, catalog).code, 3);
  assert.equal(lookupLineStyle(-4, names, catalog).reason, null);
  assert.equal(lookupLineStyle(-5, names, catalog).reason, "missing-resource");
});

test("đọc ByLevel, ByCell, thông số kiểu nét và độ ưu tiên vẽ", () => {
  const dv = new DataView(new ArrayBuffer(128));
  dv.setUint32(8, 52, true);
  dv.setInt32(36, -3, true);
  dv.setInt32(44, 0x7fffffff, true);
  dv.setUint32(48, 0xffffffff, true);
  dv.setUint32(52, 0xfffffffe, true);
  dv.setUint8(104, 11);
  dv.setUint16(106, 0x79f9, true);
  dv.setUint32(108, 0x80000021, true);
  dv.setFloat64(112, 2, true);
  dv.setFloat64(120, 0.5, true);
  assert.deepEqual(readSymbology(dv, 0, 128), { style: BY_LEVEL, weight: BY_LEVEL, color: BY_CELL });
  assert.deepEqual(readDrawLinks(dv, 0, 128), { styleThrough: true, styleScale: 2, styleShift: 0.5 });
  assert.ok(drawOrder(dv, 0, 5000) < 0);
  dv.setUint32(36, 0x80000000, true);
  assert.equal(drawOrder(dv, 0, 7), 7);
});
