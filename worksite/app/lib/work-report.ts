// Báo cáo công việc: gom tách, gộp, kê khai, vẽ mới của các tờ thành từng dòng. Không dính tới giao diện.
import type { LogEntry } from "../data/sample";
import type { Book, BookCell } from "./convert";
import type { ChangeRow, DrawingRow, LogRow } from "./work-data";

export type WorkKind = "tach" | "gop" | "khai" | "ve";
export const WORK_KINDS: Record<WorkKind, string> = { tach: "Tách thửa", gop: "Gộp thửa", khai: "Kê khai thửa", ve: "Vẽ mới" };
export type WorkStatus = "cho" | "duyet" | "huy" | "tuchoi";
export const WORK_STATUS: Record<WorkStatus, string> = { cho: "Chờ duyệt", duyet: "Đã duyệt", huy: "Đã huỷ", tuchoi: "Trả lại" };

// Một lần nhân viên lưu kê khai, kèm kết quả duyệt của lần đó.
export type DeclareItem = { entry: LogEntry; status: "cho" | "duyet" | "tuchoi"; decision?: LogEntry };

// log xếp theo thứ tự ghi. Kết quả của một lần kê khai là lần duyệt hoặc trả lại đầu tiên sau nó của cùng thửa.
// Trả về lần mới nhất trước.
export function declareItems(log: LogEntry[]): DeclareItem[] {
  const next = new Map<number, LogEntry>();
  const items: DeclareItem[] = [];
  for (const entry of [...log].reverse()) {
    if (entry.action !== "khai") { next.set(entry.no, entry); continue; }
    const decision = next.get(entry.no);
    items.push({ entry, decision, status: !decision ? "cho" : decision.action === "duyet" ? "duyet" : "tuchoi" });
  }
  return items;
}

export type WorkRow = {
  key: string; kind: WorkKind; to: string; xa: string; // tờ số mấy, thuộc xã nào
  at: number; by: string;
  before: string; after: string; area: string; detail: string;
  status: WorkStatus; reviewer: string; reviewedAt: number | null; reason: string;
};
export type SheetWork = { sheet: string; tenXa: string; changes: ChangeRow[]; log: LogRow[]; drawings: DrawingRow[] };

const m2 = (area: number) => area.toFixed(2);

export function workRows({ sheet, tenXa, changes, log, drawings }: SheetWork): WorkRow[] {
  const place = { to: sheet.slice(sheet.lastIndexOf("-") + 1), xa: tenXa };
  const entries = log.map((l): LogEntry => ({ at: new Date(l.at).toISOString(), by: l.user, no: Number(l.no), action: l.code, note: l.note || undefined, fields: l.fields }));
  return [
    ...changes.map((c): WorkRow => ({
      ...place, key: `${sheet} bd${c.id}`, kind: c.kind, at: c.created_at, by: c.created_user,
      before: c.data.before.map((s) => s.no).join(", "), after: c.data.after.map((s) => s.no).join(", "), area: c.data.after.map((s) => m2(s.area)).join("; "), detail: "",
      status: c.status, reviewer: c.reviewed_user ?? "", reviewedAt: c.reviewed_at, reason: "",
    })),
    ...drawings.map((d): WorkRow => ({
      ...place, key: `${sheet} ve${d.id}`, kind: "ve", at: d.created_at, by: d.created_user,
      before: "", after: d.kind === "thua" ? d.parcel_no : "", area: d.area ? m2(d.area) : "", detail: [d.kind === "thua" ? "Thửa mới" : "Nét vẽ", d.land_use, d.note].filter(Boolean).join(", "),
      status: d.status, reviewer: d.reviewed_user ?? "", reviewedAt: d.reviewed_at, reason: "",
    })),
    ...declareItems(entries).map(({ entry, status, decision }): WorkRow => ({
      ...place, key: `${sheet} kk${entry.no}-${entry.at}`, kind: "khai", at: Date.parse(entry.at), by: entry.by,
      before: "", after: String(entry.no), area: "", detail: (entry.fields ?? []).join(", "),
      status, reviewer: decision?.by ?? "", reviewedAt: decision ? Date.parse(decision.at) : null, reason: status === "tuchoi" ? decision?.note ?? "" : "",
    })),
  ];
}

// ---- Bộ lọc ----
export type WorkFilter = { user: string; from: string; until: string }; // ngày dạng yyyy-mm-dd, tính cả hai đầu, để trống là không giới hạn
export function filterWork(rows: WorkRow[], { user, from, until }: WorkFilter): WorkRow[] {
  const start = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity, end = until ? new Date(`${until}T23:59:59.999`).getTime() : Infinity;
  return rows.filter((r) => (!user || r.by === user) && r.at >= start && r.at <= end).sort((a, b) => b.at - a.at);
}

