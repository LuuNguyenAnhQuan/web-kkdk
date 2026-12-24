import assert from "node:assert/strict";
import test from "node:test";
import { toWorkbook } from "../app/lib/convert.ts";
import { declareItems, filterWork, peopleRows, workBook, workRows } from "../app/lib/work-report.ts";

const line = (no, action, at) => ({ no, action, at, by: "a" });

test("lịch sử kê khai: mỗi lần lưu nhận đúng kết quả duyệt sau nó", () => {
  const log = [line(1, "khai", "1"), line(2, "khai", "2"), line(1, "tuchoi", "3"), line(1, "khai", "4"), line(1, "duyet", "5"), line(1, "tuchoi", "6"), line(1, "khai", "7")];
  assert.deepEqual(declareItems(log).map((x) => [x.entry.no, x.entry.at, x.status, x.decision?.at]), [
    [1, "7", "cho", undefined], [1, "4", "duyet", "5"], [2, "2", "cho", undefined], [1, "1", "tuchoi", "3"],
  ]);
});

const ms = (text) => new Date(text).getTime();
const work = {
  sheet: "20662-37", tenXa: "xã A",
  changes: [{ id: 1, kind: "tach", status: "duyet", created_at: ms("2026-12-20T08:00:00"), reviewed_at: ms("2026-12-20T09:00:00"), created_user: "an", reviewed_user: "doi", data: { before: [{ no: "23", area: 300 }], after: [{ no: "23", area: 100 }, { no: "49", area: 200 }] } }],
  log: [{ no: "5", user: "an", at: ms("2026-12-21T23:59:30"), code: "khai", note: "", fields: ["Chủ sử dụng"] }, { no: "5", user: "doi", at: ms("2026-12-22T07:00:00"), code: "tuchoi", note: "Sai tên" }],
  drawings: [{ id: 3, kind: "net", status: "cho", parcel_no: "", land_use: "", note: "=1+1", area: null, points: [], created_user: "binh", created_at: ms("2026-12-22T00:00:00"), reviewed_user: null, reviewed_at: null }],
};

test("báo cáo công việc: đủ dòng, lọc ngày tính cả hai đầu, tổng hợp theo người", () => {
  const rows = workRows(work);
  assert.deepEqual(rows.map((r) => [r.kind, r.to, r.by, r.before, r.after, r.status, r.reason]), [
    ["tach", "37", "an", "23", "23, 49", "duyet", ""], ["ve", "37", "binh", "", "", "cho", ""], ["khai", "37", "an", "", "5", "tuchoi", "Sai tên"],
  ]);
  assert.deepEqual(filterWork(rows, { user: "", from: "2026-12-21", until: "2026-12-21" }).map((r) => r.kind), ["khai"]);
  assert.deepEqual(filterWork(rows, { user: "an", from: "", until: "" }).map((r) => r.kind), ["khai", "tach"]);
  assert.deepEqual(peopleRows(rows).map((p) => [p.user, p.count, p.cho, p.duyet, p.bad]), [
    ["an", { tach: 1, gop: 0, khai: 1, ve: 0 }, 0, 1, 1], ["binh", { tach: 0, gop: 0, khai: 0, ve: 1 }, 1, 0, 0],
  ]);
});

test("báo cáo công việc: file Excel có 5 trang, chữ không thành công thức", () => {
  const book = workBook(workRows(work), (u) => u.toUpperCase(), ["Phạm vi: tờ 37"]);
  assert.deepEqual(book.map((p) => p.name), ["Tổng hợp", "Tách thửa", "Gộp thửa", "Kê khai thửa", "Vẽ mới"]);
  const text = new TextDecoder().decode(toWorkbook(book));
  assert.match(text, /=1\+1<\/t>/);
  assert.doesNotMatch(text, /<f>/);
});
