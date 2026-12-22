// Ghi DGN V8: thêm nhãn chữ vào BẢN SAO của file gốc (file gốc không bị sửa).
// Cách làm: dựng phần tử Text bằng cách nhân bản một Text có sẵn trong chính file, NỐI vào trang
// đồ hoạ cuối có dữ liệu, cập nhật ID lớn nhất trong Dgn~H, rồi vá cấu trúc OLE2 tại chỗ.
// MicroStation không nạp trang rỗng ở cuối (đã thử), và chỉ có chắc chắn level ID 1-63.
// Tự viết, không dùng ODA. Chạy trong trình duyệt và Node 18+.

import { readCfb } from "./dgn.js";
import { interiorPoint } from "./nhan.js";
import { DEFAULT_BOUNDARY_LEVELS } from "./thua.js";

const SEC = 512;
const FREE = 0xffffffff;
const FATSEC = 0xfffffffd;
const MAX_TEXTS = 3000; // số dòng chữ tối đa một lần (mỗi dòng là một phần tử Text)
const LINE_STEP = 1.5; // khoảng cách dòng, tính theo chiều cao chữ
const GH_MAXID = 296; // vị trí u64 "ID lớn nhất đã dùng" trong Dgn~H (đã giải nén; đúng ở DC99/DC90/DC106)
const HEAD = 174; // số byte tiêu đề phần tử Text trước phần chữ
const GH_NODE = 316; // vị trí u32 "số hiệu Text Node tiếp theo" trong Dgn~H (đúng ở DC99/DC90/DC106)
const NODE_PITCH = 1.2942; // khoảng cách dòng trong Text Node đo từ file mẫu, theo chiều cao chữ
export const MAX_NODES = 3000; // số Text Node tối đa một lần (đã mở trong MicroStation tới 985)

