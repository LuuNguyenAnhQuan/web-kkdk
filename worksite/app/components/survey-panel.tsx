"use client";

// Điểm mia đi đo về: hộp chọn file, và mục "Điểm mia" ở đầu cột phân lớp.
import { useState } from "react";
import { errorText } from "../lib/api";
import { readSurvey, type SurveyFile } from "../lib/survey";
import type { StoredSurvey } from "../lib/work-data";

type BoxProps = {
  files: StoredSurvey[]; shown: Set<number>;
  canRemove: (file: StoredSurvey) => boolean;
  onToggle: (id: number, on: boolean) => void; onLook: (id: number) => void; onRemove: (file: StoredSurvey) => void;
};

export function SurveyBox({ files, shown, canRemove, onToggle, onLook, onRemove }: BoxProps) {
  if (!files.length) return null;
  return (
    <details className="ov-box" open>
      <summary className="grp">Điểm mia</summary>
      {files.map((f) => (
        <div key={f.id} className="lv has" title={`${f.name}, ${f.createdBy} nạp`}>
          <input type="checkbox" checked={shown.has(f.id)} aria-label={f.name} onChange={(e) => onToggle(f.id, e.target.checked)} />
          <span className="ov-name">{f.name}</span>
          <span className="cnt">{f.count}</span>
          <button type="button" title="Đưa bản đồ tới các điểm này" aria-label={`Tới điểm của ${f.name}`} onClick={() => onLook(f.id)}>Tới</button>
          {canRemove(f) && <button type="button" title="Gỡ file điểm khỏi tờ" aria-label={`Gỡ file điểm ${f.name}`} onClick={() => onRemove(f)}>✕</button>}
        </div>
      ))}
    </details>
  );
}

// onAdd lưu từng file lên máy chủ và trả về lỗi (nếu có).
export function SurveyForm({ onAdd, onDone }: { onAdd: (files: SurveyFile[]) => Promise<string[]>; onDone: (text: string, bad: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  async function read(list: File[]) {
    setBusy(true);
    const files: SurveyFile[] = [], failed: string[] = [];
    for (const file of list) {
      try { files.push(await readSurvey(file.name, new Uint8Array(await file.arrayBuffer()))); }
      catch (e) { failed.push(`${file.name}: ${errorText(e)}`); }
    }
    const unsaved = files.length ? await onAdd(files) : [];
    setBusy(false);
    const sum = (pick: (f: SurveyFile) => number) => files.reduce((n, f) => n + pick(f), 0), skipped = sum((f) => f.skipped);
    onDone([
      files.length > unsaved.length ? `Đã nạp ${files.length - unsaved.length} file điểm mia${unsaved.length ? "" : `, ${sum((f) => f.points.length)} điểm`}.` : "Chưa nạp được điểm nào.",
      skipped ? `Bỏ qua ${skipped} dòng không có toạ độ đúng.` : "",
      failed.length ? `Không đọc được: ${failed.join("; ")}` : "",
      unsaved.length ? `Không lưu được: ${unsaved.join("; ")}` : "",
    ].filter(Boolean).join(" "), failed.length + unsaved.length > 0);
  }
  return (
    <>
      <p className="muted">Mỗi dòng gồm tên điểm, X, Y, độ cao, mã. Nhận file CSV, TXT và Excel (.xlsx), toạ độ VN-2000 cùng kinh tuyến trục với tờ bản đồ. File được lưu theo tờ đang mở, mọi người mở tờ này đều dùng được.</p>
      <label>{busy ? "Đang nạp..." : "Chọn file điểm mia"}
        <input type="file" accept=".csv,.txt,.asc,.xlsx,.xls" multiple disabled={busy} onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; if (list.length) read(list); }} />
      </label>
    </>
  );
}
