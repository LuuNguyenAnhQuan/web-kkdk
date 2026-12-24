"use client";

// Hộp thoại và ô chọn dùng chung của trang nối vẽ.
import { useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api";
import { notify } from "../toast";

export function Box({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dlg nv-dlg" aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      {children}
      {/* Đứng cuối để mở hộp là con trỏ vào ô nhập đầu tiên. */}
      <button type="button" className="dlg-x" aria-label="Đóng" title="Đóng (Esc)" onClick={() => ref.current?.close()}>×</button>
    </dialog>
  );
}

export function Row({ label, error, children }: { label: string; error?: string; children: React.ReactElement<{ id?: string }> }) {
  const id = children.props.id;
  return <div className="nv-row"><label htmlFor={id}>{label}</label>{children}{error && <span className="err" role="alert">{error}</span>}</div>;
}

export function Foot({ ok, busy, disabled, onCancel }: { ok: string; busy?: boolean; disabled?: boolean; onCancel: () => void }) {
  return (
    <div className="row end">
      <button type="button" onClick={onCancel} disabled={busy}>Huỷ</button>
      <button className="primary" disabled={busy || disabled}>{busy ? "Đang xử lý..." : ok}</button>
    </div>
  );
}

// 34 tỉnh, thành phố và các xã, phường, đặc khu của từng nơi.
type Units = Record<string, string[]>;
let units: Promise<Units> | null = null;

export function CommunePicker({ tinh, xa, onChange }: { tinh: string; xa: string; onChange: (tinh: string, xa: string) => void }) {
  const [all, setAll] = useState<Units>({});
  useEffect(() => {
    units ??= fetch("/don-vi.json").then((r) => { if (!r.ok) throw new Error("Không tải được danh sách tỉnh, xã."); return r.json(); });
    units.then(setAll).catch((e) => { units = null; notify(errorText(e)); });
  }, []);
  return (
    <>
      <Row label="Tỉnh, thành phố">
        <select id="nv-tinh" value={all[tinh] ? tinh : ""} onChange={(e) => onChange(e.target.value, "")} required>
          <option value="" disabled>Chọn tỉnh</option>
          {Object.keys(all).map((t) => <option key={t}>{t}</option>)}
        </select>
      </Row>
      <Row label="Xã, phường">
        <select id="nv-xa" value={all[tinh]?.includes(xa) ? xa : ""} onChange={(e) => onChange(tinh, e.target.value)} disabled={!all[tinh]} required>
          <option value="" disabled>Chọn xã</option>
          {all[tinh]?.map((x) => <option key={x}>{x}</option>)}
        </select>
      </Row>
    </>
  );
}

export const sizeText = (bytes: number) => {
  const mb = bytes / 1024 / 1024;
  if (mb < 0.1) return `${Math.ceil(bytes / 1024)} KB`;
  return mb >= 1024 ? `${(mb / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} GB` : `${mb.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
};