async function pipe(bytes, stream) {
  const w = stream.writable.getWriter();
  w.write(bytes).catch(() => {}); // lỗi nén được báo qua phía đọc
  w.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
const inflate = (b) => pipe(b, new DecompressionStream("deflate"));
const deflate = (b) => pipe(b, new CompressionStream("deflate"));

// Giải nén zlib có vài byte thừa phía sau (Dgn~H): trả về nội dung và phần thừa để ghi lại y nguyên.
async function inflateTail(b) {
  for (let cut = 0; cut <= 8; cut++) {
    try {
      return { data: await inflate(b.subarray(0, b.length - cut)), tail: b.subarray(b.length - cut) };
    } catch { /* còn byte thừa: bỏ thêm 1 byte */ }
  }
  throw new Error("Không giải nén được Dgn~H.");
}

// ---- 1. Thay nội dung một luồng trong OLE2 -------------------------------------------------
// Luồng mới được xếp vào sector cuối file; sector cũ giải phóng. Thêm sector FAT nếu thiếu chỗ.
export function replaceStream(raw, path, data) {
  const node = readCfb(raw).byPath.get(path);
  if (!node || node.objType !== 2) throw new Error(`Không thấy luồng ${path}.`);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (dv.getUint16(30, true) !== 9) throw new Error("Chỉ hỗ trợ sector 512 byte.");
  const cutoff = dv.getUint32(56, true);
  if (data.length < cutoff) return replaceSmallStream(raw, path, data);
  if (raw.length % SEC !== 0) throw new Error("Kích thước file không chia hết cho 512.");
  const numFat = dv.getUint32(44, true);
  if (dv.getUint32(72, true) !== 0 || numFat > 109) throw new Error("File có DIFAT mở rộng, chưa hỗ trợ.");

  const off = (s) => (s + 1) * SEC;
  const sectorCount = raw.length / SEC - 1;
  const fatSecs = [];
  for (let i = 0; i < numFat; i++) fatSecs.push(dv.getUint32(76 + 4 * i, true));
  let fat = new Uint32Array(numFat * 128);
  fatSecs.forEach((s, i) => {
    for (let k = 0; k < 128; k++) fat[i * 128 + k] = dv.getUint32(off(s) + k * 4, true);
  });
  const chain = (start) => {
    const r = [];
    let c = start;
    while (c < 0xfffffffa) {
      if (r.length > fat.length) throw new Error("Chuỗi sector bị vòng.");
      r.push(c);
      c = fat[c];
    }
    return r;
  };

  // Mục thư mục của luồng
  const dirChain = chain(dv.getUint32(48, true));
  const dirOff = off(dirChain[Math.floor((node.idx * 128) / SEC)]) + ((node.idx * 128) % SEC);
  const oldStart = dv.getUint32(dirOff + 116, true);
  const oldSize = dv.getUint32(dirOff + 120, true);

  // Giải phóng chỗ cũ
  let miniEdit = null;
  if (oldSize >= cutoff) {
    for (const s of chain(oldStart)) fat[s] = FREE;
  } else if (oldSize > 0) {
    const mfSecs = chain(dv.getUint32(60, true));
    const mf = new Uint32Array(mfSecs.length * 128);
    mfSecs.forEach((s, i) => {
      for (let k = 0; k < 128; k++) mf[i * 128 + k] = dv.getUint32(off(s) + k * 4, true);
    });
    let c = oldStart;
    let guard = 0;
    while (c < 0xfffffffa && guard++ < mf.length) {
      const nx = mf[c];
      mf[c] = FREE;
      c = nx;
    }
    miniEdit = { mfSecs, mf };
  }

  // Cấp sector mới ở cuối file
  const need = Math.ceil(data.length / SEC);
  let newFat = 0;
  while (fat.length + newFat * 128 < sectorCount + newFat + need) newFat++;
  if (numFat + newFat > 109) throw new Error("Vượt giới hạn FAT trong tiêu đề.");
  const grown = new Uint32Array(fat.length + newFat * 128).fill(FREE);
  grown.set(fat);
  fat = grown;
  const newFatIds = [];
  for (let i = 0; i < newFat; i++) {
    const id = sectorCount + i;
    newFatIds.push(id);
    fat[id] = FATSEC;
  }
  const base = sectorCount + newFat;
  for (let j = 0; j < need; j++) fat[base + j] = j === need - 1 ? 0xfffffffe : base + j + 1;

  const out = new Uint8Array(SEC + (sectorCount + newFat + need) * SEC);
  out.set(raw);
  const ov = new DataView(out.buffer);
  out.set(data, off(base));
  // FAT mới trong tiêu đề
  newFatIds.forEach((id, i) => ov.setUint32(76 + 4 * (numFat + i), id, true));
  ov.setUint32(44, numFat + newFat, true);
  const allFat = fatSecs.concat(newFatIds);
  allFat.forEach((s, i) => {
    for (let k = 0; k < 128; k++) ov.setUint32(off(s) + k * 4, fat[i * 128 + k], true);
  });
  if (miniEdit) {
    miniEdit.mfSecs.forEach((s, i) => {
      for (let k = 0; k < 128; k++) ov.setUint32(off(s) + k * 4, miniEdit.mf[i * 128 + k], true);
    });
  }
  // Mục thư mục: sector đầu và kích thước (4 byte cao = 0)
  ov.setUint32(dirOff + 116, base, true);
  ov.setUint32(dirOff + 120, data.length, true);
  ov.setUint32(dirOff + 124, 0, true);
  return out;
}

// Thay nội dung một luồng nhỏ (nằm trong mini stream, chia sector 64 byte). Đổi được số sector:
// thừa thì giải phóng, thiếu thì dùng sector trống, hết chỗ thì nối thêm sector 512 byte vào cuối
// file cho mini stream (và cho mini FAT, FAT nếu cần).
export function replaceSmallStream(raw, path, data) {
  const node = readCfb(raw).byPath.get(path);
  if (!node || node.objType !== 2) throw new Error(`Không thấy luồng ${path}.`);
  if (raw.length % SEC !== 0) throw new Error("Kích thước file không chia hết cho 512.");
  let out = raw.slice();
  let dv = new DataView(out.buffer);
  if (dv.getUint16(30, true) !== 9) throw new Error("Chỉ hỗ trợ sector 512 byte.");
  if (dv.getUint32(72, true) !== 0 || dv.getUint32(44, true) > 109) throw new Error("File có DIFAT mở rộng, chưa hỗ trợ.");
  const END = 0xfffffffe;
  const off = (s) => (s + 1) * SEC;
  const fatAt = (s) => off(dv.getUint32(76 + 4 * (s >> 7), true)) + (s % 128) * 4;
  const chain = (s) => {
    const r = [];
    for (; s < 0xfffffffa; s = dv.getUint32(fatAt(s), true)) {
      if (r.length > dv.getUint32(44, true) * 128) throw new Error("Chuỗi sector bị vòng.");
      r.push(s);
    }
    return r;
  };
  // Nối một sector mới (toàn byte 0) vào cuối file, móc vào đuôi chuỗi đã cho.
  const append = (tail) => {
    const numFat = dv.getUint32(44, true);
    let id = out.length / SEC - 1;
    const newFat = id >= numFat * 128; // FAT hết chỗ: sector đầu tiên nối thêm là FAT mới
    if (newFat && numFat >= 109) throw new Error("Vượt giới hạn FAT trong tiêu đề.");
    const grown = new Uint8Array(out.length + (newFat ? 2 : 1) * SEC);
    grown.set(out);
    out = grown;
    dv = new DataView(out.buffer);
    if (newFat) {
      out.fill(0xff, off(id), off(id) + SEC);
      dv.setUint32(76 + 4 * numFat, id, true);
      dv.setUint32(44, numFat + 1, true);
      dv.setUint32(fatAt(id), FATSEC, true);
      id++;
    }
    dv.setUint32(fatAt(tail), id, true);
    dv.setUint32(fatAt(id), END, true);
    return id;
  };

  const dir = chain(dv.getUint32(48, true));
  const entry = (i) => off(dir[Math.floor((i * 128) / SEC)]) + ((i * 128) % SEC);
  const me = entry(node.idx);
  if (dv.getUint32(me + 120, true) >= dv.getUint32(56, true)) throw new Error(`Luồng ${path} không nằm trong mini stream.`);
  if (data.length >= dv.getUint32(56, true)) throw new Error(`Luồng ${path} lớn quá mức của mini stream.`);
  const miniFat = chain(dv.getUint32(60, true));
  const root = chain(dv.getUint32(entry(0) + 116, true));
  const miniAt = (m) => off(miniFat[m >> 7]) + (m % 128) * 4;
  const used = [];
  for (let c = dv.getUint32(me + 116, true); c < 0xfffffffa && used.length <= miniFat.length * 128; c = dv.getUint32(miniAt(c), true)) used.push(c);

  const need = Math.ceil(data.length / 64);
  while (used.length > need) dv.setUint32(miniAt(used.pop()), FREE, true);
  for (let m = 0; used.length < need; m++) {
    if (m === miniFat.length * 128) { // mini FAT hết chỗ
      const s = append(miniFat.at(-1));
      out.fill(0xff, off(s), off(s) + SEC);
      miniFat.push(s);
      dv.setUint32(64, miniFat.length, true);
    }
    if (dv.getUint32(miniAt(m), true) !== FREE) continue;
    while ((m + 1) * 64 > root.length * SEC) root.push(append(root.at(-1)));
    if ((m + 1) * 64 > dv.getUint32(entry(0) + 120, true)) dv.setUint32(entry(0) + 120, (m + 1) * 64, true);
    used.push(m);
  }
  used.forEach((m, i) => {
    dv.setUint32(miniAt(m), i + 1 < used.length ? used[i + 1] : END, true);
    const pos = off(root[Math.floor((m * 64) / SEC)]) + ((m * 64) % SEC);
    out.fill(0, pos, pos + 64);
    out.set(data.subarray(i * 64, (i + 1) * 64), pos);
  });
  dv.setUint32(me + 116, used.length ? used[0] : END, true);
  dv.setUint32(me + 120, data.length, true);
  return out;
}

// ---- 2. Dựng phần tử Text -----------------------------------------------------------------
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);

