"use client";

// Điểm mia đi đo về: hộp chọn file, và mục "Điểm mia" ở đầu cột phân lớp.
import { useState } from "react";
import { errorText } from "../lib/api";
import { readSurvey, type SurveyFile } from "../lib/survey";

type Change = (update: (old: SurveyFile[]) => SurveyFile[]) => void;

export function SurveyBox({ files, onChange, onLook }: { files: SurveyFile[]; onChange: Change; onLook: (file: SurveyFile) => void }) {
  if (!files.length) return null;
  return (
    <details className="ov-box" open>
      <summary className="grp">Điểm mia</summary>
      {files.map((f) => (
        <div key={f.name} className="lv has" title={f.name}>
          <input type="checkbox" checked={f.visible} aria-label={f.name} onChange={(e) => { const visible = e.target.checked; onChange((old) => old.map((x) => (x.name === f.name ? { ...x, visible } : x))); }} />
          <span className="ov-name">{f.name}</span>
          <span className="cnt">{f.points.length}</span>
          <button type="button" title="Đưa bản đồ tới các điểm này" aria-label={`Tới điểm của ${f.name}`} onClick={() => onLook(f)}>Tới</button>
          <button type="button" title="Gỡ file điểm" aria-label={`Gỡ file điểm ${f.name}`} onClick={() => onChange((old) => old.filter((x) => x.name !== f.name))}>✕</button>
        </div>
      ))}
    </details>
  );
}

export function SurveyForm({ onAdd, onDone }: { onAdd: (files: SurveyFile[]) => void; onDone: (text: string, bad: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  async function read(list: File[]) {
    setBusy(true);
    const files: SurveyFile[] = [], failed: string[] = [];
    for (const file of list) {
      try { files.push(await readSurvey(file.name, new Uint8Array(await file.arrayBuffer()))); }
      catch (e) { failed.push(`${file.name}: ${errorText(e)}`); }
    }
    setBusy(false);
    if (files.length) onAdd(files);
    const sum = (pick: (f: SurveyFile) => number) => files.reduce((n, f) => n + pick(f), 0), skipped = sum((f) => f.skipped);
    onDone([
      files.length ? `Đã nạp ${sum((f) => f.points.length)} điểm mia từ ${files.length} file.` : "Chưa nạp được điểm nào.",
      skipped ? `Bỏ qua ${skipped} dòng không có toạ độ đúng.` : "",
      failed.length ? `Không đọc được: ${failed.join("; ")}` : "",
    ].filter(Boolean).join(" "), failed.length > 0);
  }
  return (
    <>
      <p className="muted">Mỗi dòng gồm tên điểm, X, Y, độ cao, mã. Nhận file CSV, TXT và Excel (.xlsx), toạ độ VN-2000 cùng kinh tuyến trục với tờ bản đồ. File chỉ đọc trên máy, chưa lưu lên máy chủ.</p>
      <label>{busy ? "Đang đọc..." : "Chọn file điểm mia"}
        <input type="file" accept=".csv,.txt,.asc,.xlsx,.xls" multiple disabled={busy} onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; if (list.length) read(list); }} />
      </label>
    </>
  );
}
