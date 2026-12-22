// Kiểm phần nối điểm mia và báo đè thửa. Chạy: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { connect, overlapped, toMeters, toUor } from "../app/lib/drawing.ts";

const marks = [["1", 0, 0], ["2", 10, 0], ["3", 10, 10], ["A7", 0, 10]].map(([name, x, y]) => ({ name, pt: [x, y] }));

test("nối theo tên, không phân biệt hoa thường", () => {
  assert.deepEqual(connect("1-2, 3 a7-1", marks).points, [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]);
  assert.throws(() => connect("1-9-9", marks), /Không có điểm 9 trong/);
  assert.throws(() => connect(" - ", marks), /Nhập tên/);
});

test("tên trùng ở nhiều file: chọn dãy ngắn nhất", () => {
  const more = [{ name: "1", pt: [900, 900] }, { name: "3", pt: [500, 0] }, ...marks];
  const r = connect("1-2-3", more);
  assert.deepEqual(r.points, [[0, 0], [10, 0], [10, 10]]);
  assert.deepEqual(r.repeated, ["1", "3"]);
  assert.deepEqual(connect("1", more, [890, 890]).points, [[900, 900]]); // nối tiếp nét đang dở
});

test("báo đè thửa, chung cạnh thì không báo", () => {
  const sq = (x, y, w = 10) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w]], old = [{ no: 4, ring: sq(0, 0) }];
  assert.deepEqual(overlapped(sq(10, 0), old, 0.05), []); // kề nhau
  assert.deepEqual(overlapped(sq(10.04, 0), old, 0.05), []);
  assert.deepEqual(overlapped(sq(5, 5), old, 0.05), [4]); // chờm
  assert.deepEqual(overlapped(sq(0, 0), old, 0.05), [4]); // trùng khít
  assert.deepEqual(overlapped(sq(3, 3, 2), old, 0.05), [4]); // nằm gọn bên trong
  assert.deepEqual(overlapped(sq(-5, -5, 30), old, 0.05), [4]); // trùm ra ngoài
  assert.deepEqual(overlapped([[-5, 4], [15, 4], [15, 6], [-5, 6]], old, 0.05), [4]); // cắt ngang
});

test("đổi mét và UOR không lệch quá 0,1 mm", () => {
  const g = { upm: 1000, gox: -123456, goy: 789 }, p = [554322.1713, 1732935.6814];
  assert.deepEqual(toMeters(g, toUor(g, p)), p);
});