// ---- Cột, dùng chung cho bảng trên web và file Excel ----
export type WorkColumn<T> = { label: string; value: (row: T) => string | number; time?: boolean; status?: boolean; strong?: boolean; width: number }; // width: số ký tự trong Excel
type NameOf = (username: string) => string;
const numeric = (s: string) => (/^\d+$/.test(s) ? Number(s) : s);

export function workColumns(kind: WorkKind, nameOf: NameOf): WorkColumn<WorkRow>[] {
  const own: Record<WorkKind, WorkColumn<WorkRow>[]> = {
    tach: [
      { label: "Thửa gốc", value: (r) => numeric(r.before), width: 11 },
      { label: "Tách thành thửa", value: (r) => numeric(r.after), width: 18 },
      { label: "Diện tích sau tách (m²)", value: (r) => r.area, width: 24 },
    ],
    gop: [
      { label: "Các thửa gộp", value: (r) => numeric(r.before), width: 18 },
      { label: "Gộp thành thửa", value: (r) => numeric(r.after), width: 16 },
      { label: "Diện tích sau gộp (m²)", value: (r) => r.area, width: 23 },
    ],
    khai: [
      { label: "Thửa", value: (r) => numeric(r.after), width: 8 },
      { label: "Đã nhập", value: (r) => r.detail, width: 44 },
    ],
    ve: [
      { label: "Thửa mới", value: (r) => numeric(r.after), width: 11 },
      { label: "Diện tích (m²)", value: (r) => r.area, width: 15 },
      { label: "Nội dung", value: (r) => r.detail, width: 30 },
    ],
  };
  return [
    { label: "Thời gian", value: (r) => r.at, time: true, width: 18 },
    { label: "Họ tên", value: (r) => nameOf(r.by), strong: true, width: 24 },
    { label: "Xã, phường", value: (r) => r.xa, width: 20 },
    { label: "Tờ", value: (r) => numeric(r.to), width: 7 },
    ...own[kind],
    { label: "Trạng thái", value: (r) => WORK_STATUS[r.status], status: true, width: 13 },
    { label: "Người duyệt", value: (r) => (r.reviewer ? nameOf(r.reviewer) : ""), width: 22 },
    { label: "Thời gian duyệt", value: (r) => r.reviewedAt ?? "", time: true, width: 18 },
    ...(kind === "khai" ? [{ label: "Lý do trả lại", value: (r: WorkRow) => r.reason, width: 30 }] : []),
  ];
}

export type PersonRow = { user: string; count: Record<WorkKind, number>; total: number; cho: number; duyet: number; bad: number; last: number };
export function peopleRows(rows: WorkRow[]): PersonRow[] {
  const people = new Map<string, PersonRow>();
  for (const r of rows) {
    const p = people.get(r.by) ?? { user: r.by, count: { tach: 0, gop: 0, khai: 0, ve: 0 }, total: 0, cho: 0, duyet: 0, bad: 0, last: 0 };
    people.set(r.by, p);
    p.count[r.kind]++; p.total++;
    if (r.status === "cho") p.cho++; else if (r.status === "duyet") p.duyet++; else p.bad++;
    p.last = Math.max(p.last, r.at);
  }
  return [...people.values()].sort((a, b) => b.total - a.total);
}
export const peopleColumns = (nameOf: NameOf): WorkColumn<PersonRow>[] => [
  { label: "Họ tên", value: (r) => nameOf(r.user), strong: true, width: 24 },
  ...(Object.keys(WORK_KINDS) as WorkKind[]).map((k) => ({ label: WORK_KINDS[k], value: (r: PersonRow) => r.count[k], width: 14 })),
  { label: "Tổng số việc", value: (r) => r.total, width: 14 },
  { label: "Chờ duyệt", value: (r) => r.cho, width: 12 },
  { label: "Đã duyệt", value: (r) => r.duyet, width: 12 },
  { label: "Trả lại, huỷ", value: (r) => r.bad, width: 13 },
  { label: "Việc gần nhất", value: (r) => r.last, time: true, width: 18 },
];

// File Excel: trang tổng hợp theo người, rồi mỗi loại việc một trang.
export function workBook(rows: WorkRow[], nameOf: NameOf, notes: string[]): Book {
  const page = <T,>(name: string, title: string, columns: WorkColumn<T>[], list: T[]) => ({
    name, lines: [title, ...notes],
    columns: [{ label: "STT", width: 6 }, ...columns.map(({ label, width }) => ({ label, width }))],
    rows: list.map((r, i) => [i + 1, ...columns.map((c): BookCell => { const v = c.value(r); return c.time && typeof v === "number" ? { time: v } : v; })]),
  });
  return [
    page("Tổng hợp", "BÁO CÁO CÔNG VIỆC KÊ KHAI", peopleColumns(nameOf), peopleRows(rows)),
    ...(Object.keys(WORK_KINDS) as WorkKind[]).map((k) => page(WORK_KINDS[k], `BÁO CÁO ${WORK_KINDS[k].toUpperCase()}`, workColumns(k, nameOf), rows.filter((r) => r.kind === k))),
  ];
}
