"use client";

// Ốp bản đồ phụ như web-kkdk: hộp chọn file DGN, và mục "Bản đồ ốp" nằm đầu cột phân lớp.
import { useState } from "react";
import { errorText } from "../lib/api";
import { overlayLevels, setLevels, setLocked } from "../lib/kkdk/oplop.js";
import { loadOverlay, type Overlay } from "../lib/sheet-geo";

// hidden: level đang tắt trên bảng chung. File đang khoá giữ nguyên lớp của nó.
export type Overlays = { files: Overlay[]; hidden: Set<number> };
export const NO_OVERLAYS: Overlays = { files: [], hidden: new Set() };

// oplop.js sửa trực tiếp trên dữ liệu nên chép ra bản mới trước để React nhận thay đổi.
const copy = (o: Overlays): Overlays => ({ files: o.files.map((f) => ({ ...f, hidden: new Set(f.hidden) })), hidden: new Set(o.hidden) });
const levelsOf = (o: Overlays) => overlayLevels(o.files) as [number, string][];

export function switchLevels(old: Overlays, levels: number[], on: boolean): Overlays {
  const next = copy(old);
  setLevels(next.files, next.hidden, levels, on);
  return next;
}
export const switchAllLevels = (old: Overlays, on: boolean) => switchLevels(old, levelsOf(old).map(([level]) => level), on);

type Change = (update: (old: Overlays) => Overlays) => void;

export function OverlayBox({ value, onChange }: { value: Overlays; onChange: Change }) {
  if (!value.files.length) return null;
  function lock(name: string) {
    onChange((old) => {
      const next = copy(old);
      const file = next.files.find((f) => f.name === name)!;
      setLocked(file, !file.locked, next.hidden);
      return next;
    });
  }
  return (
    <details className="ov-box" open>
      <summary className="grp">Bản đồ ốp</summary>
      {value.files.map((o) => (
        <div key={o.name} className="lv has" title={o.name}>
          <input type="checkbox" checked={o.visible} aria-label={o.name} onChange={(e) => { const visible = e.target.checked; onChange((old) => ({ ...old, files: old.files.map((f) => (f.name === o.name ? { ...f, visible } : f)) })); }} />
          <span className="ov-name">{o.name}</span>
          <button type="button" aria-pressed={o.locked} title={o.locked ? "Đang khoá lớp của file này" : "Khoá lớp của file này"} aria-label={`Khoá lớp: ${o.name}`} onClick={() => lock(o.name)}>{o.locked ? "🔒" : "🔓"}</button>
          <button type="button" title="Gỡ bản đồ ốp" aria-label={`Gỡ bản đồ ốp: ${o.name}`} onClick={() => onChange((old) => ({ ...old, files: old.files.filter((f) => f.name !== o.name) }))}>✕</button>
        </div>
      ))}
      <details open>
        <summary className="grp">Lớp của bản đồ ốp</summary>
        {levelsOf(value).map(([level, name]) => (
          <div key={level} className="lv has" title={`Level ${level}`}>
            <input type="checkbox" checked={!value.hidden.has(level)} aria-label={name} onChange={(e) => { const on = e.target.checked; onChange((old) => switchLevels(old, [level], on)); }} />
            <span>{name}</span>
          </div>
        ))}
      </details>
    </details>
  );
}

// Hộp chọn file. Đọc xong thì đóng, lỗi từng file báo lên thanh trạng thái.
export function OverlayForm({ hidden, onChange, onDone }: { hidden: Set<number>; onChange: Change; onDone: (text: string, bad: boolean) => void }) {
  const [busy, setBusy] = useState("");
  async function add(files: File[]) {
    const failed: string[] = [];
    let added = 0;
    for (const file of files) {
      setBusy(file.name);
      try {
        const overlay = await loadOverlay(file.name, new Uint8Array(await file.arrayBuffer()), hidden);
        onChange((old) => ({ ...old, files: [...old.files.filter((f) => f.name !== file.name), overlay] }));
        added++;
      } catch (e) { failed.push(`${file.name}: ${errorText(e)}`); }
    }
    setBusy("");
    onDone(`Đã ốp ${added} bản đồ.${failed.length ? ` Không đọc được: ${failed.join("; ")}` : ""}`, failed.length > 0);
  }
  return (
    <>
      <p className="muted">File DGN chỉ đọc trên máy, không lưu lên máy chủ. Bảng lớp của bản đồ ốp nằm ở cột phải.</p>
      <label>{busy ? `Đang đọc ${busy}...` : "Chọn file DGN"}
        <input type="file" accept=".dgn" multiple disabled={!!busy} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) add(files); }} />
      </label>
    </>
  );
}
