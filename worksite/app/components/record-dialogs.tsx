"use client";

// Hộp thoại về dữ liệu đã lưu: lịch sử sửa thửa, thửa đã xoá, đổi mật khẩu.
import { useEffect, useState } from "react";
import { REG_LABEL, type Parcel, type RegType } from "../data/sample";
import { api, errorText } from "../lib/api";
import { Modal } from "./dialogs";
import { notify } from "./toast";

type Row = { field: string; field_label: string; old_value: string | null; new_value: string | null; at: number; kind: string; by_name: string };

// Giá trị hiện cho người đọc.
function show(row: Row, value: string | null) {
  if (!value) return "—";
  if (row.field === "reg_type") return REG_LABEL[value as RegType] ?? value;
  if (row.field === "review") return value === "da" ? "Chờ duyệt" : value.startsWith("duyet") ? "Đã duyệt" : value.replace("tuchoi", "Trả lại");
  return value;
}

export function HistoryDialog({ no, sheet, onClose }: { no: number | null; sheet: string | null; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    if (no === null || !sheet) return;
    let current = true;
    setRows(null);
    api<{ history: Row[] }>("GET", `/api/parcels/${encodeURIComponent(sheet)}/${no}/history`)
      .then((r) => { if (current) setRows(r.history); })
      .catch((e) => { notify(errorText(e)); if (current) setRows([]); });
    return () => { current = false; };
  }, [no, sheet]);

  return (
    <Modal open={no !== null} onClose={onClose} title={`Lịch sử sửa thửa ${no ?? ""}`} wide>
      <table>
        <thead><tr><th>Thời gian</th><th>Người làm</th><th>Mục</th><th>Giá trị cũ</th><th>Giá trị mới</th></tr></thead>
        <tbody>
          {rows?.map((r, i) => (
            <tr key={i}>
              <td>{new Date(r.at).toLocaleString("vi-VN")}</td>
              <td>{r.by_name}</td>
              <td>{r.field_label}</td>
              {/* Dòng biến động lưu bản chụp cả thửa ở giá trị cũ nên không hiện. */}
              <td>{r.field === "bd" ? "—" : show(r, r.old_value)}</td>
              <td>{show(r, r.new_value)}</td>
            </tr>
          ))}
          {!rows?.length && <tr><td colSpan={5}>{rows ? "Chưa có lần sửa nào." : "Đang tải..."}</td></tr>}
        </tbody>
      </table>
      <div className="row end"><button type="button" onClick={onClose}>Đóng</button></div>
    </Modal>
  );
}

export function DeletedDialog({ open, parcels, onRestore, onClose }: { open: boolean; parcels: Parcel[]; onRestore: (no: number) => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Thửa đã xoá">
      <table>
        <thead><tr><th>Thửa</th><th>Chủ sử dụng</th><th>Diện tích (m²)</th><th /></tr></thead>
        <tbody>
          {parcels.map((p) => (
            <tr key={p.no}>
              <td>{p.no}</td><td>{p.owner}</td><td>{p.area.toFixed(1)}</td>
              <td><button type="button" onClick={() => onRestore(p.no)}>Khôi phục</button></td>
            </tr>
          ))}
          {parcels.length === 0 && <tr><td colSpan={4}>Tờ này không có thửa nào đã xoá.</td></tr>}
        </tbody>
      </table>
      <div className="row end"><button type="button" onClick={onClose}>Đóng</button></div>
    </Modal>
  );
}

function PasswordForm({ onDone, onClose }: { onDone: (message: string) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  const fail = (text: string) => { setError(text); notify(text); };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password"));
    if (password.length < 10) return fail("Mật khẩu mới ít nhất 10 ký tự.");
    if (password !== String(f.get("again"))) return fail("Hai lần nhập mật khẩu mới không giống nhau.");
    try {
      await api("POST", "/api/password", { old: String(f.get("old")), password });
      onDone("Đã đổi mật khẩu. Các thiết bị khác phải đăng nhập lại.");
      onClose();
    } catch (err) { fail(errorText(err)); }
  }

  return (
    <form onSubmit={submit}>
      <label>Mật khẩu hiện tại<input name="old" type="password" autoComplete="current-password" required /></label>
      <label>Mật khẩu mới<input name="password" type="password" autoComplete="new-password" required /></label>
      <label>Nhập lại mật khẩu mới<input name="again" type="password" autoComplete="new-password" required /></label>
      <p className="err" role="alert">{error}</p>
      <div className="row end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="submit" className="primary">Đổi mật khẩu</button>
      </div>
    </form>
  );
}

export function PasswordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (message: string) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Đổi mật khẩu">
      {open && <PasswordForm onDone={onDone} onClose={onClose} />}
    </Modal>
  );
}
