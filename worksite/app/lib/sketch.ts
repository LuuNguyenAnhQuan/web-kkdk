// Nét đang vẽ trên bản đồ: danh sách điểm (UOR), hoàn tác, làm lại và các phép đo. Không dính tới giao diện.
import type { Point } from "../data/sample";

export type SketchKind = "cut" | "length" | "area" | "angle"; // đường cắt tách thửa, đo dài, đo diện tích, đo góc
export type Sketch = { points: Point[]; done: boolean };
export type SketchHistory = { past: Sketch[]; now: Sketch; future: Sketch[] };

export const NEW_SKETCH: SketchHistory = { past: [], now: { points: [], done: false }, future: [] };

// ---- Thêm điểm, hoàn tác ----
const push = (h: SketchHistory, now: Sketch): SketchHistory => ({ past: [...h.past, h.now], now, future: [] });

// Nét đã kết thúc thì điểm tiếp theo mở nét mới. Đo góc tự kết thúc ở điểm thứ ba.
export function addPoint(h: SketchHistory, pt: Point, kind: SketchKind): SketchHistory {
  const old = h.now.done ? [] : h.now.points;
  const last = old.at(-1);
  if (last && last[0] === pt[0] && last[1] === pt[1]) return h; // bấm hai lần một chỗ
  if (kind === "area" && old.length > 2 && old[0][0] === pt[0] && old[0][1] === pt[1]) return finish(h, kind); // bấm lại điểm đầu
  const points = [...old, pt];
  return push(h, { points, done: kind === "angle" && points.length === 3 });
}

export function finish(h: SketchHistory, kind: SketchKind): SketchHistory {
  const enough = h.now.points.length >= (kind === "length" ? 2 : 3);
  return enough && !h.now.done ? push(h, { ...h.now, done: true }) : h;
}

export const undo = (h: SketchHistory): SketchHistory =>
  h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h;
export const redo = (h: SketchHistory): SketchHistory =>
  h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h;

// ---- Phép đo. upm là số UOR trên một mét ----
export const lengthM = (a: Point, b: Point, upm: number) => Math.hypot(b[0] - a[0], b[1] - a[1]) / upm;

export function pathM(points: Point[], upm: number, closed = false): number {
  let sum = 0;
  for (let i = 0; i + 1 < points.length; i++) sum += lengthM(points[i], points[i + 1], upm);
  return closed && points.length > 2 ? sum + lengthM(points.at(-1)!, points[0], upm) : sum;
}

// Phương vị: tính từ hướng Bắc, thuận chiều kim đồng hồ, 0 đến 360 độ.
export const azimuth = (a: Point, b: Point) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360;

// Góc tại đỉnh b giữa hai cạnh ba và bc, 0 đến 180 độ.
export function angleAt(a: Point, b: Point, c: Point): number {
  const d = Math.abs(azimuth(b, a) - azimuth(b, c));
  return d > 180 ? 360 - d : d;
}

// 35.50833 -> 35°30'30"
export function dms(deg: number): string {
  const total = Math.round(deg * 3600), two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(total / 3600)}°${two(Math.floor(total / 60) % 60)}'${two(total % 60)}"`;
}

// Hai cạnh không kề nhau của vùng có cắt nhau không. Cắt nhau thì diện tích tính ra không có nghĩa.
export function selfCrosses(ring: Point[]): boolean {
  const n = ring.length;
  const side = (a: Point, b: Point, p: Point) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // cạnh đầu và cạnh cuối chung đỉnh
    const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[(j + 1) % n]];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

// Giữ Shift: ép điểm về hướng thẳng hàng hoặc vuông góc với cạnh trước. Chưa có cạnh thì theo ngang, dọc.
export function ortho(points: Point[], pt: Point): Point {
  const from = points.at(-1);
  if (!from) return pt;
  const before = points.at(-2);
  let [ux, uy] = before ? [from[0] - before[0], from[1] - before[1]] : [1, 0];
  const len = Math.hypot(ux, uy) || 1;
  ux /= len; uy /= len;
  const dx = pt[0] - from[0], dy = pt[1] - from[1];
  const along = dx * ux + dy * uy, across = dy * ux - dx * uy;
  return Math.abs(along) >= Math.abs(across)
    ? [from[0] + along * ux, from[1] + along * uy]
    : [from[0] - across * uy, from[1] + across * ux];
}
