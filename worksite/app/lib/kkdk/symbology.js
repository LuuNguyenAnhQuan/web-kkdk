export const BY_LEVEL = 0x7fffffff;
export const BY_CELL = 0x7ffffffe; // thành phần của cell lấy theo lần đặt cell

export function readSymbology(dv, off, length) {
  if (length < 56) return { style: 0, weight: 0, color: 0 };
  // Kiểu nét ghi ByLevel, ByCell là 0x7FFFFFFF, 0x7FFFFFFE; màu và lực nét ghi -1, -2.
  const special = (value) => (value >= 0xfffffffe ? value - 0x80000000 : value);
  const color = special(dv.getUint32(off + 52, true));
  return {
    style: dv.getInt32(off + 44, true),
    weight: special(dv.getUint32(off + 48, true)),
    color: color >= BY_CELL ? color : color & 255,
  };
}

// Thông tin vẽ nằm trong phần đính kèm (linkage) của đối tượng:
// 0x79F9 thông số kiểu nét: cờ @4 (1 = có tỷ lệ, 0x20 = có khoảng dời, bit cao nhất = nét chạy liền qua góc), rồi lần lượt các số f64.
// 0x41 tô đặc: mã màu @8.
export function readDrawLinks(dv, off, length) {
  const out = {};
  for (let p = dv.getUint32(off + 8, true) * 2; p >= 56 && p + 8 <= length;) {
    const size = (dv.getUint8(off + p) + 1) * 2, id = dv.getUint16(off + p + 2, true);
    if (p + size > length) break;
    if (id === 0x41 && size >= 12) out.fill = dv.getUint32(off + p + 8, true) & 255;
    if (id === 0x79f9) {
      const flags = dv.getUint32(off + p + 4, true);
      if (flags & 0x80000000) out.styleThrough = true;
      let at = p + 8;
      for (const bit of [1, 2, 4, 8, 16, 32]) {
        if (!(flags & bit) || at + 8 > p + size) continue;
        const value = dv.getFloat64(off + at, true);
        if (bit === 1 && value > 0 && value < 1e6) out.styleScale = value;
        if (bit === 32 && Math.abs(value) < 1e6) out.styleShift = value;
        at += 8;
      }
    }
    p += size;
  }
  return out;
}

// Từng thuộc tính có thể dùng ByLevel độc lập. Không gán mặc định cho level chưa đọc được.
export function resolveSymbology(element, level) {
  const result = {};
  for (const key of ["style", "weight", "color"]) {
    result[key] = element[key] === BY_LEVEL ? (level?.[key] ?? BY_LEVEL) : element[key];
  }
  return result;
}

// Kiểu nét chuẩn 0–7: gạch, khoảng xen kẽ theo pixel màn hình, đo trên MicroStation V8i.
export const DASHES = [[], [1, 3], [5, 3], [11, 5], [7, 4, 1, 4], [3, 5], [5, 3, 1, 3, 1, 3], [8, 3, 2, 3]];

// Tra kiểu nét: bản định nghĩa ngay trong file DGN trước, rồi tới thư viện theo tên.
// "DGN Style 1".."7" không có định nghĩa là kiểu chuẩn (code), "Continuous" là nét liền.
export function lookupLineStyle(style, names, catalog) {
  const name = names.get(style);
  if (!name) return { name: null, pattern: null, reason: "missing-name" };
  const own = names.own?.get(style);
  if (own) return { name, pattern: { parts: [own], symbols: [] }, reason: null };
  const standard = /^dgn style ([0-7])$/i.exec(name);
  if (standard || /^continuous$/i.test(name)) return { name, pattern: null, code: standard ? Number(standard[1]) : 0, reason: null };
  const parts = catalog?.styles?.[name.toLowerCase()];
  if (!parts?.length) return { name, pattern: null, reason: "missing-resource" };
  return { name, pattern: { parts, symbols: catalog.symbols }, reason: null };
}

// Đường song song cách pts một khoảng d (dương = bên trái hướng đi), dùng cho kiểu nét ghép.
export function offsetPath(pts, d, closed = false) {
  if (!d || pts.length < 2) return pts;
  const normal = ([x1, y1], [x2, y2]) => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    return length ? [-(y2 - y1) / length, (x2 - x1) / length] : null;
  };
  return pts.map((point, i) => {
    const prev = pts[i - 1] || (closed ? pts[pts.length - 2] : null);
    const next = pts[i + 1] || (closed ? pts[1] : null);
    const a = prev && normal(prev, point), b = next && normal(point, next);
    const n = a && b ? [a[0] + b[0], a[1] + b[1]] : a || b;
    if (!n) return point;
    // Góc nhọn: giới hạn độ dài góc nối để không bắn ra xa.
    const scale = a && b ? d / Math.max((n[0] * n[0] + n[1] * n[1]) / 2, 0.25) : d;
    return [point[0] + n[0] * scale, point[1] + n[1] * scale];
  });
}

// Màu gốc theo bảng màu trong DGN. Trên nền đen (như V8i) màu 0 là trắng; trên nền trắng đổi thành đen.
export function elementColor(palette, index, dark = false) {
  const ink = dark ? "#ffffff" : "#000000";
  const color = palette?.[index]?.toLowerCase();
  if (!color) return ink;
  if (color === "#ffffff" || color === "#000000") return ink;
  return color;
}
