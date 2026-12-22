// Đọc GeoTIFF ảnh UAV ngay trong trình duyệt: chỉ đọc đúng ô ảnh cần hiện (File.slice),
// không nạp cả file, không tải lên máy chủ. Hỗ trợ ảnh 8 bit, không nén / LZW / Deflate / JPEG.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };

const bytesOf = async (blob, start, length) => new Uint8Array(await blob.slice(start, start + length).arrayBuffer());

async function readIfds(blob) {
  const head = await bytesOf(blob, 0, 16);
  const little = head[0] === 0x49 && head[1] === 0x49;
  if (!little && !(head[0] === 0x4d && head[1] === 0x4d)) throw new Error("Không phải file TIFF.");
  const hv = new DataView(head.buffer);
  const magic = hv.getUint16(2, little);
  if (magic !== 42 && magic !== 43) throw new Error("Không phải file TIFF.");
  const big = magic === 43;
  const num = (v, at, size) => (size === 8 ? Number(v.getBigUint64(at, little)) : size === 4 ? v.getUint32(at, little) : v.getUint16(at, little));
  const countSize = big ? 8 : 2, entrySize = big ? 20 : 12, offsetSize = big ? 8 : 4;
  const ifds = [];
  let at = num(hv, big ? 8 : 4, offsetSize);
  while (at && ifds.length < 40) {
    const n = num(new DataView((await bytesOf(blob, at, countSize)).buffer), 0, countSize);
    if (n > 500) throw new Error("File TIFF hỏng.");
    const raw = await bytesOf(blob, at + countSize, n * entrySize + offsetSize);
    const v = new DataView(raw.buffer);
    const tags = new Map();
    for (let i = 0; i < n; i++) {
      const p = i * entrySize, tag = v.getUint16(p, little), type = v.getUint16(p + 2, little);
      const count = num(v, p + 4, big ? 8 : 4), size = (TYPE_SIZE[type] || 1) * count;
      if (size > 64 * 1024 * 1024) throw new Error("File TIFF hỏng.");
      const inline = p + (big ? 12 : 8);
      const data = size <= offsetSize ? raw.slice(inline, inline + size) : await bytesOf(blob, num(v, inline, offsetSize), size);
      tags.set(tag, { type, count, data });
    }
    ifds.push(tags);
    at = num(v, n * entrySize, offsetSize);
  }
  return { ifds, little };
}

function values(entry, little) {
  if (!entry) return null;
  const { type, count, data } = entry;
  if (type === 2) return new TextDecoder().decode(data).replace(/\0+$/, "");
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), size = TYPE_SIZE[type] || 1;
  const read = (p) => type === 3 ? v.getUint16(p, little) : type === 4 ? v.getUint32(p, little)
    : type === 16 ? Number(v.getBigUint64(p, little)) : type === 12 ? v.getFloat64(p, little)
    : type === 11 ? v.getFloat32(p, little) : v.getUint8(p);
  return Array.from({ length: count }, (_, i) => read(i * size));
}

// Giải nén LZW theo chuẩn TIFF (bit cao trước, đổi độ rộng mã sớm một bước).
export function lzwDecode(input, outLength) {
  const out = new Uint8Array(outLength);
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), length = new Int32Array(4096);
  for (let i = 0; i < 256; i++) { suffix[i] = first[i] = i; length[i] = 1; prefix[i] = -1; }
  let bits = 9, next = 258, old = -1, buffer = 0, have = 0, pos = 0, o = 0;
  const write = (code) => {
    const n = length[code];
    for (let i = o + n - 1, c = code; i >= o; i--, c = prefix[c]) if (i < outLength) out[i] = suffix[c];
    o += n;
  };
  while (o < outLength) {
    while (have < bits && pos < input.length) { buffer = ((buffer << 8) | input[pos++]) & 0xffffff; have += 8; }
    if (have < bits) break;
    const code = (buffer >> (have - bits)) & ((1 << bits) - 1);
    have -= bits;
    if (code === 257) break;
    if (code === 256) { bits = 9; next = 258; old = -1; continue; }
    if (old === -1) { write(code); old = code; continue; }
    if (code > next || next >= 4096) throw new Error("Dữ liệu LZW hỏng.");
    prefix[next] = old;
    first[next] = first[old];
    suffix[next] = code === next ? first[old] : first[code];
    length[next] = length[old] + 1;
    next++;
    write(code);
    old = code;
    if (next === (1 << bits) - 1 && bits < 12) bits++;
  }
  return out;
}

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toLevel(tags, little) {
  const get = (tag) => values(tags.get(tag), little);
  const one = (tag, fallback) => get(tag)?.[0] ?? fallback;
  const width = one(256), height = one(257);
  const tiled = tags.has(322);
  const tileW = tiled ? one(322) : width, tileH = tiled ? one(323) : Math.min(one(278, height), height);
  const level = {
    width, height, tileW, tileH,
    across: Math.ceil(width / tileW), down: Math.ceil(height / tileH),
    offsets: get(tiled ? 324 : 273), counts: get(tiled ? 325 : 279),
    compression: one(259, 1), predictor: one(317, 1), samples: one(277, 1), bits: one(258, 8),
    planar: one(284, 1), photometric: one(262, 1), colormap: get(320), jpegTables: tags.get(347)?.data,
  };
  if (!width || !height || !level.offsets || !level.counts) throw new Error("File TIFF thiếu thông tin ảnh.");
  if (level.bits !== 8 || level.planar !== 1) throw new Error("Chỉ đọc ảnh 8 bit, các kênh xen kẽ.");
  if (![1, 5, 7, 8, 32946].includes(level.compression)) throw new Error(`Chưa đọc được kiểu nén ${level.compression}.`);
  if (tileW > 20000 || tileH > 4096) throw new Error("Ảnh không chia ô/dải nhỏ, không đọc từng phần được.");
  return level;
}