// Quét mọi trang đồ hoạ: lấy Text mẫu (chữ Unicode UTF-16, font 1024), ID lớn nhất, tỉ lệ chiều dài chữ.
async function scanPages(pages) {
  let maxId = 0;
  let maxNode = 0;
  let tpl = null;
  let node = null; // mẫu Text Node: đầu nhóm + một dòng con chữ Unicode
  let head = null, left = 0;
  const ratios = [];
  for (const n of pages) {
    if (n.size <= 16) continue;
    const d = await inflate(n.data.subarray(16));
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    let p = 0;
    while (p + 20 <= d.length) {
      const ws = v.getUint32(p + 8, true);
      if (ws === 0 || p + 4 + ws * 2 > d.length) break;
      const id = v.getUint32(p + 20, true) + v.getUint32(p + 24, true) * 4294967296;
      if (id > maxId) maxId = id;
      const live = !(d[p + 5] & 0x80);
      if (d[p + 4] === 7 && ws * 2 + 4 >= 172) {
        maxNode = Math.max(maxNode, v.getUint32(p + 112, true));
        // Bit 0x4000 ở cờ phần tử = đang là thành phần của nhóm khác (vd nằm trong cell): không dùng làm mẫu.
        head = live && !(v.getUint16(p + 6, true) & 0x4000) ? d.subarray(p, p + 4 + ws * 2) : null;
        left = v.getUint32(p + 108, true);
      } else if (d[p + 4] !== 17) left = 0;
      else if (left > 0) {
        left--;
        const attr = v.getUint32(p + 12, true);
        const unicode = d[p + HEAD] === 0xff && d[p + HEAD + 1] === 0xfe && !(d[p + HEAD + 2] === 0x01 && d[p + HEAD + 3] === 0x00);
        const h = v.getFloat64(p + 140, true);
        // Ưu tiên đầu nhóm ngắn nhất (ít thuộc tính kèm) và chữ cao 1-1,5 m.
        const score = h > 1000 && h < 1500 ? 1 : 0;
        // Chỉ nhận đầu nhóm cỡ chuẩn (196 byte): đầu dài hơn có thuộc tính kèm riêng, không sao chép được.
        if (head && head.length === 196 && live && unicode && h > 0 && (!node || score > node.score)) {
          node = { score, head: head.slice(), child: { head: d.slice(p, p + HEAD), link: d.slice(p + 4 + attr * 2, p + 4 + ws * 2), h } };
        }
      }
      if (d[p + 4] === 17 && !(d[p + 5] & 0x80) && ws * 2 + 4 > HEAD + 4) {
        const clen = v.getUint16(p + 114, true);
        const utf16 = d[p + HEAD] === 0xff && d[p + HEAD + 1] === 0xfe && !(d[p + HEAD + 2] === 0x01 && d[p + HEAD + 3] === 0x00);
        const h = v.getFloat64(p + 140, true);
        if (utf16 && clen >= 4 && h > 0) {
          const n16 = (clen - 2) / 2;
          ratios.push(v.getFloat64(p + 132, true) / (n16 * h));
          if (!tpl || (!tpl.good && v.getUint16(p + 108, true) === 1024 && h > 1000 && h < 1500 && v.getUint16(p + 112, true) === 7)) {
            const good = v.getUint16(p + 108, true) === 1024 && h > 1000 && h < 1500 && v.getUint16(p + 112, true) === 7;
            tpl = { head: d.slice(p, p + HEAD), h, good };
          }
        }
      }
      p += 4 + ws * 2;
    }
  }
  return { maxId, maxNode, tpl, node, ratio: median(ratios) || 0.7 };
}

// Dòng con của Text Node: phần đầu + chữ + đệm chẵn byte + thuộc tính kèm của dòng mẫu.
function buildChild(child, o) {
  const plain = buildText(child, o);
  const attr = (plain.length - 4) / 2;
  const out = new Uint8Array(plain.length + child.link.length);
  out.set(plain);
  out.set(child.link, plain.length);
  const v = new DataView(out.buffer);
  v.setUint32(8, attr + child.link.length / 2, true);
  v.setUint32(12, attr, true);
  return out;
}

