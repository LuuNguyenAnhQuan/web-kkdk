"use client";

// Hộp "Đọc bảng toạ độ": đọc ảnh bảng toạ độ góc ranh, soát lại, vẽ lên bản đồ để đối chiếu hoặc tải CSV.
import { useState } from "react";
import type { Parcel, Point } from "../data/sample";
import { errorText } from "../lib/api";
import { readCoordTable, rowsFromText, toMetres, toRing, type CoordRow } from "../lib/coords";
import { interiorPoint } from "../lib/kkdk/nhan.js";
import { csvLine, downloadCsv } from "../lib/report";
import { areaM2, inRing, type SheetGeo } from "../lib/sheet-geo";
import { notify } from "./toast";
import "../quet/quet.css";

type Props = { geo: SheetGeo | null; parcels: Parcel[]; onDraw: (ring: Point[], text: string) => void };

export function CoordForm({ geo, parcels, onDraw }: Props) {
  const [rows, setRows] = useState<CoordRow[]>([]);
  const [text, setText] = useState("");
  const [warning, setWarning] = useState("");
  const [step, setStep] = useState("");
  const [percent, setPercent] = useState(0);

  async function read(file: File) {
    setStep("Đang đọc ảnh");
    try {
      const r = await readCoordTable(file, (label, value) => { setStep(label); setPercent(value); });
      setText(r.text); setRows(r.rows); setWarning(r.warning);
      if (!r.rows.length) notify("Không thấy toạ độ VN-2000 trong ảnh. Chụp thẳng, rõ hơn hoặc cắt riêng phần bảng.");
    } catch (e) { notify(`Không đọc được ảnh: ${errorText(e)}`); }
    finally { setStep(""); }
  }

  function reparse(value: string) {
    setText(value);
    const r = rowsFromText(value);
    setRows(r.rows); setWarning(r.warning);
  }

  const edit = (i: number, key: "x" | "y", value: string) => setRows((old) => old.map((r, j) => (j === i ? { ...r, [key]: value, suspect: false } : r)));
  const metres = rows.length >= 3 ? toMetres(rows) : null;
  const area = metres && areaM2(metres, 1);

  function draw() {
    if (!geo) return notify("Mở tờ bản đồ trước khi vẽ.");
    if (!metres) return notify("Cần ít nhất 3 điểm, mỗi điểm đủ X và Y là số.");
    const ring = toRing(metres, geo);
    const inside = interiorPoint(ring) as Point;
    const parcel = parcels.find((p) => inRing(inside, p.ring));
    onDraw(ring, `Đã vẽ ${ring.length} điểm, diện tích ${area!.toFixed(1)} m². ${parcel ? `Nằm trên thửa ${parcel.no} (${parcel.area.toFixed(1)} m²).` : "Không nằm trên thửa nào của tờ đang mở, kiểm tra lại toạ độ hoặc kinh tuyến trục."}`);
  }

  function save() {
    if (!rows.length) return notify("Chưa có điểm nào để tải.");
    downloadCsv("bang_toa_do.csv", [["Điểm", "X (m)", "Y (m)"], ...rows.map((r, i) => [String(i + 1), r.x, r.y])].map(csvLine).join("\r\n"));
  }

  return (
    <div className="scan scan-dlg">
      <form onSubmit={(e) => { e.preventDefault(); draw(); }}>
        <label className="scan-shot">
          <span className="scan-icon" aria-hidden="true">📐</span>
          <span>Chọn ảnh bảng toạ độ</span>
          <small>Toạ độ VN-2000, X là Bắc, Y là Đông</small>
          <input type="file" accept="image/*" disabled={!!step} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }} />
        </label>
        {step && <div className="scan-progress" role="status"><p>{step} {percent}%</p><progress max={100} value={percent} /></div>}
        {warning && <p className="scan-note" role="alert">{warning}</p>}
        {rows.length > 0 && (
          <>
            <p className="scan-note">So từng số với ảnh trước khi dùng. Dòng vàng là dòng máy chưa chắc.</p>
            <div className="coord-wrap">
              <table className="coord-table">
                <thead><tr><th>Điểm</th><th>X (Bắc)</th><th>Y (Đông)</th><th /></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={r.suspect ? "suspect" : undefined}>
                      <td>{i + 1}</td>
                      <td><input value={r.x} inputMode="decimal" aria-label={`X điểm ${i + 1}`} onChange={(e) => edit(i, "x", e.target.value)} /></td>
                      <td><input value={r.y} inputMode="decimal" aria-label={`Y điểm ${i + 1}`} onChange={(e) => edit(i, "y", e.target.value)} /></td>
                      <td><button type="button" className="scan-again" aria-label={`Xoá điểm ${i + 1}`} onClick={() => setRows((old) => old.filter((_, j) => j !== i))}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="scan-note">{rows.length} điểm{area ? `, diện tích ${area.toFixed(1)} m²` : ""}.</p>
          </>
        )}
        {text && <details><summary>Chữ đọc được (sửa ở đây sẽ tách lại bảng)</summary><textarea className="coord-text" rows={6} value={text} onChange={(e) => reparse(e.target.value)} aria-label="Chữ đọc được" /></details>}
        <div className="scan-two">
          <button type="button" className="scan-again" onClick={() => setRows((old) => [...old, { x: "", y: "", suspect: false }])}>Thêm điểm</button>
          <button type="button" className="scan-again" onClick={save}>Tải CSV</button>
        </div>
        <button type="submit" disabled={!!step}>Vẽ lên bản đồ</button>
      </form>
    </div>
  );
}
