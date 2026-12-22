// Vẽ điểm mia kèm tên lên lớp canvas riêng.
import type { Point } from "../data/sample";

export type Mark = { pt: Point; label: string }; // toạ độ UOR

// Tên chồng lên tên đã vẽ thì bỏ, phóng to sẽ hiện. Chấm điểm luôn vẽ đủ.
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], width: number, height: number, screen: (p: Point) => Point) {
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
