// Dựng ranh giới xã rút gọn cho trang nối vẽ: node tools/tao-ranh-xa.mjs <thư mục geojson đã giải nén>
// Nguồn: vn_provinces_wards_geojson.zip của github.com/thanglequoc/vietnamese-provinces-database (giấy phép MIT).
// Ghi public/ranh-xa/index.json (khung bao từng tỉnh) và mỗi tỉnh một file. Toạ độ là số nguyên, đơn vị 0,00001 độ (khoảng 1 m).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { provinceOf } from "../app/lib/provinces.ts";

const SCALE = 1e5, TOLERANCE = 8; // bỏ điểm lệch dưới khoảng 8 m so với ranh gốc
const source = process.argv[2], target = new URL("../public/ranh-xa/", import.meta.url);
const units = JSON.parse(readFileSync(new URL("../public/don-vi.json", import.meta.url), "utf8"));

// Douglas-Peucker, không đệ quy.
function simplify(ring) {
  const keep = new Uint8Array(ring.length), stack = [[0, ring.length - 1]];
  keep[0] = keep[ring.length - 1] = 1;
  while (stack.length) {
    const [from, to] = stack.pop(), [ax, ay] = ring[from], dx = ring[to][0] - ax, dy = ring[to][1] - ay, long = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let i = from + 1; i < to; i++) {
      const px = ring[i][0] - ax, py = ring[i][1] - ay, t = long ? Math.max(0, Math.min(1, (px * dx + py * dy) / long)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > TOLERANCE) { keep[at] = 1; stack.push([from, at], [at, to]); }
  }
  return ring.filter((_, i) => keep[i]);
}
const boxOf = (points) => points.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
// Đưa dấu thanh về cuối từ để "Hoà" khớp "Hòa".
const key = (name) => name.normalize("NFD").toLowerCase().split(/\s+/).map((w) => w.replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "") + (w.match(/[\u0300\u0301\u0303\u0309\u0323]/g) ?? []).join("")).join(" ");

const byName = new Map(Object.entries(units).map(([tinh, list]) => [tinh, { tinh, list: new Map(list.map((x) => [key(x), x])) }]));
const index = [], missing = [];
let total = 0;
mkdirSync(target, { recursive: true });
for (const folder of readdirSync(source)) {
  const wards = [];
  let province = null;
  for (const file of readdirSync(join(source, folder, "wards"))) {
    const { features } = JSON.parse(readFileSync(join(source, folder, "wards", file), "utf8")), { properties: p, geometry } = features[0];
    province ??= byName.get(provinceOf(p.code));
    // Vài xã vừa lên phường: không khớp cả loại thì khớp theo tên, miễn là tỉnh chỉ có một nơi tên đó.
    const same = [...(province?.list.values() ?? [])].filter((x) => key(x.replace(/^(Xã|Phường|Đặc khu) /, "")) === key(p.name));
    const xa = province?.list.get(key(p.fullName)) ?? (same.length === 1 ? same[0] : undefined);
    if (!xa) { missing.push(`${folder}/${file} ${p.fullName}`); continue; }
    const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    const rings = polygons.flat().map((r) => simplify(r.map(([x, y]) => [Math.round(x * SCALE), Math.round(y * SCALE)]))).filter((r) => r.length > 3);
    // Mỗi vòng: điểm đầu, rồi độ lệch so với điểm trước.
    const packed = rings.map((r) => r.flatMap(([x, y], i) => (i ? [x - r[i - 1][0], y - r[i - 1][1]] : [x, y])));
    wards.push([xa, boxOf(rings.flat()), packed]);
  }
  if (!province) { missing.push(folder); continue; }
  const name = `${folder.slice(0, 2)}.json`, text = JSON.stringify(wards);
  if (wards.length !== province.list.size) missing.push(`${province.tinh}: ${wards.length}/${province.list.size} xã`);
  writeFileSync(new URL(name, target), text);
  total += text.length;
  index.push([province.tinh, name, boxOf(wards.flatMap(([, b]) => [[b[0], b[1]], [b[2], b[3]]]))]);
}
writeFileSync(new URL("index.json", target), JSON.stringify(index));
console.log(`${index.length} tỉnh, ${(total / 1e6).toFixed(1)} MB. Không khớp: ${missing.length}`, missing.slice(0, 20).join("\n"));
