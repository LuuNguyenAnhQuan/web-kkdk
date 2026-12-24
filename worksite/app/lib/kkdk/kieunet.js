// Trải kiểu nét V8i thành hình: mỗi gạch, chấm, ký hiệu nằm đúng chỗ và đúng cỡ trên bản vẽ.
// Quy tắc đo trên MicroStation V8i: gạch chạy liền qua góc, tỷ lệ của đối tượng nhân vào mọi kích thước.
// gl.js và map-draw.ts cùng dùng kết quả này nên hai cách vẽ giống nhau.
import { offsetPath } from "./symbology.js";

const MAX_STROKES = 20000; // một đối tượng nhiều gạch hơn thì vẽ liền
const START = 4, END = 8, VERTEX = 16; // vị trí ký hiệu, xem tools/tao-kieu-net.mjs
const cache = new WeakMap();

const circlePoints = ({ x, y, a, b, t }, n = 48) => Array.from({ length: n + 1 }, (_, k) => {
  const u = (k * 2 * Math.PI) / n, p = a * Math.cos(u), q = b * Math.sin(u);
  return [x + p * Math.cos(t) - q * Math.sin(t), y + p * Math.sin(t) + q * Math.cos(t)];
});

// Đường gấp khúc kèm độ dài cộng dồn, để lấy điểm và cắt đoạn theo khoảng cách.
function measured(points, closed) {
  const pts = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  const last = pts[pts.length - 1];
  if (closed && (pts[0][0] !== last[0] || pts[0][1] !== last[1])) pts.push(pts[0]);
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const angle = (i) => Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
  let hint = 0; // các lần hỏi đi gần như tăng dần
  const segment = (d) => {
    if (d < at[hint]) hint = 0;
    while (hint < pts.length - 2 && at[hint + 1] <= d) hint++;
    return hint;
  };
  const point = (d) => {
    const i = segment(d), t = (d - at[i]) / (at[i + 1] - at[i]);
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
  };
  return {
    pts, total: at[at.length - 1], angle, point,
    angleAt: (d) => angle(segment(d)),
    cut(from, to) {
      const out = [point(from)];
      for (let i = segment(from) + 1; i < pts.length - 1 && at[i] < to; i++) if (at[i] > from) out.push(pts[i]);
      out.push(point(to));
      return out;
    },
  };
}

// Đặt một ký hiệu tại điểm p, xoay theo hướng đường.
function placeSymbol(out, shapes, mark, p, angle, scale, linePx) {
  const c0 = Math.cos(angle), s0 = Math.sin(angle), dx = (mark.x || 0) * scale, dy = (mark.y || 0) * scale;
  const ox = p[0] + dx * c0 - dy * s0, oy = p[1] + dx * s0 + dy * c0;
  const turn = angle + (mark.angle || 0) * Math.PI / 180, c = Math.cos(turn) * scale, s = Math.sin(turn) * scale;
  const move = ([x, y]) => [ox + x * c - y * s, oy + x * s + y * c];
  for (const shape of shapes) {
    const px = mark.own ? shape.weight + 1 : linePx;
    if (shape.center) {
      const [x, y] = move(shape.center), r = shape.r * scale;
      if (shape.fill) out.discs.push({ x, y, r });
      else out.lines.push({ pts: circlePoints({ x, y, a: r, b: r, t: 0 }, 24), closed: true, width: 0, px, round: false });
    } else {
      const pts = shape.pts.map(move);
      if (shape.fill) out.fills.push({ pts });
      out.lines.push({ pts, closed: shape.closed, width: 0, px, round: false });
    }
  }
}

function pushStroke(out, pts, width, px, { open, round = false }) {
  const line = { closed: false, width: 0, px, round };
  if (open && width) for (const side of [width / 2, -width / 2]) out.lines.push({ ...line, pts: offsetPath(pts, side) });
  else out.lines.push({ ...line, pts, width });
}