// Đầu Text Node: số dòng @108, số hiệu @112, vùng bao @60/@84, cỡ chữ @132/@140, tâm khối @156/@164.
function buildNodeHead(node, kids, o) {
  const out = node.head.slice();
  const v = new DataView(out.buffer);
  v.setUint32(16, o.level, true);
  v.setUint32(20, o.id >>> 0, true);
  v.setUint32(24, Math.floor(o.id / 4294967296), true);
  let x0, y0, x1, y1;
  for (const kid of kids) {
    const k = new DataView(kid.buffer);
    const x = k.getBigInt64(60, true), y = k.getBigInt64(68, true);
    const right = x + k.getBigInt64(84, true), top = y + k.getBigInt64(92, true);
    if (x0 === undefined || x < x0) x0 = x;
    if (y0 === undefined || y < y0) y0 = y;
    if (x1 === undefined || right > x1) x1 = right;
    if (y1 === undefined || top > y1) y1 = top;
  }
  v.setBigInt64(60, x0, true);
  v.setBigInt64(68, y0, true);
  v.setBigInt64(76, 0n, true);
  v.setBigInt64(84, x1 - x0, true);
  v.setBigInt64(92, y1 - y0, true);
  v.setBigInt64(100, 0n, true);
  v.setUint32(108, kids.length, true);
  v.setUint32(112, o.number, true);
  const scale = v.getFloat64(140, true) / node.child.h; // cùng hệ số tỉ lệ với dòng mẫu
  v.setFloat64(132, o.h * scale, true);
  v.setFloat64(140, o.h * scale, true);
  v.setFloat64(148, 0, true);
  v.setFloat64(156, o.x, true);
  v.setFloat64(164, o.y, true);
  return out;
}

function buildText(tpl, o) {
  const chars = Array.from(o.text);
  const clen = 2 + chars.length * 2;
  const total = HEAD + clen;
  const buf = new Uint8Array(total);
  buf.set(tpl.head);
  const v = new DataView(buf.buffer);
  const ws = (total - 4) / 2;
  v.setUint32(8, ws, true);
  v.setUint32(12, ws, true); // không có thuộc tính đi kèm
  v.setUint32(16, o.level, true);
  v.setUint32(20, o.id >>> 0, true);
  v.setUint32(24, Math.floor(o.id / 4294967296), true);
  // vùng bao: thấp (x,y,z) rồi độ dài (dx,dy,dz), số nguyên UOR, theo đúng quy luật của Text có sẵn
  v.setBigInt64(60, BigInt(Math.floor(o.ox)), true);
  v.setBigInt64(68, BigInt(Math.round(o.oy - o.h / 2)), true);
  v.setBigInt64(76, 0n, true);
  v.setBigInt64(84, BigInt(Math.ceil(o.len * 1.05) + 1), true);
  v.setBigInt64(92, BigInt(Math.round(2 * o.h) + 1), true);
  v.setBigInt64(100, 0n, true);
  v.setUint16(114, clen, true);
  const k = v.getFloat64(116, true) / tpl.h; // hệ số tỉ lệ của mẫu giữa trường @116 và chiều cao
  v.setFloat64(116, o.h * k, true);
  v.setFloat64(124, o.h * k, true);
  v.setFloat64(132, o.len, true);
  v.setFloat64(140, o.h, true);
  v.setFloat64(156, o.ox, true);
  v.setFloat64(164, o.oy, true);
  buf[HEAD] = 0xff;
  buf[HEAD + 1] = 0xfe;
  chars.forEach((ch, i) => {
    const c = ch.codePointAt(0);
    if (c > 0xffff) {
      throw new Error(`Ký tự ngoài BMP không hỗ trợ: ${ch}`);
    }
    v.setUint16(HEAD + 2 + i * 2, c, true);
  });
  return buf;
}

// ---- 3. Hàm chính -------------------------------------------------------------------------
// labels: [{ x, y, text, maxWidth?, maxHeight? }]  (x,y = tâm nhãn, UOR; maxWidth/maxHeight = khổ tối đa, UOR)
// text có "\n" thì mỗi dòng thành một Text riêng, xếp dọc và canh giữa tại (x,y).
// opts: { level, uorPerMaster, heightM }
export async function exportDgnWithLabels(orig, labels, opts) {
  let texts = 0, height = 0;
  const result = await appendElements(orig, opts, labels.length, ({ tpl, ratio, firstId, upm, h0 }) => {
    const parts = [];
    labels.forEach((lb, i) => {
      const lines = String(lb.text).split("\n").map((t) => t.replace(/[\u0000-\u001f]/g, " ").trim()).filter(Boolean);
      if (!lines.length) throw new Error(`Nhãn thứ ${i + 1} rỗng.`);
      const widest = Math.max(...lines.map((t) => Array.from(t).length));
      let h = h0;
      if (lb.maxWidth > 0) h = Math.min(h, (0.92 * lb.maxWidth) / (widest * ratio));
      if (lb.maxHeight > 0) h = Math.min(h, (0.92 * lb.maxHeight) / (1 + LINE_STEP * (lines.length - 1)));
      h = Math.max(h0 * 0.4, h);
      lines.forEach((text, k) => {
        const len = Array.from(text).length * ratio * h;
        const cy = lb.y + ((lines.length - 1) / 2 - k) * LINE_STEP * h; // dòng đầu ở trên
        parts.push(buildText(tpl, {
          text, level: opts.level, id: firstId + parts.length, h, len,
          ox: lb.x - len / 2, oy: cy - h / 2,
        }));
        height ||= h / upm;
      });
    });
    if (parts.length > MAX_TEXTS) throw new Error(`Quá ${MAX_TEXTS} dòng chữ trong một lần (chưa thử trong MicroStation).`);
    texts = parts.length;
    return { parts };
  });
  return { ...result, count: labels.length, texts, heightM: height };
}

