"use client";

// Khung nhìn bản đồ: vẽ, phóng to, kéo, bắt điểm. Việc của từng công cụ do màn nối vẽ xử lý qua onPoint.
// Ba lớp canvas: ảnh vệ tinh, bản đồ, và lớp theo con trỏ. Rê chuột chỉ vẽ lại lớp trên cùng.
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Point } from "../../data/sample";
import { drawSatellite } from "../../lib/kkdk/satellite.js";
import type { Spot } from "../../lib/noi-ve/label-fit";
import { isLine } from "../../lib/noi-ve/model";
import { fitView, paintMap, paintTop, toMap, toScreen, type MapScene, type TopScene, type View } from "../../lib/noi-ve/paint";
import { createSnapIndex, findSnap, type Segment, type Snap } from "../../lib/snap";

const SNAP_PX = 12, HIT_PX = 8;
const EASE_MS = 35; // phóng thu: cứ 35 ms thì khoảng cách tới mức cần đến còn khoảng một phần ba
export type MapControls = { zoom: (factor: number) => void; fit: () => void };

type Props = Omit<MapScene, "clear"> & Pick<TopScene, "sketch" | "kind" | "carry"> & {
  controls: React.Ref<MapControls>;
  satellite: { meridian: number; opacity: number } | null;
  panning: boolean; // công cụ Chọn: chuột trái kéo bản đồ
  snapping: boolean;
  snapMode: string;
  spotFor: (p: Point) => Spot | null; // chỗ và cỡ nhãn tự chỉnh theo thửa dưới con trỏ
  onPoint: (p: Point, tol: number) => void;
  onReset: () => void; // chuột phải
  onEdit: (p: Point, tol: number) => void; // bấm đúp khi đang chọn
  onMove: (p: Point) => void;
};

const round = ([e, n]: Point): Point => [Math.round(e * 1e4) / 1e4, Math.round(n * 1e4) / 1e4]; // 0,1 mm, như file CSV

