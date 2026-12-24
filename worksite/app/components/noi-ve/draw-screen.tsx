"use client";

// Màn nối vẽ của một bản đo: thanh công cụ, khung nhìn, thanh trạng thái, bố trí như V8.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Point } from "../../data/sample";
import { interiorPoint } from "../../lib/kkdk/nhan.js";
import { exportJobs } from "../../lib/noi-ve/export";
import { insideParcel } from "../../lib/noi-ve/faces";
import { nodesIn, placeLabel, refitLabels, type Spot } from "../../lib/noi-ve/label-fit";
import { dayText, dgnName, housesOf, isClosed, jobName, KINDS, LEVEL, parcelsOf, readReport, TEXT_COLOR, NODE_COLOR, type Item, type Job, type LineKind } from "../../lib/noi-ve/model";
import { areaLabels, areaText, hitItem, inkOf } from "../../lib/noi-ve/paint";
import { bytesOf, type LoadedSheet } from "../../lib/noi-ve/store";
import { useDrawing } from "../../lib/noi-ve/use-drawing";
import { notify } from "../toast";
import { SatellitePanel, validMeridian, type SatelliteState } from "../tool-panels";
import { ExportDialog, HouseDialog, NodeDialog, OverlayDialog } from "./dialogs";
import { MapCanvas, type MapControls } from "./map-canvas";

type Tool = "sel" | "line" | "house" | "text" | "node" | "del";
const TOOLS: Record<Tool, { name: string; title: string; prompt: string; icon: React.ReactNode }> = {
  sel: { name: "Chọn", title: "Chọn, kéo để di chuyển bản đồ", prompt: "Kéo chuột để di chuyển bản đồ. Bấm đúp vào nhãn quy chủ để sửa", icon: <path d="M6 3v16l4-4 3 6 3-1.5-3-6h6z" /> },
  line: { name: "Nối ranh", title: "Nối ranh: thửa, giao thông, thuỷ hệ", prompt: "Bấm từng điểm để nối. Bấm lại điểm đầu để khép thửa. Chuột phải để kết thúc nét", icon: <path d="M3 19 9 7l6 8 6-11" /> },
  house: { name: "Nối ranh nhà", title: "Nối ranh nhà, nét đứt", prompt: "Bấm từng góc nhà. Bấm lại góc đầu để khép nhà. Chuột phải để kết thúc nét", icon: <path strokeDasharray="3 2" d="M4 20V10l8-6 8 6v10z" /> },
  text: { name: "Nhập ký hiệu nhà", title: "Nhập ký hiệu nhà", prompt: "Gõ ký hiệu nhà ở ô bên phải rồi bấm vào vị trí đặt. Chuột phải để thôi", icon: <path d="M5 20 12 4l7 16M8 14h8" /> },
  node: { name: "Nhãn quy chủ", title: "Nhãn quy chủ (text node)", prompt: "Bấm vào trong thửa để đặt nhãn. Chuột phải để huỷ", icon: <path d="M3 4h18v16H3zM6 8h12M6 11h9M6 14h11M6 17h6" /> },
  del: { name: "Xoá", title: "Xoá nét, chữ hoặc nhãn", prompt: "Bấm vào nét, chữ hoặc nhãn cần xoá. Chuột phải để thôi", icon: <path d="m5 5 14 14M19 5 5 19" /> },
};
const LINE_KINDS: LineKind[] = ["ranh", "gt", "th"];
const SNAPS = [["auto", "Tự động"], ["key", "Keypoint"], ["inter", "Intersection"], ["mid", "Midpoint"], ["perp", "Perpendicular"], ["near", "Nearest"], ["off", "Tắt"]];
const SAVE_TEXT = { "da-luu": "Đã lưu", "dang-luu": "Đang lưu", loi: "Chưa lưu được", "xung-dot": "Có bản mới hơn" };
const TEXT_SIZES = [0.5, 1, 1.5, 2, 3]; // mét
const AUTO = 0; // cỡ nhãn quy chủ tự chỉnh theo thửa

const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const SAME = 0.0005; // hai điểm cách nhau dưới 0,5 mm là một

type Props = {
  sheet: LoadedSheet;
  old: LoadedSheet[]; // các bản đang ốp
  candidates: Job[]; // các bản ốp được
  flush: React.MutableRefObject<(() => Promise<boolean>) | null>; // lưu ngay nét vẽ đang có
  onOverlay: (jobs: Job[]) => Promise<void>;
  onNew: () => void;
  onReopen: () => void;
};

