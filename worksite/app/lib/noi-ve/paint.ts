// Vẽ khung nhìn nối vẽ lên canvas: nền đen, màu và cỡ chữ theo V8, đơn vị là mét.
import type { Point } from "../../data/sample";
import { referencePalette } from "../kkdk/palette-v8i.js";
import { DASHES, elementColor } from "../kkdk/symbology.js";
import type { SurveyPoint } from "../survey";
import { TEXT_EM } from "../text-size";
import { interiorPoint } from "../kkdk/nhan.js";
import { insideParcel, type ClosedParcel } from "./faces";
import type { Spot } from "./label-fit";
import { isLine, KINDS, LINE_GAP, NODE_COLOR, TEXT_COLOR, type Item, type LineKind } from "./model";
import type { Snap } from "../snap";

export type View = { x: number; y: number; s: number }; // tâm khung nhìn (Đông, Bắc) và số pixel trên một mét
export type OldSheet = { label: string; points: SurveyPoint[]; items: Item[] };
export type Carry = { s: string | string[]; h: number }; // chữ hoặc nhãn đang gắn theo con trỏ
export type AreaLabel = { at: Point; node: { h: number; rows: number } | null; text: string; area: number }; // node: nhãn quy chủ nằm phía trên
export type MapScene = {
  points: SurveyPoint[]; items: Item[]; parcels: ClosedParcel[]; areas: AreaLabel[]; old: OldSheet[]; names: boolean;
  clear: boolean; // có ảnh vệ tinh lót dưới: nền để trong suốt
};
export type TopScene = {
  sketch: Point[]; kind: LineKind; carry: Carry | null; cursor: Point | null; snap: Snap | null;
  spot: Spot | null; // nhãn đang gắn theo con trỏ sẽ nằm ở đây với cỡ này
};

export const inkOf = (color: number) => elementColor(referencePalette, color, true) as string;
const OLD = "#8b8b8b", CROSS = inkOf(1), POINT_TEXT = inkOf(2), AREA = "#00ffff", SNAP = "#ffff00", CLOSED = "rgba(0, 200, 255, 0.1)";
const ARM = 0.624, POINT_H = 0.5; // như file DGN xuất ra
const MIN_TEXT = 4; // px, chữ nhỏ hơn thì không đọc được nên bỏ qua
export const areaText = (m2: number) => `${m2.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`;

// Điểm nằm giữa quãng rộng nhất của thửa, tránh các thửa lọt bên trong.
function middleOf({ ring, holes }: ClosedParcel): Point {
  if (!holes.length) return interiorPoint(ring) as Point;
  const ys = ring.map((p) => p[1]), low = Math.min(...ys), high = Math.max(...ys);
  let best = ring[0], width = 0;
  for (let k = 1; k < 20; k++) {
    const y = low + ((high - low) * k) / 20, xs: number[] = [];
    for (const r of [ring, ...holes]) r.forEach(([bx, by], i) => { const [ax, ay] = r.at(i - 1)!; if (ay > y !== by > y) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay)); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > width) { width = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y]; }
  }
  return best;
}

// Chỗ ghi diện tích từng thửa: giữa thửa, thửa có nhãn quy chủ thì ghi ngay dưới nhãn.
export function areaLabels(items: Item[], parcels: ClosedParcel[]): AreaLabel[] {
  const nodes = items.filter((i) => i.k === "node");
  return parcels.map((p) => {
    const node = nodes.find((n) => insideParcel(n.at, p));
    return { at: node?.at ?? middleOf(p), node: node ? { h: node.h, rows: node.s.length } : null, text: areaText(p.area), area: p.area };
  });
}

export const toScreen = (v: View, w: number, h: number, [e, n]: Point): Point => [(e - v.x) * v.s + w / 2, (v.y - n) * v.s + h / 2];
export const toMap = (v: View, w: number, h: number, [x, y]: Point): Point => [(x - w / 2) / v.s + v.x, v.y - (y - h / 2) / v.s];

export function fitView(points: SurveyPoint[], w: number, h: number): View {
  const e = points.map((p) => p.east), n = points.map((p) => p.north);
  const [x0, x1, y0, y1] = [e.reduce((a, b) => Math.min(a, b)), e.reduce((a, b) => Math.max(a, b)), n.reduce((a, b) => Math.min(a, b)), n.reduce((a, b) => Math.max(a, b))];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min(w / Math.max(x1 - x0, 5), h / Math.max(y1 - y0, 5)) * 0.9 };
}