export function MapCanvas(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), sat = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const mouse = useRef<Point | null>(null); // pixel
  const drag = useRef<Point | null>(null); // vị trí chuột lần trước khi đang kéo
  const goal = useRef<{ s: number; at: Point; time: number } | null>(null); // mức phóng đang tiến tới, giữ yên điểm at
  const frame = useRef(0), whole = useRef(false); // whole: khung hình tới phải vẽ cả bản đồ
  const [tileError, setTileError] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  const { points, items, old } = props;
  const nearPoint = useMemo(() => createSnapIndex([points, ...old.map((o) => o.points)].flat().map((p) => ({ pts: [[p.east, p.north] as Point], closed: true }))), [points, old]);
  const nearLine = useMemo(() => createSnapIndex([items, ...old.map((o) => o.items)].flat().filter(isLine).map((i) => ({ pts: i.p, closed: false }))), [items, old]);

  function snapAt(cursor: Point, v: View): Snap | null {
    const { snapping, snapMode, sketch } = latest.current;
    if (!snapping || snapMode === "off") return null;
    const tol = SNAP_PX / v.s, own = sketch.map((p, i): Segment => [p, sketch[i + 1] ?? p]);
    const lines = [...nearLine(cursor, tol), ...own];
    if (snapMode === "auto" || snapMode === "key") {
      const hit = findSnap(cursor, [...nearPoint(cursor, tol), ...lines], "key", tol, null);
      if (hit || snapMode === "key") return hit;
    }
    return findSnap(cursor, lines, snapMode, tol, sketch.at(-1) ?? null);
  }

  // Vị trí con trỏ trên bản đồ, đã bắt điểm nếu có.
  function here() {
    const el = canvas.current!, v = view.current;
    if (!v || !mouse.current) return { cursor: null, snap: null };
    const cursor = toMap(v, el.clientWidth, el.clientHeight, mouse.current);
    return { cursor, snap: drag.current ? null : snapAt(cursor, v) };
  }

  // Lấy bút vẽ của một lớp, chỉnh cỡ canvas theo khung. Lớp trong suốt thì xoá trước khi vẽ.
  function pen(el: HTMLCanvasElement, w: number, h: number) {
    const k = window.devicePixelRatio || 1, g = el.getContext("2d")!;
    if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) { el.width = Math.round(w * k); el.height = Math.round(h * k); }
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }

  // Tiến một bước tới mức phóng cần đến, giữ nguyên điểm dưới con trỏ.
  function stepZoom(w: number, h: number) {
    const to = goal.current, v = view.current;
    if (!to || !v) return;
    const time = performance.now(), left = Math.log(to.s / v.s), end = Math.abs(left) < 0.003;
    const s = end ? to.s : v.s * Math.exp(left * (1 - Math.exp(-Math.max(8, time - to.time) / EASE_MS)));
    const a = toMap(v, w, h, to.at), b = toMap({ ...v, s }, w, h, to.at);
    view.current = { x: v.x + a[0] - b[0], y: v.y + a[1] - b[1], s };
    to.time = time;
    if (end) goal.current = null;
  }

  function draw() {
    const el = canvas.current;
    if (!el?.clientWidth || !el.clientHeight) return; // đang ẩn, hiện ra sẽ vẽ
    const w = el.clientWidth, h = el.clientHeight, p = latest.current;
    view.current ??= fitView(p.points, w, h);
    if (whole.current) {
      whole.current = false;
      stepZoom(w, h);
      const v = view.current;
      if (p.satellite) drawSatellite(pen(sat.current!, w, h), w, h, p.satellite.meridian, 1,
        (x: number, y: number) => toMap(v, w, h, [x, y]), (e: number, n: number) => toScreen(v, w, h, [e, n]),
        () => { setTileError(false); schedule(); }, () => setTileError(true));
      paintMap(pen(el, w, h), w, h, v, { ...p, clear: !!p.satellite });
    }
    const { cursor, snap } = here();
    paintTop(pen(top.current!, w, h), w, h, view.current, { ...p, cursor, snap, spot: cursor && p.carry ? p.spotFor(cursor) : null });
    if (cursor) p.onMove(round(snap?.pt ?? cursor));
    if (goal.current) schedule();
  }
  const redraw = useRef(draw);
  redraw.current = draw;
  // Mỗi khung hình vẽ nhiều nhất một lần, dù chuột gửi bao nhiêu sự kiện.
  function schedule(all = true) {
    whole.current ||= all;
    frame.current ||= requestAnimationFrame(() => { frame.current = 0; redraw.current(); });
  }
  useEffect(() => schedule());
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
  useEffect(() => setTileError(false), [props.satellite?.meridian]);

  function zoomAt(factor: number, at: Point) {
    const v = view.current;
    if (!v) return;
    goal.current = { s: Math.min(5000, Math.max(0.01, (goal.current?.s ?? v.s) * factor)), at, time: goal.current?.time ?? performance.now() };
    schedule();
  }
  useImperativeHandle(props.controls, () => ({
    zoom: (f) => zoomAt(f, [canvas.current!.clientWidth / 2, canvas.current!.clientHeight / 2]),
    fit: () => { view.current = goal.current = null; schedule(); },
  }));

  useEffect(() => {
    const el = canvas.current!;
    // Độ nhạy bánh xe như bản đồ bên kê khai. Chụm hai ngón trên bàn di gửi kèm ctrlKey với bước rất nhỏ.
    const wheel = (e: WheelEvent) => { e.preventDefault(); const box = el.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 33 : 1) * (e.ctrlKey ? 0.01 : 0.0015)), mouse.current ?? [e.clientX - box.left, e.clientY - box.top]); }; // toạ độ của sự kiện cuộn bị làm tròn nên ưu tiên vị trí chuột đã ghi
    const sized = new ResizeObserver(() => { whole.current = true; redraw.current(); });
    el.addEventListener("wheel", wheel, { passive: false });
    sized.observe(el);
    return () => { el.removeEventListener("wheel", wheel); sized.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function move(e: React.PointerEvent) {
    const box = canvas.current!.getBoundingClientRect(), at: Point = [e.clientX - box.left, e.clientY - box.top];
    mouse.current = at;
    const from = drag.current, v = view.current;
    if (from && v) {
      view.current = { ...v, x: v.x - (at[0] - from[0]) / v.s, y: v.y + (at[1] - from[1]) / v.s };
      drag.current = at;
      if (goal.current) goal.current.at = at;
    }
    schedule(!!from);
  }
  function down(e: React.PointerEvent) {
    move(e);
    const { cursor, snap } = here();
    if (!cursor || !view.current) return;
    if (e.button === 1 || (e.button === 0 && props.panning)) {
      e.preventDefault();
      drag.current = mouse.current;
      canvas.current!.setPointerCapture(e.pointerId);
    } else if (e.button === 2) props.onReset();
    else if (e.button === 0) props.onPoint(round(snap?.pt ?? cursor), HIT_PX / view.current.s);
  }
  const drop = () => { drag.current = null; };
  return (
    <div className="nv-canvas">
      <canvas ref={sat} aria-hidden="true" hidden={!props.satellite} style={{ opacity: props.satellite?.opacity }} />
      <canvas ref={canvas} className={props.panning ? "pan" : undefined} aria-label="Bản đồ nối vẽ" onPointerMove={move} onPointerDown={down}
        onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop} onPointerLeave={() => { mouse.current = null; schedule(false); }}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => { const { cursor } = here(); if (props.panning && cursor) props.onEdit(cursor, HIT_PX / view.current!.s); }} />
      <canvas ref={top} className="top" aria-hidden="true" />
      {props.satellite && <div className="map-hint">{tileError ? "Có ô ảnh vệ tinh tải lỗi. Kiểm tra mạng." : "Ảnh: Google. Kéo để di chuyển, cuộn để phóng thu"}</div>}
    </div>
  );
}
