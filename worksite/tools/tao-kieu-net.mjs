// Tạo public/linestyles.json từ thư viện kiểu nét (*.rsc) của MicroStation V8i cài trên máy.
// Chạy từ worksite: node tools/tao-kieu-net.mjs ["thư mục Symb"] [danh mục cũ.json]
// Danh mục cũ (nếu đưa vào) chỉ bổ sung những tên mà thư viện V8i trên máy không có.
//
// Kết quả: { version: 2, styles: { "tên viết thường": [part, ...] }, symbols: [[shape, ...], ...] }
//   part:   { offset, strokes: [{ length, dash, start, end, round?, open? }], marks?: [{ symbol, at, stroke, x?, y?, angle?, own? }], hidden? }
//   at:     1 đầu gạch, 2 cuối gạch, 3 giữa gạch, 4 đầu đường, 8 cuối đường, 16 các đỉnh giữa
//   own:    ký hiệu giữ lực nét riêng (weight của shape), không theo lực nét của đường
//   shape:  { pts, closed, fill?, weight } hoặc { center, r, fill?, weight }
// Mọi chiều dài tính bằng đơn vị bản đồ (mét) khi tỷ lệ kiểu nét bằng 1.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const latin = new TextDecoder("windows-1252");
const round = (v) => Math.round(v * 1e5) / 1e5;

// Mục lục của tệp RSC: loại (4 chữ) -> mã -> dữ liệu.
export function openRsc(bytes) {
  const directory = bytes.readUInt32LE(76), count = bytes.readUInt32LE(80);
  if (directory < 84 || directory + count * 24 !== bytes.length) return null;
  const groups = new Map();
  for (let i = 0; i < count; i++) {
    const at = directory + 4 + i * 24, index = bytes.readUInt32LE(at + 8), items = new Map();
    for (let j = 0; j < bytes.readUInt32LE(at + 4); j++) {
      const row = index + j * 32, start = bytes.readUInt32LE(row + 8);
      items.set(bytes.readUInt32LE(row + 4), bytes.subarray(start, start + bytes.readUInt32LE(row + 12)));
    }
    groups.set(bytes.toString("latin1", at, at + 4), items);
  }
  return groups;
}

// Bảng tên (MNsl). Bản 7 có đầu mục 36 byte, bản 4 (ACLSTYLE.RSC) 24 byte.
function readNames(bytes) {
  const version = bytes.readUInt32LE(0), head = version === 4 ? 24 : 36;
  for (const align of [3, 0]) {
    const names = [];
    let pos = 8;
    for (let i = bytes.readUInt32LE(4); i > 0 && pos + head <= bytes.length; i--) {
      const length = bytes.readUInt32LE(pos + head - 4);
      if (!length || pos + head + length > bytes.length) break;
      const name = latin.decode(bytes.subarray(pos + head, pos + head + length)).split("\0")[0];
      names.push({ name, type: bytes.toString("latin1", pos + 4, pos + 8), id: bytes.readUInt32LE(pos + 8) });
      pos += head + ((length + align) & ~align);
    }
    if (names.length === bytes.readUInt32LE(4)) return names;
  }
  return [];
}

// CLsl: số gạch @204, mỗi gạch 48 byte: dài, rộng đầu, rộng cuối, cờ @44 (bit 0 = có mực), kiểu đầu nét @46.
function readStrokes(bytes) {
  if (!bytes || bytes.length < 208) return null;
  const count = bytes.readUInt32LE(204);
  if (!count || bytes.length !== 208 + count * 48) return null;
  const strokes = Array.from({ length: count }, (_, i) => {
    const at = 208 + i * 48;
    const wide = (bytes[at + 45] & 3) !== 0; // 0: có ghi bề rộng nhưng V8i không dùng
    return {
      length: round(bytes.readDoubleLE(at)), dash: (bytes[at + 44] & 1) === 1,
      start: wide ? round(bytes.readDoubleLE(at + 8)) : 0, end: wide ? round(bytes.readDoubleLE(at + 16)) : 0,
      ...(bytes[at + 46] >= 3 && { round: true }), // đầu nét bo tròn
      ...(bytes[at + 46] === 1 && wide && { open: true }), // chỉ vẽ hai mép, để rỗng ở giữa
    };
  });
  return strokes.every((s) => s.length >= 0 && s.start >= 0 && s.end >= 0) && strokes.some((s) => s.length > 0) ? strokes : null;
}

