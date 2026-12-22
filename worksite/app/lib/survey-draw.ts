// Vẽ điểm mia và nét đã lưu lên một lớp canvas riêng, nằm trên bản đồ.
import type { Point } from "../data/sample";
import type { Drawing } from "./drawing";
import { interiorPoint } from "./kkdk/nhan.js";

export type Mark = { pt: Point; name: string; label: string }; // pt: toạ độ UOR

type Screen = (p: Point) => Point;

// Tên chồng lên tên đã vẽ thì bỏ, phóng to sẽ hiện. Chấm điểm luôn vẽ đủ.
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], width: number, height: number, screen: Screen) {
  const shown = marks.map((m) => ({ label: m.label, at: screen(m.pt) })).filter(({ at: [x, y] }) => x > -150 && y > -10 && x < width + 10 && y < height + 10);
  ctx.lineWidth = 1; ctx.strokeStyle = "#000"; ctx.fillStyle = "#ffea00";
  for (const { at: [x, y] } of shown) { ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); ctx.stroke(); }

  ctx.font = "bold 11px Arial"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.lineWidth = 3;
  const taken = new Set<string>(); // ô 8x7 px đã có chữ
  for (const { label, at: [x, y] } of shown) {
    const top = Math.floor((y - 6) / 7), last = Math.floor((x + 6 + ctx.measureText(label).width) / 8), cells: string[] = [];
    for (let c = Math.floor((x + 6) / 8); c <= last; c++) for (let r = top; r <= top + 1; r++) cells.push(`${c},${r}`);
    if (cells.some((c) => taken.has(c))) continue;
    for (const c of cells) taken.add(c);
    ctx.strokeText(label, x + 6, y); ctx.fillText(label, x + 6, y);
  }
}

// Chờ duyệt vẽ nét đứt, đã duyệt nét liền, đang xem trong danh sách thì màu cam.
export function drawDrawings(ctx: CanvasRenderingContext2D, drawings: Drawing[], viewed: number | null, screen: Screen) {
  ctx.lineJoin = "round"; ctx.font = "bold 14px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const d of drawings) {
    const at = d.pts.map(screen);
    ctx.beginPath();
    at.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (d.kind === "thua") ctx.closePath();
    ctx.setLineDash(d.status === "cho" ? [7, 5] : []);
    ctx.lineWidth = 2.5; ctx.strokeStyle = d.id === viewed ? "#ff6f00" : d.kind === "thua" ? "#00b9ff" : "#c792ff";
    ctx.stroke();

    const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
    const text = d.no !== null ? String(d.no) : d.note;
    if (!text || Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 24) continue; // quá nhỏ trên màn hình
    const [x, y] = d.no !== null ? interiorPoint(d.pts) : d.pts[Math.floor(d.pts.length / 2)], [sx, sy] = screen([x, y]);
    ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = "#000"; ctx.fillStyle = "#00e5ff";
    ctx.strokeText(text, sx, sy); ctx.fillText(text, sx, sy);
  }
  ctx.setLineDash([]);
}
