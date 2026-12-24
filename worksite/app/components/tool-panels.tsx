"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { REG_LABEL, STATUS_LABEL, canReview, type Account, type Parcel, type RegType } from "../data/sample";
import type { ParcelEdit } from "../lib/work-data";
import { ReasonPicker } from "./reason-picker";
import { notify } from "./toast";

// Các bảng nhỏ nổi trên bản đồ: ghi chú thửa, tách thửa, gộp thửa, ảnh vệ tinh.

type TipProps = {
  sheet: string;
  parcel: Parcel;
  at: { x: number; y: number };
  account: Account;
  editable: boolean; // được sửa và quét giấy tờ cho thửa này
  onSave: (change: ParcelEdit, version: number | undefined) => Promise<boolean>;
  onDirty: (dirty: boolean) => void; // báo đang có sửa chưa lưu trên thẻ
  onScan: (kind: "cardScan" | "gcnScan") => void;
  onClose: () => void;
  onHistory: () => void;
  onReview: (decision: "duyet" | "tuchoi", note: string) => void;
};

const FIELDS: [Exclude<keyof ParcelEdit, "regType">, string, number][] = [
  ["owner", "Chủ sử dụng", 500], ["ownerId", "Số định danh", 20], ["phone", "Số điện thoại", 20], ["landUse", "Loại đất", 60], ["address", "Địa chỉ", 500],
];

// Sửa thuộc tính ngay trên thẻ. Chỉ gửi trường đã đổi.
function TipForm({ parcel: p, onSave, onDirty, onDone }: { parcel: Parcel; onSave: TipProps["onSave"]; onDirty: TipProps["onDirty"]; onDone: () => void }) {
  const [draft, setDraft] = useState<ParcelEdit>({});
  const [busy, setBusy] = useState(false);
  const seen = useRef(p.version);
  const dirty = Object.keys(draft).length > 0;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const value = { ...p, ...draft };

  function set(change: ParcelEdit) {
    if (!dirty) seen.current = p.version;
    setDraft((old) => {
      const next = { ...old, ...change };
      for (const key of Object.keys(next) as (keyof ParcelEdit)[]) if (next[key] === p[key]) delete next[key];
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!dirty) return onDone();
    setBusy(true);
    const ok = await onSave(draft, seen.current);
    setBusy(false);
    if (ok) onDone();
  }

  return (
    <form className="tip-form" onSubmit={submit}>
      {FIELDS.map(([key, label, max], i) => (
        <label key={key}>{label}
          <input value={value[key]} maxLength={max} autoFocus={i === 0} list={key === "landUse" ? "land-use-list" : undefined} onChange={(e) => set({ [key]: e.target.value })} />
        </label>
      ))}
      <label>Cấp giấy
        <select value={value.regType} onChange={(e) => set({ regType: e.target.value as RegType })}>
          <option value="">Chưa chọn</option>
          <option value="moi">{REG_LABEL.moi}</option>
          <option value="doi">{REG_LABEL.doi}</option>
        </select>
      </label>
      <div className="row">
        <button type="submit" className="primary" disabled={busy} title="Enter hoặc Ctrl+S">{busy ? "Đang lưu..." : "Lưu"}</button>
        <button type="button" disabled={busy} onClick={onDone}>Huỷ</button>
      </div>
    </form>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return <div><b>{label}: </b>{value || "—"}</div>;
}

// Ghi chú hiện khi bấm vào một thửa. Người kiểm duyệt duyệt hoặc trả lại ngay tại đây.
export function ParcelTip({ sheet, parcel: p, at, account, editable, onSave, onDirty, onScan, onClose, onHistory, onReview }: TipProps) {
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  // Đặt bảng ngay dưới chỗ bấm, đẩy lên khi sắp tràn khỏi bản đồ (chiều cao thay đổi theo nội dung).
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    el.style.top = `${Math.max(4, Math.min(at.y + 14, el.parentElement!.clientHeight - el.offsetHeight - 4))}px`;
  });
  const reviewable = canReview(account.role) && p.status === "da";
  const reopenable = canReview(account.role) && p.status === "duyet";
  function reopen() {
    if (!note.trim()) return notify("Nhập lý do trước khi mở lại.");
    if (confirm(`Mở lại thửa ${p.no} để sửa? Thửa chuyển sang "Trả lại".`)) onReview("tuchoi", note.trim());
  }
  return (
    <div ref={box} className="tip" style={{ left: `clamp(4px, ${at.x - 135}px, calc(100% - 282px))` }} role="status">
      <button type="button" className="tip-close" onClick={onClose} aria-label="Đóng">✕</button>
      <h2>Thửa {p.no}, tờ {sheet}</h2>
      {editing && <TipForm parcel={p} onSave={onSave} onDirty={onDirty} onDone={() => setEditing(false)} />}
      {!editing && <>
      <Line label="Chủ sử dụng" value={p.owner} />
      <Line label="Số định danh" value={p.ownerId} />
      <Line label="Số điện thoại" value={p.phone} />
      <Line label="Cấp giấy" value={REG_LABEL[p.regType]} />
      <Line label="Người kê khai" value={p.declaredName} />
      <Line label="Địa chỉ" value={p.address} />
      <Line label="Loại đất" value={p.landUse} />
      <Line label="Diện tích" value={`${p.area.toFixed(1)} m²`} />
      <Line label="Nguồn" value={p.source === "sua" ? "Đã sửa" : "Nhãn"} />
      <Line label="Trạng thái" value={STATUS_LABEL[p.status]} />
      {p.status === "tuchoi" && p.note && <div className="returned-note">Lý do trả lại: {p.note}</div>}
      <div className="tip-actions">
        {editable && <button type="button" className="primary" onClick={() => setEditing(true)}>Sửa</button>}
        {editable && <button type="button" onClick={() => onScan("cardScan")}>Quét CCCD</button>}
        {editable && <button type="button" onClick={() => onScan("gcnScan")}>Quét GCN</button>}
        <button type="button" onClick={onHistory}>Lịch sử sửa</button>
      </div>
      {reopenable && (
        <div className="tip-review">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Lý do mở lại (bắt buộc)" aria-label="Lý do mở lại" />
          <div className="row">
            <button type="button" aria-disabled={!note.trim()} onClick={reopen}>Mở lại</button>
          </div>
        </div>
      )}
      {reviewable && (
        <div className="tip-review">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Lý do (bắt buộc khi trả lại)" aria-label="Lý do trả lại" />
          <ReasonPicker value={note} onChange={setNote} />
          <div className="row">
            <button type="button" className="primary" onClick={() => onReview("duyet", "")}>Duyệt</button>
            <button type="button" aria-disabled={!note.trim()} onClick={() => note.trim() ? onReview("tuchoi", note.trim()) : notify("Nhập lý do trước khi trả lại.")}>Trả lại</button>
          </div>
        </div>
      )}
      </>}
    </div>
  );
}

