"use client";

import { useEffect, useState } from "react";
import { ROLE_LABEL, STATUS_LABEL, type Account, type LogEntry, type Role } from "../data/sample";
import { api, errorText } from "../lib/api";
import { fileDay } from "../lib/file-day";
import { downloadCsv, summarizeByUser } from "../lib/report";
import type { WorkData } from "../lib/work-data";
import { AccountsTab } from "./accounts-tab";
import { logCsv } from "./dialogs";
import { SheetTable, type Column } from "./sheet-table";
import { notify } from "./toast";
import { WorkReport } from "./work-report";

const ROLES = Object.keys(ROLE_LABEL) as Role[];
const STATUSES = ["chua", "da", "duyet", "tuchoi"] as const;
const ACTION_LABEL = { khai: "Kê khai", duyet: "Duyệt", tuchoi: "Trả lại" } as const;
const ACTION_CHIP = { khai: "s-da", duyet: "s-duyet", tuchoi: "s-tuchoi" } as const;
const formatTime = (time: string | number) => new Date(time).toLocaleString("vi-VN");

type Upload = { id: number; sheet: string; ten_xa: string; tinh: string; dgn_name: string; gtp_name: string; uploaded_at: number; deleted: number; uploaded_by: string; uploaded_by_name: string; uploaded_by_role: Role };
type Audit = { at: number; action: string; detail: string | null; username: string | null; display_name: string | null };

type Tab = "overview" | "accounts" | "sheets" | "log";
type Props = {
  me: Account;
  accounts: Account[];
  reloadAccounts: () => Promise<void>;
  data: WorkData;
  onMessage: (text: string, bad?: boolean) => void;
};

// Trang chính của quản trị. Mỗi thẻ là một hoặc vài bảng kiểu Excel, xem sheet-table.
export function AdminBoard({ me, accounts, reloadAccounts, data, onMessage }: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const TABS: [Tab, string][] = [["overview", "Tổng quan"], ["accounts", `Tài khoản (${accounts.length})`], ["sheets", `Tờ bản đồ (${data.sheets.length})`], ["log", "Nhật ký"]];
  return (
    <aside className="board admin-board">
      <div className="changes-head"><strong>Quản trị hệ thống</strong></div>
      <div className="board-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === "overview" && <OverviewTab accounts={accounts} data={data} />}
      {tab === "accounts" && <AccountsTab me={me} accounts={accounts} reloadAccounts={reloadAccounts} onMessage={onMessage} />}
      {tab === "sheets" && <SheetsTab data={data} />}
      {tab === "log" && <LogTab me={me} accounts={accounts} data={data} onMessage={onMessage} />}
    </aside>
  );
}

// ---- Tổng quan ----
type RoleRow = { role: Role; total: number; active: number };
type StatusRow = { status: (typeof STATUSES)[number]; count: number; percent: number };
type UserRow = ReturnType<typeof summarizeByUser>[number];

const ROLE_COLUMNS: Column<RoleRow>[] = [
  { label: "Vai trò", value: (r) => ROLE_LABEL[r.role], cell: (r) => <strong>{ROLE_LABEL[r.role]}</strong> },
  { label: "Tổng", value: (r) => r.total, align: "right" },
  { label: "Hoạt động", value: (r) => r.active, align: "right" },
  { label: "Đã khoá", value: (r) => r.total - r.active, align: "right" },
];
const STATUS_COLUMNS: Column<StatusRow>[] = [
  { label: "Trạng thái", value: (r) => STATUS_LABEL[r.status], cell: (r) => <span className={`chip s-${r.status}`}>{STATUS_LABEL[r.status]}</span> },
  { label: "Số thửa", value: (r) => r.count, align: "right" },
  { label: "Tỷ lệ", value: (r) => r.percent, text: (r) => `${r.percent.toFixed(1)}%`, align: "right" },
];
const USER_COLUMNS: Column<UserRow>[] = [
  { label: "Họ tên", value: (r) => r.name, cell: (r) => <strong>{r.name}</strong> },
  { label: "Tên đăng nhập", value: (r) => r.username },
  { label: "Kê khai", value: (r) => r.total, align: "right" },
  { label: "Chờ duyệt", value: (r) => r.waiting, align: "right" },
  { label: "Đã duyệt", value: (r) => r.approved, align: "right" },
  { label: "Trả lại", value: (r) => r.returned, align: "right" },
  { label: "Lần cuối", value: (r) => r.lastAt ?? "", text: (r) => (r.lastAt ? formatTime(r.lastAt) : "Chưa có") },
];

