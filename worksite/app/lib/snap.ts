// Tìm điểm để bắt. Các đoạn được xếp sẵn vào ô lưới nên mỗi lần rê chuột chỉ xét vài ô quanh con trỏ.
import type { Point } from "../data/sample";
import { snapPoint } from "./kkdk/batdiem.js";

export type Segment = [Point, Point];
export type Snap = { pt: Point; type: string };
type Path = { pts: Point[]; closed: boolean; level?: number };

const CELLS = 200; // số ô theo cạnh dài của bản đồ

export function createSnapIndex(paths: Iterable<Path>) {
  const segments: Segment[] = [], levels: (number | undefined)[] = [];
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { pts, closed, level } of paths) {
    for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      segments.push([a, b]);
      levels.push(level);
      x0 = Math.min(x0, a[0], b[0]); x1 = Math.max(x1, a[0], b[0]);
      y0 = Math.min(y0, a[1], b[1]); y1 = Math.max(y1, a[1], b[1]);
    }
  }
  const size = Math.max(x1 - x0, y1 - y0) / CELLS || 1;
  const col = (x: number) => Math.max(0, Math.min(CELLS, Math.floor((x - x0) / size)));
  const row = (y: number) => Math.max(0, Math.min(CELLS, Math.floor((y - y0) / size)));

  const cells = new Map<number, number[]>();
  segments.forEach(([a, b], id) => {
    const [l, r] = a[0] <= b[0] ? [a, b] : [b, a];
    for (let c = col(l[0]); c <= col(r[0]); c++) {
      // Chỉ lấy phần đoạn nằm trong cột này, để đường chéo dài không chiếm cả bảng.
      const at = (x: number) => (r[0] === l[0] ? null : l[1] + (r[1] - l[1]) * (Math.max(l[0], Math.min(r[0], x)) - l[0]) / (r[0] - l[0]));
      const u = at(x0 + c * size) ?? l[1], v = at(x0 + (c + 1) * size) ?? r[1];
      for (let w = row(Math.min(u, v)); w <= row(Math.max(u, v)); w++) {
        const key = c * (CELLS + 1) + w, list = cells.get(key);
        if (list) list.push(id); else cells.set(key, [id]);
      }
    }
  });

  // Các đoạn có thể nằm trong bán kính tol quanh con trỏ. Level đang tắt thì bỏ.
  return function near([x, y]: Point, tol: number, hidden?: Set<number>): Segment[] {
    const found = new Set<number>();
    for (let c = col(x - tol); c <= col(x + tol); c++) for (let w = row(y - tol); w <= row(y + tol); w++) {
      for (const id of cells.get(c * (CELLS + 1) + w) ?? []) found.add(id);
    }
    const out: Segment[] = [];
    for (const id of found) {
      const [a, b] = segments[id], level = levels[id];
      if (level !== undefined && hidden?.has(level)) continue;
      if (Math.min(a[0], b[0]) <= x + tol && Math.max(a[0], b[0]) >= x - tol && Math.min(a[1], b[1]) <= y + tol && Math.max(a[1], b[1]) >= y - tol) out.push([a, b]);
    }
    return out;
  };
}

// Thứ tự ưu tiên khi tự bắt nhiều kiểu, giống Multi-snap của V8i.
const AUTO = ["key", "inter", "mid", "perp", "near"];

export function findSnap(cursor: Point, segments: Segment[], mode: string, tol: number, previous: Point | null): Snap | null {
  const snap = (m: string) => snapPoint(cursor, segments, m, tol, previous as null) as Snap | null;
  if (mode !== "auto") return snap(mode);
  for (const m of AUTO) {
    const hit = snap(m);
    // Chân vuông góc có thể nằm xa con trỏ. Tự bắt thì chỉ nhận khi nó ở gần.
    if (hit && Math.hypot(hit.pt[0] - cursor[0], hit.pt[1] - cursor[1]) <= tol) return hit;
  }
  return null;
}
