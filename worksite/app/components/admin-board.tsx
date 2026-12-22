"use client";

import { useEffect, useState } from "react";
import { ROLE_LABEL, STATUS_LABEL, type Account, type Role } from "../data/sample";
import { api, errorText } from "../lib/api";
import { downloadCsv } from "../lib/report";
import type { WorkData } from "../lib/work-data";
import { logCsv } from "./dialogs";
import { notify } from "./toast";

const ROLES = Object.keys(ROLE_LABEL) as Role[];
const ACTION_LABEL = { khai: "kê khai", duyet: "duyệt", tuchoi: "trả lại" } as const;
const formatTime = (time: string | number) => new Date(time).toLocaleString("vi-VN");

type Upload = { id: number; sheet: string; ten_xa: string; tinh: string; dgn_name: string; gtp_name: string; uploaded_at: number; deleted: number; uploaded_by: string; uploaded_by_name: string; uploaded_by_role: Role };
type Audit = { at: number; action: string; detail: string | null; username: string | null; display_name: string | null };

type Tab = "overview" | "accounts" | "sheets" | "log";
type Props = {
  me: Account;
  accounts: Account[];
  reloadAccounts: () => Promise<void>;
  data: WorkData;
  initialTab?: Tab;
  onMessage: (text: string, bad?: boolean) => void;
  onClose?: () => void; // không truyền: bảng là trang chính, không có nút đóng
};