export function DrawScreen({ sheet, old, candidates, flush, onOverlay, onNew, onReopen }: Props) {
  const { job, points } = sheet, editable = job.mine;
  const drawing = useDrawing(sheet), { items, parcels } = drawing;
  const [tool, setTool] = useState<Tool>(editable ? "line" : "sel");
  const [kind, setKind] = useState<LineKind>("ranh");
  const [sketch, setSketch] = useState<Point[]>([]);
  const [symbol, setSymbol] = useState("");
  const [label, setLabel] = useState<string[] | null>(null); // nhãn quy chủ đang gắn theo con trỏ
  const [height, setHeight] = useState({ text: 1, node: AUTO });
  const [sat, setSat] = useState<SatelliteState>({ on: false, meridian: "", opacity: 90 });
  const [satOpen, setSatOpen] = useState(false);
  const [fly, setFly] = useState(false);
  const [names, setNames] = useState(true);
  const [snapMode, setSnapMode] = useState("auto");
  const [dialog, setDialog] = useState<"op" | "out" | "node" | { house: Point } | { edit: number } | null>(null);
  const [message, setMessage] = useState("");
  const controls = useRef<MapControls>(null), where = useRef<HTMLSpanElement>(null), edge = useRef<HTMLSpanElement>(null);
  const oldSheets = useMemo(() => old.map((o) => ({ label: dayText(o.job.day), points: o.points, items: o.items })), [old]);

  // Đang rê nhãn thì tạm ẩn diện tích của thửa chưa có nhãn, kẻo hai chữ đè nhau.
  const areas = useMemo(() => areaLabels(items, parcels).filter((a) => !label || a.node).sort((a, b) => b.area - a.area), [items, parcels, label]);
  const houses = useMemo(() => housesOf(items), [items]);

  // Kinh tuyến trục lấy trong file HTML của bản đo. File không ghi thì dùng số nhập tay lần trước của xã này.
  const meridianKey = `noi-ve-kinh-tuyen|${job.tinh}|${job.xa}`;
  useEffect(() => {
    let left = false;
    const use = (value: string) => { if (!left) setSat((s) => (s.meridian ? s : { ...s, meridian: value })); };
    const typed = () => use(localStorage.getItem(meridianKey) ?? "");
    bytesOf(`/api/field/jobs/${job.id}/html`).then((b) => { const { meridian } = readReport(new TextDecoder().decode(b)); if (meridian) use(String(Number(meridian.toFixed(6)))); else typed(); }).catch(typed);
    return () => { left = true; };
  }, [job.id, meridianKey]);
  function changeSat(next: SatelliteState) {
    setSat(next);
    if (validMeridian(next.meridian)) localStorage.setItem(meridianKey, next.meridian);
  }
  // Nút nhanh như bên kê khai: có kinh tuyến trục thì bật tắt ngay, chưa có thì mở bảng để nhập.
  const toggleSat = () => { if (validMeridian(sat.meridian)) setSat({ ...sat, on: !sat.on }); else setSatOpen(true); };
  const satOn = sat.on && validMeridian(sat.meridian);
  const satellite = useMemo(() => (satOn ? { meridian: Number(sat.meridian), opacity: sat.opacity / 100 } : null), [satOn, sat.meridian, sat.opacity]);

  useEffect(() => { flush.current = drawing.save; return () => { flush.current = null; }; }, [flush, drawing.save]);

  useEffect(() => { if (!sketch.length && edge.current) edge.current.textContent = ""; }, [sketch]);

  const lineKind = tool === "house" ? "nha" : kind;
  function change(next: Item[], said: string) {
    const closed = parcelsOf(next), crowded = (list: typeof parcels, all: Item[]) => list.filter((p) => nodesIn(p, all).length > 1).length;
    if (crowded(closed, next) > crowded(parcels, items)) notify("Có thửa đang chứa nhiều nhãn quy chủ. Xoá bớt cho còn một nhãn.");
    drawing.change(refitLabels(items, parcels, next, closed));
    setMessage(said);
  }

  function choose(next: Tool) {
    settle(); setLabel(null); setMessage(""); setTool(next);
    setFly(next === "line" && !(fly && tool === "line"));
    if (next === "node") setDialog("node");
  }
  function finish(line: Point[]) {
    setSketch([]);
    if (line.length < 2) return;
    const next: Item[] = [...items, { k: lineKind, p: line }];
    if (lineKind === "nha") {
      change(next, isClosed(line) ? "Đã khép ranh nhà." : "Đã nối ranh nhà.");
      if (isClosed(line)) setDialog({ house: interiorPoint(line.slice(0, -1)) as Point });
      return;
    }
    const before = new Set(parcels.map((p) => p.area.toFixed(2))), closed = parcelsOf(next), fresh = closed.filter((p) => !before.has(p.area.toFixed(2)));
    change(next, closed.length > parcels.length && fresh.length ? `Đã khép thửa, diện tích ${fresh.map((p) => areaText(p.area)).join(" và ")}.` : `Đã nối ${KINDS[lineKind].label.toLowerCase()}.`);
  }
  // Nét đang nối dở vẫn giữ lại khi sang việc khác, như V8.
  const settle = () => finish(sketch);
  const pickKind = (next: LineKind) => { settle(); setKind(next); setFly(false); };
  function point(p: Point, tol: number) {
    setFly(false);
    if (tool === "line" || tool === "house") {
      const last = sketch.at(-1);
      if (last && gap(last, p) < SAME) return;
      if (sketch.length > 2 && gap(sketch[0], p) < SAME) finish([...sketch, sketch[0]]);
      else setSketch([...sketch, p]);
    } else if (tool === "text") {
      if (!symbol.trim()) return notify("Gõ ký hiệu nhà trước khi đặt.");
      change([...items, { k: "text", s: symbol.trim(), at: p, h: height.text }], `Đã đặt ký hiệu ${symbol.trim()}.`);
    } else if (tool === "node") {
      if (!label) return setDialog("node");
      const parcel = parcels.find((x) => insideParcel(p, x));
      if (!parcel) return notify("Nhãn quy chủ phải đặt trong thửa đã khép kín.");
      if (nodesIn(parcel, items).length) return notify("Thửa này đã có nhãn quy chủ. Bấm đúp vào nhãn đó để sửa, hoặc xoá nó rồi đặt lại.");
      const auto = spotFor(p), spot = auto ? { ...auto, fit: true } : { at: p, h: height.node };
      change([...items, { k: "node", s: label, ...spot }], `Đã đặt nhãn quy chủ, chữ cao ${spot.h.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} m.`);
      setLabel(null); setTool("sel");
    } else if (tool === "del") {
      const n = hitItem(items, p, tol);
      if (n < 0) return notify("Chưa trúng nét hay chữ nào.");
      change(items.filter((_, i) => i !== n), "Đã xoá. Bấm Hoàn tác để lấy lại.");
    }
  }
  function reset() {
    setFly(false);
    if (sketch.length) finish(sketch);
    else { setLabel(null); if (tool !== "line" && tool !== "house") setTool("sel"); }
  }
  // Nhãn đang gắn theo con trỏ: vào thửa nào thì co giãn cho vừa thửa đó.
  function spotFor(p: Point): Spot | null {
    const parcel = label && height.node === AUTO ? parcels.find((x) => insideParcel(p, x)) : undefined;
    return parcel ? placeLabel(parcel, label!, p, houses) : null;
  }
  // Sửa chữ trong nhãn: nhãn đang vừa thửa thì tính lại cỡ cho chữ mới, nhãn chọn cỡ tay thì giữ nguyên.
  function relabel(n: number, s: string[]) {
    const node = items[n];
    if (node.k !== "node") return;
    const parcel = node.fit && parcels.find((x) => insideParcel(node.at, x));
    change(items.map((i) => (i === node ? { ...node, s, ...(parcel ? placeLabel(parcel, s, node.at, houses) : {}) } : i)), "Đã sửa nhãn quy chủ.");
  }
  const back = () => { if (sketch.length) setSketch(sketch.slice(0, -1)); else { drawing.undo(); setMessage(""); } };

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (dialog || document.querySelector("dialog[open]") || !controls.current) return;
    if (e.key === "Escape") { setSketch([]); setFly(false); if (label) { setLabel(null); setTool("sel"); } return; }
    if (!editable || !(e.ctrlKey || e.metaKey) || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) { e.preventDefault(); back(); }
    if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); drawing.redo(); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);

  function moved(p: Point) {
    if (where.current) where.current.textContent = `X ${p[1].toFixed(3)}  Y ${p[0].toFixed(3)}`;
    const last = sketch.at(-1);
    if (edge.current) edge.current.textContent = last ? `Cạnh ${gap(last, p).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m` : "";
  }
  async function exportNow(merged: boolean) {
    if (editable && !(await drawing.save())) throw new Error("Chưa lưu được nét vẽ nên chưa xuất. Kiểm tra mạng rồi thử lại.");
    await exportJobs([job], jobName(job), { merged: merged ? old.map((o) => o.job) : undefined });
    setMessage(`Đã tải ${jobName(job)}.zip.`);
  }

  const color = tool === "text" ? TEXT_COLOR : tool === "node" ? NODE_COLOR : KINDS[lineKind].color, style = KINDS[lineKind].style;
  const carry = label ? { s: label, h: height.node || 1 } : tool === "text" && symbol.trim() ? { s: symbol.trim(), h: height.text } : null;
  const sizePicker = (of: "text" | "node") => (
    <label>Cỡ chữ
      <select value={height[of]} onChange={(e) => setHeight({ ...height, [of]: Number(e.target.value) })}>{of === "node" && <option value={AUTO}>Tự vừa thửa</option>}{TEXT_SIZES.map((s) => <option key={s} value={s}>{s.toLocaleString("vi-VN")} m</option>)}</select>
    </label>
  );

  return (
    <>
      <div className="nv-bar nv-menu">
        <button type="button" className="btn" onClick={() => { settle(); onNew(); }}>Tạo bản nối vẽ</button>
        <button type="button" className="btn" onClick={() => setDialog("op")}>Ốp bản cũ{old.length ? ` (${old.length})` : ""}</button>
        <button type="button" className="btn main" onClick={() => { settle(); setDialog("out"); }}>Xuất bản đồ</button>
        <span className="name"><b>{dgnName(job)}</b>{job.xa}, {job.tinh}</span>
        <span className="field">Level {LEVEL}</span>
        <span className="field"><span className="sw" style={{ background: inkOf(color) }} />Màu {color}</span>
        <span className="field">{style ? `Nét đứt (${style})` : "Nét liền (0)"}</span>
        <span className="field">Lực nét 0</span>
        <span className="nv-area">Tổng diện tích đã đo<b>{areaText(drawing.area)}</b></span>
      </div>
      <div className="nv-work">
        <div className="nv-tools" role="toolbar" aria-label="Công cụ nối vẽ">
          {(Object.keys(TOOLS) as Tool[]).map((t) => (
            <button key={t} type="button" className={`t-${t}${t === "line" ? " more" : ""}`} title={TOOLS[t].title} aria-label={TOOLS[t].title} aria-pressed={tool === t} disabled={!editable && t !== "sel"} onClick={() => choose(t)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{TOOLS[t].icon}</svg>
            </button>
          ))}
          <hr />
          <button type="button" title="Hoàn tác (Ctrl+Z)" aria-label="Hoàn tác" disabled={!sketch.length && !drawing.canUndo} onClick={back}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3" /></svg></button>
          <button type="button" title="Làm lại (Ctrl+Y)" aria-label="Làm lại" disabled={!drawing.canRedo} onClick={drawing.redo}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 5 5-5 5M20 10H10a5 5 0 0 0 0 10h3" /></svg></button>
          {fly && (
            <div className="nv-fly">
              {LINE_KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={k === kind} onClick={() => pickKind(k)}>
                  <i style={{ borderColor: KINDS[k].color ? inkOf(KINDS[k].color) : "#1b1b1b" }} />{KINDS[k].label}<small>màu {KINDS[k].color}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="nv-view">
          <div className="nv-vc">
            <h2>View 1, Top{editable ? "" : " (chỉ xem)"}</h2>
            <button type="button" onClick={() => controls.current?.zoom(1.4)}>Phóng to</button>
            <button type="button" onClick={() => controls.current?.zoom(1 / 1.4)}>Thu nhỏ</button>
            <button type="button" onClick={() => controls.current?.fit()}>Vừa khung</button>
            <button type="button" aria-pressed={satOn} title="Bật, tắt ảnh vệ tinh" onClick={toggleSat}>Vệ tinh</button>
            {satOn && <button type="button" aria-pressed={satOpen} title="Chỉnh độ đậm ảnh và kinh tuyến trục" onClick={() => setSatOpen(!satOpen)}>Chỉnh ảnh</button>}
            <button type="button" aria-pressed={names} onClick={() => setNames(!names)}>{names ? "Tắt" : "Bật"} chữ điểm mia</button>
          </div>
          <MapCanvas controls={controls} points={points} items={items} parcels={parcels} areas={areas} old={oldSheets} names={names} sketch={sketch} kind={lineKind} carry={carry} spotFor={spotFor} satellite={satellite}
            panning={tool === "sel"} snapping={tool === "line" || tool === "house"} snapMode={snapMode} onPoint={point} onReset={reset} onMove={moved}
            onEdit={(p, tol) => { const n = hitItem(items, p, tol); if (editable && n >= 0 && items[n].k === "node") setDialog({ edit: n }); }} />
          {satOpen && <SatellitePanel value={sat} onChange={changeSat} onClose={() => setSatOpen(false)} />}
          <div className="nv-ts">
            <h3>{TOOLS[tool].name}</h3>
            <div>
              {tool === "line" && <>
                <label>Loại ranh<select value={kind} onChange={(e) => pickKind(e.target.value as LineKind)}>{LINE_KINDS.map((k) => <option key={k} value={k}>{KINDS[k].label}, màu {KINDS[k].color}</option>)}</select></label>
                <span>Đường giao thông và thuỷ hệ cũng dùng làm ranh để khép thửa.</span>
              </>}
              {tool === "house" && <><span>Nét đứt, không tạo thửa, không tính diện tích. Bắt được vào ranh thửa.</span>{sizePicker("text")}</>}
              {tool === "text" && <>
                <label>Ký hiệu<input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="b2" maxLength={20} autoFocus /></label>
                {sizePicker("text")}<span>b, s, k, g, go, t kèm số tầng từ 2 trở lên.</span>
              </>}
              {tool === "node" && <>{sizePicker("node")}<span>{TOOLS.node.prompt}. Để cỡ tự vừa thửa, nhãn co giãn theo từng thửa và né ranh nhà.</span></>}
              {(tool === "sel" || tool === "del") && <span>{TOOLS[tool].prompt}.</span>}
            </div>
          </div>
        </div>
      </div>
      <div className="nv-status">
        <span className="prompt" role="status">{message || `${TOOLS[tool].name} > ${TOOLS[tool].prompt}`}</span>
        <span ref={edge} className="edge" />
        <label>Bắt điểm<select value={snapMode} onChange={(e) => setSnapMode(e.target.value)}>{SNAPS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <span>{parcels.length} thửa</span>
        <span ref={where} className="where" />
        {editable && <span className={drawing.state === "loi" || drawing.state === "xung-dot" ? "bad" : undefined} title={drawing.error}>{SAVE_TEXT[drawing.state]}</span>}
        {drawing.state === "xung-dot" && <button type="button" className="btn" onClick={onReopen}>Mở lại bản mới</button>}
      </div>

      {dialog === "op" && <OverlayDialog jobs={candidates} chosen={old.map((o) => o.job.id)} onClose={() => setDialog(null)} onOk={onOverlay} />}
      {dialog === "out" && <ExportDialog job={job} old={old.map((o) => o.job)} onClose={() => setDialog(null)} onOk={exportNow} />}
      {dialog === "node" && <NodeDialog onClose={() => { setDialog(null); if (!label) setTool("sel"); }} onOk={(lines) => { setLabel(lines); setTool("node"); setDialog(null); }} />}
      {dialog && typeof dialog === "object" && "house" in dialog && (
        <HouseDialog onClose={() => setDialog(null)} onOk={(s) => { change([...items, { k: "text", s, at: dialog.house, h: height.text }], `Đã đặt ký hiệu ${s}.`); setDialog(null); }} />
      )}
      {dialog && typeof dialog === "object" && "edit" in dialog && (
        <NodeDialog initial={items[dialog.edit].k === "node" ? (items[dialog.edit] as { s: string[] }).s : undefined} onClose={() => setDialog(null)}
          onOk={(s) => { relabel(dialog.edit, s); setDialog(null); }} />
      )}
    </>
  );
}
