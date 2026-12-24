"use client";

import { useEffect, useRef, useState } from "react";
import type { Change, Parcel, Point } from "../data/sample";
import { toMeters } from "../lib/kkdk/dgn.js";
import { drawSatellite } from "../lib/kkdk/satellite.js";
import { boxOf, createPainter, fitView, toScreen, toWorld, type Scene, type View } from "../lib/map-draw";
import { inRing, type Overlay, type SheetGeo } from "../lib/sheet-geo";
import { ortho, type Sketch, type SketchKind } from "../lib/sketch";
import { drawCoord, drawSketch, drawSnap } from "../lib/sketch-draw";
import { createSnapIndex, findSnap, type Snap } from "../lib/snap";
import type { Drawing } from "../lib/drawing";
import { drawDrawings, type Mark } from "../lib/survey-draw";
import type { MapOptions } from "./layers-panel";

const SNAP_PX = 12; // bán kính bắt điểm, như web-kkdk
const NONE: never[] = [];

type Props = {
  geo: SheetGeo | null;
  parcels: Parcel[];
  changes: Change[];
  selected: number[];
  picking: boolean; // đang chọn thửa để tách, gộp
  hiddenLevels: Set<number>;
  overlays: Overlay[]; // bản đồ phụ ốp lên để đối chiếu
  marks: Mark[]; // điểm đo đang hiện, để bắt điểm
  drawings: Drawing[]; // nét đã lưu cần vẽ thêm
  viewedDrawing: number | null; // nét đang xem trong danh sách
  look?: Point[] | null; // đưa khung nhìn tới vùng chứa các điểm này
  options: MapOptions;
  landIndex: Record<string, number>; // mã loại đất -> số màu trong bảng hiện trạng
  sketch?: (Sketch & { kind: SketchKind }) | null; // nét đang vẽ: đường cắt hoặc nét đo (toạ độ UOR)
  preview?: Point[][] | null; // các mảnh xem trước sau tách hoặc gộp
  table?: Point[] | null; // ranh theo bảng toạ độ vừa đọc
  satellite?: { meridian: number; opacity: number } | null; // ảnh vệ tinh Google lót dưới bản đồ
  focus?: { no: number; n: number } | null; // đưa khung nhìn tới thửa này; n tăng mỗi lần yêu cầu
  onPick: (no: number | null, at: { x: number; y: number }) => void; // at: toạ độ bấm trong khung bản đồ
  onPoint?: (pt: Point) => void; // điểm bấm trên bản đồ (UOR), đã bắt điểm theo snapMode
  onFinish?: () => void; // chuột phải khi đang vẽ
  snapMode?: string | null; // chế độ bắt điểm khi đang vẽ; null là không vẽ
  children?: React.ReactNode; // bảng công cụ và ghi chú nổi trên bản đồ
};

