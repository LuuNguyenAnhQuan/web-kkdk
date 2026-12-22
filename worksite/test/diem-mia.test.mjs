// Kiểm bộ đọc file điểm mia. Chạy: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { addFiles, pointsFromRows, readSurvey, rowsFromText } from "../app/lib/survey.ts";

const read = (text) => pointsFromRows(rowsFromText(text));

test("CSV của máy đo", () => {
  const { points, skipped } = read("1,1738471.584,552728.470,35.403,r\r\nbo.goc,1739440.249,554023.997,0.000,keo\r\n3,0.000,0.000,0.000,cg\r\n4,1738609.868,552382.247,37.875,\r\n");
  assert.equal(skipped, 1);
  assert.deepEqual(points[0], { name: "1", code: "r", north: 1738471.584, east: 552728.47, height: 35.403 });
  assert.equal(points[1].name, "bo.goc");
  assert.deepEqual([points[2].name, points[2].code], ["4", ""]);
});

test("TXT của gCadas cách nhau bằng khoảng trắng, và cột Y đứng trước X", () => {
  assert.deepEqual(read("A1 2427802.853 428615.872 76.986  DH").points[0], { name: "A1", code: "DH", north: 2427802.853, east: 428615.872, height: 76.986 });
  assert.deepEqual(read("5;428615,872;2427802,853;7,5;B").points[0], { name: "5", code: "B", north: 2427802.853, east: 428615.872, height: 7.5 });
});

test("dòng có thêm kinh vĩ độ: chỉ giữ mã", () => {
  const [p] = read("pt17,1763236.5086,476777.4096,639.1827,15:56:33.25198,107:32:05.63322,629.7382,goc nha").points;
  assert.equal(p.code, "goc nha");
});

test("Excel có dòng tiêu đề, không có tên điểm", async () => {
  const { toXlsx } = await import("../app/lib/convert.ts");
  const file = await readSurvey("a.xlsx", toXlsx([["Tọa độ X", "Tọa độ Y", "Ghi chú"], [1763190.273, 477476.644, "Góc & rào"], [1763219.844, 477414.676, ""]], "Diem"));
  assert.deepEqual(file.points.map((p) => [p.name, p.code]), [["1", "Góc & rào"], ["2", ""]]);
});

test("file trùng tên khác nội dung thì giữ cả hai, giống hệt thì không thêm", async () => {
  const file = (line) => readSurvey("20261018_1.csv", new TextEncoder().encode(line));
  const a = await file("1,1738471.584,552728.470,35.403,r"), b = await file("1,1738400.000,552700.000,35.000,r");
  assert.deepEqual(addFiles([a], [b, a]).map((f) => f.name), ["20261018_1.csv", "20261018_1.csv (2)"]);
});

test("file không có toạ độ và file .xls cũ báo lỗi rõ", async () => {
  await assert.rejects(readSurvey("a.csv", new TextEncoder().encode("a,b,c")), /Không thấy dòng nào/);
  await assert.rejects(readSurvey("a.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /\.xlsx/);
});
