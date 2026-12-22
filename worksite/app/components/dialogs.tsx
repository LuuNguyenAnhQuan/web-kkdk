"use client";

import { useEffect, useRef, useState } from "react";
import { type Account, type LogEntry, type SheetInfo } from "../data/sample";
import { errorText } from "../lib/api";
import { csvLine, downloadCsv } from "../lib/report";
import { login } from "../lib/session";
import type { UploadInput } from "../lib/work-data";
import type { Level } from "./layers-panel";
import { notify } from "./toast";

// Hộp thoại dùng <dialog> của trình duyệt. Nội dung chỉ dựng khi mở nên mỗi lần mở là form mới.
type ModalProps = { open: boolean; onClose: () => void; title: string; wide?: boolean; children: React.ReactNode };

export function Modal({ open, onClose, title, wide, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`dlg${wide ? " wide" : ""}`} onClose={onClose}>
      <button type="button" className="dlg-x" aria-label="Đóng" title="Đóng (Esc)" onClick={onClose}>×</button>
      <h2>{title}</h2>
      {open && children}
    </dialog>
  );
}

const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

// Chọn đơn vị hành chính: Tỉnh, Xã, Tờ.
export function UnitDialog({ open, onClose, sheets: SHEETS, onOpenSheet }: { open: boolean; onClose: () => void; sheets: SheetInfo[]; onOpenSheet: (s: SheetInfo) => void }) {
  // Lựa chọn không còn trong danh sách (vừa nạp hoặc ẩn tờ) thì lấy mục đầu.
  const [tinhPick, setTinh] = useState("");
  const [maPick, setMaXa] = useState("");
  const [toPick, setTo] = useState("");
  const provinces = [...new Set(SHEETS.map((s) => s.tinh))];
  const tinh = provinces.includes(tinhPick) ? tinhPick : provinces[0] ?? "";
  const communes = [...new Map(SHEETS.filter((s) => s.tinh === tinh).map((s) => [s.maXa, s.tenXa]))];
  const maXa = communes.some(([ma]) => ma === maPick) ? maPick : communes[0]?.[0] ?? "";
  const sheets = SHEETS.filter((s) => s.tinh === tinh && s.maXa === maXa);
  const to = sheets.some((s) => s.to === toPick) ? toPick : sheets[0]?.to ?? "";
  const chosen = sheets.find((s) => s.to === to);

  return (
    <Modal open={open} onClose={onClose} title="Chọn đơn vị hành chính">
      <div className="two">
        <label>Tỉnh / Thành phố
          <select value={tinh} onChange={(e) => setTinh(e.target.value)}>{provinces.map((p) => <option key={p}>{p}</option>)}</select>
        </label>
        <label>Xã / Phường
          <select value={maXa} onChange={(e) => setMaXa(e.target.value)}>{communes.map(([ma, ten]) => <option key={ma} value={ma}>{`${ten} (${ma})`}</option>)}</select>
        </label>
      </div>
      <label>Tờ bản đồ
        <select value={to} onChange={(e) => setTo(e.target.value)}>{sheets.map((s) => <option key={s.to} value={s.to}>{`Tờ ${s.to} (${s.dgn})`}</option>)}</select>
      </label>
      <div className="row end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="button" className="primary" disabled={!chosen} onClick={() => { if (chosen) onOpenSheet(chosen); onClose(); }}>Mở bản đồ</button>
      </div>
    </Modal>
  );
}

