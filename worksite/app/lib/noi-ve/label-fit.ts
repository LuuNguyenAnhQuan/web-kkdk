// Cỡ chữ và chỗ đặt nhãn quy chủ cho vừa từng thửa. Mọi số đo tính bằng mét.
import type { Point } from "../../data/sample";
import { TEXT_EM, textRight } from "../text-size";
import { insideParcel, insideRing, type ClosedParcel } from "./faces";
import { housesOf, LINE_GAP, type Item, type NodeItem } from "./model";

export type Spot = { at: Point; h: number };
type Shape = { half: number; up: number; down: number }; // khung nhãn quanh điểm đặt khi chữ cao 1 m
const FILL = 0.85; // chừa lề và chừa chỗ để xê dịch nhãn trong thửa
const MARGIN = 1.08; // khung nhãn cách ranh một chút, không dính sát
const MIN_H = 0.05, MAX_H = 5;
const GRID = 24;

function shapeOf(lines: string[], measure: (s: string) => number): Shape {
  const tall = (lines.length * LINE_GAP) / 2;
  return { half: Math.max(1, ...lines.map((s) => measure(s) * TEXT_EM)) / 2, up: tall, down: tall + LINE_GAP }; // thêm một dòng cho diện tích
}

// Chữ cao nhất đặt ở điểm c mà khung nhãn chưa chạm cạnh nào.
function roomAt([cx, cy]: Point, edges: [Point, Point][], { half, up, down }: Shape): number {
  let room = Infinity;
  for (const [a, b] of edges) {
    const x = a[0] - cx, y = a[1] - cy, dx = b[0] - a[0], dy = b[1] - a[1];
    // Bốn mặt của khung là bốn hàm bậc nhất dọc theo cạnh. Chỗ sát khung nhất nằm ở đầu cạnh hoặc nơi hai hàm bằng nhau.
    const start = [x / half, -x / half, y / up, -y / down], slope = [dx / half, -dx / half, dy / up, -dy / down];
    const reach = (t: number) => Math.max(start[0] + slope[0] * t, start[1] + slope[1] * t, start[2] + slope[2] * t, start[3] + slope[3] * t);
    room = Math.min(room, reach(0), reach(1));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 4; j++) {
      const t = (start[j] - start[i]) / (slope[i] - slope[j]);
      if (t > 0 && t < 1) room = Math.min(room, reach(t));
    }
  }
  return room;
}

type Area = { edges: [Point, Point][]; inside: (p: Point) => boolean };
const edgesOf = (rings: Point[][]) => rings.flatMap((r) => r.map((p, i): [Point, Point] => [p, r[(i + 1) % r.length]]));

// Chỗ rộng nhất trong thửa: dò lưới rồi dịch dần quanh các ô tốt nhất.
function widest(ring: Point[], area: Area, shape: Shape): Spot {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = (Math.max(...xs) - x0) / GRID, h = (Math.max(...ys) - y0) / GRID;
  const spot = (at: Point): Spot => ({ at, h: area.inside(at) ? roomAt(at, area.edges, shape) : 0 });
  const tried: Spot[] = [];
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) tried.push(spot([x0 + (i + 0.5) * w, y0 + (j + 0.5) * h]));
  return tried.sort((a, b) => b.h - a.h).slice(0, 4).map((first) => {
    let best = first;
    for (let step = 0.5; step > 0.01; step /= 2) for (let moved = true; moved;) {
      moved = false;
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const next = spot([best.at[0] + i * step * w, best.at[1] + j * step * h]);
        if (next.h > best.h * 1.001) { best = next; moved = true; }
      }
    }
    return best;
  }).reduce((a, b) => (b.h > a.h ? b : a));
}

const known = new WeakMap<ClosedParcel, { key: string; area: Area; best: Spot }>(); // sửa nét vẽ là có thửa mới nên không phải tự xoá

// Nhãn đặt trong thửa khi con trỏ ở cursor: cỡ chữ theo thửa, nằm đúng con trỏ nếu lọt, không lọt thì lùi về phía chỗ rộng nhất.
// Né ranh nhà nếu chỗ còn lại không quá chật.
export function placeLabel(parcel: ClosedParcel, lines: string[], cursor: Point, houses: Point[][], measure: (s: string) => number = textRight): Spot {
  const shape = shapeOf(lines, measure), key = JSON.stringify(shape);
  let fit = known.get(parcel);
  if (fit?.key !== key) {
    const free: Area = { edges: edgesOf([parcel.ring, ...parcel.holes]), inside: (p) => insideParcel(p, parcel) };
    const within = houses.filter((r) => r.some((p) => insideParcel(p, parcel)));
    const clear: Area = { edges: [...free.edges, ...edgesOf(within)], inside: (p) => free.inside(p) && !within.some((r) => insideRing(p, r)) };
    fit = { key, area: free, best: widest(parcel.ring, free, shape) };
    if (within.length) {
      const best = widest(parcel.ring, clear, shape);
      if (best.h > fit.best.h * 0.6) fit = { key, area: clear, best };
    }
    known.set(parcel, fit);
  }
  const { area, best } = fit, h = Math.min(MAX_H, Math.max(MIN_H, Math.floor(best.h * FILL * 1000) / 1000));
  const along = (t: number): Point => [cursor[0] + (best.at[0] - cursor[0]) * t, cursor[1] + (best.at[1] - cursor[1]) * t];
  const fits = (t: number) => area.inside(along(t)) && roomAt(along(t), area.edges, shape) >= h * MARGIN;
  let t = 0;
  while (t < 1 && !fits(t)) t = Math.min(1, t + 1 / 32);
  if (t > 0) for (let step = 1 / 64; step > 1e-3; step /= 2) if (fits(t - step)) t -= step; // dừng ngay khi vừa lọt
  return { at: along(t).map((v) => Math.round(v * 1e4) / 1e4) as Point, h };
}

export const nodesIn = (parcel: ClosedParcel, items: Item[]) => items.filter((i): i is NodeItem => i.k === "node" && insideParcel(i.at, parcel));

// Sau khi sửa nét vẽ: nhãn cỡ tự vừa thửa mà thửa của nó đổi ranh, đổi nhà hoặc vừa khép lại thì tính lại cỡ và chỗ đặt.
// Thửa đang chứa nhiều nhãn thì để nguyên, chờ người vẽ xoá bớt.
export function refitLabels(items: Item[], parcels: ClosedParcel[], next: Item[], nextParcels: ClosedParcel[], measure?: (s: string) => number): Item[] {
  const oldHouses = housesOf(items), houses = housesOf(next);
  const look = (parcel: ClosedParcel, around: Point[][]) =>
    JSON.stringify([parcel.ring, ...parcel.holes, ...around.filter((r) => r.some((p) => insideParcel(p, parcel)))].map((r) => r.map(String).sort()));
  return next.map((i) => {
    if (i.k !== "node" || !i.fit) return i;
    const now = nextParcels.find((p) => insideParcel(i.at, p)), before = parcels.find((p) => insideParcel(i.at, p));
    if (!now || nodesIn(now, next).length > 1 || (before && look(before, oldHouses) === look(now, houses))) return i;
    return { ...i, ...placeLabel(now, i.s, i.at, houses, measure) };
  });
}
