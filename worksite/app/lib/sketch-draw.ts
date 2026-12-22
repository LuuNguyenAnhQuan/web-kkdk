// Vẽ nét đang dựng lên lớp canvas riêng: rê chuột chỉ vẽ lại lớp này, không vẽ lại cả tờ.
import type { Point } from "../data/sample";
import { areaM2 } from "./sheet-geo";
import { angleAt, dms, lengthM, type Sketch, type SketchKind } from "./sketch";

const COLOR: Record<SketchKind, string> = { cut: "#ffab00", length: "#ff5cc8", area: "#ff5cc8", angle: "#ff5cc8" };

// hover là điểm con trỏ đang chỉ (đã bắt điểm), null khi chuột ở ngoài hoặc nét đã xong.
export function drawSketch(ctx: CanvasRenderingContext2D, sketch: Sketch, kind: SketchKind, hover: Point | null, upm: number, screen: (p: Point) => Point) {
  const live = hover && !sketch.done && sketch.points.length ? hover : null;
  const pts = live ? [...sketch.points, live] : sketch.points;
  if (!pts.length) return;
  const at = pts.map(screen);
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ctx.fillStyle = COLOR[kind];

  const closed = kind === "area" && pts.length > 2;
  if (closed) {
    ctx.beginPath();
    at.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.globalAlpha = 0.18; ctx.fill(); ctx.globalAlpha = 1;
  }
  const edges = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < edges; i++) {
    const [a, b] = [at[i], at[(i + 1) % at.length]];
    ctx.setLineDash(live && i >= pts.length - 2 ? [6, 4] : []); // cạnh còn chạy theo con trỏ
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const [x, y] of live ? at.slice(0, -1) : at) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill(); }

  // Chữ trắng viền đen, đọc được trên cả nền trắng, nền đen và ảnh vệ tinh.
  ctx.font = "bold 12px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const write = (text: string, x: number, y: number) => {
    ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = "#000"; ctx.fillStyle = "#fff";
    ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  };
  for (let i = 0; i < edges; i++) {
    const j = (i + 1) % pts.length, [ax, ay] = at[i], [bx, by] = at[j];
    if (Math.hypot(bx - ax, by - ay) < 34) continue; // cạnh quá ngắn trên màn hình thì chữ đè lên nét
    write(`${lengthM(pts[i], pts[j], upm).toFixed(2)} m`, (ax + bx) / 2, (ay + by) / 2 - 9);
  }
  if (closed) {
    const cx = at.reduce((s, p) => s + p[0], 0) / at.length, cy = at.reduce((s, p) => s + p[1], 0) / at.length;
    write(`${areaM2(pts, upm).toFixed(1)} m²`, cx, cy + 9);
  }
  if (kind === "angle" && pts.length === 3) write(dms(angleAt(pts[0], pts[1], pts[2])), at[1][0], at[1][1] + 18);
  ctx.restore();
}

const SNAP_NAME: Record<string, string> = { mia: "Điểm mia", key: "Đỉnh", inter: "Giao điểm", mid: "Trung điểm", perp: "Vuông góc", near: "Trên cạnh" };

// Chữ trên một ô nền mờ, x và y là mép trái và giữa dòng.
function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, back: string) {
  ctx.font = "12px Arial"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillStyle = back; ctx.fillRect(x, y - 9, ctx.measureText(text).width + 12, 18);
  ctx.fillStyle = color; ctx.fillText(text, x + 6, y);
}

// Ô vuông vàng viền đen như web-kkdk, kèm tên kiểu bắt điểm.
export function drawSnap(ctx: CanvasRenderingContext2D, [x, y]: Point, type: string) {
  ctx.lineWidth = 4; ctx.strokeStyle = "#000"; ctx.strokeRect(x - 7, y - 7, 14, 14);
  ctx.lineWidth = 2; ctx.strokeStyle = "#ffea00"; ctx.strokeRect(x - 7, y - 7, 14, 14);
  tag(ctx, SNAP_NAME[type] ?? "", x + 14, y, "#ffea00", "rgba(0, 0, 0, 0.75)");
}

// Toạ độ VN-2000 của con trỏ, góc dưới bên trái. VN-2000 lấy X là hướng Bắc, Y là hướng Đông.
export function drawCoord(ctx: CanvasRenderingContext2D, [east, north]: Point, height: number) {
  tag(ctx, `Bắc (X) ${north.toFixed(3)}    Đông (Y) ${east.toFixed(3)}`, 10, height - 42, "#1f2a30", "rgba(255, 255, 255, 0.92)");
}