// ---- Khung chữ lớn nhất nằm trọn trong thửa --------------------------------
// Đoạn a-b có chạm hình chữ nhật [x0,x1] x [y0,y1] không.
function touchesBox(a, b, x0, y0, x1, y1) {
  let lo = 0, hi = 1;
  for (const [p, d, min, max] of [[a[0], b[0] - a[0], x0, x1], [a[1], b[1] - a[1], y0, y1]]) {
    if (!d) { if (p < min || p > max) return false; continue; }
    const t0 = (min - p) / d, t1 = (max - p) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  return true;
}
const inside = (x, y, ring) => ring.reduce((odd, a, i) => {
  const b = ring[(i + 1) % ring.length];
  return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd;
}, false);

// Khối chữ rộng w*s, cao t*s: tìm tâm trong thửa cho s lớn nhất (không quá limit).
export function fitBlock(ring, w, t, limit, holes = []) {
  const rings = [ring, ...holes]; // holes = thửa nằm lọt bên trong
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0;
  const free = (x, y, s) => {
    const hw = (w * s) / 2, ht = (t * s) / 2;
    return !rings.some((r) => r.some((a, i) => touchesBox(a, r[(i + 1) % r.length], x - hw, y - ht, x + hw, y + ht)));
  };
  let best = null;
  const top = Math.min(limit, dx / w, dy / t);
  for (const n of [15, 61]) { // lưới thưa trước; thửa quá hẹp mới dò lưới dày
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = x0 + (dx * (i + 0.5)) / n, y = y0 + (dy * (j + 0.5)) / n;
      const need = best ? best.s * 1.02 : 0;
      if (need >= top || !inside(x, y, ring) || holes.some((h) => inside(x, y, h)) || !free(x, y, need || 1e-6)) continue;
      let lo = need, hi = top;
      if (free(x, y, top)) lo = top;
      else for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (free(x, y, m)) lo = m; else hi = m; }
      if (lo > 0) best = { x, y, s: lo };
    }
    if (best) break;
  }
  return best;
}

