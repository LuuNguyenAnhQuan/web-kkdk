// Vẽ nét đã lưu lên một lớp canvas riêng, nằm trên bản đồ. Điểm đo vẽ như phần tử DGN, xem survey-dgn.ts.
import type { Point } from "../data/sample";
import type { Drawing } from "./drawing";
import { interiorPoint } from "./kkdk/nhan.js";

export type Mark = { pt: Point; name: string }; // điểm đo đang hiện, để bắt điểm và nối. pt: toạ độ UOR

type Screen = (p: Point) => Point;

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
