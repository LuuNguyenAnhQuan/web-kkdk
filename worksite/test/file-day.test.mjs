import assert from "node:assert/strict";
import test from "node:test";
import { fileDay } from "../app/lib/file-day.ts";

test("ngày trong tên file theo giờ của máy, không theo giờ UTC", () => {
  assert.equal(fileDay(new Date(2026, 11, 23, 2, 30)), "2026-12-23");
  assert.equal(fileDay(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});
