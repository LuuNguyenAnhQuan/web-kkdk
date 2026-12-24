import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// Mã nguồn nạp file .ts không ghi đuôi, Node cần chỉ rõ.
registerHooks({
  resolve(spec, ctx, next) {
    const ts = spec.startsWith(".") && !/\.\w+$/.test(spec) ? new URL(`${spec}.ts`, ctx.parentURL) : null;
    return next(ts && existsSync(fileURLToPath(ts)) ? `${spec}.ts` : spec, ctx);
  },
});
const { surveyElements, DEFAULT_SHOW } = await import("../app/lib/survey-dgn.ts");
const { surveyGroups, surveyIssues, inGroups } = await import("../app/lib/survey.ts");
const at = (name, height, code = "", dx = 0) => ({ name, code, north: 1738000, east: 549000 + dx, height });
const one = () => 1;

test("phun điểm đúng quy cách gCadas ghi trong V8i", () => {
  const [v, h, height, code, name] = surveyElements([at("30", 51.4934, "bt")], DEFAULT_SHOW, one);
  const x = 49_000_000, y = 738_000_000; // mm, trừ gốc bản vẽ
  assert.deepEqual(v.pts, [[x, y - 624], [x, y + 624]]);
  assert.deepEqual(h.pts, [[x + 624, y], [x - 624, y]]);
  assert.deepEqual([v.level, v.color, v.style, v.weight], [1, 1, 0, 0]);
  assert.deepEqual([height.text, code.text, name.text], ["51.4934", "bt", "30"]);
  for (const t of [height, code, name]) assert.deepEqual([t.level, t.color, t.h, t.rot], [1, 2, 500, 0]);
  assert.deepEqual([height.origin, code.origin, name.origin], [[x - height.len, y], [x, y], [x, y - 500]]);
});

test("độ cao 0, mã trống và mục đã tắt thì không phun", () => {
  assert.deepEqual(surveyElements([at("1", 0)], DEFAULT_SHOW, one).flatMap((e) => e.text ?? []), ["1"]);
  assert.equal(surveyElements([at("1", 5, "r")], { ...DEFAULT_SHOW, name: false, code: false }, one).length, 3);
});

test("nhóm lọc và cảnh báo điểm", () => {
  const list = [at("1", 5, "r"), at("2", 5, "r", 10), at("nha1", 0, "r", 20), at("nha1", 5, "r", 9000)];
  assert.deepEqual(surveyGroups(list).map((g) => [g.label, g.count]), [["Tên chỉ có số", 2], ["Tên nha", 2]]);
  assert.equal(list.filter((p) => inGroups(p, new Set(["ten:nha"]))).length, 2);
  assert.equal(surveyIssues(list).length, 3);
  assert.deepEqual(surveyIssues(list.slice(0, 2)), []);
});
