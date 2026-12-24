// Kiểu dữ liệu và nhãn dùng chung của giao diện.

export type Role = "admin" | "nhap" | "kiem";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  nhap: "Nhân viên",
  kiem: "Đội trưởng",
};

// Trang chủ của từng vai trò.
export const ROLE_HOME: Record<Role, string> = {
  admin: "/admin",
  nhap: "/nhap",
  kiem: "/kiem",
};

// Quyền theo vai trò, giống web-kkdk.
export const canEdit = (role: Role) => role === "admin" || role === "nhap"; // mở khoá bảng thuộc tính
export const canReview = (role: Role) => role === "admin" || role === "kiem"; // xoá, khôi phục thửa, duyệt, xuất

export type Account = {
  id?: number; // mã tài khoản trên máy chủ
  username: string;
  name: string;
  role: Role;
  active: boolean;
};

// chua: chưa kê khai. da: đã kê khai, chờ duyệt. duyet: đã duyệt. tuchoi: bị trả lại.
export type Status = "chua" | "da" | "duyet" | "tuchoi";

export const STATUS_LABEL: Record<Status, string> = {
  chua: "Chưa kê khai",
  da: "Chờ duyệt",
  duyet: "Đã duyệt",
  tuchoi: "Trả lại",
};

export type RegType = "" | "moi" | "doi"; // cấp mới, cấp đổi
export const REG_LABEL: Record<RegType, string> = { "": "", moi: "Cấp mới", doi: "Cấp đổi" };

export type Point = [number, number];

export type Parcel = {
  no: number;
  version?: number; // số phiên bản trên máy chủ, dùng để phát hiện sửa trùng
  owner: string;
  ownerId: string;
  phone: string;
  landUse: string;
  address: string;
  regType: RegType;
  area: number;
  status: Status;
  declaredBy: string; // tên đăng nhập, để so với người đang dùng
  declaredName: string; // họ tên, để hiện lên màn hình và file xuất
  source: "nhan" | "sua"; // nhan: lấy từ nhãn bản đồ. sua: người nhập đã sửa
  note: string; // lý do trả lại
  removed: boolean; // không còn trên bản đồ (gộp mất hoặc đã xoá)
  deleted: boolean; // đã xoá, khôi phục được
  ring: Point[];
};

export type LogEntry = {
  at: string; // ISO
  by: string; // username
  no: number;
  action: "khai" | "duyet" | "tuchoi";
  note?: string;
  fields?: string[]; // các mục đã sửa trong lần kê khai này
};

// Biến động tách, gộp thửa.
export type ChangeStatus = "cho" | "duyet" | "huy";
export const CHANGE_STATUS_LABEL: Record<ChangeStatus, string> = { cho: "Chờ duyệt", duyet: "Đã duyệt", huy: "Đã huỷ" };

export type Change = {
  id: number;
  kind: "tach" | "gop";
  before: number[];
  after: number[];
  areas: number[];
  status: ChangeStatus;
  createdBy: string;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  hidden?: boolean; // đã xoá khỏi lịch sử
};

// Đơn vị hành chính và tờ bản đồ để chọn.
export type SheetInfo = { tinh: string; maXa: string; tenXa: string; to: string; dgn: string; blank: boolean; gtp?: string; uploadedBy: string; uploadedAt: string };