// Cách viết chữ và kẻ nét dùng chung cho hai lớp.
function brush(g: CanvasRenderingContext2D, w: number, h: number, v: View) {
  g.lineWidth = 1.2; g.lineJoin = "round";
  const at = (p: Point) => toScreen(v, w, h, p);
  const text = (s: string, x: number, y: number, metres: number, color: string, align: CanvasTextAlign) => {
    const size = metres * v.s * TEXT_EM;
    if (size < MIN_TEXT || !s) return;
    g.font = `${size}px Arial`; g.fillStyle = color; g.textAlign = align;
    g.fillText(s, x, y);
  };
  const path = (pts: Point[], color: string, style: number) => {
    g.strokeStyle = color; g.setLineDash(DASHES[style]); g.beginPath();
    pts.forEach((p, i) => { const [x, y] = at(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke(); g.setLineDash([]);
  };
  // Đáy chữ của từng dòng tính như lúc ghi Text Node: khối chữ có tâm ở điểm đặt.
  const block = (s: string | string[], [x, y]: Point, metres: number, color: string) => {
    const lines = Array.isArray(s) ? s : [s];
    lines.forEach((l, k) => text(l, x, y + (metres / 2 + (k - (lines.length - 1) / 2) * LINE_GAP * metres) * v.s, metres, color, "center"));
  };
  return { at, text, path, block };
}

// Lớp bản đồ: chỉ vẽ lại khi đổi nét vẽ hoặc đổi khung nhìn.
export function paintMap(g: CanvasRenderingContext2D, w: number, h: number, v: View, scene: MapScene) {
  const { at, text, path, block } = brush(g, w, h, v);
  const items = (list: Item[], grey: boolean) => {
    for (const i of list) {
      if (isLine(i)) path(i.p, grey ? OLD : inkOf(KINDS[i.k].color), KINDS[i.k].style);
      else block(i.s, at(i.at), i.h, grey ? OLD : inkOf(i.k === "node" ? NODE_COLOR : TEXT_COLOR));
    }
  };
  const points = (list: SurveyPoint[], grey: boolean) => {
    const arm = Math.max(3, ARM * v.s), below = POINT_H * v.s;
    for (const p of list) {
      const [x, y] = at([p.east, p.north]);
      if (x < -80 || y < -40 || x > w + 80 || y > h + 40) continue;
      g.strokeStyle = grey ? OLD : CROSS;
      g.beginPath(); g.moveTo(x - arm, y); g.lineTo(x + arm, y); g.moveTo(x, y - arm); g.lineTo(x, y + arm); g.stroke();
      if (!scene.names || grey) continue;
      if (p.height) text(String(p.height), x, y, POINT_H, POINT_TEXT, "right");
      text(p.code, x, y, POINT_H, POINT_TEXT, "left");
      text(p.name, x, y + below, POINT_H, POINT_TEXT, "left");
    }
  };

  if (!scene.clear) { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); }
  for (const o of scene.old) {
    points(o.points, true);
    items(o.items, true);
    if (!o.points.length) continue;
    const n = o.points.length, [x, y] = at([o.points.reduce((s, p) => s + p.east, 0) / n, o.points.reduce((s, p) => s + p.north, 0) / n]);
    g.font = "12px Arial"; g.fillStyle = OLD; g.textAlign = "center"; g.fillText(o.label, x, y);
  }
  // Thửa đã khép có nền nhạt để phân biệt với nét còn hở.
  g.fillStyle = CLOSED;
  for (const p of scene.parcels) {
    g.beginPath();
    for (const r of [p.ring, ...p.holes]) { r.forEach((q, i) => { const [x, y] = at(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); }
    g.fill("evenodd");
  }
  items(scene.items, false);
  points(scene.points, false);
  g.textAlign = "center"; g.lineWidth = 3; g.strokeStyle = "#000";
  // Chỗ chật thì ưu tiên thửa lớn (danh sách đã xếp từ lớn tới bé), chữ nào đè lên chữ đã ghi thì để phóng to mới hiện.
  const taken: [number, number, number, number][] = [];
  for (const a of scene.areas) {
    // Có nhãn quy chủ thì diện tích là dòng kế dưới nhãn, cỡ theo nhãn. Nhãn quá nhỏ chưa hiện thì ghi ngay giữa.
    const size = (a.node?.h ?? 0) * v.s * TEXT_EM, under = a.node && size >= MIN_TEXT;
    const [x, y] = at(a.at), down = y + (under ? (0.5 + ((a.node!.rows + 1) / 2) * LINE_GAP) * a.node!.h * v.s : 5);
    g.font = `bold ${under ? Math.min(18, Math.max(10, size)) : 13}px Arial`;
    const half = g.measureText(a.text).width / 2 + 2, box: (typeof taken)[number] = [x - half, down - 14, x + half, down + 3];
    if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    taken.push(box);
    g.strokeText(a.text, x, down); g.fillStyle = AREA; g.fillText(a.text, x, down);
  }
}

// Lớp theo con trỏ: nét đang nối, chữ đang đặt, dấu bắt điểm.
export function paintTop(g: CanvasRenderingContext2D, w: number, h: number, v: View, scene: TopScene) {
  const { at, path, block } = brush(g, w, h, v);
  const { sketch, cursor, snap, carry, spot } = scene, end = snap?.pt ?? cursor;
  if (sketch.length && end) path([...sketch, end], inkOf(KINDS[scene.kind].color), KINDS[scene.kind].style);
  if (carry && spot) block(carry.s, at(spot.at), spot.h, inkOf(NODE_COLOR));
  else if (carry && cursor) block(carry.s, at(cursor), Math.max(carry.h, 7 / v.s), inkOf(Array.isArray(carry.s) ? NODE_COLOR : TEXT_COLOR));
  if (snap) {
    const [x, y] = at(snap.pt);
    g.strokeStyle = SNAP; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke();
  }
}

// Nét, chữ hoặc nhãn nằm dưới con trỏ. -1 là không trúng gì. tol tính bằng mét.
export function hitItem(items: Item[], [x, y]: Point, tol: number): number {
  let best = -1, near = tol;
  items.forEach((i, n) => {
    let d = Infinity;
    if (isLine(i)) for (let j = 1; j < i.p.length; j++) {
      const [a, b] = [i.p[j - 1], i.p[j]], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      d = Math.min(d, Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y));
    } else {
      // Trong khung chữ coi như chạm đúng.
      const lines = Array.isArray(i.s) ? i.s : [i.s], half = Math.max(...lines.map((l) => l.length)) * 0.35 * i.h;
      d = Math.hypot(Math.max(0, Math.abs(x - i.at[0]) - half), Math.max(0, Math.abs(y - i.at[1]) - (lines.length * LINE_GAP * i.h) / 2));
    }
    if (d < near) { near = d; best = n; }
  });
  return best;
}
