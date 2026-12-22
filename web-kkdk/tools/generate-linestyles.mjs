// Giải mã thư viện line style RSC V8i, không cần MicroStation hay gói npm.
// Chạy từ web-kkdk: node tools/generate-linestyles.mjs
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const decoder = new TextDecoder("windows-1252");

function readNames(bytes, aligned) {
  if (bytes.length < 8 || bytes.readUInt32LE(0) !== 7) return null;
  const count = bytes.readUInt32LE(4);
  const names = [];
  let pos = 8;
  for (let i = 0; i < count; i++) {
    if (pos + 36 > bytes.length || bytes.readUInt32LE(pos) !== 7) return null;
    const length = bytes.readUInt32LE(pos + 32);
    if (!length || pos + 36 + length > bytes.length || bytes[pos + 35 + length] !== 0) return null;
    const name = decoder.decode(bytes.subarray(pos + 36, pos + 35 + length));
    if (!name || /[\x00-\x1f]/.test(name)) return null;
    names.push({ name, type: bytes.toString("ascii", pos + 4, pos + 8), id: bytes.readUInt32LE(pos + 8) });
    pos += 36 + (aligned ? (length + 3) & ~3 : length);
  }
  return pos === bytes.length ? names : null;
}

function readStrokes(bytes) {
  if (!bytes || bytes.length < 208) return null;
  const count = bytes.readUInt32LE(204);
  if (!count || count > 1024 || bytes.length !== 208 + count * 48) return null;
  const strokes = [];
  for (let i = 0; i < count; i++) {
    const offset = 208 + i * 48;
    const length = bytes.readDoubleLE(offset);
    const startWidth = bytes.readDoubleLE(offset + 8);
    const endWidth = bytes.readDoubleLE(offset + 16);
    const flag = bytes[offset + 44];
    if (![length, startWidth, endWidth].every(v => Number.isFinite(v) && v >= 0) || flag > 1) return null;
    strokes.push({ length, dash: flag === 1, startWidth, endWidth, flags: Array.from(bytes.subarray(offset + 44, offset + 48)) });
  }
  return strokes.some(s => s.length > 0) ? strokes : null;
}

// Kiểu ghép (SLsl): u32 số thành phần @172; mỗi thành phần 56 byte từ @176:
// loại (4 chữ), id u32, ..., độ lệch ngang (f64 @+24, đơn vị bản đồ). Chỉ lấy phần gạch; ký hiệu điểm bỏ qua.
function readCompound(groups, bytes, shift = 0, depth = 0) {
  const parts = [];
  if (!bytes || bytes.length < 176 || depth > 3) return parts;
  const count = bytes.readUInt32LE(172);
  if (!count || count > 32 || bytes.length !== 176 + count * 56) return parts;
  for (let i = 0; i < count; i++) {
    const pos = 176 + i * 56;
    const type = bytes.toString("ascii", pos, pos + 4);
    const child = groups.get(type)?.get(bytes.readUInt32LE(pos + 4))?.bytes;
    const offset = shift + bytes.readDoubleLE(pos + 24);
    if (!Number.isFinite(offset) || Math.abs(offset) > 1000) continue;
    if (type === "SLsl") parts.push(...readCompound(groups, child, offset, depth + 1));
    const strokes = type === "CLsl" ? readStrokes(child) : null;
    if (strokes?.some((stroke) => stroke.dash)) parts.push({ offset, strokes });
  }
  return parts;
}

export function decodeRsc(bytes) {
  const header = bytes.toString("ascii", 0, 40);
  if (bytes.length < 84 || !/^(Line Style Library|MicroStation Resource File - Version 5\.0)/.test(header)) return null;
  const directory = bytes.readUInt32LE(76);
  const groupCount = bytes.readUInt32LE(80);
  if (directory < 84 || directory + groupCount * 24 !== bytes.length) return null;
  const groups = new Map();
  for (let i = 0; i < groupCount; i++) {
    const pos = directory + 4 + i * 24;
    const type = bytes.toString("ascii", pos, pos + 4);
    const count = bytes.readUInt32LE(pos + 4);
    const index = bytes.readUInt32LE(pos + 8);
    if (index < 84 || index + count * 32 > directory) return null;
    const resources = new Map();
    for (let j = 0; j < count; j++) {
      const record = index + j * 32;
      const id = bytes.readUInt32LE(record + 4);
      const offset = bytes.readUInt32LE(record + 8);
      const length = bytes.readUInt32LE(record + 12);
      if (offset < 84 || offset + length > directory) return null;
      resources.set(id, { offset, bytes: bytes.subarray(offset, offset + length) });
    }
    groups.set(type, resources);
  }
  const nameTable = groups.get("MNsl")?.get(1)?.bytes;
  if (!nameTable) return null;
  const names = readNames(nameTable, true) || readNames(nameTable, false);
  if (!names) return null;
  return names.map(({ name, type, id }) => {
    const resource = groups.get(type)?.get(id);
    const strokes = type === "CLsl" ? readStrokes(resource?.bytes) : null;
    const kind = strokes ? "stroke" : type === "SLsl" ? "compound" : type === "PLsl" ? "point-symbol" : "unresolved";
    const parts = type === "SLsl" ? readCompound(groups, resource?.bytes) : [];
    const definition = strokes ? { kind, strokes } : parts.length ? { kind, parts } : { kind };
    return { name, type, id, offset: resource?.offset ?? null, definition };
  });
}

export function buildCatalog(files) {
  const catalog = { version: 1, sources: [], styles: {} };
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    const definitions = decodeRsc(bytes);
    if (!definitions) continue;
    const source = catalog.sources.length;
    catalog.sources.push({ path: file, sha256: createHash("sha256").update(bytes).digest("hex"), names: definitions.length });
    for (const { name, type, id, offset, definition } of definitions) {
      const key = name.toLowerCase();
      const alternatives = Object.hasOwn(catalog.styles, key) ? catalog.styles[key] : (catalog.styles[key] = []);
      const signature = JSON.stringify(definition);
      let existing = alternatives.find(({ name, sources, ...rest }) => JSON.stringify(rest) === signature);
      if (!existing) {
        existing = { ...definition, name, sources: [] };
        alternatives.push(existing);
      }
      existing.sources.push({ source, type, id, offset });
    }
  }
  return catalog;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = "C:/ProgramData/Bentley/MicroStation/WorkSpace/System/Symb";
  const macro = "D:/Macro/ToolV8ibyLinh/3.0/macros/Nguon V8i";
  const files = [
    ...fs.readdirSync(directory).filter(name => /\.rsc$/i.test(name)).sort().map(name => path.join(directory, name)),
    path.join(macro, "ht10-25.rsc"), path.join(macro, "HT2015.rsc"),
  ];
  const catalog = buildCatalog(files);
  if (!catalog.sources.length) throw new Error("Không đọc được thư viện RSC nào.");
  fs.writeFileSync(new URL("../public/linestyles.json", import.meta.url), JSON.stringify(catalog, null, 2) + "\n", "utf8");
  console.log(`${catalog.sources.length} thư viện, ${Object.keys(catalog.styles).length} tên kiểu nét.`);
  for (const source of catalog.sources) console.log(`${source.names}\t${source.path}\t${source.sha256}`);
}
