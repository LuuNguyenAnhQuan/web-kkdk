// Cell dùng chung (shared cell) của DGN V8, ví dụ dấu chữ thập điểm chi tiết DDCT.
// Định nghĩa: phần tử loại 34 trong bảng tên Dgn^Nm, số thành phần ở @104, các thành phần nằm ngay sau.
// Lần đặt: phần tử loại 35 trong Dgn^G, ma trận 3x3 ở @160, vị trí ở @232. Hai bên nối nhau qua tên (linkage 0x56D2).
// Chỉ dùng để vẽ, không đưa vào bộ dựng thửa.
import { applyDgnSymbology, chainReader, drawOrder, linkedName, readCfb, readLevelTable, readLineStyleTable, readShape } from "./dgn.js";
import { BY_CELL, readDrawLinks, readSymbology } from "./symbology.js";

async function inflate(data) {
  if (!data || data.length < 18 || data[16] !== 0x78) return null;
  const stream = new Blob([data.subarray(16)]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Duyệt các phần tử của một luồng: at = vị trí đầu phần tử, size = số byte.
function* records(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos = 0; pos + 20 <= bytes.length;) {
    const size = dv.getUint32(pos + 8, true) * 2;
    if (!size || pos + 4 + size > bytes.length) return;
    yield { dv, bytes, at: pos + 4, size, type: bytes[pos + 4], deleted: (bytes[pos + 5] & 0x80) !== 0 };
    pos += 4 + size;
  }
}

const nameOf = ({ dv, bytes, at, size }) => linkedName(dv, bytes, at, size);

// Một thành phần đặt vào bản vẽ theo ma trận của lần đặt. Màu, nét, lực nét ByCell lấy của lần đặt.
function place(part, [a, b, c, d, tx, ty], owner) {
  const move = ([x, y]) => [a * x + b * y + tx, c * x + d * y + ty];
  const scale = Math.sqrt(Math.abs(a * d - b * c)), turn = Math.atan2(c, a);
  const even = Math.abs(a * a + c * c - b * b - d * d) < 1e-6 * (a * a + c * c) && a * d > b * c; // không méo, không lật
  const out = { ...part, order: owner.order, level: owner.level, pts: part.pts && part.pts.map(move) };
  for (const key of ["style", "weight", "color"]) if (part[key] === BY_CELL) out[key] = owner[key];
  if (part.origin) Object.assign(out, { origin: move(part.origin), rot: (part.rot || 0) + turn, h: part.h * scale, len: part.len * scale });
  if (part.circle && even) {
    const [x, y] = move([part.circle.x, part.circle.y]);
    out.circle = { x, y, a: part.circle.a * scale, b: part.circle.b * scale, t: part.circle.t + turn };
  } else delete out.circle;
  return out;
}

// Trả về các nét đã đặt đúng chỗ, cùng dạng với doc.elements. Level lấy theo lần đặt để khớp số đếm trong bảng lớp.
export async function readSharedCells(bytes, catalog) {
  const cfb = readCfb(bytes);
  const cells = new Map();
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn\^Nm\/\$\d+$/.test(node.fullPath)) continue;
    const data = await inflate(node.data);
    let parts = null, left = 0, chain = null;
    for (const r of data ? records(data) : []) {
      if (r.type === 34) {
        const list = parts = [];
        chain = chainReader((e) => list.push(e));
        left = r.dv.getUint32(r.at + 104, true);
        if (!r.deleted) cells.set(nameOf(r), parts);
      } else if (left > 0 && r.type !== 95) {
        left--;
        const shape = readShape(r.dv, r.bytes, r.at, r.size, r.type);
        const part = { type: r.type, pts: null, closed: false, ...readSymbology(r.dv, r.at, r.size), ...shape };
        if (r.type !== 17) Object.assign(part, readDrawLinks(r.dv, r.at, r.size));
        if (r.type === 12 || r.type === 14) { chain.open({ ...part, closed: r.type === 14 }, r.dv.getUint32(r.at + 104, true)); continue; }
        chain.add(part);
        if (shape) parts.push(part);
      }
    }
  }

  const out = [];
  let order = 0; // đếm giống parseGraphics để giữ thứ tự vẽ của file
  if (!cells.size) return out;
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn-Md\/[^/]+\/Dgn\^G\/\$\d+$/.test(node.fullPath)) continue;
    const data = await inflate(node.data);
    for (const r of data ? records(data) : []) {
      order++;
      if (r.type !== 35 || r.deleted || r.size < 248) continue;
      const matrix = [160, 168, 184, 192, 232, 240].map((p) => r.dv.getFloat64(r.at + p, true));
      const owner = { order: drawOrder(r.dv, r.at, order), level: r.dv.getUint32(r.at + 12, true), ...readSymbology(r.dv, r.at, r.size) };
      for (const part of cells.get(nameOf(r)) ?? []) if (!part.inChain) out.push(place(part, matrix, owner));
    }
  }
  const levels = new Map((await readLevelTable(cfb)).map((l) => [l.level, l.symbology]));
  applyDgnSymbology(out, {}, levels, await readLineStyleTable(cfb), catalog);
  return out;
}
