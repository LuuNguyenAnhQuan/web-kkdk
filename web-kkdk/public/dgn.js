// Bộ đọc DGN V8 (OLE2/CFB + zlib) tự viết. Chạy được trong trình duyệt và Node 18+.
// Chỉ đọc: không ghi, không gọi mạng. Định dạng theo ghi chú trong KET_QUA.md.
// Toạ độ trả về là UOR (đơn vị gốc của file); dùng toMeters() để ra mét.

import { BY_LEVEL, readSymbology, resolveSymbology, lookupLineStyle } from "./symbology.js";

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const UTF16 = new TextDecoder("utf-16le");
const CP1252 = new TextDecoder("windows-1252");
const ENDOFCHAIN = 0xfffffffe;

function isOle2(u8) {
  if (!u8 || u8.length < 8) return false;
  for (let i = 0; i < 8; i++) if (u8[i] !== OLE2_MAGIC[i]) return false;
  return true;
}

// ---- 1. CFB (OLE2) ----------------------------------------------------------
export function readCfb(raw) {
  if (raw.length < 512 || !isOle2(raw)) {
    throw new Error("Tệp không phải DGN V8 (không có tiêu đề OLE2).");
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const secShift = dv.getUint16(30, true);
  const miniShift = dv.getUint16(32, true);
  if (secShift < 7 || secShift > 16 || miniShift < 4 || miniShift > 12) {
    throw new Error(`Tiêu đề OLE2 không hợp lệ (secShift=${secShift}, miniShift=${miniShift}).`);
  }
  const secSize = 1 << secShift;
  const miniSize = 1 << miniShift;
  const miniCutoff = dv.getUint32(56, true);
  const dirStart = dv.getUint32(48, true);
  const miniFatStart = dv.getUint32(60, true);
  const firstDifatSec = dv.getUint32(68, true);
  const numDifatSecs = dv.getUint32(72, true);

  const difat = [];
  for (let i = 0; i < 109; i++) {
    const s = dv.getUint32(76 + i * 4, true);
    if (s < 0xfffffffc) difat.push(s);
  }
  if (firstDifatSec < 0xfffffffc && numDifatSecs > 0) {
    let cur = firstDifatSec;
    const perSec = secSize / 4 - 1;
    for (let k = 0; k < numDifatSecs && cur < 0xfffffffc; k++) {
      const off = (cur + 1) * secSize;
      if (off + secSize > raw.length) break;
      for (let i = 0; i < perSec; i++) {
        const s = dv.getUint32(off + i * 4, true);
        if (s < 0xfffffffc) difat.push(s);
      }
      cur = dv.getUint32(off + perSec * 4, true);
    }
  }

  const entriesPerSec = secSize / 4;
  const fat = new Uint32Array(difat.length * entriesPerSec);
  let fatPos = 0;
  for (const s of difat) {
    const off = (s + 1) * secSize;
    if (off + secSize > raw.length) break;
    for (let i = 0; i < entriesPerSec; i++) fat[fatPos++] = dv.getUint32(off + i * 4, true);
  }

  function readChain(start, size = null) {
    const chunks = [];
    let cur = start;
    let seen = 0;
    let total = 0;
    while (cur < 0xfffffffc && cur < fatPos && seen < fatPos) {
      const off = (cur + 1) * secSize;
      if (off >= raw.length) break;
      const chunk = raw.subarray(off, Math.min(off + secSize, raw.length));
      chunks.push(chunk);
      total += chunk.length;
      if (size !== null && total >= size) break;
      cur = fat[cur];
      seen++;
    }
    const finalLen = size !== null ? Math.min(size, total) : total;
    const out = new Uint8Array(finalLen);
    let p = 0;
    for (const c of chunks) {
      const take = Math.min(c.length, finalLen - p);
      if (take <= 0) break;
      out.set(c.subarray(0, take), p);
      p += take;
    }
    return out;
  }

  const dirBytes = readChain(dirStart);
  const dirDv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const rootStart = dirDv.getUint32(116, true);
  const rootSize = dirDv.getUint32(120, true);
  const miniStream = rootStart < 0xfffffffc ? readChain(rootStart, rootSize) : new Uint8Array(0);

  let miniFat = new Uint32Array(0);
  if (miniFatStart < 0xfffffffc) {
    const mfBytes = readChain(miniFatStart);
    const mfDv = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
    miniFat = new Uint32Array(Math.floor(mfBytes.length / 4));
    for (let i = 0; i < miniFat.length; i++) miniFat[i] = mfDv.getUint32(i * 4, true);
  }

  function readMiniChain(start, size) {
    const out = new Uint8Array(size);
    let cur = start;
    let seen = 0;
    let p = 0;
    while (cur < 0xfffffffc && cur < miniFat.length && seen < miniFat.length && p < size) {
      const off = cur * miniSize;
      const take = Math.min(miniSize, size - p, Math.max(0, miniStream.length - off));
      if (take > 0) {
        out.set(miniStream.subarray(off, off + take), p);
        p += take;
      }
      cur = miniFat[cur];
      seen++;
    }
    return out;
  }

  const entries = [];
  for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
    const nlen = dirDv.getUint16(i + 64, true);
    const objType = dirBytes[i + 66];
    const left = dirDv.getUint32(i + 68, true);
    const right = dirDv.getUint32(i + 72, true);
    const child = dirDv.getUint32(i + 76, true);
    const st = dirDv.getUint32(i + 116, true);
    const sz = dirDv.getUint32(i + 120, true);
    const name = UTF16.decode(dirBytes.subarray(i, i + Math.min(64, Math.max(0, nlen - 2))));
    let data = null;
    if (objType === 2 && sz > 0) data = sz < miniCutoff ? readMiniChain(st, sz) : readChain(st, sz);
    entries.push({ idx: i / 128, objType, name, left, right, child, size: sz, data });
  }

  // Duyệt cây thư mục để lấy đường dẫn đầy đủ "Root Entry/Dgn-Md/...".
  const byPath = new Map();
  const tree = [];
  function walk(id, parentPath, visited) {
    if (id >= entries.length || id === 0xffffffff || visited.has(id)) return;
    visited.add(id);
    const e = entries[id];
    walk(e.left, parentPath, visited);
    const fullPath = parentPath ? `${parentPath}/${e.name}` : e.name;
    const node = { ...e, fullPath };
    tree.push(node);
    byPath.set(fullPath, node);
    if (e.child !== 0xffffffff) walk(e.child, fullPath, new Set());
    walk(e.right, parentPath, visited);
  }
  if (entries.length > 0) walk(0, "", new Set());
  return { tree, byPath };
}