function OverviewTab({ accounts, data }: Pick<Props, "accounts" | "data">) {
  const live = data.parcels.filter((p) => !p.removed);
  const active = accounts.filter((a) => a.active).length;
  const roles = ROLES.map((role) => { const of = accounts.filter((a) => a.role === role); return { role, total: of.length, active: of.filter((a) => a.active).length }; });
  const statuses = STATUSES.map((status) => { const count = live.filter((p) => p.status === status).length; return { status, count, percent: live.length ? (count / live.length) * 100 : 0 }; });
  const cards: [string, number, string][] = [
    ["Tài khoản", accounts.length, "da"], ["Đang hoạt động", active, "duyet"], ["Tờ bản đồ", data.sheets.length, "chua"], [`Thửa của tờ ${data.sheetNo || "(chưa mở)"}`, live.length, "tuchoi"],
  ];
  return (
    <div className="board-body">
      <div className="board-stats">
        {cards.map(([label, n, tone]) => <div key={label} className={`board-stat tone-${tone}`}><b>{n}</b><span>{label}</span></div>)}
      </div>
      <div className="sheet-pair">
        <div><h3>Tài khoản theo vai trò</h3><SheetTable label="Tài khoản theo vai trò" columns={ROLE_COLUMNS} rows={roles} rowKey={(r) => r.role} /></div>
        <div><h3>Thửa của tờ {data.sheetNo || "(chưa mở)"} theo trạng thái</h3><SheetTable label="Thửa theo trạng thái" columns={STATUS_COLUMNS} rows={statuses} rowKey={(r) => r.status} /></div>
      </div>
      <h3>Kê khai theo người, tờ {data.sheetNo || "(chưa mở)"}</h3>
      <SheetTable label="Kê khai theo người" columns={USER_COLUMNS} rows={summarizeByUser(accounts, live, data.log)} rowKey={(r) => r.username} empty="Chưa có ai kê khai." />
    </div>
  );
}

// ---- Tờ bản đồ: mọi lần nạp, kể cả bản cũ và bản đã ẩn ----
function SheetsTab({ data }: Pick<Props, "data">) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  useEffect(() => {
    api<{ uploads: Upload[] }>("GET", "/api/map-uploads").then((r) => setUploads(r.uploads)).catch((e) => notify(errorText(e)));
  }, [data.sheets]);
  // Danh sách mới nhất ở trên: bản chưa ẩn đầu tiên của mỗi tờ là bản đang dùng.
  const current = new Map<string, number>();
  for (const u of uploads) if (!u.deleted && !current.has(u.sheet)) current.set(u.sheet, u.id);
  const using = (u: Upload) => current.get(u.sheet) === u.id;
  const stateOf = (u: Upload) => (u.deleted ? "Đã ẩn" : using(u) ? "Đang dùng" : "Bản cũ");

  const columns: Column<Upload>[] = [
    { label: "Tờ", value: (u) => u.sheet, cell: (u) => <strong>{u.sheet}</strong> },
    { label: "Xã", value: (u) => u.ten_xa || "" },
    { label: "Tỉnh, thành phố", value: (u) => u.tinh || "" },
    { label: "Trạng thái", value: stateOf, cell: (u) => <span className={`chip ${using(u) ? "duyet" : "huy"}`}>{stateOf(u)}</span> },
    { label: "File DGN", value: (u) => u.dgn_name || "Nền trống" },
    { label: "File GTP", value: (u) => u.gtp_name || "Không có" },
    { label: "Người nạp", value: (u) => u.uploaded_by_name, text: (u) => `${u.uploaded_by_name} (${u.uploaded_by})` },
    { label: "Vai trò", value: (u) => ROLE_LABEL[u.uploaded_by_role] },
    { label: "Thời gian nạp", value: (u) => u.uploaded_at, text: (u) => formatTime(u.uploaded_at) },
  ];
  return <div className="board-body sheet-page"><SheetTable label="Các lần nạp bản đồ" columns={columns} rows={uploads} rowKey={(u) => u.id} dim={(u) => !using(u)} search="Tìm tờ, xã, tên file, người nạp" empty="Chưa có tờ nào." /></div>;
}