// Số thực VAX D và số nguyên đảo từ của định dạng DGN V7, dùng trong ký hiệu SPsl.
function vax(b, at) {
  const w = [0, 2, 4, 6].map((k) => b.readUInt16LE(at + k));
  const exponent = (w[0] >> 7) & 255;
  if (!exponent) return 0;
  const fraction = 1 + ((w[0] & 127) + (w[1] + (w[2] + w[3] / 65536) / 65536) / 65536) / 128;
  return (w[0] & 0x8000 ? -1 : 1) * fraction * 2 ** (exponent - 129);
}
const middle = (b, at) => (b.readInt16LE(at) * 65536) + b.readUInt16LE(at + 2);

function arc(cx, cy, a, b, rot, start, sweep) {
  const n = Math.max(6, Math.ceil(Math.abs(sweep) / (Math.PI / 12)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = start + (sweep * i) / n, x = a * Math.cos(t), y = b * Math.sin(t);
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
  });
}

// SPsl: đơn vị trên một mét @216, tổng số byte @324, các phần tử DGN V7 từ @328.
function readSymbol(bytes) {
  const unit = bytes?.readDoubleLE(216);
  if (!(unit > 0)) return [];
  const shapes = [], end = 328 + bytes.readUInt32LE(324);
  let chain = null; // hình ghép (loại 14): nối các cạnh con lại
  for (let at = 328; at + 36 <= end;) {
    const size = 4 + bytes.readUInt16LE(at + 2) * 2, type = bytes[at + 1] & 127, child = (bytes[at] & 128) !== 0;
    let fill = false;
    for (let p = at + 32 + bytes.readUInt16LE(at + 30) * 2; p + 4 <= at + size; p += (bytes[p] + 1) * 2) if (bytes.readUInt16LE(p + 2) === 0x41) fill = true;
    const weight = (bytes.readUInt16LE(at + 34) >> 3) & 31;
    const point = (p) => [middle(bytes, at + p), middle(bytes, at + p + 4)];
    let pts = null, circle = null;
    if (type === 3) pts = [point(36), point(44)];
    else if (type === 4 || type === 6) pts = Array.from({ length: bytes.readUInt16LE(at + 36) }, (_, i) => point(38 + i * 8));
    else if (type === 15) {
      const [a, b, x, y] = [36, 44, 56, 64].map((p) => vax(bytes, at + p));
      if (Math.abs(a - b) < 1e-6 * a) circle = { center: [x, y], r: a };
      else pts = arc(x, y, a, b, (middle(bytes, at + 52) / 360000) * Math.PI / 180, 0, 2 * Math.PI);
    } else if (type === 16) {
      const raw = middle(bytes, at + 40), sweep = raw < 0 ? -(raw + 2 ** 31) : raw || 360 * 360000;
      const [a, b, x, y] = [44, 52, 64, 72].map((p) => vax(bytes, at + p)), k = Math.PI / 180 / 360000;
      pts = arc(x, y, a, b, middle(bytes, at + 60) * k, middle(bytes, at + 36) * k, sweep * k);
    }
    if (type === 14 || type === 12) shapes.push(chain = { pts: [], closed: type === 14, fill, weight });
    else if (circle) shapes.push({ ...circle, fill, weight });
    else if (pts) {
      if (child && chain) chain.pts.push(...pts);
      else { chain = null; shapes.push({ pts, closed: type === 6 || type === 15, fill, weight }); }
    }
    at += size;
  }
  const scale = ([x, y]) => [round(x / unit), round(y / unit)];
  return shapes.filter((s) => s.center || s.pts.length > 1).map(({ pts, center, r, ...rest }) => {
    if (!rest.fill) delete rest.fill;
    return center ? { center: scale(center), r: round(r / unit), ...rest } : { pts: pts.map(scale), ...rest };
  });
}

