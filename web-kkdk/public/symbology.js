export const BY_LEVEL = 0x7fffffff;

export function readSymbology(dv, off, length) {
  if (length < 56) return { style: 0, weight: 0, color: 0 };
  const color = dv.getUint32(off + 52, true);
  return {
    style: dv.getInt32(off + 44, true),
    weight: dv.getUint32(off + 48, true),
    color: color === BY_LEVEL ? BY_LEVEL : color & 255,
  };
}

// Từng thuộc tính có thể dùng ByLevel độc lập. Không gán mặc định cho level chưa đọc được.
export function resolveSymbology(element, level) {
  const result = {};
  for (const key of ["style", "weight", "color"]) {
    result[key] = element[key] === BY_LEVEL ? (level?.[key] ?? BY_LEVEL) : element[key];
  }
  return result;
}

// Kiểu nét chuẩn, đơn vị pixel trên màn hình.
const DASHES = [[], [1, 3], [6, 3], [12, 3], [8, 3, 1, 3], [3, 3], [8, 3, 2, 3, 2, 3], [12, 3, 6, 3]];
export function lineDash(style, pattern, pixelsPerMaster = 1) {
  if (style >= 0 && style <= 7) return DASHES[style];
  if (!pattern || pattern.kind !== "stroke" || !(pixelsPerMaster > 0)) return DASHES[0];
  // Canvas nhận chuỗi pixel xen kẽ gạch/khoảng. Các chiều dài RSC thuộc đơn vị kiểu nét.
  if (pattern.strokes.every(stroke => stroke.dash)) return DASHES[0];
  const dash = [0];
  let drawing = true;
  for (const stroke of pattern.strokes) {
    if (stroke.dash !== drawing) {
      dash.push(0);
      drawing = !drawing;
    }
    dash[dash.length - 1] = (dash[dash.length - 1] || 0) + stroke.length * pixelsPerMaster;
  }
  if (dash.length % 2) dash.push(0);
  // Chu kỳ dưới 2 px thì vẽ liền: thu nhỏ quá không thấy gạch và canvas rất chậm.
  return dash.every(Number.isFinite) && dash.reduce((a, b) => a + b, 0) >= 2 ? dash : DASHES[0];
}

// Chỉ tra tên do chính DGN cung cấp. Không suy kiểu từ trị tuyệt đối của mã âm.
export function lookupLineStyle(style, names, catalog) {
  const name = names.get(style);
  if (!name) return { name: null, pattern: null, reason: "missing-name" };
  const matches = catalog?.styles?.[name.toLowerCase()];
  if (!matches?.length) return { name, pattern: null, reason: "missing-resource" };
  if (matches.length !== 1) return { name, pattern: null, reason: "conflicting-resource" };
  const pattern = matches[0];
  if (pattern.kind !== "stroke" && !pattern.parts?.length) return { name, pattern: null, reason: pattern.kind };
  return { name, pattern, reason: null };
}

// Nét chấm: gạch ngắn hơn bề rộng nét (vd {Qui hoach} 0,01 m). Đầu vuông thì gần như không thấy.
export function isDotted(pattern) {
  if (pattern?.kind !== "stroke") return false;
  const drawn = pattern.strokes.filter((stroke) => stroke.dash);
  return drawn.length > 0 && drawn.length < pattern.strokes.length &&
    drawn.every((stroke) => stroke.length <= (stroke.startWidth || 0));
}
export const lineCap = (pattern) => (isDotted(pattern) ? "round" : "butt");

export function lineWidth(weight, pattern, pixelsPerMaster = 1) {
  let base = Number.isInteger(weight) && weight >= 0 && weight <= 31 ? weight + 1 : 1;
  if (pattern?.kind !== "stroke") return base;
  if (isDotted(pattern)) base = Math.max(base, 2); // chấm 1 px quá mờ
  const drawn = pattern.strokes.filter(stroke => stroke.dash);
  const width = drawn[0]?.startWidth;
  if (!(width > 0) || !drawn.every(stroke => stroke.startWidth === width && stroke.endWidth === width)) return base;
  const pixels = width * pixelsPerMaster;
  return Number.isFinite(pixels) && pixels > 0 ? Math.max(base, pixels) : base;
}

// Màu gốc theo bảng màu trong DGN. Trên nền đen (như V8i) màu 0 là trắng; trên nền trắng đổi thành đen.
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

export function elementColor(palette, index, dark = false) {
  const ink = dark ? "#ffffff" : "#000000";
  const color = palette?.[index]?.toLowerCase();
  if (!color) return ink;
  if (color === "#ffffff" || color === "#000000") return ink;
  return color;
}