// ---- 2. Giải nén luồng: 16 B tiêu đề + zlib (78 5E) -----------------------
async function inflateZlib(bytes) {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

async function inflateStream(data) {
  if (!data || data.length < 18 || data[16] !== 0x78) return null;
  return inflateZlib(data.subarray(16));
}

// ---- 3. Tham số đơn vị và gốc toạ độ của model (bảng Dgn~Mh) --------------
async function readModelHeader(mhData) {
  const res = { uorPerMaster: 1000, goxUor: -500000000, goyUor: -1000000000 };
  if (!mhData || mhData.length < 4 || mhData[0] !== 0x78) return res;
  let dec;
  try {
    dec = await inflateZlib(mhData);
  } catch {
    return res;
  }
  const base = 0x1004;
  if (dec.length < base + 496 || dec[base] !== 0x42) return res;
  const dv = new DataView(dec.buffer, dec.byteOffset, dec.byteLength);
  const upm = dv.getFloat64(base + 0x168, true);
  const gox = dv.getFloat64(base + 0x70, true);
  const goy = dv.getFloat64(base + 0x78, true);
  if (Number.isFinite(upm) && upm > 0) res.uorPerMaster = upm;
  if (Number.isFinite(gox) && Number.isFinite(goy)) {
    res.goxUor = gox;
    res.goyUor = goy;
  }
  return res;
}

// ---- 4. Giải mã chữ ---------------------------------------------------------
// Chỉ xử lý chữ ASCII/Latin và Unicode của V8. Chữ TCVN3 chưa đổi (số thửa, diện tích là số nên không cần).
function decodeText(p) {
  if (!p || p.length === 0) return "";
  if (p.length >= 4 && p[0] === 0xff && p[1] === 0xfe && p[2] === 0x01 && p[3] === 0x00) {
    return CP1252.decode(stripZeros(p.subarray(4)));
  }
  if (p.length >= 2 && p[0] === 0xff && p[1] === 0xfe) {
    const body = p.subarray(2);
    return UTF16.decode(body.subarray(0, body.length - (body.length % 2))).replace(/\0+$/g, "");
  }
  return CP1252.decode(stripZeros(p));
}

function stripZeros(u8) {
  let end = u8.length;
  while (end > 0 && u8[end - 1] === 0) end--;
  return u8.subarray(0, end);
}

// ---- 5. Phần tử đồ hoạ ------------------------------------------------------
// Loại đọc: 3 Line, 4 LineString, 6 Shape, 15 Ellipse, 17 Text, 7 Text Node (đầu nhóm, số dòng u32 @104).
// Phần tử nằm trong cell được đọc như phần tử thường (chỉ để vẽ). Phần tử đã xoá bị bỏ qua.
export async function parseGraphics(cfb, mh) {
  const elements = [];
  const textNodes = [];
  const stats = { streams: 0, declared: 0, parsed: 0, deleted: 0, byType: {}, levelCounts: {}, unsupportedStyles: {}, maxId: 0 };

  let node_ = null; // Text Node đang gom dòng
  for (const node of cfb.tree) {
    const m = node.fullPath.match(/^Root Entry\/Dgn-Md\/([^/]+)\/Dgn\^G\/\$\d+$/);
    if (!m || node.objType !== 2 || !node.data) continue;
    const inf = await inflateStream(node.data);
    if (!inf) continue;
    stats.streams++;
    const declared = new DataView(node.data.buffer, node.data.byteOffset, 4).getUint32(0, true);
    stats.declared += declared;
    const dv = new DataView(inf.buffer, inf.byteOffset, inf.byteLength);
    let pos = 0;
    while (pos + 20 <= inf.length) {
      const off = pos + 4;
      const etype = inf[off];
      const f1 = inf[off + 1];
      const ws = dv.getUint32(off + 4, true);
      const attrW = dv.getUint32(off + 8, true);
      const level = dv.getUint32(off + 12, true);
      const bsize = 4 + ws * 2;
      if (ws === 0 || pos + bsize > inf.length) break;
      stats.parsed++;
      stats.byType[etype] = (stats.byType[etype] || 0) + 1;
      const bufLen = ws * 2;
      const id = dv.getUint32(off + 16, true) + dv.getUint32(off + 20, true) * 4294967296;
      pos += bsize;
      if (id > stats.maxId) stats.maxId = id;
      if (f1 & 0x80) {
        stats.deleted++;
        continue;
      }
      if (etype === 7 && bufLen >= 108) {
        node_ = { id, level, lines: [], left: dv.getUint32(off + 104, true) };
        textNodes.push(node_);
      } else if (etype !== 17) node_ = null;
      // Đếm mọi loại phần tử theo level (để biết level nào có dữ liệu)
      stats.levelCounts[level] = (stats.levelCounts[level] || 0) + 1;

      const base = { id, level, type: etype, model: m[1], pts: null, closed: false, ...readSymbology(dv, off, bufLen) };
      if (etype === 3 && bufLen >= 136) {
        base.pts = [
          [dv.getFloat64(off + 104, true), dv.getFloat64(off + 112, true)],
          [dv.getFloat64(off + 120, true), dv.getFloat64(off + 128, true)],
        ];
      } else if ((etype === 4 || etype === 6) && bufLen >= 128) {
        const nv = dv.getUint32(off + 104, true);
        if (nv >= 2 && nv <= 50000 && 112 + nv * 16 <= bufLen) {
          const pts = new Array(nv);
          for (let k = 0; k < nv; k++) {
            pts[k] = [dv.getFloat64(off + 112 + k * 16, true), dv.getFloat64(off + 120 + k * 16, true)];
          }
          base.pts = pts;
          base.closed = etype === 6 || sameXY(pts[0], pts[nv - 1]);
        }
      } else if (etype === 17 && bufLen >= 170) {
        const clen = dv.getUint16(off + 110, true);
        const ox = dv.getFloat64(off + 152, true);
        const oy = dv.getFloat64(off + 160, true);
        const endRel = clen > 0 ? Math.min(attrW * 2, 170 + clen) : attrW * 2;
        const payload = endRel > 170 ? inf.subarray(off + 170, off + endRel) : new Uint8Array(0);
        base.text = decodeText(payload).trim();
        base.origin = [ox, oy];
        base.len = dv.getFloat64(off + 128, true);
        base.h = dv.getFloat64(off + 136, true);
        base.rot = dv.getFloat64(off + 144, true);
        if (node_ && node_.left > 0) { node_.lines.push(base); node_.left--; }
      } else if (etype === 15 && bufLen >= 144) {
        // Ellipse 2D: bán trục @104, @112; góc xoay @120; tâm @128, @136. Xấp xỉ bằng đa giác.
        const a = dv.getFloat64(off + 104, true), b = dv.getFloat64(off + 112, true);
        const t = dv.getFloat64(off + 120, true);
        const cx = dv.getFloat64(off + 128, true), cy = dv.getFloat64(off + 136, true);
        base.pts = Array.from({ length: 25 }, (_, k) => {
          const u = (k * Math.PI) / 12;
          const x = a * Math.cos(u), y = b * Math.sin(u);
          return [cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)];
        });
        base.closed = true;
      } else {
        continue;
      }
      if (base.pts || base.text !== undefined) {
        elements.push(base);
        if (base.style < 0 || base.style > 7) stats.unsupportedStyles[base.style] = (stats.unsupportedStyles[base.style] || 0) + 1;
        stats.byType[`kept_${etype}`] = (stats.byType[`kept_${etype}`] || 0) + 1;
      }
    }
  }
  return { elements, textNodes, stats };
}

