"use client";

import { useState } from "react";
import { ROLE_LABEL, type Account, type Role } from "../data/sample";
import { api, errorText } from "../lib/api";
import { SheetTable, type Column } from "./sheet-table";
import { notify } from "./toast";

const ROLES = Object.keys(ROLE_LABEL) as Role[];
const EMPTY = { username: "", name: "", role: "nhap" as Role, password: "" };

type Props = {
  me: Account;
  accounts: Account[];
  reloadAccounts: () => Promise<void>;
  onMessage: (text: string, bad?: boolean) => void;
};

// Thẻ Tài khoản: bảng tài khoản, tạo mới, đổi vai trò, khoá, đặt lại mật khẩu.
export function AccountsTab({ me, accounts, reloadAccounts, onMessage }: Props) {
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [resetFor, setResetFor] = useState<string | null>(null); // tài khoản đang đặt lại mật khẩu
  const [newPassword, setNewPassword] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [state, setState] = useState<"" | "on" | "off">("");

  // Đổi vai trò hoặc khoá tài khoản trên máy chủ.
  async function patch(a: Account, change: Partial<Pick<Account, "role" | "active">>) {
    try {
      await api("PATCH", `/api/users/${a.id}`, change);
      await reloadAccounts();
      onMessage(`Đã cập nhật tài khoản ${a.username}.`);
    } catch (e) { onMessage(errorText(e), true); }
  }

  function toggleActive(a: Account) {
    if (a.active && !confirm(`Khoá tài khoản ${a.name} (${a.username})? Người này bị đăng xuất ngay và không vào được cho tới khi mở khoá.`)) return;
    patch(a, { active: !a.active });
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

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const username = form.username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,64}$/.test(username)) return setError("Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm, gạch dưới (3 đến 64 ký tự).");
    if (form.password.length < 10) return setError("Mật khẩu ít nhất 10 ký tự.");
    if (accounts.some((a) => a.username === username)) return setError("Tên đăng nhập đã có.");
    try {
      await api("POST", "/api/users", { username, display_name: form.name.trim(), role: form.role, password: form.password });
      await reloadAccounts();
      setForm(EMPTY);
      setCreating(false);
      setError("");
      onMessage(`Đã tạo tài khoản ${username}.`);
    } catch (err) { setError(errorText(err)); }
  }

  function toggleCreate() { setCreating(!creating); setForm(EMPTY); setResetFor(null); setError(""); }
  function toggleReset(a: Account) { setResetFor(resetFor === a.username ? null : a.username); setNewPassword(""); setCreating(false); setError(""); }

  const isMe = (a: Account) => a.username === me.username; // không tự đổi quyền hoặc khoá chính mình
  const columns: Column<Account>[] = [
    { label: "Họ tên", value: (a) => a.name, cell: (a) => <strong>{a.name}</strong> },
    { label: "Tên đăng nhập", value: (a) => a.username, cell: (a) => <>{a.username}{isMe(a) && <span className="muted"> (bạn)</span>}</> },
    { label: "Vai trò", width: 150, value: (a) => ROLE_LABEL[a.role], cell: (a) => (
      <select value={a.role} disabled={isMe(a)} onChange={(e) => patch(a, { role: e.target.value as Role })} aria-label={`Vai trò của ${a.username}`}>
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </select>
    ) },
    { label: "Trạng thái", width: 120, value: (a) => (a.active ? "Hoạt động" : "Đã khoá"), cell: (a) => <span className={`chip ${a.active ? "duyet" : "huy"}`}>{a.active ? "Hoạt động" : "Đã khoá"}</span> },
    { label: "Thao tác", width: 230, fixed: true, value: () => "", cell: (a) => (
      <div className="sheet-actions">
        <button type="button" disabled={isMe(a)} className={a.active ? "danger" : ""} onClick={() => toggleActive(a)}>{a.active ? "Khoá" : "Mở khoá"}</button>
        <button type="button" aria-expanded={resetFor === a.username} onClick={() => toggleReset(a)}>Đặt lại mật khẩu</button>
      </div>
    ) },
  ];

  return (
    <div className="board-body sheet-page">
      {creating && (
        <form className="sheet-form" onSubmit={create} autoComplete="off">
          <label>Họ tên<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} autoComplete="off" autoFocus required /></label>
          <label>Tên đăng nhập<input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="chữ thường, số" autoComplete="off" required /></label>
          <label>Vai trò
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <label>Mật khẩu<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="từ 10 ký tự, có chữ và số" autoComplete="new-password" required /></label>
          <button type="submit" className="primary">Lưu tài khoản</button>
          <button type="button" onClick={toggleCreate}>Huỷ</button>
          {error && <p className="err" role="alert">{error}</p>}
        </form>
      )}
      <SheetTable
        label="Danh sách tài khoản"
        columns={columns}
        rows={accounts.filter((a) => (!role || a.role === role) && (!state || a.active === (state === "on")))}
        rowKey={(a) => a.username}
        dim={(a) => !a.active}
        search="Tìm họ tên, tên đăng nhập"
        empty="Không có tài khoản nào khớp bộ lọc."
        tools={<>
          <select value={role} onChange={(e) => setRole(e.target.value as Role | "")} aria-label="Lọc theo vai trò">
            <option value="">Mọi vai trò</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <select value={state} onChange={(e) => setState(e.target.value as "" | "on" | "off")} aria-label="Lọc theo trạng thái">
            <option value="">Mọi trạng thái</option>
            <option value="on">Hoạt động</option>
            <option value="off">Đã khoá</option>
          </select>
          {!creating && <button type="button" className="primary" onClick={toggleCreate}>+ Tạo tài khoản</button>}
        </>}
        detail={(a) => resetFor === a.username && (
          <form className="reset-row" onSubmit={(e) => { e.preventDefault(); resetPassword(a); }}>
            <input type="password" autoComplete="new-password" placeholder="Mật khẩu mới (ít nhất 10 ký tự, có chữ và số)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} aria-label={`Mật khẩu mới của ${a.username}`} autoFocus />
            <button type="submit" className="primary">Lưu</button>
            <button type="button" onClick={() => toggleReset(a)}>Huỷ</button>
            {error && <p className="err" role="alert">{error}</p>}
          </form>
        )}
      />
    </div>
  );
}
