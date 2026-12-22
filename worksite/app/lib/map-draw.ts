// Bộ vẽ bản đồ, chuyển từ web-kkdk/public/app.js: nét, màu, lực nét, chữ và cell theo đúng file DGN.
// Nét vẽ bằng WebGL (gl.js), không có WebGL thì vẽ bằng canvas 2D. Chữ luôn vẽ bằng canvas 2D.
import type { Change, Parcel, Point } from "../data/sample";
import { createRenderer } from "./kkdk/gl.js";
import { interiorPoint } from "./kkdk/nhan.js";
import { converter } from "./kkdk/oplop.js";
import { htPalette } from "./kkdk/palette-ht.js";
import { referencePalette } from "./kkdk/palette-v8i.js";
import { elementColor, lineCap, lineDash, lineWidth, offsetPath } from "./kkdk/symbology.js";
import type { DgnDoc, DgnElement, Drawing, Overlay, Ring } from "./sheet-geo";

export type View = { scale: number; ox: number; oy: number }; // màn hình = (x - minX) * scale + ox, trục y lật
type Box = [number, number, number, number];
type ToXY = (x: number, y: number) => number[];
type Pattern = Parameters<typeof lineDash>[1];

// Màu theo trạng thái duyệt. Khớp với biến CSS trong workspace.css.
const STATUS_FILL = { chua: "#c47a14", da: "#2b6fb3", duyet: "#2f8f6b", tuchoi: "#c0392b" } as const;