function sameXY(a, b) {
  return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
}

// ---- 5b. Bảng level (tên level như Level Manager của V8i) ------------------
// Bản ghi level nằm trong một luồng Dgn^Nm/$N: phần tử loại 95; mã ở +36, độ dài tên ở +60,
// tên ở +64 (ASCII, hoặc tiền tố FFFD rồi UTF-16LE). Level của đồ hoạ = mã - 1.
// Trả về [{ level, name }] đã sắp theo level; rỗng nếu không nhận ra bảng.
async function readLevelTable(cfb) {
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn\^Nm\/\$\d+$/.test(node.fullPath) || !node.data) continue;
    const inf = await inflateStream(node.data);
    if (!inf) continue;
    const dv = new DataView(inf.buffer, inf.byteOffset, inf.byteLength);
    const recs = [];
    let pos = 0;
    while (pos + 68 <= inf.length) {
      const ws = dv.getUint32(pos + 8, true);
      if (ws === 0 || pos + 4 + ws * 2 > inf.length) break;
      if (inf[pos + 4] === 95 && ws >= 32) {
        const id = dv.getUint32(pos + 36, true);
        const len = dv.getUint32(pos + 60, true);
        if (len <= ws * 2 - 60) {
          const raw = inf.subarray(pos + 64, pos + 64 + len);
          const name = raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfd
            ? UTF16.decode(raw.subarray(2, 2 + ((raw.length - 2) & ~1))).replace(/\0+$/g, "")
            : CP1252.decode(stripZeros(raw));
          recs.push({ level: id - 1, name });
        }
      }
      pos += 4 + ws * 2;
    }
    if (recs.some((r) => r.level === 0 && r.name === "Default")) return recs.sort((a, b) => a.level - b.level);
  }
  return [];
}