// Bảng của quản trị: tổng quan hệ thống, quản lý tài khoản, nhật ký thao tác.
export function AdminBoard({ me, accounts, reloadAccounts, data, onMessage, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [logUser, setLogUser] = useState("");
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };
  const [resetFor, setResetFor] = useState<string | null>(null); // tài khoản đang đặt lại mật khẩu
  const [newPassword, setNewPassword] = useState("");
  const [form, setForm] = useState({ username: "", name: "", role: "nhap" as Role, password: "" });

  const [uploads, setUploads] = useState<Upload[]>([]);
  const [logKind, setLogKind] = useState<"declare" | "system">("declare");
  const [audit, setAudit] = useState<Audit[]>([]);

  // Mọi lần nạp bản đồ, kể cả bản cũ và bản đã ẩn.
  useEffect(() => {
    if (tab !== "sheets") return;
    api<{ uploads: Upload[] }>("GET", "/api/map-uploads").then((r) => setUploads(r.uploads)).catch((e) => notify(errorText(e)));
  }, [tab, data.sheets]);
  useEffect(() => {
    if (tab !== "log" || logKind !== "system") return;
    api<{ audit: Audit[] }>("GET", `/api/audit?limit=300&user=${encodeURIComponent(logUser)}`).then((r) => setAudit(r.audit)).catch((e) => notify(errorText(e)));
  }, [tab, logKind, logUser]);
  // Danh sách mới nhất ở trên: bản chưa ẩn đầu tiên của mỗi tờ là bản đang dùng.
  const current = new Map<string, number>();
  for (const u of uploads) if (!u.deleted && !current.has(u.sheet)) current.set(u.sheet, u.id);

  const live = data.parcels.filter((p) => !p.removed);
  const active = accounts.filter((a) => a.active).length;
  const nameOf = (u: string) => accounts.find((a) => a.username === u)?.name ?? u;
  const logs = [...data.log].sort((a, b) => b.at.localeCompare(a.at)).filter((l) => !logUser || l.by === logUser);

  // Đổi vai trò hoặc khoá tài khoản trên máy chủ.
  async function patch(a: Account, change: Partial<Pick<Account, "role" | "active">>) {
    try {
      await api("PATCH", `/api/users/${a.id}`, change);
      await reloadAccounts();
      onMessage(`Đã cập nhật tài khoản ${a.username}.`);
    } catch (e) { onMessage(errorText(e), true); }
  }

  // Đặt mật khẩu mới. Máy chủ đăng xuất mọi phiên của tài khoản đó.
  async function resetPassword(a: Account) {
    if (newPassword.length < 10) return setError("Mật khẩu mới ít nhất 10 ký tự.");
    try {
      await api("POST", `/api/users/${a.id}/reset-password`, { password: newPassword });
      setResetFor(null);
      setNewPassword("");
      setError("");
      onMessage(`Đã đặt lại mật khẩu cho ${a.username}.`);
    } catch (e) { setError(errorText(e)); }
  }

  function exportLog() {
    if (!logs.length) return onMessage("Không có thao tác nào để xuất.");
    downloadCsv(`nhat_ky_${logUser || "tat_ca"}_${new Date().toISOString().slice(0, 10)}.csv`, logCsv(logs, accounts));
    onMessage(`Đã xuất ${logs.length} dòng nhật ký.`);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const username = form.username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,64}$/.test(username)) return setError("Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm, gạch dưới (3 đến 64 ký tự).");
    if (form.password.length < 10) return setError("Mật khẩu ít nhất 10 ký tự.");
    if (accounts.some((a) => a.username === username)) return setError("Tên đăng nhập đã có.");
    try {
      await api("POST", "/api/users", { username, display_name: form.name.trim(), role: form.role, password: form.password });
      await reloadAccounts();
      setForm({ username: "", name: "", role: "nhap", password: "" });
      setError("");
      onMessage(`Đã tạo tài khoản ${username}.`);
    } catch (err) { setError(errorText(err)); }
  }

  const roleCards = ROLES.map((r) => ({ role: r, count: accounts.filter((a) => a.role === r).length }));
  const statusCards = (["chua", "da", "duyet", "tuchoi"] as const).map((s) => ({ s, n: live.filter((p) => p.status === s).length }));

  return (
    <aside className="board admin-board">
      <div className="changes-head">
        <strong>Quản trị hệ thống</strong>
        {onClose && <button type="button" onClick={onClose} aria-label="Đóng bảng quản trị" title="Đóng">✕</button>}
      </div>

      <div className="board-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "overview"} onClick={() => setTab("overview")}>Tổng quan</button>
        <button type="button" role="tab" aria-selected={tab === "accounts"} onClick={() => setTab("accounts")}>Tài khoản ({accounts.length})</button>
        <button type="button" role="tab" aria-selected={tab === "sheets"} onClick={() => setTab("sheets")}>Tờ bản đồ ({data.sheets.length})</button>
        <button type="button" role="tab" aria-selected={tab === "log"} onClick={() => setTab("log")}>Nhật ký</button>
      </div>

      {tab === "overview" && (
        <div className="board-body">
          <h3>Tài khoản</h3>
          <div className="board-stats admin-stats">
            <div className="board-stat tone-da"><b>{accounts.length}</b><span>Tổng</span></div>
            <div className="board-stat tone-duyet"><b>{active}</b><span>Hoạt động</span></div>
            <div className="board-stat tone-tuchoi"><b>{accounts.length - active}</b><span>Đã khoá</span></div>
          </div>
          <div className="role-bars">
            {roleCards.map((r) => (
              <div key={r.role} className="role-bar">
                <span>{ROLE_LABEL[r.role]}</span>
                <div className="board-bar"><i style={{ width: `${accounts.length ? (r.count / accounts.length) * 100 : 0}%` }} /></div>
                <b>{r.count}</b>
              </div>
            ))}
          </div>

          <h3>Dữ liệu tờ {data.sheetNo || "(chưa mở)"}</h3>
          <div className="board-stats">
            {statusCards.map(({ s, n }) => (
              <div key={s} className={`board-stat tone-${s === "da" ? "da" : s}`}><b>{n}</b><span>{STATUS_LABEL[s]}</span></div>
            ))}
          </div>
          <p className="muted small">{live.length} thửa, {data.log.length} thao tác trong nhật ký, {data.changes.filter((c) => !c.hidden).length} biến động.</p>
        </div>
      )}

      {tab === "accounts" && (
        <div className="board-body">
          {accounts.map((a) => {
            const self = a.username === me.username; // không tự đổi quyền hoặc khoá chính mình
            return (
              <div key={a.username} className={`user-card${a.active ? "" : " locked"}`}>
                <div className="change-top">
                  <strong>{a.name}</strong>
                  <span className={`chip ${a.active ? "duyet" : "huy"}`}>{a.active ? "Hoạt động" : "Đã khoá"}</span>
                </div>
                <div className="muted small">{a.username}{self ? " (bạn)" : ""}</div>
                <div className="queue-actions">
                  <select value={a.role} disabled={self} onChange={(e) => patch(a, { role: e.target.value as Role })} aria-label={`Vai trò của ${a.username}`}>
                    {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                  <button type="button" disabled={self} onClick={() => patch(a, { active: !a.active })}>{a.active ? "Khoá" : "Mở khoá"}</button>
                  <button type="button" onClick={() => { setResetFor(resetFor === a.username ? null : a.username); setNewPassword(""); setError(""); }}>Đặt lại mật khẩu</button>
                </div>
                {resetFor === a.username && (
                  <form className="reset-row" onSubmit={(e) => { e.preventDefault(); resetPassword(a); }}>
                    <input type="password" autoComplete="new-password" placeholder="Mật khẩu mới (ít nhất 10 ký tự, có chữ và số)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} aria-label={`Mật khẩu mới của ${a.username}`} autoFocus />
                    <button type="submit" className="primary">Lưu</button>
                    <button type="button" onClick={() => setResetFor(null)}>Huỷ</button>
                    {error && <p className="err" role="alert">{error}</p>}
                  </form>
                )}
              </div>
            );
          })}

          <h3>Tạo tài khoản</h3>
          <form className="admin-form" onSubmit={create}>
            <input placeholder="Tên đăng nhập" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            <input placeholder="Họ tên" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} required />
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} aria-label="Vai trò">
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            <input type="password" placeholder="Mật khẩu (ít nhất 10 ký tự, có chữ và số)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <button type="submit" className="primary">Tạo tài khoản</button>
            <p className="err" role="alert">{error}</p>
          </form>
        </div>
      )}

      {tab === "sheets" && (
        <div className="board-body">
          <p className="muted small">Mọi lần nạp lên máy chủ, mới nhất ở trên.</p>
          {uploads.map((u) => (
            <div key={u.id} className={`user-card${current.get(u.sheet) === u.id ? "" : " locked"}`}>
              <div className="change-top">
                <strong>Tờ {u.sheet}{u.ten_xa ? `, ${u.ten_xa}` : ""}</strong>
                <span className={`role-chip role-${u.uploaded_by_role}`}>{ROLE_LABEL[u.uploaded_by_role]}</span>
              </div>
              <div className="queue-info">{u.deleted ? "Đã ẩn" : current.get(u.sheet) === u.id ? "Đang dùng" : "Bản cũ"} · {u.tinh}</div>
              <div className="small">{u.dgn_name}{u.gtp_name ? `, ${u.gtp_name}` : ", không có GTP"}</div>
              <div className="muted small">{u.uploaded_by_name} ({u.uploaded_by}) · {formatTime(u.uploaded_at)}</div>
            </div>
          ))}
          {uploads.length === 0 && <p className="muted">Chưa có tờ nào.</p>}
        </div>
      )}

      {tab === "log" && (
        <div className="board-body">
          <div className="board-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={logKind === "declare"} onClick={() => setLogKind("declare")}>Kê khai tờ đang mở</button>
            <button type="button" role="tab" aria-selected={logKind === "system"} onClick={() => setLogKind("system")}>Hệ thống</button>
          </div>
          {logKind === "declare"
            ? <button type="button" className="log-export" onClick={exportLog}>Xuất nhật ký (CSV)</button>
            : <a className="log-export" href={`/api/audit?format=csv&limit=5000&user=${encodeURIComponent(logUser)}`} download>Xuất nhật ký hệ thống (CSV)</a>}
          <select className="log-filter" value={logUser} onChange={(e) => setLogUser(e.target.value)} aria-label="Lọc theo người dùng">
            <option value="">Mọi người dùng</option>
            {accounts.map((a) => <option key={a.username} value={a.username}>{a.name}</option>)}
          </select>
          {logKind === "system" ? (
            <ul className="activity">
              {audit.map((a, i) => (
                <li key={i}>
                  <b>{a.display_name ?? "—"}</b> {a.action}{a.detail ? <span className="muted">, {a.detail}</span> : null}
                  <time className="muted">{formatTime(a.at)}</time>
                </li>
              ))}
            </ul>
          ) : <ul className="activity">
            {logs.map((l, i) => (
              <li key={`${l.at}-${l.no}-${i}`}>
                <b>{nameOf(l.by)}</b> {ACTION_LABEL[l.action]} thửa {l.no}
                {l.note ? <span className="muted">, {l.note}</span> : null}
                <time className="muted">{formatTime(l.at)}</time>
              </li>
            ))}
            {logs.length === 0 && <li className="muted">Chưa có thao tác.</li>}
          </ul>}
        </div>
      )}
    </aside>
  );
}