// ---- Nhật ký ----
// Tên tiếng Việt của mã thao tác máy chủ ghi. Mã lạ thì hiện nguyên mã.
const AUDIT_LABEL: Record<string, string> = {
  login: "Đăng nhập", login_fail: "Đăng nhập sai", login_locked: "Bị khoá đăng nhập", change_password: "Đổi mật khẩu", reset_password: "Đặt lại mật khẩu",
  bootstrap_admin: "Tạo admin đầu tiên", create_user: "Tạo tài khoản", update_user: "Sửa tài khoản", set_avatar: "Đổi ảnh đại diện",
  upload_map: "Nạp bản đồ", register_sheet: "Nạp bản đồ", delete_map: "Ẩn bản đồ", gtp_import: "Nạp file GTP", import_parcels: "Nhập thửa từ bản đồ",
  save_parcel: "Kê khai thửa", delete_parcel: "Xoá thửa", restore_parcel: "Khôi phục thửa", parcel_change: "Tách, gộp thửa",
  review_parcel: "Duyệt, trả lại", reopen_parcel: "Mở lại thửa", approve_all: "Duyệt tất cả",
  area_add: "Phun điểm nối vẽ", survey_add: "Nạp điểm mia", survey_delete: "Gỡ điểm mia", drawing_add: "Vẽ mới", drawing_approve: "Duyệt nét vẽ", drawing_cancel: "Huỷ nét vẽ",
};
const AUDIT_COLUMNS: Column<Audit>[] = [
  { label: "Thời gian", width: 160, value: (a) => a.at, text: (a) => formatTime(a.at) },
  { label: "Họ tên", value: (a) => a.display_name ?? "", cell: (a) => <strong>{a.display_name ?? ""}</strong> },
  { label: "Tên đăng nhập", value: (a) => a.username ?? "" },
  { label: "Việc đã làm", value: (a) => AUDIT_LABEL[a.action] ?? a.action },
  { label: "Chi tiết", value: (a) => a.detail ?? "" },
];

function LogTab({ me, accounts, data, onMessage }: Pick<Props, "me" | "accounts" | "data" | "onMessage">) {
  const [kind, setKind] = useState<"work" | "declare" | "system">("work");
  const [user, setUser] = useState("");
  const [audit, setAudit] = useState<Audit[]>([]);
  useEffect(() => {
    if (kind !== "system") return;
    api<{ audit: Audit[] }>("GET", `/api/audit?limit=300&user=${encodeURIComponent(user)}`).then((r) => setAudit(r.audit)).catch((e) => notify(errorText(e)));
  }, [kind, user]);

  const nameOf = (u: string) => accounts.find((a) => a.username === u)?.name ?? u;
  const logs = [...data.log].sort((a, b) => b.at.localeCompare(a.at)).filter((l) => !user || l.by === user);
  const columns: Column<LogEntry>[] = [
    { label: "Thời gian", width: 160, value: (l) => l.at, text: (l) => formatTime(l.at) },
    { label: "Họ tên", value: (l) => nameOf(l.by), cell: (l) => <strong>{nameOf(l.by)}</strong> },
    { label: "Tên đăng nhập", value: (l) => l.by },
    { label: "Việc đã làm", value: (l) => ACTION_LABEL[l.action], cell: (l) => <span className={`chip ${ACTION_CHIP[l.action]}`}>{ACTION_LABEL[l.action]}</span> },
    { label: "Thửa", value: (l) => l.no, align: "right" },
    { label: "Ghi chú", value: (l) => l.note ?? "" },
  ];

  function exportLog() {
    if (!logs.length) return onMessage("Không có thao tác nào để xuất.");
    downloadCsv(`nhat_ky_${user || "tat_ca"}_${fileDay()}.csv`, logCsv(logs, accounts));
    onMessage(`Đã xuất ${logs.length} dòng nhật ký.`);
  }

  const people = (
    <select value={user} onChange={(e) => setUser(e.target.value)} aria-label="Lọc theo người dùng">
      <option value="">Mọi người dùng</option>
      {accounts.map((a) => <option key={a.username} value={a.username}>{a.name}</option>)}
    </select>
  );
  return (
    <div className="board-body sheet-page">
      <div className="sheet-switch" role="tablist">
        <button type="button" role="tab" aria-selected={kind === "work"} onClick={() => setKind("work")}>Báo cáo công việc</button>
        <button type="button" role="tab" aria-selected={kind === "declare"} onClick={() => setKind("declare")}>Kê khai tờ {data.sheetNo || "đang mở"}</button>
        <button type="button" role="tab" aria-selected={kind === "system"} onClick={() => setKind("system")}>Hệ thống</button>
      </div>
      {kind === "work" ? <WorkReport me={me} accounts={accounts} sheets={data.sheets} current={data.key} onMessage={onMessage} />
        : kind === "declare"
        ? <SheetTable key="declare" label="Nhật ký kê khai" columns={columns} rows={logs} rowKey={(l) => `${l.at}-${l.no}-${l.by}-${l.action}`} search="Tìm người, số thửa, ghi chú" empty="Chưa có thao tác." tools={<>{people}<button type="button" onClick={exportLog}>Xuất CSV</button></>} />
        : <SheetTable key="system" label="Nhật ký hệ thống" columns={AUDIT_COLUMNS} rows={audit} rowKey={(a) => audit.indexOf(a)} search="Tìm trong 300 dòng mới nhất" empty="Chưa có thao tác." tools={<>{people}<a href={`/api/audit?format=csv&limit=5000&user=${encodeURIComponent(user)}`} download>Xuất CSV</a></>} />}
    </div>
  );
}