// Bảng tên kiểu nét theo từng tệp, không phải ID resource RSC.
// Kiểm trên VietMapXM.dgnlib và kyhieuvm.cel: type 95, subtype 7,
// mã int32 có dấu tại pos+96, vùng tên UTF-16LE 128 byte tại pos+100.
export async function readLineStyleTable(cfb) {
  const names = new Map();
  const conflicts = new Set();
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn\^Nm\/\$\d+$/.test(node.fullPath) || !node.data) continue;
    const inf = await inflateStream(node.data);
    if (!inf) continue;
    const dv = new DataView(inf.buffer, inf.byteOffset, inf.byteLength);
    for (let pos = 0; pos + 20 <= inf.length;) {
      const size = 4 + dv.getUint32(pos + 8, true) * 2;
      if (size < 20 || pos + size > inf.length) break;
      if (inf[pos + 4] === 95 && !(inf[pos + 5] & 0x80) && dv.getUint32(pos + 16, true) === 7 && size >= 228) {
        const id = dv.getInt32(pos + 96, true);
        const raw = UTF16.decode(inf.subarray(pos + 100, pos + 228));
        const name = raw.split("\0")[0];
        if (id < 0 && name && !/[\x00-\x1f\ufffd]/.test(name)) {
          if (names.has(id) && names.get(id) !== name) conflicts.add(id);
          else names.set(id, name);
        }
      }
      pos += size;
    }
  }
  for (const id of conflicts) names.delete(id);
  return names;
}

