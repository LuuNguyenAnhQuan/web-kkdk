"use client";

import { useState } from "react";
import type { DrawKind, NewDrawing } from "../lib/drawing";
import { areaM2 } from "../lib/sheet-geo";
import { pathM, selfCrosses, type SketchHistory } from "../lib/sketch";
import { notify } from "./toast";

const KINDS: [DrawKind, string][] = [["thua", "Thửa mới"], ["net", "Nét vẽ"]];

type Props = {
  kind: DrawKind; onKind: (kind: DrawKind) => void;
  sketch: SketchHistory; upm: number; snapPicker: React.ReactNode;
  hasMarks: boolean; // có file điểm mia đang bật
  overlap: number[]; // các thửa đang bị nét này đè lên
  onConnect: (names: string) => boolean;
  onUndo: () => void; onRedo: () => void; onClear: () => void; onClose: () => void;
  onSave: (form: NewDrawing) => Promise<boolean>;
};

// Nối điểm mia thành thửa mới hoặc nét vẽ, rồi lưu và chờ duyệt. Ctrl+S gửi form này, xem kkdk-app.
export function DrawPanel({ kind, onKind, sketch, upm, snapPicker, hasMarks, overlap, onConnect, onUndo, onRedo, onClear, onClose, onSave }: Props) {
  const [names, setNames] = useState("");
  const [form, setForm] = useState({ no: "", landUse: "", note: "" });
  const [busy, setBusy] = useState(false);
  const { points: p, done } = sketch.now;
  const parcel = kind === "thua", crossed = parcel && p.length > 3 && selfCrosses(p);
  const problem = p.length < (parcel ? 3 : 2) ? `Cần nối ít nhất ${parcel ? 3 : 2} điểm.` : crossed ? "Các cạnh đang cắt nhau, kiểm tra lại thứ tự nối." : "";

  function connect() { if (onConnect(names)) setNames(""); }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (problem) return notify(problem);
    if (overlap.length && !confirm(`Thửa mới đè lên thửa ${overlap.join(", ")}. Vẫn lưu?`)) return;
    setBusy(true);
    const ok = await onSave({ kind, ...form });
    setBusy(false);
    if (ok) setForm((old) => ({ ...old, no: "", note: "" })); // giữ loại đất để vẽ thửa kế tiếp
  }

  return (
    <section className="tool">
      <h2>Vẽ từ điểm mia</h2>
      <div className="row">
        {KINDS.map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(k)}>{label}</button>)}
      </div>
      <p className="muted small">{done ? "Đã khép nét. Lưu, hoặc hoàn tác để vẽ tiếp." : "Bấm lần lượt các điểm trên bản đồ, hoặc gõ tên điểm rồi bấm Nối."}</p>
      <div className="draw-names">
        <label>Nối theo tên điểm
          <input value={names} placeholder={hasMarks ? "Ví dụ 1-2-3-7-1" : "Nạp hoặc bật file điểm mia trước"} disabled={!hasMarks || done} onChange={(e) => setNames(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); connect(); } }} />
        </label>
        <button type="button" disabled={!names.trim() || done} onClick={connect}>Nối</button>
      </div>
      <dl className="measure" aria-live="polite">
        <div><dt>Số điểm</dt><dd>{p.length}</dd></div>
        {p.length >= 2 && <div><dt>{parcel ? "Chu vi" : "Chiều dài"}</dt><dd>{pathM(p, upm, parcel).toFixed(3)} m</dd></div>}
        {parcel && p.length >= 3 && <div><dt>Diện tích</dt><dd>{crossed ? "Các cạnh cắt nhau" : `${areaM2(p, upm).toFixed(2)} m²`}</dd></div>}
        {overlap.length > 0 && <div><dt>Đè lên thửa</dt><dd className="draw-warn">{overlap.join(", ")}</dd></div>}
      </dl>
      <form className="draw-form" onSubmit={submit}>
        {parcel && <div className="draw-pair">
          <label>Số thửa<input value={form.no} inputMode="numeric" pattern="[0-9]{1,6}" maxLength={6} placeholder="Tự cấp" title="Để trống thì web tự cấp số tiếp theo" onChange={(e) => setForm({ ...form, no: e.target.value })} /></label>
          <label>Loại đất<input value={form.landUse} maxLength={60} list="land-use-list" onChange={(e) => setForm({ ...form, landUse: e.target.value })} /></label>
        </div>}
        <label>Ghi chú<input value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
        <div className="row">
          <button type="submit" className="primary" aria-disabled={!!problem || busy}>{busy ? "Đang lưu..." : "Lưu"}</button>
          <button type="button" disabled={!sketch.past.length} onClick={onUndo}>Hoàn tác</button>
          <button type="button" disabled={!sketch.future.length} onClick={onRedo}>Làm lại</button>
          <button type="button" disabled={!p.length} onClick={onClear}>Vẽ lại</button>
          <button type="button" onClick={onClose}>Đóng</button>
        </div>
      </form>
      {snapPicker}
      <p className="muted small">Giữ Shift để đi thẳng hoặc vuông góc. Enter, chuột phải hoặc bấm lại điểm đầu để khép nét. Ctrl+S lưu, Esc đóng. Lưu xong chờ Đội trưởng duyệt.</p>
    </section>
  );
}
