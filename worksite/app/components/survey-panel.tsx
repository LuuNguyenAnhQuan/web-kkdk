"use client";

// Điểm mia đi đo về: mục "Điểm mia" ở đầu cột phân lớp.
import { useState } from "react";
import type { SurveyGroup } from "../lib/survey";
import type { SurveyShow } from "../lib/survey-dgn";
import type { StoredSurvey } from "../lib/work-data";
import { notify } from "./toast";

type BoxProps = {
  files: StoredSurvey[]; shown: Set<number>;
  canRemove: (file: StoredSurvey) => boolean;
  onToggle: (id: number, on: boolean) => void; onLook: (id: number) => void; onRemove: (file: StoredSurvey) => void;
  show: SurveyShow; onShow: (show: SurveyShow) => void;
  hasPoints: boolean; groups: SurveyGroup[]; off: Set<string>; onGroup: (keys: string[], on: boolean) => void;
  onFind: (name: string) => boolean;
};

const LABELS: ["name" | "height" | "code", string][] = [["name", "Số hiệu"], ["height", "Độ cao"], ["code", "Mã"]];
const SIZES = [0.2, 0.3, 0.5, 1, 1.5, 2];

export function SurveyBox({ files, shown, canRemove, onToggle, onLook, onRemove, show, onShow, hasPoints, groups, off, onGroup, onFind }: BoxProps) {
  const [name, setName] = useState("");
  if (!files.length) return null;
  const keys = groups.map((g) => g.key);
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
      {hasPoints && <>
        <div className="sv-show">
          {LABELS.map(([key, label]) => <button key={key} type="button" aria-pressed={show[key]} onClick={() => onShow({ ...show, [key]: !show[key] })}>{label}</button>)}
          <select value={show.size} aria-label="Cỡ chữ điểm đo" title="Cỡ chữ và dấu cộng, tính bằng mét ngoài thực địa. V8i phun cỡ 0,5 m" onChange={(e) => onShow({ ...show, size: Number(e.target.value) })}>
            {SIZES.map((s) => <option key={s} value={s}>{String(s).replace(".", ",")} m</option>)}
          </select>
        </div>
        <form className="sv-show" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !onFind(name.trim())) notify(`Không có điểm ${name.trim()} trong các điểm đang hiện.`); }}>
          <input value={name} aria-label="Tìm điểm theo số hiệu" placeholder="Tìm số hiệu, ví dụ nha13" onChange={(e) => setName(e.target.value)} />
          <button type="submit">Tìm</button>
        </form>
        {groups.length > 1 && (
          <details className="sv-groups">
            <summary>Lọc điểm{off.size ? `, đang ẩn ${groups.filter((g) => off.has(g.key)).length} nhóm` : ""}</summary>
            <div className="sv-show">
              <button type="button" onClick={() => onGroup(keys, true)}>Hiện hết</button>
              <button type="button" onClick={() => onGroup(keys, false)}>Ẩn hết</button>
            </div>
            {groups.map((g) => (
              <label key={g.key} className="lv has">
                <input type="checkbox" checked={!off.has(g.key)} onChange={(e) => onGroup([g.key], e.target.checked)} />
                <span>{g.label}</span><span className="cnt">{g.count}</span>
              </label>
            ))}
          </details>
        )}
      </>}
    </details>
  );
}