// Trả về { levels (to → nhỏ), x0, y0 (góc trên trái, mét), px, py (mét/pixel), crs }.
export async function openGeoTiff(file, { tfw = null, ovr = null } = {}) {
  const { ifds, little } = await readIfds(file);
  const first = ifds[0], get = (tag) => values(first.get(tag), little);
  let x0, y0, px, py;
  const scale = get(33550), tie = get(33922), matrix = get(34264);
  if (scale && tie) {
    px = scale[0]; py = scale[1];
    x0 = tie[3] - tie[0] * px; y0 = tie[4] + tie[1] * py;
    // PixelIsPoint: điểm neo là tâm pixel, lùi nửa pixel về mép.
    const keys = get(34735) || [];
    for (let i = 4; i + 3 < keys.length; i += 4) if (keys[i] === 1025 && keys[i + 3] === 2) { x0 -= px / 2; y0 += py / 2; }
  } else if (matrix) {
    if (matrix[1] || matrix[4]) throw new Error("Ảnh bị xoay, chưa hỗ trợ.");
    px = matrix[0]; py = -matrix[5]; x0 = matrix[3]; y0 = matrix[7];
  }
  if (tfw) {
    const n = tfw.trim().split(/\s+/).map(Number);
    if (n.length < 6 || n.some((v) => !Number.isFinite(v))) throw new Error("File .tfw không hợp lệ.");
    if (n[1] || n[2]) throw new Error("Ảnh bị xoay, chưa hỗ trợ.");
    // .tfw cho tâm pixel góc trên trái.
    px = n[0]; py = -n[3]; x0 = n[4] - px / 2; y0 = n[5] + py / 2;
  }
  if (!(px > 0 && py > 0 && Number.isFinite(x0) && Number.isFinite(y0))) throw new Error("Ảnh không có toạ độ (thiếu GeoTIFF hoặc .tfw).");
  // Bỏ lớp mặt nạ (NewSubfileType bit 4), chỉ giữ ảnh và các mức thu nhỏ.
  const images = (list, le) => list.filter((t) => !((values(t.get(254), le)?.[0] || 0) & 4));
  const pages = images(ifds, little).map((t) => ({ file, level: toLevel(t, little) }));
  const base = pages[0].level; // toạ độ và cỡ pixel thuộc về ảnh chính
  if (ovr) {
    const side = await readIfds(ovr);
    pages.push(...images(side.ifds, side.little).map((t) => ({ file: ovr, level: toLevel(t, side.little) })));
  }
  const levels = pages.map(({ file: source, level }) => ({ ...level, file: source })).sort((a, b) => b.width - a.width);
  for (const level of levels) {
    level.px = px * (base.width / level.width);
    level.py = py * (base.height / level.height);
  }
  return { levels, x0, y0, px, py, width: base.width, height: base.height, crs: get(34737) || "" };
}

// Đưa dữ liệu đã giải nén về RGBA.
export function toRgba(raw, level) {
  const { tileW: w, tileH: h, samples } = level;
  if (level.predictor === 2) {
    for (let y = 0; y < h; y++) {
      for (let i = y * w * samples + samples, end = (y + 1) * w * samples; i < end; i++) raw[i] = (raw[i] + raw[i - samples]) & 255;
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, p = 0, q = 0; i < w * h; i++, p += samples, q += 4) {
    if (level.photometric === 3 && level.colormap) {
      const n = level.colormap.length / 3, c = raw[p];
      rgba[q] = level.colormap[c] >> 8; rgba[q + 1] = level.colormap[n + c] >> 8; rgba[q + 2] = level.colormap[2 * n + c] >> 8;
    } else if (samples >= 3) {
      rgba[q] = raw[p]; rgba[q + 1] = raw[p + 1]; rgba[q + 2] = raw[p + 2];
    } else {
      rgba[q] = rgba[q + 1] = rgba[q + 2] = level.photometric === 0 ? 255 - raw[p] : raw[p];
    }
    rgba[q + 3] = samples === 4 ? raw[p + 3] : samples === 2 ? raw[p + 1] : 255;
  }
  return rgba;
}

// Giải một ô ảnh thành ImageBitmap; ô trống trả về null.
export async function readTile(level, col, row) {
  const i = row * level.across + col;
  if (!level.counts[i]) return null;
  let data = await bytesOf(level.file, level.offsets[i], level.counts[i]);
  if (level.compression === 7) {
    const tables = level.jpegTables;
    if (tables) data = new Uint8Array([...tables.slice(0, -2), ...data.slice(2)]);
    return createImageBitmap(new Blob([data], { type: "image/jpeg" }));
  }
  // Dải cuối của ảnh chia dải có thể thấp hơn.
  const rows = level.tileW === level.width ? Math.min(level.tileH, level.height - row * level.tileH) : level.tileH;
  const size = level.tileW * rows * level.samples;
  if (level.compression === 5) data = lzwDecode(data, size);
  else if (level.compression !== 1) data = await inflate(data);
  return createImageBitmap(new ImageData(toRgba(data, { ...level, tileH: rows }), level.tileW, rows));
}