// Với mỗi ranh: các ranh khác nhỏ hơn nằm lọt bên trong nó.
function findHoles(rings) {
  const info = rings.map((r) => {
    if (!r) return null;
    const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
    let area = 0;
    r.forEach((a, i) => { const b = r[(i + 1) % r.length]; area += (a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]); });
    return { r, at: interiorPoint(r), area: Math.abs(area), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  return info.map((o) => !o ? [] : info.filter((h) => h && h !== o && h.area < o.area &&
    h.at[0] > o.box[0] && h.at[0] < o.box[2] && h.at[1] > o.box[1] && h.at[1] < o.box[3] && inside(h.at[0], h.at[1], o.r)).map((h) => h.r));
}

// Mỗi thửa một Text Node thật (đầu nhóm + các dòng con), sao cấu trúc từ Text Node có sẵn trong file.
// nodes: [{ x, y, lines: [...], ring? }]  (x,y = tâm khối chữ, UOR). Có ring thì khối chữ
// được co và đặt cho nằm trọn trong ranh đó.
export async function exportDgnWithNodes(orig, nodes, opts) {
  if (nodes.length > MAX_NODES) throw new Error(`Quá ${MAX_NODES} thửa trong một lần xuất.`);
  let lines = 0, overflow = 0, small = 0;
  const failed = [], boxes = [];
  const result = await appendElements(orig, opts, nodes.length, ({ node, ratio, firstId, h0, nodeNo }) => {
    if (!node) throw new Error("File này không có Text Node nào để làm mẫu: chưa xuất được nhãn Text Node.");
    const parts = [];
    const holes = findHoles(nodes.map((lb) => lb.ring));
    nodes.forEach((lb, i) => {
      const texts = lb.lines.map((t) => String(t ?? "").replace(/[\u0000-\u001f]/g, " ").trim() || " "); // dòng không có dữ liệu để trống
      const n = texts.length;
      const widest = Math.max(...texts.map((t) => Array.from(t).length));
      const tall = (n - 1) * NODE_PITCH + 1; // chiều cao khối, tính theo chiều cao chữ
      let h = h0, cx = lb.x, cy = lb.y;
      if (lb.ring) {
        // chừa 8% bề ngang vì độ rộng chữ chỉ là ước lượng theo file
        const fit = fitBlock(lb.ring, widest * ratio * 1.08, tall * 1.08, h0, holes[i]);
        if (fit) { h = fit.s; cx = fit.x; cy = fit.y; if (h < h0 * 0.4) small++; }
        else { h = h0 * 0.05; overflow++; failed.push(i); }
        if (fit) boxes.push({ i, x: cx, y: cy, w: widest * ratio * h, h: tall * h, holes: holes[i] });
      }
      const headId = firstId + parts.length;
      const kids = texts.map((text, k) => {
        const len = Array.from(text).length * ratio * h;
        const oy = cy - h / 2 + ((n - 1) / 2 - k) * NODE_PITCH * h;
        return buildChild(node.child, { text, level: opts.level, id: headId + 1 + k, h, len, ox: cx - len / 2, oy });
      });
      parts.push(buildNodeHead(node, kids, { level: opts.level, id: headId, number: nodeNo + i, x: cx, y: cy, h }), ...kids);
      lines += n;
    });
    return { parts, nextNode: nodeNo + nodes.length };
  });
  return { ...result, count: nodes.length, texts: lines, overflow, small, failed, boxes };
}

// Nối các phần tử mới vào trang đồ hoạ cuối, cập nhật ID lớn nhất (và số Text Node) trong Dgn~H.
async function appendElements(orig, opts, amount, build) {
  const raw = orig instanceof Uint8Array ? orig : new Uint8Array(orig);
  if (!Number.isInteger(opts?.level) || opts.level < 1 || opts.level > 63) throw new Error("Chỉ đặt nhãn được vào level 1-63.");
  if (amount === 0) throw new Error("Không có nhãn nào để ghi.");
  const cfb = readCfb(raw);
  const pages = cfb.tree
    .filter((n) => /^Root Entry\/Dgn-Md\/[^/]+\/Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2)
    .sort((a, b) => Number(a.name.slice(1)) - Number(b.name.slice(1)));
  if (new Set(pages.map((n) => n.fullPath.split("/")[2])).size !== 1) throw new Error("File có nhiều model: chưa hỗ trợ.");
  const count = (n) => new DataView(n.data.buffer, n.data.byteOffset).getUint32(0, true);
  const last = pages.filter((n) => n.size > 16 && count(n) > 0).pop();
  if (!last) throw new Error("Không có trang đồ hoạ nào có dữ liệu.");
  const hPath = "Root Entry/Dgn~H";
  const hNode = cfb.byPath.get(hPath);
  if (!hNode?.data || hNode.data[20] !== 0x78) throw new Error("Không đọc được Dgn~H (ID lớn nhất của file).");
  const { data: gh, tail } = await inflateTail(hNode.data.subarray(20));
  const ghv = new DataView(gh.buffer, gh.byteOffset, gh.byteLength);
  const fileMaxId = Number(ghv.getBigUint64(GH_MAXID, true));

  const { maxId, maxNode, tpl, node, ratio } = await scanPages(pages);
  if (!tpl) throw new Error("Không tìm được chữ Unicode mẫu trong file để nhân bản.");
  if (fileMaxId < maxId) throw new Error("ID lớn nhất trong Dgn~H không khớp: file này chưa được hỗ trợ.");

  const upm = opts.uorPerMaster || 1000;
  const h0 = (opts.heightM || 1.25) * upm;
  const firstId = fileMaxId + 1;
  const nodeNo = Math.max(ghv.getUint32(GH_NODE, true), maxNode + 1);
  const { parts, nextNode } = build({ tpl, node, ratio, firstId, upm, h0, nodeNo });

  const old = await inflate(last.data.subarray(16));
  const body = new Uint8Array(parts.reduce((s, p) => s + p.length, old.length));
  body.set(old);
  let pos = old.length;
  for (const p of parts) { body.set(p, pos); pos += p.length; }

  const z = await deflate(body);
  const page = new Uint8Array(16 + z.length);
  page.set(last.data.subarray(0, 16)); // giữ nguyên loại trang và phần dự trữ
  new DataView(page.buffer).setUint32(0, count(last) + parts.length, true);
  page.set(z, 16);

  ghv.setBigUint64(GH_MAXID, BigInt(firstId + parts.length - 1), true);
  if (nextNode) ghv.setUint32(GH_NODE, nextNode, true);
  const hz = await deflate(gh);
  const head = new Uint8Array(20 + hz.length + tail.length);
  head.set(hNode.data.subarray(0, 20));
  head.set(hz, 20);
  head.set(tail, 20 + hz.length);
  const bytes = replaceSmallStream(replaceStream(raw, last.fullPath, page), hPath, head);
  return { bytes, firstId, page: last.name };
}

// Dùng cho kiểm thử/chẩn đoán (không dùng trong giao diện)
export const _noiBo = { inflate, deflate, buildText, scanPages };

// ---- 4. Ghi ranh tách/gộp đã duyệt ---------------------------------------------------------
// Tách: thêm đường cắt (linestring level 10). Gộp: bật bit xoá phần tử ranh chứa cạnh chung và
// vẽ lại phần còn giữ. Không đụng phần tử nằm trong nhóm (complex/cell): chỉ cảnh báo.
const BOUNDARY_LEVELS = new Set(DEFAULT_BOUNDARY_LEVELS);

const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};
const onRing = (p, ring, tol) => ring.some((a, i) => segDist(p, a, ring[(i + 1) % ring.length]) <= tol);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const samePt = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

// Chia đoạn a-b tại các đỉnh ranh nằm trên nó.
function cutSegment(a, b, verts, tol) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (!len) return [a, b];
  const hits = [];
  for (const v of verts) {
    const d = ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / len;
    if (d > tol && d < len - tol && segDist(v, a, b) <= tol) hits.push(d);
  }
  hits.sort((x, y) => x - y);
  return [a, ...hits.filter((d, i) => !i || d - hits[i - 1] > tol).map((d) => [a[0] + (dx * d) / len, a[1] + (dy * d) / len]), b];
}

