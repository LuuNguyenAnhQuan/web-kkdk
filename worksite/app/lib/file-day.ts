// Ngày theo giờ của máy (năm-tháng-ngày), dùng trong tên file.
export function fileDay(at = new Date()) {
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}
