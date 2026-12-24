// Bản đo nối vẽ: kiểu dữ liệu, quy cách nét, cách đặt tên file, đọc file HTML của máy đo.
import type { Point } from "../../data/sample";
import { closedParcels } from "./faces";

export type LineKind = "ranh" | "gt" | "th" | "nha";
export type LineItem = { k: LineKind; p: Point[] }; // [Đông, Bắc] tính bằng mét; khép kín thì điểm cuối trùng điểm đầu
export type TextItem = { k: "text"; s: string; at: Point; h: number }; // at là giữa chữ, h là chiều cao chữ (mét)
export type NodeItem = { k: "node"; s: string[]; at: Point; h: number; fit?: boolean }; // fit: cỡ chữ tự theo thửa
export type Item = LineItem | TextItem | NodeItem;
export const isLine = (i: Item): i is LineItem => i.k !== "text" && i.k !== "node";

// Mọi thứ nối vẽ đều nằm ở level 10. Số màu và kiểu nét theo V8.
export const LEVEL = 10;
export const KINDS: Record<LineKind, { label: string; color: number; style: number }> = {
  ranh: { label: "Ranh thửa", color: 0, style: 0 },
  gt: { label: "Giao thông", color: 6, style: 0 },
  th: { label: "Thuỷ hệ", color: 2, style: 0 },
  nha: { label: "Ranh nhà", color: 0, style: 3 },
};
export const TEXT_COLOR = 0, NODE_COLOR = 4;
export const LINE_GAP = 1.2942; // khoảng cách dòng của Text Node so với chiều cao chữ, như file DGN xuất ra
export const NODE_LINES = ["Loại đất", "Tên chủ", "Địa chỉ", "Số điện thoại", "Ghi chú"];

// Ký hiệu nhà theo kết cấu chịu lực chính, Phụ lục 22 Thông tư 26/2024/TT-BTNMT.
export const HOUSES: [string, string][] = [["b", "Bê tông"], ["s", "Sắt thép"], ["k", "Kính"], ["g", "Gạch, đá"], ["go", "Gỗ"], ["t", "Nhà tạm"]];
export const houseLabel = (code: string, floors: number) => (floors > 1 ? `${code}${floors}` : code); // nhà một tầng không ghi số tầng

export const samePoint = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
export const isClosed = (p: Point[]) => p.length > 3 && samePoint(p[0], p[p.length - 1]);

// Các vòng ranh nhà đã khép, bỏ điểm cuối trùng điểm đầu.
export const housesOf = (items: Item[]) => items.filter(isLine).filter((i) => i.k === "nha" && isClosed(i.p)).map((i) => i.p.slice(0, -1));

// Thửa khép từ ranh thửa, đường và thuỷ hệ. Ranh nhà không tạo thửa.
export const parcelsOf = (items: Item[]) => closedParcels(items.filter((i): i is LineItem => isLine(i) && i.k !== "nha").map((i) => i.p));

// Lỗi từng dòng của nhãn quy chủ, không có lỗi thì chuỗi rỗng.
export function nodeErrors(lines: string[]): string[] {
  const phone = lines[3];
  return [
    lines[0] ? "" : "Chưa nhập loại đất.",
    lines[1] ? "" : "Chưa nhập tên chủ.",
    "",
    !phone || /^\d{10}$/.test(phone) ? "" : /^\d+$/.test(phone) ? `Số điện thoại phải đủ 10 số, đang có ${phone.length} số.` : "Số điện thoại chỉ gồm chữ số.",
    "",
  ];
}

export type Job = {
  id: number; tinh: string; xa: string; day: string; seq: number; serial: string; bytes: number; version: number;
  parcel_count: number; area: number; created_at: number; updated_at: number; username: string; user_name: string; leaders: string[];
  mine: boolean; commune: boolean; days_left: number;
};
export type Store = { limit: number; keep_days: number; // 0 là không thời hạn
  jobs: Job[]; communes: { tinh: string; xa: string }[] };

type Named = Pick<Job, "day" | "username" | "seq" | "serial">;
export const jobName = (j: Named) => `${j.day}_${j.username}${j.seq > 1 ? `_${j.seq}` : ""}`;
export const dgnName = (j: Named) => `${jobName(j)}.dgn`;
export const mergedName = (j: Named) => `${jobName(j)}_gop.dgn`;
export const sourceName = (j: Named, ext: "csv" | "html") => `${j.serial}_${jobName(j)}.${ext}`;
export const dayText = (day: string) => `${day.slice(6)}/${day.slice(4, 6)}/${day.slice(0, 4)}`;

// "Xã Quế Sơn Trung" thành "XaQueSonTrung".
export const plainName = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
  .split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("");

// Tên ZIP kho xã: "Xã Avương" của đội trưởng Nguyễn Văn An thành "XaAVUONG_NguyenVanAn".
export function communeZip(xa: string, leaders: string[]): string {
  const [, kind, name] = /^(Xã|Phường|Đặc khu)\s+(.+)$/.exec(xa.normalize("NFC")) ?? ["", "", xa];
  return [plainName(kind) + plainName(name).toUpperCase(), ...leaders.map(plainName)].join("_");
}

// Kinh tuyến trục ghi kiểu dd.mmsss: 107.45 là 107 độ 45 phút. Trả 0 khi file không ghi, hoặc ghi múi 6 độ (tỷ lệ khác 0,9999).
function readMeridian(rows: string[][]): number {
  const value = (title: string) => rows.find((r) => r[0]?.startsWith(title))?.[1] ?? "";
  const m = /^(1[01]\d)(?:\.(\d\d)(\d\d)?\d*)?$/.exec(value("Central Meridian")), scale = value("Scale Factor");
  return m && (!scale || Number(scale) === 0.9999) ? Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600 : 0;
}

// Số seri máy (cột Receiver S/N), ngày đo (cột Start Time) và kinh tuyến trục trong báo cáo HTML. Seri, ngày lấy giá trị gặp nhiều nhất.
export function readReport(html: string): { serial: string; day: string; meridian: number } {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1].replace(/<[^>]*>|&nbsp;/g, "").trim()));
  const head = rows.findIndex((r) => r.includes("Receiver S/N"));
  if (head < 0) return { serial: "", day: "", meridian: 0 };
  const most = (title: string, pick: (v: string) => string) => {
    const at = rows[head].indexOf(title), count = new Map<string, number>();
    for (const r of rows.slice(head + 1)) { const v = pick(r[at] ?? ""); if (v) count.set(v, (count.get(v) ?? 0) + 1); }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  };
  return {
    serial: most("Receiver S/N", (v) => (/^[A-Za-z0-9-]{4,30}$/.test(v) ? v : "")),
    day: most("Start Time", (v) => /^(\d{4})-(\d\d)-(\d\d)/.exec(v)?.slice(1).join("") ?? ""),
    meridian: readMeridian(rows.slice(0, head)),
  };
}