// Bỏ các đoạn thoả drop(); trả về các đoạn đường còn giữ, hoặc null nếu không bỏ gì.
function trimPath(pts, verts, tol, drop) {
  const runs = [];
  let run = [], cut = false;
  const close = () => { if (run.length > 1) runs.push(run); run = []; };
  for (let i = 0; i + 1 < pts.length; i++) {
    const parts = cutSegment(pts[i], pts[i + 1], verts, tol);
    for (let k = 0; k + 1 < parts.length; k++) {
      if (drop(mid(parts[k], parts[k + 1]))) { cut = true; close(); continue; }
      if (!run.length) run.push(parts[k]);
      // điểm chia chen giữa đoạn gốc chỉ giữ khi là đầu của phần còn lại
      else if (k > 0) run.pop();
      run.push(parts[k + 1]);
    }
  }
  close();
  return cut ? runs : null;
}

// Đường cắt = các cạnh của mảnh thứ nhất nằm bên trong thửa cũ.
function cutPaths(before, after, tol) {
  const ring = after[0].ring, paths = [];
  const inner = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return !onRing(mid(a, b), before.ring, tol) && onRing(mid(a, b), after[1].ring, tol);
  });
  const start = inner.findIndex((v, i) => v && !inner[(i + ring.length - 1) % ring.length]);
  if (start < 0) return paths;
  let path = null;
  for (let n = 0; n < ring.length; n++) {
    const i = (start + n) % ring.length;
    if (!inner[i]) { path = null; continue; }
    if (!path) paths.push((path = [ring[i]]));
    path.push(ring[(i + 1) % ring.length]);
  }
  return paths;
}

// Đọc phần tử ranh đơn (line 3, linestring 4, shape 6) trong một trang đã giải nén.
function readBoundaries(d, page) {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), list = [];
  for (let p = 0; p + 20 <= d.length;) {
    const ws = v.getUint32(p + 8, true), end = p + 4 + ws * 2, type = d[p + 4];
    if (!ws || end > d.length) break;
    const level = v.getUint32(p + 16, true);
    if (!(d[p + 5] & 0x80) && (type === 3 || type === 4 || type === 6) && BOUNDARY_LEVELS.has(level)) {
      const n = type === 3 ? 2 : v.getUint32(p + 108, true), at = p + (type === 3 ? 108 : 116);
      if (n >= 2 && at + n * 16 <= end) {
        const pts = Array.from({ length: n }, (_, k) => [v.getFloat64(at + 16 * k, true), v.getFloat64(at + 16 * k + 8, true)]);
        if (type === 6 && !samePt(pts[0], pts[n - 1], 1)) pts.push(pts[0]);
        list.push({ page, p, type, level, pts, grouped: !!(v.getUint16(p + 6, true) & 0x4000), head: d.slice(p, end) });
      }
    }
    p = end;
  }
  return list;
}

function buildLineString(tpl, { pts, level, id, red }) {
  const len = 116 + 16 * pts.length;
  const out = new Uint8Array(len);
  out.set(tpl.subarray(0, 116));
  const v = new DataView(out.buffer);
  v.setUint32(8, (len - 4) / 2, true);
  v.setUint32(12, (len - 4) / 2, true); // bỏ thuộc tính đi kèm của mẫu
  v.setUint32(16, level, true);
  v.setUint32(20, id >>> 0, true);
  v.setUint32(24, Math.floor(id / 4294967296), true);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)), y0 = Math.floor(Math.min(...ys));
  [x0, y0, 0, Math.ceil(Math.max(...xs)) - x0, Math.ceil(Math.max(...ys)) - y0, 0]
    .forEach((n, i) => v.setBigInt64(60 + 8 * i, BigInt(n), true));
  if (red) { v.setInt32(48, 0, true); v.setUint32(52, 1, true); v.setUint32(56, 3, true); } // nét liền, weight 1, màu đỏ
  v.setUint32(108, pts.length, true);
  pts.forEach((p, k) => { v.setFloat64(116 + 16 * k, p[0], true); v.setFloat64(124 + 16 * k, p[1], true); });
  return out;
}

