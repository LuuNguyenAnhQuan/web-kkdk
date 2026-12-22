"use client";

import { areaM2 } from "../lib/sheet-geo";
import { angleAt, azimuth, dms, lengthM, pathM, selfCrosses, type SketchHistory, type SketchKind } from "../lib/sketch";

export type MeasureKind = Exclude<SketchKind, "cut">;
const KINDS: [MeasureKind, string, string][] = [
  ["length", "Khoảng cách", "Bấm từng điểm trên đường cần đo."],
  ["area", "Diện tích", "Bấm các góc của vùng cần đo."],
  ["angle", "Góc", "Bấm ba điểm, điểm thứ hai là đỉnh góc."],
];

type Props = {
  kind: MeasureKind; onKind: (kind: MeasureKind) => void;
  sketch: SketchHistory; upm: number; snapPicker: React.ReactNode;
  onUndo: () => void; onRedo: () => void; onClear: () => void; onClose: () => void;
};

// Đo trên bản đồ. Chỉ xem, không lưu gì vào dữ liệu.
export function MeasurePanel({ kind, onKind, sketch, upm, snapPicker, onUndo, onRedo, onClear, onClose }: Props) {
  const { points: p, done } = sketch.now;
  const rows: [string, string][] = [];
  if (kind === "length" && p.length >= 2) {
    const [a, b] = p.slice(-2);
    rows.push(["Tổng chiều dài", `${pathM(p, upm).toFixed(3)} m`], ["Cạnh cuối", `${lengthM(a, b, upm).toFixed(3)} m`], ["Phương vị cạnh cuối", dms(azimuth(a, b))]);
  }
  if (kind === "area" && p.length >= 3) {
    if (selfCrosses(p)) rows.push(["Diện tích", "Không tính được, các cạnh đang cắt nhau"]);
    else rows.push(["Diện tích", `${areaM2(p, upm).toFixed(2)} m²`], ["Chu vi", `${pathM(p, upm, true).toFixed(3)} m`]);
  }
  if (kind === "angle" && p.length === 3) {
    const g = angleAt(p[0], p[1], p[2]);
    rows.push(["Góc trong", dms(g)], ["Góc ngoài", dms(360 - g)]);
  }
  return (
    <section className="tool">
      <h2>Đo trên bản đồ</h2>
      <div className="row">
        {KINDS.map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(k)}>{label}</button>)}
      </div>
      <p className="muted small">{done ? "Đã xong. Bấm điểm mới để đo tiếp." : KINDS.find(([k]) => k === kind)![2]}</p>
      <dl className="measure" aria-live="polite">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {snapPicker}
      <p className="muted small">Giữ Shift để đi thẳng hoặc vuông góc với cạnh trước. Enter hoặc chuột phải kết thúc. Ctrl+Z hoàn tác, Ctrl+Y làm lại, Esc đóng.</p>
      <div className="row">
        <button type="button" disabled={!sketch.past.length} onClick={onUndo}>Hoàn tác</button>
        <button type="button" disabled={!sketch.future.length} onClick={onRedo}>Làm lại</button>
        <button type="button" disabled={!p.length} onClick={onClear}>Đo lại</button>
        <button type="button" onClick={onClose}>Đóng</button>
      </div>
    </section>
  );
}
