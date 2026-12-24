// Kiểm tra tỉnh theo mã xã. Chạy: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { PROVINCES, provinceOf } from "../app/lib/provinces.ts";

test("tra tỉnh theo mã xã", () => {
  assert.equal(provinceOf("20662"), "Thành phố Đà Nẵng"); // xã Quế Sơn Trung, Quảng Nam cũ
  assert.equal(provinceOf("22345"), "Tỉnh Khánh Hòa");
  assert.equal(provinceOf("00004"), "Thành phố Hà Nội");
  assert.equal(provinceOf("26506"), "Thành phố Hồ Chí Minh"); // Vũng Tàu cũ
  assert.equal(provinceOf("32248"), "Tỉnh Cà Mau");
});
test("mã sai dạng hoặc không có thì để trống", () => {
  for (const code of ["", "abc", "4", "206620", "99999", "00001"]) assert.equal(provinceOf(code), "");
});
test("đủ 34 tỉnh thành", () => assert.equal(new Set(PROVINCES).size, 34));
