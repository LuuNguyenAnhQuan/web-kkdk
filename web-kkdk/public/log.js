// Log sửa của một tờ, xuất CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt).
export const REG_LABELS = { moi: "Cấp mới", doi: "Cấp đổi" };
const FIELD_LABELS = { owner_name: "Chủ sử dụng", owner_id: "Số định danh", owner_address: "Địa chỉ",
  land_use: "Loại đất", phone: "Số điện thoại", reg_type: "Cấp mới / cấp đổi", bd: "Biến động" };

function cell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // không cho Excel hiểu là công thức
  return `"${text.replace(/"/g, '""')}"`;
}

export function historyCsv(sheet, history) {
  const rows = [["Tờ", "Thửa", "Thời gian", "Tài khoản", "Họ tên", "Trường", "Giá trị cũ", "Giá trị mới", "Nguồn"]];
  for (const h of history) {
    const value = (v) => h.field === "reg_type" ? REG_LABELS[v] || "" : v;
    rows.push([sheet, h.parcel_no, new Date(h.at).toLocaleString("vi-VN"), h.username, h.by_name,
      FIELD_LABELS[h.field] || h.field, value(h.old_value), value(h.new_value), h.kind === "nap" ? "Nạp nhãn" : h.kind === "bd" ? "Biến động" : "Kê khai"]);
  }
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// Lần nạp nhãn không tính là kê khai.
const manual = (history) => history.filter((h) => h.kind !== "nap" && h.kind !== "bd");

// "Sửa kê khai nhiều lần": thửa được lưu từ 2 lần trở lên bởi ít nhất 2 tài khoản.
export function multiEdited(history) {
  const byParcel = new Map();
  for (const h of manual(history)) {
    const p = byParcel.get(h.parcel_no) || { saves: new Set(), users: new Set() };
    p.saves.add(`${h.at}|${h.username}`);
    p.users.add(h.username);
    byParcel.set(h.parcel_no, p);
  }
  return manual(history).filter((h) => {
    const p = byParcel.get(h.parcel_no);
    return p.saves.size >= 2 && p.users.size >= 2;
  });
}

// Mỗi lần bấm Lưu một dòng (người, thời điểm), mới nhất trước.
export function saveEvents(history) {
  const seen = new Map(manual(history).map((h) => [`${h.at}|${h.by_name}`, { at: h.at, by_name: h.by_name }]));
  return [...seen.values()].sort((a, b) => b.at - a.at);
}

