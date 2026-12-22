"use client";

import { useEffect, useRef, useState } from "react";
import type { Change, Parcel, Point } from "../data/sample";
import { snapPoint } from "../lib/kkdk/batdiem.js";
import { toMeters } from "../lib/kkdk/dgn.js";
import { drawSatellite } from "../lib/kkdk/satellite.js";
import { boxOf, createPainter, fitView, toScreen, toWorld, type Scene, type View } from "../lib/map-draw";
import { inRing, type Overlay, type SheetGeo } from "../lib/sheet-geo";
import type { MapOptions } from "./layers-panel";

const SNAP_PX = 12; // bán kính bắt điểm khi vẽ đường cắt, như web-kkdk
const NONE: never[] = [];

type Props = {
  geo: SheetGeo | null;
  parcels: Parcel[];
  changes: Change[];
  selected: number[];
  picking: boolean; // đang chọn thửa để tách, gộp
  hiddenLevels: Set<number>;
  overlays: Overlay[]; // bản đồ phụ ốp lên để đối chiếu
  options: MapOptions;
  landIndex: Record<string, number>; // mã loại đất -> số màu trong bảng hiện trạng
  cut?: Point[]; // đường cắt đang vẽ (toạ độ UOR)
  preview?: Point[][] | null; // các mảnh xem trước sau tách hoặc gộp
  table?: Point[] | null; // ranh theo bảng toạ độ vừa đọc
  satellite?: { meridian: number; opacity: number } | null; // ảnh vệ tinh Google lót dưới bản đồ
  focus?: { no: number; n: number } | null; // đưa khung nhìn tới thửa này; n tăng mỗi lần yêu cầu
  onPick: (no: number | null, at: { x: number; y: number }) => void; // at: toạ độ bấm trong khung bản đồ
  onPoint?: (pt: Point) => void; // điểm bấm trên bản đồ (UOR), đã bắt điểm theo snapMode
  snapMode?: string | null; // chế độ bắt điểm khi đang vẽ đường cắt; null là không bắt
  children?: React.ReactNode; // bảng công cụ và ghi chú nổi trên bản đồ
};

