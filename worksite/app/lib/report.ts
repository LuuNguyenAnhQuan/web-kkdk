import { ROLE_LABEL, STATUS_LABEL, type Account, type LogEntry, type Parcel } from "../data/sample";

export type UserSummary = {
  username: string;
  name: string;
  total: number; // số thửa người này đang đứng tên kê khai
  waiting: number;
  approved: number;
  returned: number;
  lastAt: string | null;
};

// Tổng hợp công việc của từng người kê khai: mọi nhân viên, cộng đội trưởng hoặc admin có đứng tên thửa.
export function summarizeByUser(accounts: Account[], parcels: Parcel[], log: LogEntry[]): UserSummary[] {
  return accounts
    .filter((a) => a.role === "nhap" || parcels.some((p) => p.declaredBy === a.username))
    .map((a) => {
      const own = parcels.filter((p) => p.declaredBy === a.username);
      const times = log.filter((l) => l.by === a.username && l.action === "khai").map((l) => l.at).sort();
      return {
        username: a.username,
        name: a.name,
        total: own.length,
        waiting: own.filter((p) => p.status === "da").length,
        approved: own.filter((p) => p.status === "duyet").length,
        returned: own.filter((p) => p.status === "tuchoi").length,
        lastAt: times.at(-1) ?? null,
      };
    });
}

// Ô CSV. Chữ bắt đầu bằng = + - @ được thêm dấu ' để Excel không chạy thành công thức.
export function csvCell(value: string | number) {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}
export const csvLine = (values: (string | number)[]) => values.map(csvCell).join(",");

// Báo cáo tóm tắt dạng CSV: tổng hợp theo người kê khai, rồi danh sách thửa.
export function buildReportCsv(accounts: Account[], parcels: Parcel[], log: LogEntry[], author: Account, sheet: string) {
  const rows: string[] = [
    csvLine([`Báo cáo tóm tắt kê khai tờ ${sheet}`]),
    csvLine(["Người lập", `${author.name} (${ROLE_LABEL[author.role]})`, "Ngày lập", new Date().toLocaleString("vi-VN")]),
    "",
    csvLine(["Tổng hợp theo người kê khai"]),
    csvLine(["Tài khoản", "Họ tên", "Số thửa kê khai", "Chờ duyệt", "Đã duyệt", "Trả lại", "Lần kê khai cuối"]),
    ...summarizeByUser(accounts, parcels, log).map((s) =>
      csvLine([s.username, s.name, s.total, s.waiting, s.approved, s.returned, s.lastAt ? new Date(s.lastAt).toLocaleString("vi-VN") : ""]),
    ),
    "",
    csvLine(["Danh sách thửa"]),
    csvLine(["Thửa", "Chủ sử dụng", "Loại đất", "Diện tích (m²)", "Người kê khai", "Trạng thái", "Ghi chú"]),
    ...parcels.map((p) => csvLine([p.no, p.owner, p.landUse, p.area.toFixed(1), p.declaredName, STATUS_LABEL[p.status], p.note])),
  ];
  return rows.join("\r\n");
}

// Tải một file về máy.
export function downloadFile(filename: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Tải file CSV (có BOM để Excel đọc đúng tiếng Việt).
export const downloadCsv = (filename: string, text: string) => downloadFile(filename, "\uFEFF" + text, "text/csv;charset=utf-8");