export function applyDgnSymbology(elements, stats, levelDefaults, names, catalog) {
  stats.unsupportedStyles = {};
  stats.unresolvedByLevel = {};
  stats.lineStyles = {};
  for (const element of elements) {
    const effective = resolveSymbology(element, levelDefaults.get(element.level));
    element.effectiveSymbology = effective;
    for (const key of ["style", "weight", "color"]) {
      if (effective[key] === BY_LEVEL) stats.unresolvedByLevel[key] = (stats.unresolvedByLevel[key] || 0) + 1;
    }
    const style = effective.style;
    if (style >= 0 && style <= 7) continue;
    const match = lookupLineStyle(style, names, catalog);
    element.linePattern = match.pattern;
    element.lineStyleName = match.name;
    // "Continuous" là nét liền nên không cần mẫu.
    if (!match.pattern && match.name !== "Continuous") stats.unsupportedStyles[style] = (stats.unsupportedStyles[style] || 0) + 1;
    if (!stats.lineStyles[style]) stats.lineStyles[style] = { name: match.name, reason: match.reason, count: 0 };
    stats.lineStyles[style].count++;
  }
}

// ---- 5c. Bảng màu tệp (record 5, bảng tên Dgn^Nm) --------------------------
// Kiểm trên thư viện mẫu V8i acadterms.cel và stencils.cel: bản ghi type 5,
// 434 word, RGB bắt đầu pos+38. Màu nền nằm đầu, màu 0 tiếp theo.
// stencils.cel khớp 757/768 byte với color256.tbl: kiểm tra bố cục độc lập.
export async function readColorTable(cfb) {
  const candidates = [];
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn\^Nm\/\$\d+$/.test(node.fullPath) || !node.data) continue;
    const inf = await inflateStream(node.data);
    if (!inf) continue;
    const dv = new DataView(inf.buffer, inf.byteOffset, inf.byteLength);
    for (let pos = 0; pos + 16 <= inf.length;) {
      const ws = dv.getUint32(pos + 8, true);
      const size = 4 + ws * 2;
      if (ws === 0 || pos + size > inf.length) break;
      if (inf[pos + 4] === 5 && !(inf[pos + 5] & 0x80) && inf[pos + 7] === 4 &&
          ws === 434 && dv.getUint32(pos + 12, true) === ws &&
          dv.getUint32(pos + 16, true) === 1) {
        const raw = inf.subarray(pos + 38, pos + 38 + 768);
        const colors = Array.from({ length: 256 }, (_, index) => {
          const off = ((index + 1) % 256) * 3;
          return "#" + Array.from(raw.subarray(off, off + 3), b => b.toString(16).padStart(2, "0")).join("");
        });
        candidates.push(colors);
      }
      pos += size;
    }
  }
  // Nếu có nhiều bảng mâu thuẫn thì không tự chọn.
  return candidates.length && candidates.every(colors => colors.every((color, i) => color === candidates[0][i])) ? candidates[0] : null;
}