// Bản đồ vẽ trên canvas bằng bộ vẽ của web-kkdk. Kéo để di chuyển, cuộn để phóng thu, bấm để chọn thửa.
export function MapView(props: Props) {
  const { geo, parcels, options, satellite, focus, snapMode, children } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const satRef = useRef<HTMLCanvasElement>(null);
  const markRef = useRef<HTMLCanvasElement>(null);
  const sketchRef = useRef<HTMLCanvasElement>(null);
  const hover = useRef<{ x: number; y: number; shift: boolean } | null>(null); // vị trí chuột trên trang
  const sketchFrame = useRef(0);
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
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; button: number } | null>(null);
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

  // Vừa khung theo các thửa. Tờ phun điểm thì theo cả các điểm đo.
  function fitAll(g: SheetGeo, width: number, height: number) {
    const { parcels: list, marks } = latest.current;
    view.current = fitView(g.drawing.doc, g.blank && marks.length ? [...list, { ring: marks.map((m) => m.pt) }] : list, width, height);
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
    for (const c of [canvas, satRef.current!, markRef.current!, sketchRef.current!]) {
      const w = Math.round(width * dpr), h = Math.round(height * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }
    if (needFit.current && p.geo) { fitAll(p.geo, width, height); needFit.current = false; }
    const started = performance.now();
    const scene: Scene = {
      drawing: p.geo?.drawing ?? null, hidden: p.hiddenLevels, overlays: p.overlays, parcels: p.parcels, changes: p.changes,
      selected: p.selected, picking: p.picking, ...p.options, satellite: !!p.satellite, landIndex: p.landIndex,
      preview: p.preview ?? NONE, table: p.table ?? NONE,
    };
    painter.current ??= createPainter(canvas, schedule);
    painter.current.render(scene, view.current, width, height, dpr);
    drawTiles(width, height, dpr);
    drawn.current = { ...view.current };
    drawMs.current = performance.now() - started;
    moveTip();
    drawMarkLayer();
    drawSketchLayer();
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
    drawMarkLayer();
    drawSketchLayer();
  }

  function drawMarkLayer() {
    const canvas = markRef.current!, ctx = canvas.getContext("2d")!, dpr = window.devicePixelRatio || 1;
    const { geo: g, drawings, viewedDrawing } = latest.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!g || !drawings.length) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const screen = (p: Point) => toScreen(g.drawing.doc, view.current, ...p);
    drawDrawings(ctx, drawings, viewedDrawing, screen);
  }
  const markLayer = useRef(drawMarkLayer);
  markLayer.current = drawMarkLayer;
  useEffect(() => markLayer.current(), [props.drawings, props.viewedDrawing]);

  useEffect(() => { needFit.current = true; anchor.current = null; }, [geo]);
  // Tờ phun điểm: điểm đo tải xong mới biết vùng cần xem.
  const firstMarks = useRef<SheetGeo | null>(null);
  useEffect(() => {
    if (!geo?.blank || !props.marks.length || firstMarks.current === geo) return;
    firstMarks.current = geo;
    needFit.current = true;
    schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, props.marks]);
  useEffect(() => setTileError(false), [satellite?.meridian, geo]);
  const selectedKey = props.selected.join();
  useEffect(schedule, [geo, parcels, props.changes, selectedKey, props.picking, props.hiddenLevels, props.overlays, options, props.landIndex, props.preview, props.table, satellite?.meridian, !!satellite]);

  useEffect(() => {
    const observer = new ResizeObserver(() => drawRef.current());
    observer.observe(wrapRef.current!);
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); cancelAnimationFrame(sketchFrame.current); frame.current = sketchFrame.current = 0; clearTimeout(timer.current); };
  }, []);

  // Đưa một vòng ranh vào giữa bản đồ như web-kkdk. Đang quá nhỏ hoặc tràn khung thì phóng cho vừa mắt.
  // fit: luôn phóng cho vừa khung, một điểm lẻ thì nhìn vùng 40 m quanh nó.
  function goTo(ring: Point[], fit = false) {
    const { width, height } = size();
    if (!width || !height || !geo) return;
    const [x0, y0, x1, y1] = boxOf(ring);
    if (needFit.current) { fitAll(geo, width, height); needFit.current = false; }
    const minSize = fit ? 40 * geo.upm : 1;
    const w = Math.max(x1 - x0, minSize), h = Math.max(y1 - y0, minSize), s = view.current.scale;
    const least = snapMode ? Math.min(width, height) * 0.35 : 80; // vẽ đường cắt cần nhìn gần hơn
    if (fit) view.current.scale = Math.min(width / w, height / h) * 0.8;
    else if (Math.max(w, h) * s < least || w * s > width * 0.8 || h * s > height * 0.8) view.current.scale = Math.min(width / w, height / h) * 0.4;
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (props.look?.length) goTo(props.look, true); }, [props.look]);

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
      hover.current = null;
      drawMoving();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const position = (e: { x: number; y: number }) => { const box = size(); return { x: e.x - box.left, y: e.y - box.top }; };

  // ---- Bắt điểm và nét đang vẽ ----
  // Lưới tìm điểm chỉ dựng khi bắt đầu vẽ, dùng lại tới khi đổi tờ hoặc đổi thửa.
  const lineIndex = useRef<{ of: unknown; near: ReturnType<typeof createSnapIndex> } | null>(null);
  const ringIndex = useRef<{ of: unknown; near: ReturnType<typeof createSnapIndex> } | null>(null);
  const markIndex = useRef<{ of: unknown; near: ReturnType<typeof createSnapIndex> } | null>(null);
  const drawingIndex = useRef<{ of: unknown; near: ReturnType<typeof createSnapIndex> } | null>(null);
  function snapAt(cursor: Point): Snap | null {
    const p = latest.current;
    if (!p.snapMode || p.snapMode === "off" || !p.geo) return null;
    if (lineIndex.current?.of !== p.geo) lineIndex.current = { of: p.geo, near: createSnapIndex(p.geo.lines) };
    if (ringIndex.current?.of !== p.parcels) ringIndex.current = { of: p.parcels, near: createSnapIndex(p.parcels.map((x) => ({ pts: x.ring, closed: true }))) };
    const tol = SNAP_PX / view.current.scale;
    // Điểm mia bắt trước mọi kiểu khác.
    if (markIndex.current?.of !== p.marks) markIndex.current = { of: p.marks, near: createSnapIndex(p.marks.map((m) => ({ pts: [m.pt], closed: true }))) };
    const mia = findSnap(cursor, markIndex.current.near(cursor, tol), "key", tol, null);
    if (mia) return { ...mia, type: "mia" };
    if (drawingIndex.current?.of !== p.drawings) drawingIndex.current = { of: p.drawings, near: createSnapIndex(p.drawings.map((d) => ({ pts: d.pts, closed: d.kind === "thua" }))) };
    const segments = [...ringIndex.current.near(cursor, tol), ...drawingIndex.current.near(cursor, tol), ...lineIndex.current.near(cursor, tol, p.hiddenLevels)];
    const mine = p.sketch && !p.sketch.done ? p.sketch.points : [];
    for (const pt of mine.slice(0, -1)) segments.push([pt, pt]); // bắt lại được điểm vừa vẽ, ví dụ để khép vùng
    return findSnap(cursor, segments, p.snapMode, tol, mine.at(-1) ?? null);
  }

  // Điểm sẽ nhận nếu bấm ở đây: bắt điểm trước, giữ Shift thì ép thẳng hoặc vuông góc.
  function aim(at: { x: number; y: number }, shift: boolean): { pt: Point; snap: Snap | null } {
    const { geo: g, sketch } = latest.current;
    const world = toWorld(g!.drawing.doc, view.current, at.x, at.y), snap = snapAt(world), pt = snap?.pt ?? world;
    return { snap, pt: shift && sketch && !sketch.done ? ortho(sketch.points, pt) : pt };
  }

  // Vẽ lại lớp nét đang dựng, ô vuông vàng ở điểm bắt được và dòng toạ độ.
  // Vẽ cả trên canvas vì đổi chữ trong HTML theo từng bước chuột bắt trình duyệt dàn lại trang, tốn 13-18 ms.
  function drawSketchLayer() {
    const canvas = sketchRef.current;
    const { geo: g, sketch, snapMode: mode } = latest.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!, dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!g) return;
    const target = hover.current ? aim(position(hover.current), hover.current.shift) : null;
    const { doc } = g.drawing, screen = (p: Point) => toScreen(doc, view.current, ...p);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (sketch) drawSketch(ctx, sketch, sketch.kind, mode ? target?.pt ?? null : null, doc.uorPerMaster, screen);
    if (target?.snap) drawSnap(ctx, screen(target.snap.pt), target.snap.type);
    if (target) drawCoord(ctx, toMeters(doc, ...target.pt) as Point, canvas.height / dpr);
  }
  const sketchLayer = useRef(drawSketchLayer);
  sketchLayer.current = drawSketchLayer;
  useEffect(() => sketchLayer.current(), [props.sketch, snapMode, geo]);

  // Nhấn hoặc thả Shift khi chuột đứng yên thì nét cũng đổi theo.
  useEffect(() => {
    if (!snapMode) return;
    const listen = (e: KeyboardEvent) => {
      if (e.key !== "Shift" || !hover.current) return;
      hover.current.shift = e.type === "keydown";
      sketchLayer.current();
    };
    window.addEventListener("keydown", listen);
    window.addEventListener("keyup", listen);
    return () => { window.removeEventListener("keydown", listen); window.removeEventListener("keyup", listen); };
  }, [snapMode]);

  // ---- Chuột ----

  function pointerDown(e: React.PointerEvent) {
    if (e.button === 2) return; // chuột phải để kết thúc nét, xem onContextMenu
    drag.current = { x: e.clientX, y: e.clientY, ox: view.current.ox, oy: view.current.oy, moved: false, button: e.button };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function pointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) {
      hover.current = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
      sketchFrame.current ||= requestAnimationFrame(() => { sketchFrame.current = 0; sketchLayer.current(); }); // mỗi khung hình vẽ một lần
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved || !geo) return;
    hover.current = null;
    view.current = { ...view.current, ox: d.ox + dx, oy: d.oy + dy };
    drawMoving();
  }

  function pointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (still.current) draw();
    if (!d || d.moved || d.button !== 0 || !geo) return;
    const at = position({ x: e.clientX, y: e.clientY });
    const world = toWorld(geo.drawing.doc, view.current, at.x, at.y);
    anchor.current = { world, x: at.x, y: at.y };
    moveTip();
    props.onPick(parcels.find((p) => inRing(world, p.ring))?.no ?? null, at);
    props.onPoint?.(aim(at, e.shiftKey).pt);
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
        onPointerLeave={() => { hover.current = null; drawSketchLayer(); }}
        onContextMenu={(e) => { if (snapMode) { e.preventDefault(); props.onFinish?.(); } }}
      />
      <canvas ref={markRef} className="map-sketch" aria-hidden="true" />
      <canvas ref={sketchRef} className="map-sketch" aria-hidden="true" />
      {!geo && <div className="map-empty">Chưa mở tờ bản đồ nào. Vào Bản đồ, Nạp tờ BĐĐC để nạp file DGN và GTP, hoặc Phun điểm nối vẽ để vẽ từ file điểm đo.</div>}
      <div className="map-hint">{satellite ? (tileError ? "Có ô ảnh vệ tinh tải lỗi. Kiểm tra mạng." : "Ảnh: Google. Kéo để di chuyển, cuộn để phóng thu") : "Kéo để di chuyển, cuộn để phóng thu"}</div>
      <button type="button" className="map-reset" onClick={() => { needFit.current = true; draw(); }}>Thu về vừa khung</button>
      {children}
    </div>
  );
}