// Thanh nút nhanh ở góc trên bên phải bản đồ.
type QuickProps = { tool: string | null; satellite: boolean; landUse: boolean; onSplit: () => void; onMerge: () => void; onMeasure: () => void; onDraw: () => void; onSatellite: () => void; onLandUse: () => void };
export function QuickBar({ tool, satellite, landUse, onSplit, onMerge, onMeasure, onDraw, onSatellite, onLandUse }: QuickProps) {
  return (
    <div className="quick" role="toolbar" aria-label="Công cụ nhanh">
      <button type="button" aria-pressed={tool === "tach"} onClick={onSplit} title="Tách thửa">Tách</button>
      <button type="button" aria-pressed={tool === "gop"} onClick={onMerge} title="Gộp thửa">Gộp</button>
      <button type="button" aria-pressed={tool === "ve"} onClick={onDraw} title="Nối điểm mia thành thửa mới hoặc nét vẽ (phím V)">Vẽ</button>
      <button type="button" aria-pressed={tool === "do"} onClick={onMeasure} title="Đo khoảng cách, diện tích, góc (phím M)">Đo</button>
      <button type="button" aria-pressed={satellite} onClick={onSatellite} title="Bật, tắt ảnh vệ tinh">Vệ tinh</button>
      <button type="button" aria-pressed={landUse} onClick={onLandUse} title="Tô màu thửa theo loại đất">Loại đất</button>
    </div>
  );
}

const SNAP_MODES = [["auto", "Tự động (nhiều kiểu)"], ["key", "Đỉnh (Keypoint)"], ["near", "Gần nhất (Nearest)"], ["mid", "Trung điểm (Midpoint)"], ["inter", "Giao điểm (Intersection)"], ["perp", "Vuông góc (Perpendicular)"], ["off", "Không bắt điểm"]];

