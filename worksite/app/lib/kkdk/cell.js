// Cell dùng chung (shared cell) của DGN V8, ví dụ dấu chữ thập điểm chi tiết DDCT.
// Định nghĩa: phần tử loại 34 trong bảng tên Dgn^Nm, số thành phần ở @104, các thành phần nằm ngay sau.
// Lần đặt: phần tử loại 35 trong Dgn^G, ma trận 3x3 ở @160, vị trí ở @232. Hai bên nối nhau qua tên (linkage 0x56D2).
// Chỉ dùng để vẽ, không đưa vào bộ dựng thửa.
import { readCfb, readLineStyleTable } from "./dgn.js";
import { lookupLineStyle, readSymbology } from "./symbology.js";

const LATIN = new TextDecoder("windows-1252");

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

function nameOf({ dv, bytes, at, size }) {
  for (let p = dv.getUint32(at + 8, true) * 2; p + 12 <= size;) {
    if (dv.getUint16(at + p + 2, true) === 0x56d2 && dv.getUint32(at + p + 4, true) === 1) {
      const length = dv.getUint32(at + p + 8, true);
      return LATIN.decode(bytes.subarray(at + p + 12, at + Math.min(size, p + 12 + length))).replace(/\0+$/, "");
    }
    p += (bytes[at + p] + 1) * 2;
  }
  return "";
}

// Đường của một thành phần: đoạn thẳng, đường gấp khúc hoặc đa giác.
function pathOf({ dv, at, size, type }) {
  const point = (p) => [dv.getFloat64(at + p, true), dv.getFloat64(at + p + 8, true)];
  if (type === 3 && size >= 136) return { pts: [point(104), point(120)], closed: false };
  if ((type === 4 || type === 6) && size >= 128) {
    const n = dv.getUint32(at + 104, true);
    if (n >= 2 && 112 + n * 16 <= size) return { pts: Array.from({ length: n }, (_, i) => point(112 + i * 16)), closed: type === 6 };
  }
  return null;
}

// Trả về các nét đã đặt đúng chỗ, cùng dạng với doc.elements. Level lấy theo lần đặt để khớp số đếm trong bảng lớp.
export async function readSharedCells(bytes, catalog) {
  const cfb = readCfb(bytes);
  const styles = await readLineStyleTable(cfb);
  const cells = new Map();
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn\^Nm\/\$\d+$/.test(node.fullPath)) continue;
    const data = await inflate(node.data);
    let parts = null, left = 0;
    for (const r of data ? records(data) : []) {
      if (r.type === 34) {
        parts = [];
        left = r.dv.getUint32(r.at + 104, true);
        if (!r.deleted) cells.set(nameOf(r), parts);
      } else if (left > 0 && r.type !== 95) {
        left--;
        const path = pathOf(r);
        if (!path) continue;
        const symbology = readSymbology(r.dv, r.at, r.size);
        parts.push({ ...path, ...symbology, effectiveSymbology: symbology, type: r.type, linePattern: lookupLineStyle(symbology.style, styles, catalog).pattern });
      }
    }
  }

  const out = [];
  if (!cells.size) return out;
  for (const node of cfb.tree) {
    if (!/^Root Entry\/Dgn-Md\/[^/]+\/Dgn\^G\/\$\d+$/.test(node.fullPath)) continue;
    const data = await inflate(node.data);
    for (const r of data ? records(data) : []) {
      if (r.type !== 35 || r.deleted || r.size < 248) continue;
      const [a, b, c, d, tx, ty] = [160, 168, 184, 192, 232, 240].map((p) => r.dv.getFloat64(r.at + p, true));
      for (const part of cells.get(nameOf(r)) ?? []) {
        out.push({ ...part, level: r.dv.getUint32(r.at + 12, true), pts: part.pts.map(([x, y]) => [a * x + b * y + tx, c * x + d * y + ty]) });
      }
    }
  }
  return out;
}