// Quản lý bản đồ: danh sách tờ đã nạp.
export function MapsDialog({ open, onClose, account, accounts, sheets, onOpenSheet, onDelete }: { open: boolean; onClose: () => void; account: Account; accounts: Account[]; sheets: SheetInfo[]; onOpenSheet: (s: SheetInfo) => void; onDelete: (s: SheetInfo) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Quản lý bản đồ" wide>
      <table>
        <thead><tr><th>Tỉnh</th><th>Xã</th><th>Tờ</th><th>File DGN</th><th>Người nạp</th><th>Ngày nạp</th><th /></tr></thead>
        <tbody>
          {sheets.map((s) => (
            <tr key={`${s.maXa}-${s.to}`}>
              <td>{s.tinh}</td><td>{`${s.tenXa} (${s.maXa})`}</td><td>{s.to}</td><td>{s.dgn}</td><td>{accounts.find((a) => a.username === s.uploadedBy)?.name ?? s.uploadedBy}</td><td>{formatTime(s.uploadedAt)}</td>
              <td>
                <button type="button" onClick={() => { onOpenSheet(s); onClose(); }}>Mở</button>{" "}
                {account.role === "admin" && <button type="button" onClick={() => onDelete(s)}>Xoá</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row end"><button type="button" onClick={onClose}>Đóng</button></div>
    </Modal>
  );
}

// Nạp tờ BĐĐC: đọc DGN và GTP ngay trong trình duyệt, rồi lưu cả hai file và thuộc tính từ nhãn lên máy chủ.
// Số tờ và level nhãn quy chủ tự nhận từ file. Mã xã, tên xã lấy từ GTP nếu có.
export function UploadDialog({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (input: UploadInput) => Promise<void> }) {
  const [dgn, setDgn] = useState<File | null>(null);
  const [gtp, setGtp] = useState<File | null>(null);
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Nạp tờ BĐĐC">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const field = (name: string) => String(f.get(name) ?? "").trim();
          setError(""); setBusy(true);
          try {
            await onSubmit({ tinh: field("tinh"), maXa: field("maXa"), tenXa: field("tenXa"), dgn: dgn!, gtp });
            onClose();
          } catch (err) { setError(errorText(err)); }
          finally { setBusy(false); }
        }}
      >
        <label>File DGN (V8)<input type="file" accept=".dgn" required onChange={(e) => setDgn(e.target.files?.[0] ?? null)} /></label>
        <label>File GTP (nếu có)<input type="file" accept=".gtp" onChange={(e) => setGtp(e.target.files?.[0] ?? null)} /></label>
        <label>Mã xã<input name="maXa" pattern="[0-9A-Za-z]{1,20}" placeholder="Để trống nếu có GTP" /></label>
        <label>Tên xã, phường<input name="tenXa" maxLength={100} placeholder="Để trống nếu có GTP" /></label>
        <label>Tỉnh, thành phố<input name="tinh" maxLength={100} required /></label>
        <p className="muted small">Số tờ và level nhãn quy chủ tự nhận từ file. Không có GTP thì diện tích lấy theo hình vẽ và phải nhập mã xã. Nhập sai mã xã sẽ lưu thành một tờ khác.</p>
        <p className="err" role="alert">{error}</p>
        <div className="row end">
          <button type="button" onClick={onClose}>Huỷ</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Đang đọc và lưu..." : "Nạp"}</button>
        </div>
      </form>
    </Modal>
  );
}

// Dòng CSV của nhật ký kê khai.
export function logCsv(log: LogEntry[], accounts: Account[]) {
  const nameOf = (u: string) => accounts.find((a) => a.username === u)?.name ?? u;
  const action = { khai: "Kê khai", duyet: "Duyệt", tuchoi: "Trả lại" };
  const rows = log.map((l) => [l.no, nameOf(l.by), action[l.action], new Date(l.at).toLocaleDateString("vi-VN"), new Date(l.at).toLocaleTimeString("vi-VN"), l.note ?? ""]);
  return [["Thửa", "Người thực hiện", "Thao tác", "Ngày", "Giờ", "Ghi chú"], ...rows].map(csvLine).join("\r\n");
}

// Xuất lịch sử kê khai: toàn bộ, hoặc chỉ thửa bị từ 2 tài khoản trở lên sửa.
export function LogDialog({ open, onClose, sheet, log, accounts, onDone }: { open: boolean; onClose: () => void; sheet: string; log: LogEntry[]; accounts: Account[]; onDone: (message: string) => void }) {
  const [mode, setMode] = useState<"multi" | "all">("multi");
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };

  function exportLog() {
    let rows = log;
    if (mode === "multi") {
      const editors = new Map<number, Set<string>>();
      for (const l of log) if (l.action === "khai") editors.set(l.no, (editors.get(l.no) ?? new Set()).add(l.by));
      rows = log.filter((l) => (editors.get(l.no)?.size ?? 0) >= 2);
    }
    if (!rows.length) return setError(mode === "multi" ? "Tờ này chưa có thửa nào bị từ 2 tài khoản sửa." : "Tờ này chưa có lần kê khai nào.");
    downloadCsv(`log_${mode === "multi" ? "sua_nhieu_lan" : "toan_bo"}_to${sheet}.csv`, logCsv(rows, accounts));
    onDone(`Đã xuất log ${rows.length} dòng.`);
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title="Xuất lịch sử kê khai">
      <label className="pick"><input type="radio" checked={mode === "multi"} onChange={() => setMode("multi")} /> Log sửa kê khai nhiều lần</label>
      <label className="pick"><input type="radio" checked={mode === "all"} onChange={() => setMode("all")} /> Toàn bộ log kê khai</label>
      <p className="err" role="alert">{error}</p>
      <div className="row end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="button" className="primary" onClick={exportLog}>Tải CSV</button>
      </div>
    </Modal>
  );
}

