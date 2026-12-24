// Tra tỉnh, thành phố theo mã xã 5 số.
// Danh mục 34 tỉnh thành, 3321 xã phường theo Quyết định 19/2025/QĐ-TTg, lấy từ provinces.open-api.vn/api/v2 ngày 22/12/2026.
// Đồng Nai, Quảng Ninh, Bắc Ninh đã là thành phố trực thuộc trung ương từ năm 2026.
const NAMES: Record<number, string> = {
  1: "Thành phố Hà Nội", 4: "Tỉnh Cao Bằng", 8: "Tỉnh Tuyên Quang", 11: "Tỉnh Điện Biên", 12: "Tỉnh Lai Châu", 14: "Tỉnh Sơn La", 15: "Tỉnh Lào Cai",
  19: "Tỉnh Thái Nguyên", 20: "Tỉnh Lạng Sơn", 22: "Thành phố Quảng Ninh", 24: "Thành phố Bắc Ninh", 25: "Tỉnh Phú Thọ", 31: "Thành phố Hải Phòng",
  33: "Tỉnh Hưng Yên", 37: "Tỉnh Ninh Bình", 38: "Tỉnh Thanh Hóa", 40: "Tỉnh Nghệ An", 42: "Tỉnh Hà Tĩnh", 44: "Tỉnh Quảng Trị", 46: "Thành phố Huế",
  48: "Thành phố Đà Nẵng", 51: "Tỉnh Quảng Ngãi", 52: "Tỉnh Gia Lai", 56: "Tỉnh Khánh Hòa", 66: "Tỉnh Đắk Lắk", 68: "Tỉnh Lâm Đồng",
  75: "Thành phố Đồng Nai", 79: "Thành phố Hồ Chí Minh", 80: "Tỉnh Tây Ninh", 82: "Tỉnh Đồng Tháp", 86: "Tỉnh Vĩnh Long", 91: "Tỉnh An Giang",
  92: "Thành phố Cần Thơ", 96: "Tỉnh Cà Mau",
};

// Xếp 3321 mã theo thứ tự thì các xã cùng tỉnh nằm liền nhau thành 52 đoạn: [mã đầu, mã cuối, mã tỉnh].
const RANGES: [number, number, number][] = [
  [4, 685, 1], [691, 1261, 8], [1273, 1822, 4], [1840, 2191, 19], [2212, 2623, 8], [2647, 3121, 15], [3127, 3385, 11], [3388, 3640, 12],
  [3646, 4246, 14], [4252, 4750, 15], [4792, 4924, 25], [4930, 4930, 1], [4960, 5425, 25], [5443, 5953, 19], [5977, 6637, 20], [6652, 7192, 22],
  [7210, 7870, 24], [7894, 8971, 25], [8974, 9022, 1], [9025, 9154, 25], [9169, 9529, 24], [9552, 10489, 1], [10507, 11948, 31], [11953, 13279, 33],
  [13285, 14746, 37], [14758, 16654, 38], [16681, 18040, 40], [18073, 18844, 42], [18859, 19742, 44], [19753, 20182, 46], [20194, 21004, 48],
  [21025, 21548, 51], [21553, 22006, 52], [22015, 22319, 66], [22333, 22909, 56], [22918, 23272, 68], [23284, 23548, 51], [23563, 24112, 52],
  [24121, 24607, 66], [24611, 25180, 68], [25195, 25450, 75], [25459, 25732, 80], [25747, 25987, 79], [25993, 26503, 75], [26506, 27676, 79],
  [27694, 28243, 80], [28249, 28747, 82], [28756, 29857, 86], [29869, 30259, 82], [30292, 31108, 91], [31120, 31810, 92], [31825, 32248, 96],
];

export const PROVINCES = Object.values(NAMES).sort((a, b) => a.replace(/^(Tỉnh|Thành phố) /, "").localeCompare(b.replace(/^(Tỉnh|Thành phố) /, ""), "vi"));

// Trả về "" khi mã không đúng dạng hoặc không thuộc tỉnh nào.
export function provinceOf(maXa: string): string {
  if (!/^\d{5}$/.test(maXa.trim())) return "";
  const code = Number(maXa), range = RANGES.find(([from, to]) => code >= from && code <= to);
  return range ? NAMES[range[2]] : "";
}