function layPart(out, path, part, symbols, scale, shift, px) {
  const { strokes, marks } = part;
  const period = strokes.reduce((sum, s) => sum + s.length, 0) * scale;
  if (marks) {
    const end = path.pts.length - 1;
    for (const m of marks) {
      if (m.at & START) placeSymbol(out, symbols[m.symbol], m, path.pts[0], path.angle(0), scale, px);
      if (m.at & END) placeSymbol(out, symbols[m.symbol], m, path.pts[end], path.angle(end - 1), scale, px);
      if (m.at & VERTEX) for (let i = 1; i < end; i++) {
        const a = path.angle(i - 1), b = path.angle(i);
        placeSymbol(out, symbols[m.symbol], m, path.pts[i], Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)), scale, px);
      }
    }
  }
  const [first] = strokes;
  const same = strokes.every((s) => s.dash && s.start === first.start && s.end === first.start && s.open === first.open);
  const crowded = !(period > 0) || (path.total / period) * strokes.length > MAX_STROKES;
  if (!part.hidden && first && (same || crowded)) {
    const width = (strokes.find((s) => s.dash)?.start || 0) * scale;
    if (same || strokes.some((s) => s.dash)) pushStroke(out, path.pts, width, px, first);
    return;
  }
  if (crowded) return;
  const onStroke = marks?.filter((m) => m.at & 3 && m.stroke < strokes.length) ?? [];
  if (part.hidden && !onStroke.length) return;

  for (let i = 0, d = -(((shift % period) + period) % period); d < path.total; i = (i + 1) % strokes.length) {
    const stroke = strokes[i], to = d + stroke.length * scale;
    for (const m of onStroke) {
      if (m.stroke !== i) continue;
      const at = (m.at & 3) === 1 ? d : (m.at & 3) === 2 ? to : (d + to) / 2;
      if (at >= 0 && at <= path.total) placeSymbol(out, symbols[m.symbol], m, path.point(at), path.angleAt(at), scale, px);
    }
    if (!part.hidden && stroke.dash && to > 0) {
      const a = Math.max(d, 0), b = Math.min(to, path.total), wa = stroke.start * scale, wb = stroke.end * scale;
      if (b > a || stroke.length === 0) {
        const pts = path.cut(a, b);
        if (wa !== wb) { // gạch nhọn dần
          const w = (at) => (wa + (wb - wa) * ((at - d) / (to - d))) / 2, angle = path.angleAt((a + b) / 2), nx = -Math.sin(angle), ny = Math.cos(angle);
          const p = pts[0], q = pts[pts.length - 1], u = w(a), v = w(b);
          out.fills.push({ pts: [[p[0] + nx * u, p[1] + ny * u], [q[0] + nx * v, q[1] + ny * v], [q[0] - nx * v, q[1] - ny * v], [p[0] - nx * u, p[1] - ny * u]] });
        }
        pushStroke(out, pts, wa === wb ? wa : 0, px, stroke);
      }
    }
    d = to;
  }
}

// Nét bắt đầu và kết thúc bằng gạch đầu tiên; phần dư chia đều cho hai gạch đó (dài ra hoặc ngắn lại).
// Tính riêng cho từng cạnh, hoặc cho cả đường nếu đối tượng đặt nét chạy liền qua góc (through).
function layFitted(out, points, { closed, through }, strokes, scale, px) {
  const whole = measured(points, closed), sizes = strokes.map((s) => s.length * scale);
  const period = sizes.reduce((sum, v) => sum + v, 0), dash = sizes[0];
  const paths = through ? [whole] : whole.pts.slice(1).map((q, i) => measured([whole.pts[i], q], false));
  for (const path of paths) {
    const { total } = path;
    if (!(total > 0)) continue;
    const add = (from, to, k) => out.lines.push({ pts: path.cut(from, to), closed: false, width: strokes[k].start * scale, px, round: false });
    let n = Math.round((total - dash) / period);
    if (n > 0 && dash + (total - dash - n * period) / 2 <= 0) n--;
    if (n < 1 || n * strokes.length > MAX_STROKES) { add(0, total, 0); continue; }
    const extra = (total - dash - n * period) / 2;
    for (let j = 0, d = extra; j < n; j++) strokes.forEach((stroke, k) => {
      if (stroke.dash) add(j || k ? d : 0, d + sizes[k], k);
      d += sizes[k];
    });
    add(total - dash - extra, total, 0);
  }
}

// Hình cần vẽ của một đối tượng, toạ độ và bề rộng theo UOR:
//   lines: { pts, closed, width (0 = theo lực nét), px (bề rộng tối thiểu trên màn hình), round, dash (mã nét chuẩn 1–7) }
//   discs: hình tròn đặc { x, y, r }; fills: đa giác đặc { pts }. color chỉ có khi khác màu nét.
export function shapesOf(e, uorPerMaster) {
  let out = cache.get(e);
  if (out) return out;
  cache.set(e, out = { lines: [], discs: [], fills: [] });
  if (e.text != null || !e.pts || e.pts.length < 2) return out;
  const { style, weight } = e.effectiveSymbology || e;
  const px = weight >= 0 && weight <= 31 ? weight + 1 : 1;
  const pts = e.circle ? circlePoints(e.circle) : e.pts;
  if (e.fill !== undefined) {
    if (e.circle && Math.abs(e.circle.a - e.circle.b) < 1e-3 * e.circle.a) out.discs.push({ x: e.circle.x, y: e.circle.y, r: e.circle.a, color: e.fill });
    else out.fills.push({ pts, color: e.fill });
  }
  if (!e.linePattern) {
    out.lines.push({ pts, closed: e.closed, width: 0, px, round: false, dash: style >= 1 && style <= 7 ? style : 0 });
    return out;
  }
  const { parts, symbols } = e.linePattern;
  for (const part of parts) {
    const scale = (e.styleScale || 1) * (part.uor ? 1 : uorPerMaster);
    if (part.fit && part.strokes[0].dash) { layFitted(out, pts, { closed: e.closed, through: e.styleThrough }, part.strokes, scale, px); continue; }
    const path = measured(part.offset ? offsetPath(pts, part.offset * scale, e.closed) : pts, e.closed);
    if (path.pts.length > 1) layPart(out, path, part, symbols, scale, (e.styleShift || 0) * uorPerMaster, px);
  }
  return out;
}