// Xuất bản đồ kê khai ra bản sao DGN.
export function ExportDialog({ open, onClose, levels, onExport }: { open: boolean; onClose: () => void; levels: Level[]; onExport: (level: number, withLog: boolean, onlyApproved: boolean) => Promise<void> }) {
  const [level, setLevel] = useState(60);
  const [withLog, setWithLog] = useState(true);
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const free = levels.filter((l) => !l.count && l.id >= 1 && l.id <= 63);
  const choices = free.some((l) => l.id === 60) ? free : [...free, levels.find((l) => l.id === 60) ?? { id: 60, name: "Level 60", count: 0 }];
  return (
    <Modal open={open} onClose={onClose} title="Xuất bản đồ kê khai">
      <label>Level lưu nhãn chủ
        <select value={level} onChange={(e) => setLevel(Number(e.target.value))}>{choices.map((l) => <option key={l.id} value={l.id}>{l.name}{l.count ? ` (đã có ${l.count} phần tử)` : ""}</option>)}</select>
      </label>
      <label className="pick"><input type="checkbox" checked={onlyApproved} onChange={(e) => setOnlyApproved(e.target.checked)} /> Chỉ đặt nhãn cho thửa đã duyệt</label>
      <label className="pick"><input type="checkbox" checked={withLog} onChange={(e) => setWithLog(e.target.checked)} /> Kèm toàn bộ log kê khai (CSV)</label>
      <p>Bản xuất có ranh của các thửa tách, gộp đã duyệt và nhãn chủ mới ở level đã chọn. Nhãn cũ giữ nguyên.</p>
      <div className="row end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="button" className="primary" disabled={busy} onClick={async () => { setBusy(true); await onExport(level, withLog, onlyApproved); setBusy(false); onClose(); }}>{busy ? "Đang ghi..." : "Xuất DGN"}</button>
      </div>
    </Modal>
  );
}

// Đăng nhập tài khoản khác.
export function SwitchDialog({ open, onClose, onSwitch }: { open: boolean; onClose: () => void; onSwitch: (account: Account) => void }) {
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };
  return (
    <Modal open={open} onClose={onClose} title="Đăng nhập tài khoản khác">
      <form onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try { onSwitch(await login(String(f.get("user")).trim().toLowerCase(), String(f.get("password")))); }
        catch (err) { setError(errorText(err)); }
      }}>
        <label>Tên đăng nhập<input name="user" autoComplete="username" required /></label>
        <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
        <p className="err" role="alert">{error}</p>
        <div className="row end">
          <button type="button" onClick={onClose}>Huỷ</button>
          <button type="submit" className="primary">Đăng nhập</button>
        </div>
      </form>
    </Modal>
  );
}