// ---- 6. Hàm vào chính -------------------------------------------------------
// Trả về { elements, uorPerMaster, goxUor, goyUor, stats, bounds }.
export async function parseDgn(bytes, catalog = null) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const cfb = readCfb(u8);

  let mh = { uorPerMaster: 1000, goxUor: -500000000, goyUor: -1000000000 };
  for (const node of cfb.tree) {
    if (node.fullPath.match(/^Root Entry\/Dgn-Md\/[^/]+\/Dgn~Mh$/) && node.data) {
      mh = await readModelHeader(node.data);
      break;
    }
  }

  const { elements, textNodes, stats } = await parseGraphics(cfb, mh);

  // Danh sách level: các level đã định nghĩa, cộng level có dữ liệu mà bảng không có tên
  const palette = await readColorTable(cfb);
  const defined = await readLevelTable(cfb);
  const lineStyleNames = await readLineStyleTable(cfb);
  const levelDefaults = new Map(defined.filter(r => r.symbology).map(r => [r.level, r.symbology]));
  applyDgnSymbology(elements, stats, levelDefaults, lineStyleNames, catalog);
  const names = new Map(defined.map((r) => [r.level, r.name]));
  const byId = new Map();
  for (const r of defined) if (!byId.get(r.level)) byId.set(r.level, r.name);
  const levels = [...byId].map(([level, name]) => ({
    level, name: name || (level === 0 ? "Default" : `Level ${level}`), count: stats.levelCounts[level] || 0,
  }));
  for (const [lv, count] of Object.entries(stats.levelCounts)) {
    if (!names.has(Number(lv))) levels.push({ level: Number(lv), name: `Level ${lv}`, count });
  }
  levels.sort((a, b) => a.level - b.level);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const e of elements) {
    const pts = e.pts || [e.origin];
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return {
    elements,
    textNodes,
    palette,
    levels,
    uorPerMaster: mh.uorPerMaster,
    goxUor: mh.goxUor,
    goyUor: mh.goyUor,
    stats,
    bounds: { minX, minY, maxX, maxY },
  };
}

// UOR -> mét trong hệ toạ độ của file (chưa phải VN-2000 đã khai tham số, xem ghi chú trong README).
export function toMeters(doc, x, y) {
  return [(x - doc.goxUor) / doc.uorPerMaster, (y - doc.goyUor) / doc.uorPerMaster];
}

// Diện tích đa giác (m²), bằng công thức shoelace trên toạ độ mét.
export function polygonAreaM2(doc, pts) {
  let s = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = toMeters(doc, pts[i][0], pts[i][1]);
    const [x2, y2] = toMeters(doc, pts[(i + 1) % n][0], pts[(i + 1) % n][1]);
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

// Điểm nằm trong đa giác (ray casting), dùng toạ độ UOR.
export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
