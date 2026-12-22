// Bắt điểm kiểu V8i cho đường cắt. segments: [[[x1,y1],[x2,y2]], ...]; trả {pt,type} hoặc null.
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function foot(p, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return [a[0] + dx * t, a[1] + dy * t];
}
function cross([a, b], [c, d]) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], det = rx * sy - ry * sx;
  if (!det) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / det, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + rx * t, a[1] + ry * t] : null;
}
export function snapPoint(cursor, segments, mode, tol, previous = null) {
  if (mode === "off") return null;
  const near = segments.filter((s) => dist(cursor, foot(cursor, s)) <= tol);
  let points = [];
  if (mode === "key") points = near.flat();
  else if (mode === "mid") points = near.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  else if (mode === "near") points = near.map((s) => foot(cursor, s));
  else if (mode === "inter") {
    const some = near.slice(0, 200);
    for (let i = 0; i < some.length; i++) for (let j = i + 1; j < some.length; j++) {
      const p = cross(some[i], some[j]);
      if (p) points.push(p);
    }
  } else if (mode === "perp" && previous) {
    // Chân đường vuông góc hạ từ điểm trước xuống cạnh đang trỏ.
    points = near.map(([a, b]) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      if (!len) return null;
      const t = ((previous[0] - a[0]) * dx + (previous[1] - a[1]) * dy) / len;
      return t >= 0 && t <= 1 ? [a[0] + dx * t, a[1] + dy * t] : null;
    }).filter(Boolean);
    let best = null;
    for (const p of points) if (!best || dist(cursor, foot(cursor, [p, p])) < dist(cursor, best)) best = p;
    return best && { pt: best, type: mode }; // chân vuông góc có thể ở xa con trỏ
  }
  let best = null;
  for (const p of points) if (dist(cursor, p) <= tol && (!best || dist(cursor, p) < dist(cursor, best))) best = p;
  return best && { pt: best, type: mode };
}
