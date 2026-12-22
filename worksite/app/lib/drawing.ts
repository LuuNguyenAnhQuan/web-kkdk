// Nét vẽ nối trên web: thửa mới hoặc đường. Không dính tới giao diện.
import type { ChangeStatus, Point } from "../data/sample";

export type DrawKind = "thua" | "net";
export type Drawing = {
  id: number; kind: DrawKind; status: ChangeStatus;
  no: number | null; // số thửa, null là nét vẽ
  landUse: string; note: string; area: number; pts: Point[]; // toạ độ UOR của tờ
  createdBy: string; createdAt: string; reviewedBy?: string; reviewedAt?: string;
};
export type NewDrawing = { kind: DrawKind; no: string; landUse: string; note: string };

// ---- Mét VN-2000 [Đông, Bắc] và đơn vị UOR của file DGN ----
type Origin = { upm: number; gox: number; goy: number };
export const toUor = (g: Origin, [east, north]: Point): Point => [east * g.upm + g.gox, north * g.upm + g.goy];
export const toMeters = (g: Origin, [x, y]: Point): Point => [Number(((x - g.gox) / g.upm).toFixed(4)), Number(((y - g.goy) / g.upm).toFixed(4))];

// ---- Nối theo tên điểm: "1-2-3-7-1" ----
type Named = { name: string; pt: Point };
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Nhiều file đo hay trùng tên điểm (file nào cũng có điểm 1): chọn dãy có tổng chiều dài ngắn nhất.
// from là điểm cuối của nét đang vẽ dở.
export function connect(text: string, marks: Named[], from?: Point): { points: Point[]; repeated: string[] } {
  const names = text.split(/[-,;\s]+/).filter(Boolean);
  if (!names.length) throw new Error("Nhập tên các điểm, ví dụ 1-2-3-7-1.");
  const byName = new Map<string, Point[]>();
  for (const m of marks) { const key = m.name.toLowerCase(); byName.set(key, [...(byName.get(key) ?? []), m.pt]); }
  const missing = [...new Set(names.filter((n) => !byName.has(n.toLowerCase())))];
  if (missing.length) throw new Error(`Không có điểm ${missing.join(", ")} trong các file điểm mia đang bật.`);

  // Mỗi bước giữ đường ngắn nhất tới từng điểm có thể chọn.
  type Path = { points: Point[]; length: number };
  let paths: Path[] = from ? [{ points: [from], length: 0 }] : [{ points: [], length: 0 }];
  for (const n of names) {
    paths = byName.get(n.toLowerCase())!.map((pt) => {
      let best: Path | null = null;
      for (const p of paths) {
        const last = p.points.at(-1), length = p.length + (last ? gap(last, pt) : 0);
        if (!best || length < best.length) best = { points: [...p.points, pt], length };
      }
      return best!;
    });
  }
  const best = paths.reduce((a, b) => (b.length < a.length ? b : a));
  return {
    points: from ? best.points.slice(1) : best.points,
    repeated: [...new Set(names.filter((n) => byName.get(n.toLowerCase())!.length > 1))],
  };
}

// ---- Thửa mới có đè lên thửa đang có không ----
function edgeDistance(p: Point, ring: Point[]): number {
  let min = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
    min = Math.min(min, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return min;
}
function inside([x, y]: Point, ring: Point[]): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}
const box = (r: Point[]) => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

// Điểm thử của một vòng: đỉnh, giữa cạnh, và giữa đoạn nằm trong vòng trên vài đường ngang.
function samples(ring: Point[]): Point[] {
  const out: Point[] = ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length]; return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Point]; });
  const [, y0, , y1] = box(ring);
  for (let k = 1; k < 8; k++) {
    const y = y0 + ((y1 - y0) * (k - 0.03)) / 8, xs: number[] = [];
    ring.forEach(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]; if (ay > y !== by > y) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay)); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) out.push([(xs[i] + xs[i + 1]) / 2, y]);
  }
  return out;
}

// Số các thửa bị đè quá dung sai tol. Chung cạnh, chung đỉnh thì không tính.
export function overlapped(ring: Point[], parcels: { no: number; ring: Point[] }[], tol: number): number[] {
  if (ring.length < 3) return [];
  const [x0, y0, x1, y1] = box(ring), mine = samples(ring);
  const deep = (pts: Point[], r: Point[]) => pts.some((p) => inside(p, r) && edgeDistance(p, r) > tol);
  return parcels.filter((p) => {
    const [a0, b0, a1, b1] = box(p.ring);
    return a0 < x1 && a1 > x0 && b0 < y1 && b1 > y0 && (deep(mine, p.ring) || deep(samples(p.ring), ring));
  }).map((p) => p.no);
}