// Các lớp đường của một kiểu nét: gạch (CLsl), ký hiệu (PLsl) hoặc ghép nhiều lớp lệch nhau (SLsl).
function readParts(groups, type, id, symbolOf, offset = 0, depth = 0) {
  if (type === "\0\0\0\0" && depth) return [{ offset, strokes: [{ length: 1, dash: true, start: 0, end: 0 }] }]; // nét liền có sẵn
  const bytes = groups.get(type)?.get(id);
  if (!bytes || depth > 4) return [];
  if (type === "CLsl") {
    const strokes = readStrokes(bytes);
    return strokes ? [{ offset, strokes }] : [];
  }
  if (type === "PLsl") {
    const strokes = readStrokes(groups.get("CLsl")?.get(bytes.readUInt32LE(156))) ?? [];
    const marks = [];
    for (let i = 0; i < bytes.readUInt32LE(164); i++) {
      const at = 168 + i * 88, flags = bytes.readUInt16LE(at + 10);
      const symbol = symbolOf(bytes.toString("latin1", at, at + 4), bytes.readUInt32LE(at + 4));
      if (symbol < 0) continue;
      const mark = { symbol, at: flags & 31, stroke: bytes.readUInt16LE(at + 8), ...(flags & 0x200 && { own: true }) };
      ["x", "y", null, null, null, "angle"].forEach((key, k) => {
        const value = key ? bytes.readDoubleLE(at + 16 + k * 8) : 0;
        if (Math.abs(value) > 1e-6 && Math.abs(value) < 1e4) mark[key] = round(value);
      });
      marks.push(mark);
    }
    return marks.length ? [{ offset, strokes, hidden: true, marks }] : [];
  }
  if (type !== "SLsl" || bytes.length !== 176 + bytes.readUInt32LE(172) * 56) return [];
  const parts = [];
  for (let i = 0; i < bytes.readUInt32LE(172); i++) {
    const at = 176 + i * 56, shift = bytes.readDoubleLE(at + 24);
    if (!(Math.abs(shift) < 1000)) continue;
    parts.push(...readParts(groups, bytes.toString("latin1", at, at + 4), bytes.readUInt32LE(at + 4), symbolOf, round(offset + shift), depth + 1));
  }
  return parts;
}

export function buildCatalog(files, old = null) {
  const catalog = { version: 2, styles: {}, symbols: [] }, seen = new Map(), clashes = [], empty = [];
  for (const file of files) {
    const groups = openRsc(fs.readFileSync(file));
    if (!groups?.get("MNsl")) continue;
    const symbolOf = (type, id) => {
      const shapes = type === "SPsl" ? readSymbol(groups.get(type)?.get(id)) : [];
      if (!shapes.length) return -1;
      const key = JSON.stringify(shapes);
      if (!seen.has(key)) seen.set(key, catalog.symbols.push(shapes) - 1);
      return seen.get(key);
    };
    const own = new Set(); // trùng tên: trong một thư viện lấy bản đầu, giữa các thư viện V8i lấy bản đọc sau
    for (const table of groups.get("MNsl").values()) for (const { name, type, id } of readNames(table)) {
      const key = name.toLowerCase(), parts = readParts(groups, type, id, symbolOf);
      if (!parts.length) { empty.push(`${path.basename(file)}: ${name}`); continue; }
      if (own.has(key)) continue;
      own.add(key);
      if (Object.hasOwn(catalog.styles, key) && JSON.stringify(parts) !== JSON.stringify(catalog.styles[key])) clashes.push(`${path.basename(file)}: ${name}`);
      catalog.styles[key] = parts;
    }
  }
  let added = 0;
  for (const [key, [first]] of Object.entries(old?.styles ?? {})) {
    if (Object.hasOwn(catalog.styles, key) || !(first.strokes || first.parts)) continue;
    catalog.styles[key] = (first.parts ?? [{ offset: 0, strokes: first.strokes }]).map((p) => ({
      offset: p.offset,
      strokes: p.strokes.map((s) => ({ length: s.length, dash: s.dash, start: s.flags[1] & 3 ? s.startWidth : 0, end: s.flags[1] & 3 ? s.endWidth : 0, ...(s.flags[2] >= 3 && { round: true }) })),
    }));
    added++;
  }
  return { catalog, clashes, empty, added };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2] ?? "C:/ProgramData/Bentley/MicroStation V8i (SELECTseries)/WorkSpace/System/Symb";
  const files = fs.readdirSync(folder).filter((name) => /\.rsc$/i.test(name)).sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1)).map((name) => path.join(folder, name));
  const old = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], "utf8")) : null;
  const { catalog, clashes, empty, added } = buildCatalog(files, old);
  if (!Object.keys(catalog.styles).length) throw new Error("Không đọc được thư viện RSC nào.");
  fs.writeFileSync(new URL("../public/linestyles.json", import.meta.url), JSON.stringify(catalog) + "\n", "utf8");
  console.log(`${Object.keys(catalog.styles).length} tên kiểu nét (${added} lấy từ danh mục cũ), ${catalog.symbols.length} ký hiệu.`);
  console.log(`Trùng tên khác hình, lấy bản đọc sau: ${[...new Set(clashes)].join("; ") || "không"}`);
  console.log(`Không vẽ được: ${[...new Set(empty)].join("; ") || "không"}`);
}