export function SnapPicker({ value, onChange }: { value: string; onChange: (mode: string) => void }) {
  return (
    <label>Bắt điểm
      <select value={value} onChange={(e) => onChange(e.target.value)}>{SNAP_MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </label>
  );
}

type SplitProps = { snap: string; onSnap: (mode: string) => void; info: string; points: number; canPreview: boolean; canSave: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; onPreview: () => void; onSave: () => void; onClose: () => void };

// Tách thửa: chọn thửa, bấm các điểm trên bản đồ để vẽ đường cắt thò ra ngoài hai đầu ranh, xem trước rồi lưu.
// Bấm vào mảnh xem trước để chọn mảnh giữ số cũ. Tính toán nằm ở kkdk-app, bảng chỉ hiện trạng thái.
export function SplitPanel({ snap, onSnap, info, points, canPreview, canSave, canRedo, onUndo, onRedo, onPreview, onSave, onClose }: SplitProps) {
  return (
    <section className="tool">
      <h2>Tách thửa</h2>
      <p className="muted">{info}</p>
      <p className="muted small">Bấm vào bản đồ để thêm điểm cắt. Ô vuông vàng là điểm sẽ bắt được. Đường cắt có {points} điểm. Giữ Shift để cắt thẳng hoặc vuông góc. Ctrl+Z hoàn tác, Ctrl+Y làm lại, Enter lưu, Esc huỷ.</p>
      <SnapPicker value={snap} onChange={onSnap} />
      <div className="row">
        <button type="button" disabled={points === 0} onClick={onUndo}>Hoàn tác</button>
        <button type="button" disabled={!canRedo} onClick={onRedo}>Làm lại</button>
        <button type="button" aria-disabled={!canPreview} onClick={() => canPreview ? onPreview() : notify(points < 2 ? "Cần ít nhất 2 điểm trên đường cắt." : "Chưa chọn thửa cần tách.")}>Xem trước</button>
        <button type="button" aria-disabled={!canSave} onClick={() => canSave ? onSave() : notify("Đường cắt chưa cắt qua hết thửa.")}>Lưu</button>
        <button type="button" onClick={onClose}>Huỷ</button>
      </div>
    </section>
  );
}

type MergeProps = { info: string; canSave: boolean; onSave: () => void; onClose: () => void };

// Gộp thửa: bấm nhiều thửa chung cạnh trên bản đồ để chọn, ranh gộp tự hiện, rồi lưu.
export function MergePanel({ info, canSave, onSave, onClose }: MergeProps) {
  return (
    <section className="tool">
      <h2>Gộp thửa</h2>
      <p className="muted">{info}</p>
      <p className="muted small">Chọn từ 2 thửa chung cạnh là thấy ranh gộp. Enter lưu, Esc huỷ.</p>
      <div className="row">
        <button type="button" aria-disabled={!canSave} onClick={() => canSave ? onSave() : notify("Chọn ít nhất 2 thửa chung cạnh để gộp.")}>Lưu</button>
        <button type="button" onClick={onClose}>Huỷ</button>
      </div>
    </section>
  );
}

export type SatelliteState = { on: boolean; meridian: string; opacity: number };
export const validMeridian = (v: string) => Number(v) >= 100 && Number(v) <= 112;

// Ảnh vệ tinh Google lót dưới bản đồ. Cần kinh tuyến trục VN-2000 của tỉnh để đặt ảnh đúng chỗ.
export function SatellitePanel({ value, onChange, onClose }: { value: SatelliteState; onChange: (next: SatelliteState) => void; onClose: () => void }) {
  const valid = validMeridian(value.meridian);
  return (
    <section className="tool">
      <h2>Ảnh vệ tinh Google</h2>
      <label>Kinh tuyến trục (°)<input type="number" min={100} max={112} step="any" placeholder="Ví dụ 107.75" value={value.meridian} onChange={(e) => onChange({ ...value, meridian: e.target.value })} /></label>
      <button type="button" aria-pressed={value.on} aria-disabled={!valid} onClick={() => valid ? onChange({ ...value, on: !value.on }) : notify("Nhập kinh tuyến trục từ 100 đến 112 trước khi bật ảnh.")}>{value.on && valid ? "Ảnh vệ tinh: Bật" : "Ảnh vệ tinh: Tắt"}</button>
      <label>Độ đậm ảnh<input type="range" min={10} max={100} value={value.opacity} onChange={(e) => onChange({ ...value, opacity: Number(e.target.value) })} /></label>
      <p className="muted small">Nhập kinh tuyến trục của tỉnh rồi bật. Ảnh lệch nhiều thường là do nhập sai kinh tuyến. Đóng bảng này ảnh vẫn giữ.</p>
      <button type="button" onClick={onClose}>Đóng</button>
    </section>
  );
}
