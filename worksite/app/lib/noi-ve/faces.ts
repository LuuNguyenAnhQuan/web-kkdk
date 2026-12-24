// Tự nhận thửa khép kín từ các nét nối ranh. Hai thửa chung cạnh chỉ cần nối cạnh chung một lần.
// Cách làm: cắt nét tại chỗ giao nhau và chỗ chạm chữ T, bỏ nét cụt, rồi đi vòng theo từng mặt.
import type { Point } from "../../data/sample";

export type ClosedParcel = { ring: Point[]; holes: Point[][]; area: number }; // mét, m²
const MM = 1000, TOUCH = 1.5; // tính bằng số nguyên mm; đầu nét cách cạnh khác dưới 1,5 mm coi như chạm
const MIN_AREA = 0.1; // m²

const signed = (r: Point[]) => {
  let s = 0;
  for (let i = 1; i + 1 < r.length; i++) s += (r[i][0] - r[0][0]) * (r[i + 1][1] - r[0][1]) - (r[i][1] - r[0][1]) * (r[i + 1][0] - r[0][0]);
  return s / 2;
};
export function insideRing([x, y]: Point, ring: Point[]): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}
export const insideParcel = (p: Point, parcel: ClosedParcel) => insideRing(p, parcel.ring) && !parcel.holes.some((h) => insideRing(p, h));

export function closedParcels(lines: Point[][]): ClosedParcel[] {
  if (!lines.length) return [];
  const base = lines[0][0].map(Math.round) as Point;
  const nodes: Point[] = [], ids = new Map<string, number>();
  const nodeOf = (x: number, y: number) => {
    const key = `${Math.round(x)},${Math.round(y)}`;
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = nodes.length); nodes.push([Math.round(x), Math.round(y)]); }
    return id;
  };

  const segs: { a: number; b: number; x0: number; x1: number; y0: number; y1: number; cuts: number[] }[] = [];
  for (const line of lines) {
    const path = line.map(([e, n]) => nodeOf((e - base[0]) * MM, (n - base[1]) * MM));
    for (let i = 0; i + 1 < path.length; i++) if (path[i] !== path[i + 1]) {
      const [p, q] = [nodes[path[i]], nodes[path[i + 1]]];
      segs.push({ a: path[i], b: path[i + 1], x0: Math.min(p[0], q[0]) - TOUCH, x1: Math.max(p[0], q[0]) + TOUCH, y0: Math.min(p[1], q[1]) - TOUCH, y1: Math.max(p[1], q[1]) + TOUCH, cuts: [] });
    }
  }
  segs.sort((s, t) => s.x0 - t.x0);
  type Seg = (typeof segs)[number];
  const along = (s: Seg, id: number) => {
    const [a, b, p] = [nodes[s.a], nodes[s.b], nodes[id]], dx = b[0] - a[0], dy = b[1] - a[1];
    return ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  };
  const touch = (s: Seg, id: number) => { // đỉnh id nằm giữa cạnh s
    if (id === s.a || id === s.b) return false;
    const [a, b, p] = [nodes[s.a], nodes[s.b], nodes[id]], t = along(s, id);
    if (t <= 0 || t >= 1 || Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]) > TOUCH) return false;
    s.cuts.push(id);
    return true;
  };
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length && segs[j].x0 <= segs[i].x1; j++) {
    const s = segs[i], t = segs[j];
    if (t.y0 > s.y1 || t.y1 < s.y0) continue;
    const met = [touch(s, t.a), touch(s, t.b), touch(t, s.a), touch(t, s.b)].some(Boolean);
    if (met || s.a === t.a || s.a === t.b || s.b === t.a || s.b === t.b) continue;
    const [a, b, c, d] = [nodes[s.a], nodes[s.b], nodes[t.a], nodes[t.b]];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1], det = ux * vy - uy * vx;
    if (!det) continue;
    const k = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / det, m = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / det;
    if (k <= 0 || k >= 1 || m <= 0 || m >= 1) continue;
    const id = nodeOf(a[0] + ux * k, a[1] + uy * k);
    s.cuts.push(id); t.cuts.push(id);
  }

  const next: Set<number>[] = nodes.map(() => new Set<number>());
  for (const s of segs) {
    const path = [s.a, ...[...new Set(s.cuts)].filter((id) => id !== s.a && id !== s.b).sort((x, y) => along(s, x) - along(s, y)), s.b];
    for (let i = 0; i + 1 < path.length; i++) { next[path[i]].add(path[i + 1]); next[path[i + 1]].add(path[i]); }
  }
  // Nét cụt không khép được thửa nào.
  const loose = nodes.map((_, id) => id).filter((id) => next[id].size === 1);
  for (let id = loose.pop(); id !== undefined; id = loose.pop()) for (const other of next[id]) {
    next[id].delete(other); next[other].delete(id);
    if (next[other].size === 1) loose.push(other);
  }

  // Cụm nét liền nhau, để nhận ra thửa nằm lọt trong thửa khác.
  const group = new Int32Array(nodes.length).fill(-1);
  nodes.forEach((_, start) => {
    if (group[start] >= 0) return;
    const queue = [start];
    group[start] = start;
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) for (const o of next[id]) if (group[o] < 0) { group[o] = start; queue.push(o); }
  });

  const around = next.map((set, id) => [...set].sort((p, q) => Math.atan2(nodes[p][1] - nodes[id][1], nodes[p][0] - nodes[id][0]) - Math.atan2(nodes[q][1] - nodes[id][1], nodes[q][0] - nodes[id][0])));
  const seen = new Set<string>();
  const faces: { ring: Point[]; holes: Point[][]; area: number; group: number }[] = [], outers: { ring: Point[]; area: number; group: number }[] = [];
  around.forEach((list, from) => list.forEach((to) => {
    if (seen.has(`${from}>${to}`)) return;
    const loop: Point[] = [];
    let [a, b] = [from, to];
    while (!seen.has(`${a}>${b}`)) {
      seen.add(`${a}>${b}`);
      loop.push(nodes[a]);
      const turn = around[b], back = turn.indexOf(a);
      [a, b] = [b, turn[(back - 1 + turn.length) % turn.length]];
    }
    const area = signed(loop);
    if (area > 0) faces.push({ ring: loop, holes: [], area, group: group[from] });
    else if (area < 0) outers.push({ ring: loop, area: -area, group: group[from] });
  }));
  for (const o of outers) {
    let host: (typeof faces)[number] | null = null;
    for (const f of faces) if (f.group !== o.group && f.area > o.area && (!host || f.area < host.area) && insideRing(o.ring[0], f.ring)) host = f;
    host?.holes.push(o.ring);
  }
  const metres = (r: Point[]) => r.map(([x, y]): Point => [x / MM + base[0], y / MM + base[1]]);
  return faces.map((f) => ({ ring: metres(f.ring), holes: f.holes.map(metres), area: (f.area - f.holes.reduce((s, h) => s + Math.abs(signed(h)), 0)) / MM / MM }))
    .filter((f) => f.area >= MIN_AREA);
}