// Màu loại đất: theo bảng màu hiện trạng HTSDD.TBL, mã chưa có trong bảng thì dùng màu mặc định của web-kkdk.
const FIXED: Record<string, string> = {
  LUC: "#9bd38b", LUK: "#c8e6a0", LUN: "#a5d6a7", CLN: "#6fbf73", LNP: "#2e7d32", NTS: "#4fc3f7",
  ONT: "#ffcc80", ODT: "#ffab91", TSC: "#ce93d8", DGT: "#bdbdbd", SKC: "#fff176", HNK: "#dce775", BHK: "#dce775",
};
export function landColor(code: string, index: Record<string, number>): string {
  if (Number.isInteger(index[code])) return htPalette[index[code]];
  if (FIXED[code]) return FIXED[code];
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 78%)`;
}

export type Scene = {
  drawing: Drawing | null;
  hidden: Set<number>;
  overlays: Overlay[];
  parcels: Parcel[];
  changes: Change[];
  selected: number[];
  picking: boolean; // đang chọn thửa để tách, gộp
  fillStatus: boolean;
  fillLandUse: boolean;
  showDeclarer: boolean;
  darkBg: boolean;
  satellite: boolean; // có ảnh vệ tinh lót dưới: nền trong suốt, không vẽ nét nền DGN
  landIndex: Record<string, number>;
  cut: Point[];
  preview: Point[][];
  table: Point[]; // ranh theo bảng toạ độ vừa đọc
};

// Khung bao của một dãy điểm, tính một lần rồi nhớ.
const boxes = new WeakMap<Ring, Box>();
export function boxOf(pts: Ring): Box {
  let b = boxes.get(pts);
  if (b) return b;
  b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  boxes.set(pts, b);
  return b;
}

export const toScreen = (doc: DgnDoc, view: View, x: number, y: number): Point =>
  [(x - doc.bounds.minX) * view.scale + view.ox, (doc.bounds.maxY - y) * view.scale + view.oy];
export const toWorld = (doc: DgnDoc, view: View, sx: number, sy: number): Point =>
  [(sx - view.ox) / view.scale + doc.bounds.minX, doc.bounds.maxY - (sy - view.oy) / view.scale];

// Thu vừa vùng các thửa (không tính khung tờ, bảng phụ); không có thửa thì theo toàn file.
export function fitView(doc: DgnDoc, parcels: Parcel[], width: number, height: number): View {
  const b = doc.bounds;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of parcels) {
    const box = boxOf(p.ring);
    x0 = Math.min(x0, box[0]); y0 = Math.min(y0, box[1]); x1 = Math.max(x1, box[2]); y1 = Math.max(y1, box[3]);
  }
  if (!Number.isFinite(x0)) [x0, y0, x1, y1] = [b.minX, b.minY, b.maxX, b.maxY];
  const w = x1 - x0 || 1, h = y1 - y0 || 1;
  const scale = Math.min(width / w, height / h) * 0.95;
  return { scale, ox: (width - w * scale) / 2 + (b.minX - x0) * scale, oy: (height - h * scale) / 2 + (y1 - b.maxY) * scale };
}

export function createPainter(canvas: HTMLCanvasElement, redraw: () => void) {
  const ctx = canvas.getContext("2d")!;
  // localStorage kkdk_gl="0" để tắt WebGL khi card đồ hoạ vẽ lỗi.
  let renderer = localStorage.getItem("kkdk_gl") === "0" ? null : createRenderer(() => { renderer = null; redraw(); });

  function trace(pts: Point[], screen: ToXY, close = true) {
    ctx.beginPath();
    pts.forEach((p, i) => { const [x, y] = screen(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    if (close) ctx.closePath();
  }

  // Chữ vẽ đúng chiều cao, bề rộng, góc xoay trong file; gốc là mép trái-đáy. Nhỏ hơn 3 px thì bỏ.
  function drawText(e: DgnElement, W: number, H: number, screen: ToXY, scale: number) {
    const px = (e.h || 0) * scale;
    if (px < 3 || !e.text) return;
    const [sx, sy] = screen(e.origin![0], e.origin![1]);
    const width = (e.len || 0) * scale, wide = Math.max(width, px);
    if (sx < -wide || sy < -wide || sx > W + wide || sy > H + wide) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-(e.rot || 0));
    ctx.font = `${px * 1.2}px Arial`;
    ctx.fillText(e.text, 0, 0, width > 0 ? width : undefined);
    ctx.restore();
  }

  // Vẽ một bản đồ. screen đổi toạ độ của file ra màn hình; scale = px trên một UOR của file.
  function drawElements({ doc, byLevel }: Drawing, hidden: Set<number>, screen: ToXY, scale: number, dark: boolean, W: number, H: number, lines: boolean) {
    const palette = doc.palette || referencePalette;
    const pixelsPerMaster = scale * doc.uorPerMaster;
    // Gộp các nét liền nhau cùng kiểu vào một lần stroke (nhanh hơn nhiều, giữ nguyên thứ tự vẽ).
    let key: string | null = null;
    const flush = () => { if (key !== null) ctx.stroke(); key = null; };
    for (const [level, list] of byLevel) {
      if (hidden.has(level)) continue;
      if (lines) for (const e of list) {
        if (e.text != null || !e.pts || e.pts.length < 2) continue;
        const sym = e.effectiveSymbology || e;
        const box = boxOf(e.pts);
        const [ax, ay] = screen(box[0], box[1]), [bx, by] = screen(box[2], box[3]);
        const pad = 40 + 20 * pixelsPerMaster * (e.linePattern?.parts ? 1 : 0);
        if (Math.max(ax, bx) < -pad || Math.min(ax, bx) > W + pad || Math.max(ay, by) < -pad || Math.min(ay, by) > H + pad) continue;
        const color = elementColor(palette as never, sym.color, dark);
        // Kiểu ghép: mỗi thành phần là một đường song song có nét riêng.
        const parts = e.linePattern?.parts?.map((p) => ({ offset: p.offset, pattern: { kind: "stroke", strokes: p.strokes } }))
          ?? [{ offset: 0, pattern: e.linePattern }];
        for (const { offset, pattern } of parts as { offset: number; pattern: Pattern }[]) {
          const width = lineWidth(sym.weight, pattern, pixelsPerMaster), cap = lineCap(pattern);
          const dash = lineDash(sym.style, pattern, pixelsPerMaster);
          const next = `${color}|${width}|${cap}|${dash}`;
          if (next !== key) {
            flush();
            ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = cap as CanvasLineCap; ctx.setLineDash(dash);
            ctx.beginPath();
            key = next;
          }
          const pts: Ring = offset ? offsetPath(e.pts, offset * doc.uorPerMaster, e.closed) as Ring : e.pts;
          pts.forEach(([x, y], i) => { const [sx, sy] = screen(x, y); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
          if (e.closed) ctx.closePath();
        }
      }
      flush();
      for (const e of list) if (e.text != null && e.origin) {
        ctx.fillStyle = elementColor(palette as never, (e.effectiveSymbology || e).color, dark);
        drawText(e, W, H, screen, scale);
      }
    }
    ctx.setLineDash([]);
    ctx.lineCap = "butt";
  }

  // Tên đăng nhập của người kê khai, ghi giữa thửa; thửa quá nhỏ trên màn hình thì bỏ.
  function drawDeclarers(parcels: Parcel[], screen: ToXY, W: number, H: number, dark: boolean) {
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 12px Arial"; ctx.lineWidth = 3;
    ctx.strokeStyle = dark ? "#000" : "#fff";
    ctx.fillStyle = dark ? "#00e5ff" : "#0d47a1";
    for (const { ring, declaredBy: name } of parcels) {
      if (!name) continue;
      const box = boxOf(ring);
      const [x0, y0] = screen(box[0], box[3]), [x1, y1] = screen(box[2], box[1]);
      if (x1 < 0 || y1 < 0 || x0 > W || y0 > H || x1 - x0 < ctx.measureText(name).width * 0.8 || y1 - y0 < 12) continue;
      const [cx, cy] = interiorPoint(ring), [x, y] = screen(cx, cy);
      ctx.strokeText(name, x, y);
      ctx.fillText(name, x, y);
    }
    ctx.restore();
  }

  // Biến động chưa huỷ, thửa đang chọn để tách/gộp, đường cắt, mảnh xem trước.
  function drawChangeTools(s: Scene, screen: ToXY) {
    const byNo = new Map(s.parcels.map((p) => [p.no, p]));
    const last = new Map<number, Change>();
    for (const c of [...s.changes].sort((a, b) => a.id - b.id)) if (c.status !== "huy") for (const no of c.after) last.set(no, c);
    const write = (text: string, ring: Point[]) => { const [cx, cy] = interiorPoint(ring), [x, y] = screen(cx, cy); ctx.fillText(text, x, y); };
    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.font = "bold 15px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#00e5ff";
    for (const [no, c] of last) {
      const p = byNo.get(no);
      if (!p) continue;
      ctx.strokeStyle = "#00b9ff"; ctx.setLineDash(c.status === "cho" ? [7, 5] : []);
      trace(p.ring, screen); ctx.stroke();
      if (!c.before.includes(no)) write(String(no), p.ring); // số thửa mới chưa có chữ trong DGN nên web tự ghi
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = s.picking ? "#ffab00" : "#ff6f00";
    for (const no of s.selected) { const p = byNo.get(no); if (p) { trace(p.ring, screen); ctx.stroke(); } }
    if (s.cut.length) { ctx.strokeStyle = "#ffab00"; trace(s.cut, screen, false); ctx.stroke(); }
    ctx.strokeStyle = ctx.fillStyle = "#49e56b";
    s.preview.forEach((ring, i) => {
      trace(ring, screen); ctx.stroke();
      if (s.preview.length > 1) write(i ? "Thửa mới" : `Giữ số ${s.selected[0]}`, ring);
    });
    if (s.table.length) {
      ctx.strokeStyle = ctx.fillStyle = "#ff4fa3";
      trace(s.table, screen); ctx.stroke();
      s.table.forEach((p, i) => { const [x, y] = screen(p[0], p[1]); ctx.fillText(String(i + 1), x + 10, y - 10); });
    }
    ctx.restore();
  }

  function render(s: Scene, view: View, W: number, H: number, dpr: number) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Nền đen như V8i khi không tô màu loại đất. Trên ảnh vệ tinh dùng nét, chữ sáng cho dễ đọc.
    const dark = !!s.drawing && (s.satellite || (s.darkBg && !s.fillLandUse));
    if (!s.satellite) { ctx.fillStyle = dark ? "#000" : "#fff"; ctx.fillRect(0, 0, W, H); }
    if (!s.drawing) return;
    const { doc } = s.drawing;
    const screen: ToXY = (x, y) => toScreen(doc, view, x, y);

    if (s.fillLandUse || s.fillStatus) {
      ctx.globalAlpha = s.fillLandUse ? 0.5 : 0.3;
      for (const p of s.parcels) {
        const code = p.landUse.split("+")[0];
        if (s.fillLandUse && !code) continue;
        ctx.fillStyle = s.fillLandUse ? landColor(code, s.landIndex) : STATUS_FILL[p.status];
        trace(p.ring, screen);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.setLineDash([]);
    const layers = [
      { drawing: s.drawing, hidden: s.hidden, screen, scale: view.scale, lines: !s.satellite },
      ...s.overlays.filter((o) => o.visible).map((o) => {
        const map = converter(o.doc, doc);
        return { drawing: o as Drawing, hidden: o.hidden, screen: ((x, y) => { const [u, v] = map(x, y); return screen(u, v); }) as ToXY, scale: view.scale * doc.uorPerMaster / o.doc.uorPerMaster, lines: true };
      }),
    ];
    if (renderer) {
      const list = layers.filter((l) => l.lines).map((l) => ({ ...l.drawing, hidden: l.hidden, screen: l.screen, scale: l.scale, palette: l.drawing.doc.palette || referencePalette }));
      ctx.drawImage(renderer.render(canvas.width, canvas.height, dpr, list as never, referencePalette as never, dark), 0, 0, W, H);
    }
    for (const l of layers) drawElements(l.drawing, l.hidden, l.screen, l.scale, dark, W, H, l.lines && !renderer);

    // Trên ảnh vệ tinh nét nền DGN đã tắt nên vẽ riêng ranh thửa.
    if (s.satellite) {
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.2;
      for (const p of s.parcels) { trace(p.ring, screen); ctx.stroke(); }
    }
    if (s.showDeclarer) drawDeclarers(s.parcels, screen, W, H, dark);
    drawChangeTools(s, screen);
  }

  return { render, fast: () => renderer !== null };
}