// changes: [{ id, data: { before: [{no, ring}], after: [...] } }] đã duyệt. Trả về bản sao mới.
export async function exportDgnWithBoundaries(orig, changes, opts = {}) {
  const raw = orig instanceof Uint8Array ? orig : new Uint8Array(orig);
  const tol = (opts.uorPerMaster || 1000) * 0.05; // 5 cm
  const cfb = readCfb(raw);
  const pages = cfb.tree
    .filter((n) => /^Root Entry\/Dgn-Md\/[^/]+\/Dgn\^G\/\$\d+$/.test(n.fullPath) && n.objType === 2)
    .sort((a, b) => Number(a.name.slice(1)) - Number(b.name.slice(1)));
  if (new Set(pages.map((n) => n.fullPath.split("/")[2])).size !== 1) throw new Error("File có nhiều model: chưa hỗ trợ.");
  const count = (n) => new DataView(n.data.buffer, n.data.byteOffset).getUint32(0, true);
  const bodies = new Map();
  let items = [];
  for (const n of pages) {
    if (n.size <= 16) continue;
    const d = await inflate(n.data.subarray(16));
    bodies.set(n, d);
    items.push(...readBoundaries(d, n));
  }
  const last = [...bodies.keys()].filter((n) => count(n) > 0).pop();
  const template = items.find((e) => e.type === 4 && !e.grouped && e.level === 10) || items.find((e) => e.type === 4 && !e.grouped);
  if (!last || !template) throw new Error("File không có linestring ranh nào để làm mẫu.");

  const dead = [], warnings = [];
  for (const c of [...changes].sort((a, b) => a.id - b.id)) {
    const { before, after } = c.data;
    if (!before.length) { // thửa mới vẽ trên web: thêm cả vòng ranh
      for (const { ring } of after) items.push({ type: 4, level: 10, pts: [...ring, ring[0]], head: template.head, fresh: true, red: true });
    } else if (before.length === 1 && after.length === 2) {
      const paths = cutPaths(before[0], after, tol);
      if (!paths.length) warnings.push(`Biến động ${c.id}: không xác định được đường cắt.`);
      for (const path of paths) {
        const drawn = path.slice(1).every((b, i) => items.some((e) => e.pts.slice(1).some((q, k) =>
          segDist(path[i], e.pts[k], q) <= tol && segDist(b, e.pts[k], q) <= tol)));
        if (!drawn) items.push({ type: 4, level: 10, pts: path, head: template.head, fresh: true, red: true });
      }
    } else if (before.length > 1 && after.length === 1) {
      const rings = before.map((s) => s.ring), verts = [...rings.flat(), ...after[0].ring];
      const shared = (m) => !onRing(m, after[0].ring, tol) && rings.filter((r) => onRing(m, r, tol)).length >= 2;
      const next = [];
      for (const e of items) {
        const runs = trimPath(e.pts, verts, tol, shared);
        if (!runs) { next.push(e); continue; }
        if (e.grouped) { warnings.push(`Biến động ${c.id}: cạnh chung thuộc một phần tử nhóm ở level ${e.level}, chưa xoá được.`); next.push(e); continue; }
        if (!e.fresh) dead.push(e);
        for (const pts of runs) next.push({ type: 4, level: e.level, pts, head: e.type === 4 ? e.head : template.head, fresh: true, red: e.red });
      }
      // Ranh bao thửa sau gộp (level 10): tách phần nằm trên ranh đó ra và tô đỏ.
      const ring = after[0].ring, onMerged = (m) => onRing(m, ring, tol);
      items = next.flatMap((e) => {
        if (e.level !== 10 || e.red) return [e];
        const rest = trimPath(e.pts, verts, tol, onMerged);
        if (!rest) return [e];
        if (e.grouped) { warnings.push(`Biến động ${c.id}: một đoạn ranh thuộc phần tử nhóm, chưa tô đỏ được.`); return [e]; }
        if (!e.fresh) dead.push(e);
        const part = (pts, red) => ({ type: 4, level: e.level, pts, head: e.type === 4 ? e.head : template.head, fresh: true, red });
        const own = trimPath(e.pts, verts, tol, (m) => !onMerged(m)) || [e.pts];
        return [...rest.map((pts) => part(pts, false)), ...own.map((pts) => part(pts, true))];
      });
    } else warnings.push(`Biến động ${c.id}: kiểu chưa hỗ trợ.`);
  }

  const fresh = items.filter((e) => e.fresh);
  if (!fresh.length && !dead.length) return { bytes: raw, added: 0, removed: 0, warnings };

  const changed = new Set(dead.map((e) => e.page));
  for (const e of dead) bodies.get(e.page)[e.p + 5] |= 0x80;

  let head = null;
  const added = new Map(); // trang -> số phần tử thêm
  if (fresh.length) {
    const hPath = "Root Entry/Dgn~H";
    const hNode = cfb.byPath.get(hPath);
    if (!hNode?.data || hNode.data[20] !== 0x78) throw new Error("Không đọc được Dgn~H (ID lớn nhất của file).");
    const { data: gh, tail } = await inflateTail(hNode.data.subarray(20));
    const ghv = new DataView(gh.buffer, gh.byteOffset, gh.byteLength);
    const maxId = Number(ghv.getBigUint64(GH_MAXID, true));
    if (maxId < (await scanPages(pages)).maxId) throw new Error("ID lớn nhất trong Dgn~H không khớp: file này chưa được hỗ trợ.");
    const parts = fresh.map((e, i) => buildLineString(e.head, { pts: e.pts, level: e.level, id: maxId + 1 + i, red: e.red }));
    const old = bodies.get(last);
    const body = new Uint8Array(parts.reduce((s, p) => s + p.length, old.length));
    body.set(old);
    let pos = old.length;
    for (const p of parts) { body.set(p, pos); pos += p.length; }
    bodies.set(last, body);
    changed.add(last);
    added.set(last, parts.length);
    ghv.setBigUint64(GH_MAXID, BigInt(maxId + parts.length), true);
    const hz = await deflate(gh);
    const bytes = new Uint8Array(20 + hz.length + tail.length);
    bytes.set(hNode.data.subarray(0, 20));
    bytes.set(hz, 20);
    bytes.set(tail, 20 + hz.length);
    head = { path: hPath, bytes };
  }

  let out = raw;
  for (const n of changed) {
    const z = await deflate(bodies.get(n));
    const page = new Uint8Array(16 + z.length);
    page.set(n.data.subarray(0, 16));
    new DataView(page.buffer).setUint32(0, count(n) + (added.get(n) || 0), true);
    page.set(z, 16);
    out = replaceStream(out, n.fullPath, page);
  }
  if (head) out = replaceSmallStream(out, head.path, head.bytes);
  return { bytes: out, added: fresh.length, removed: dead.length, warnings };
}