// Bản đồ vẽ trên canvas bằng bộ vẽ của web-kkdk. Kéo để di chuyển, cuộn để phóng thu, bấm để chọn thửa.
export function MapView(props: Props) {
  const { geo, parcels, options, satellite, focus, snapMode, children } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const satRef = useRef<HTMLCanvasElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const [tileError, setTileError] = useState(false);

  // Khung nhìn và trạng thái vẽ để trong ref: kéo, cuộn không phải dựng lại giao diện.
  const latest = useRef(props);
  latest.current = props;
  const view = useRef<View>({ scale: 1, ox: 0, oy: 0 });
  const painter = useRef<ReturnType<typeof createPainter> | null>(null);
  const needFit = useRef(true);
  const drawn = useRef<View | null>(null);
  const still = useRef<{ image: HTMLCanvasElement; view: View } | null>(null); // ảnh đã vẽ, dùng khi kéo mà máy vẽ chậm
  const drawMs = useRef(0);
  const frame = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const anchor = useRef<{ world: Point; x: number; y: number } | null>(null); // điểm neo của ghi chú thửa

  const size = () => wrapRef.current!.getBoundingClientRect();

  // Ghi chú thửa đi theo điểm đã bấm khi kéo, phóng bản đồ.
  function moveTip() {
    const a = anchor.current, doc = latest.current.geo?.drawing.doc, wrap = wrapRef.current;
    if (!a || !doc || !wrap) return;
    const [x, y] = toScreen(doc, view.current, ...a.world);
    wrap.style.setProperty("--tip-x", `${x - a.x}px`);
    wrap.style.setProperty("--tip-y", `${y - a.y}px`);
  }

  function drawTiles(width: number, height: number, dpr: number) {
    const canvas = satRef.current!, ctx = canvas.getContext("2d")!;
    const { geo: g, satellite: sat } = latest.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!sat || !g) return;
    const { doc } = g.drawing;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSatellite(ctx, width, height, sat.meridian, 1,
      (x: number, y: number) => toMeters(doc, ...toWorld(doc, view.current, x, y)),
      (e: number, n: number) => toScreen(doc, view.current, e * doc.uorPerMaster + doc.goxUor, n * doc.uorPerMaster + doc.goyUor),
      schedule, () => setTileError(true));
  }

  function draw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    clearTimeout(timer.current);
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    still.current = drawn.current = null;
    const p = latest.current;
    const { width, height } = size();
    if (!width || !height) return; // đang ẩn (trang Admin), hiện ra sẽ vẽ
    const dpr = window.devicePixelRatio || 1;
    for (const c of [canvas, satRef.current!]) {
      const w = Math.round(width * dpr), h = Math.round(height * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }
    if (needFit.current && p.geo) { view.current = fitView(p.geo.drawing.doc, p.parcels, width, height); needFit.current = false; }
    const started = performance.now();
    const scene: Scene = {
      drawing: p.geo?.drawing ?? null, hidden: p.hiddenLevels, overlays: p.overlays, parcels: p.parcels, changes: p.changes,
      selected: p.selected, picking: p.picking, ...p.options, satellite: !!p.satellite, landIndex: p.landIndex,
      cut: p.cut ?? NONE, preview: p.preview ?? NONE, table: p.table ?? NONE,
    };
    painter.current ??= createPainter(canvas, schedule);
    painter.current.render(scene, view.current, width, height, dpr);
    drawTiles(width, height, dpr);
    drawn.current = { ...view.current };
    drawMs.current = performance.now() - started;
    moveTip();
  }
  const drawRef = useRef(draw);
  drawRef.current = draw;
  function schedule() {
    if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; drawRef.current(); });
  }

  // Đang kéo hoặc cuộn: máy vẽ nhanh thì vẽ lại thật mỗi khung; chậm thì dán lại ảnh đã vẽ, dừng tay 160 ms mới vẽ nét.
  function drawMoving() {
    if (!drawn.current || (painter.current?.fast() && drawMs.current < 30)) return schedule();
    const canvas = canvasRef.current!;
    if (!still.current) {
      const image = document.createElement("canvas");
      image.width = canvas.width; image.height = canvas.height;
      image.getContext("2d")!.drawImage(canvas, 0, 0);
      still.current = { image, view: drawn.current };
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => drawRef.current(), 160);
    const { image, view: old } = still.current;
    const dpr = window.devicePixelRatio || 1, k = view.current.scale / old.scale, ctx = canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, (view.current.ox - old.ox * k) * dpr, (view.current.oy - old.oy * k) * dpr, canvas.width * k, canvas.height * k);
    if (latest.current.satellite) drawTiles(canvas.width / dpr, canvas.height / dpr, dpr);
    moveTip();
  }

  useEffect(() => { needFit.current = true; anchor.current = null; }, [geo]);
  useEffect(() => setTileError(false), [satellite?.meridian, geo]);
  const selectedKey = props.selected.join();
  useEffect(schedule, [geo, parcels, props.changes, selectedKey, props.picking, props.hiddenLevels, props.overlays, options, props.landIndex, props.cut, props.preview, props.table, satellite?.meridian, !!satellite]);

  useEffect(() => {
    const observer = new ResizeObserver(() => drawRef.current());
    observer.observe(wrapRef.current!);
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); frame.current = 0; clearTimeout(timer.current); };
  }, []);

  // Đưa một vòng ranh vào giữa bản đồ như web-kkdk. Đang quá nhỏ hoặc tràn khung thì phóng cho vừa mắt.
  function goTo(ring: Point[]) {
    const { width, height } = size();
    if (!width || !height || !geo) return;
    const [x0, y0, x1, y1] = boxOf(ring);
    if (needFit.current) { view.current = fitView(geo.drawing.doc, parcels, width, height); needFit.current = false; }
    const w = x1 - x0 || 1, h = y1 - y0 || 1, s = view.current.scale;
    const least = snapMode ? Math.min(width, height) * 0.35 : 80; // vẽ đường cắt cần nhìn gần hơn
    if (Math.max(w, h) * s < least || w * s > width * 0.8 || h * s > height * 0.8) view.current.scale = Math.min(width / w, height / h) * 0.4;
    const [x, y] = toScreen(geo.drawing.doc, view.current, (x0 + x1) / 2, (y0 + y1) / 2);
    // Đang vẽ đường cắt thì bảng Tách thửa che bên trái: đặt thửa lệch sang phải.
    view.current.ox += width * (snapMode ? 0.65 : 0.5) - x;
    view.current.oy += height / 2 - y;
    schedule();
  }
  useEffect(() => {
    const ring = focus && parcels.find((p) => p.no === focus.no)?.ring;
    if (ring) goTo(ring);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (props.table?.length) goTo(props.table); }, [props.table]);

  // Cuộn chuột để phóng thu quanh con trỏ. Cần listener không-passive để chặn cuộn trang.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      if (!latest.current.geo) return;
      const box = canvas.getBoundingClientRect(), sx = e.clientX - box.left, sy = e.clientY - box.top;
      const k = Math.exp(-e.deltaY * 0.0015);
      view.current = { scale: v.scale * k, ox: sx - (sx - v.ox) * k, oy: sy - (sy - v.oy) * k };
      showMark(null);
      drawMoving();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Bắt điểm khi vẽ đường cắt ----
  function snapAt(cursor: Point): Point | null {
    if (!snapMode || snapMode === "off" || !geo) return null;
    const tol = SNAP_PX / view.current.scale;
    const segments: [Point, Point][] = [];
    const add = (pts: Point[], closed: boolean) => {
      const box = boxOf(pts);
      if (box[0] > cursor[0] + tol || box[2] < cursor[0] - tol || box[1] > cursor[1] + tol || box[3] < cursor[1] - tol) return;
      for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (Math.min(a[0], b[0]) <= cursor[0] + tol && Math.max(a[0], b[0]) >= cursor[0] - tol &&
            Math.min(a[1], b[1]) <= cursor[1] + tol && Math.max(a[1], b[1]) >= cursor[1] - tol) segments.push([a, b]);
      }
    };
    for (const p of parcels) add(p.ring, true);
    for (const l of geo.lines) if (!props.hiddenLevels.has(l.level)) add(l.pts, l.closed);
    const found = snapPoint(cursor, segments, snapMode, tol, (props.cut?.at(-1) ?? null) as null) as { pt: Point } | null;
    return found?.pt ?? null;
  }

  // Ô vuông vàng viền đen như web-kkdk, đặt đúng điểm sẽ bắt được.
  function showMark(pt: Point | null) {
    const mark = markRef.current;
    const doc = latest.current.geo?.drawing.doc;
    if (!mark) return;
    mark.hidden = !pt || !doc;
    if (!pt || !doc) return;
    const [x, y] = toScreen(doc, view.current, ...pt);
    mark.style.left = `${x}px`;
    mark.style.top = `${y}px`;
  }
  useEffect(() => { if (!snapMode) showMark(null); }, [snapMode]);

  // ---- Chuột ----
  const position = (e: React.PointerEvent) => { const box = size(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };

  function pointerDown(e: React.PointerEvent) {
    drag.current = { x: e.clientX, y: e.clientY, ox: view.current.ox, oy: view.current.oy, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function pointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) {
      if (snapMode && geo) { const at = position(e); showMark(snapAt(toWorld(geo.drawing.doc, view.current, at.x, at.y))); }
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved || !geo) return;
    showMark(null);
    view.current = { ...view.current, ox: d.ox + dx, oy: d.oy + dy };
    drawMoving();
  }

  function pointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (still.current) draw();
    if (!d || d.moved || !geo) return;
    const at = position(e);
    const world = toWorld(geo.drawing.doc, view.current, at.x, at.y);
    anchor.current = { world, x: at.x, y: at.y };
    moveTip();
    props.onPick(parcels.find((p) => inRing(world, p.ring))?.no ?? null, at);
    props.onPoint?.(snapAt(world) ?? world);
  }

  const cancel = () => { if (!drag.current) return; drag.current = null; if (still.current) draw(); };
  const dark = !!satellite || (options.darkBg && !options.fillLandUse);

  return (
    <div ref={wrapRef} className="map-wrap" style={{ background: geo && dark ? "#000" : "#fff" }}>
      <canvas ref={satRef} className="map-sat" aria-hidden="true" style={{ opacity: satellite?.opacity }} />
      <canvas
        ref={canvasRef}
        className="map-canvas"
        role="img"
        aria-label={geo ? `Bản đồ thửa đất tờ ${geo.sheetNo}` : "Chưa mở tờ bản đồ"}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerLeave={() => showMark(null)}
      />
      <div ref={markRef} className="snap-mark" hidden aria-hidden="true" />
      {!geo && <div className="map-empty">Chưa mở tờ bản đồ nào. Vào Bản đồ, Nạp tờ BĐĐC để nạp file DGN và GTP.</div>}
      <div className="map-hint">{satellite ? (tileError ? "Có ô ảnh vệ tinh tải lỗi. Kiểm tra mạng." : "Ảnh: Google. Kéo để di chuyển, cuộn để phóng thu") : "Kéo để di chuyển, cuộn để phóng thu"}</div>
      <button type="button" className="map-reset" onClick={() => { needFit.current = true; draw(); }}>Thu về vừa khung</button>
      {children}
    </div>
  );
}
