// Mô-đun đọc GTP (file thuộc tính gCadas) trong trình duyệt.
// GTP là SQLite bị XOR một mặt nạ cố định theo trang. Mặt nạ được khôi phục bằng thống kê
// trên các trang (mode theo từng byte), vá 24 byte đầu và số trang, rồi thử từng cỡ trang.
// Viết lại theo ý tưởng trong gtpread.py của đợt khảo sát; không chép mã của bên khác.
// Chỉ đọc: không ghi, không gửi đi đâu.

const MAGIC = [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00];
const PAGE_SIZES = [4096, 1024, 2048, 8192];

// Mode của từng byte qua các trang; hoà thì lấy giá trị xuất hiện trước.
function columnMode(raw, ps, n, pages, j) {
  const cnt = new Uint32Array(256);
  const first = new Int32Array(256).fill(-1);
  for (let k = 0; k < pages.length; k++) {
    const v = raw[pages[k] * ps + j];
    if (cnt[v] === 0) first[v] = k;
    cnt[v]++;
  }
  let best = -1, bestCnt = -1, bestFirst = Infinity;
  for (let v = 0; v < 256; v++) {
    if (cnt[v] === 0) continue;
    if (cnt[v] > bestCnt || (cnt[v] === bestCnt && first[v] < bestFirst)) {
      best = v; bestCnt = cnt[v]; bestFirst = first[v];
    }
  }
  return best;
}

function allPages(n) {
  const a = new Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  return a;
}

// Trả về danh sách ứng viên đã giải mã (chưa kiểm tra). Mỗi ứng viên là {ps, data}.
function* candidates(raw) {
  for (const ps of PAGE_SIZES) {
    if (raw.length % ps !== 0 || raw.length === 0) continue;
    const n = raw.length / ps;
    const all = allPages(n);

    const rough = new Uint8Array(ps);
    for (let j = 0; j < ps; j++) rough[j] = columnMode(raw, ps, n, all, j);

    // Độ giống của từng trang với mặt nạ thô
    const sc = [];
    for (let pg = 1; pg < n; pg++) {
      let z = 0;
      const o = pg * ps;
      for (let j = 0; j < ps; j++) if (raw[o + j] === rough[j]) z++;
      sc.push([z, pg]);
    }
    sc.sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]));

    const k = Math.max(8, Math.min(64, Math.floor((n - 1) / 4)));
    const sp = sc.slice(0, k).filter(([z]) => z >= ps / 2).map(([, pg]) => pg);

    const cands = [];
    if (sp.length >= 3) {
      const fine = new Uint8Array(ps);
      for (let j = 24; j < ps; j++) fine[j] = columnMode(raw, ps, n, sp, j);
      cands.push(fine);
    }
    cands.push(new Uint8Array(rough));

    const h = [...MAGIC, (ps >> 8) & 255, ps & 255, 1, 1, 0, 0x40, 0x20, 0x20];
    const nBytes = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    for (const m of cands) {
      for (let i = 0; i < 24; i++) m[i] = raw[i] ^ h[i];
      for (let i = 0; i < 4; i++) m[28 + i] = raw[28 + i] ^ nBytes[i];
      for (const wv of [[1, 1], [2, 2]]) {
        m[18] = raw[18] ^ wv[0];
        m[19] = raw[19] ^ wv[1];
        const out = new Uint8Array(raw.length);
        for (let pg = 0; pg < n; pg++) {
          const o = pg * ps;
          for (let j = 0; j < ps; j++) out[o + j] = raw[o + j] ^ m[j];
        }
        yield { ps, data: out };
      }
    }
  }
}

// Thử từng ứng viên: đúng khi SQLite mở được và đọc được sqlite_master.
export function unmaskGtp(raw, SQL) {
  for (const cand of candidates(raw)) {
    try {
      const db = new SQL.Database(cand.data);
      db.exec("select count(*) from sqlite_master");
      return db;
    } catch {
      // thử ứng viên tiếp theo
    }
  }
  throw new Error("Không gỡ được mặt nạ GTP: file không đúng cấu trúc đã biết.");
}

// Đọc dữ liệu thửa từ GTP. Cấu trúc theo schema DC99.gtp (đã kiểm: 986 thửa).
// - ThuaDat: thửa, tờ, số thửa, diện tích, địa chỉ.
// - ThuaDatTopo: elementId của đường ranh trong DGN (khoá nối chính).
// - NhanDiaChinh: elementId của nhãn số thửa, diện tích, loại đất trong DGN.
// - DangKyThua -> Nguoi: chủ sử dụng.
// - ThongTinMoRong: mã xã, số tờ (dùng làm khoá tờ).
function rowsOf(db, sql) {
  const res = db.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
}

export function readThuaRecords(db) {
  const thua = new Map();
  for (const r of rowsOf(db, "SELECT thuaDatId, soHieuToBanDo, soThuTuThua, dienTich, diaChi FROM ThuaDat")) {
    thua.set(r.thuaDatId, {
      thuaDatId: r.thuaDatId,
      soHieuToBanDo: String(r.soHieuToBanDo ?? ""),
      soThuTuThua: String(r.soThuTuThua ?? ""),
      dienTich: Number(r.dienTich) || 0,
      diaChi: r.diaChi || "",
      ringElems: [],   // elementId đường ranh (mọi vòng)
      labelIds: { soThua: null, dienTich: null, loaiDat: null },
      owners: [],
    });
  }
  for (const r of rowsOf(db, "SELECT thuaDatId, elementId FROM ThuaDatTopo")) {
    const t = thua.get(r.thuaDatId);
    if (t && r.elementId != null) t.ringElems.push(Number(r.elementId));
  }
  for (const r of rowsOf(db, "SELECT thuaDatId, soThuaId, dienTichId, loaiDatId FROM NhanDiaChinh")) {
    const t = thua.get(r.thuaDatId);
    if (!t) continue;
    t.labelIds = { soThua: r.soThuaId, dienTich: r.dienTichId, loaiDat: r.loaiDatId };
  }
  const owners = rowsOf(
    db,
    "SELECT d.thuaDatId AS thuaDatId, n.hoTen AS hoTen, n.hoTen2 AS hoTen2 FROM DangKyThua d JOIN Nguoi n ON n.nguoiId = d.nguoiId",
  );
  for (const r of owners) {
    const t = thua.get(r.thuaDatId);
    if (!t) continue;
    for (const nm of [r.hoTen, r.hoTen2]) if (nm && String(nm).trim()) t.owners.push(String(nm).trim());
  }
  const maXa = rowsOf(db, "SELECT truong, giaTri FROM ThongTinMoRong WHERE truong IN ('MaXa','TenXa','soHieuBanDo')");
  const meta = Object.fromEntries(maXa.map((r) => [r.truong, r.giaTri]));
  return { thua: [...thua.values()], meta };
}

// Điểm vào: bytes của file .gtp, và hàm khởi tạo sql.js (initSqlJs).
export async function readGtp(bytes, initSql) {
  const SQL = await initSql();
  const db = unmaskGtp(bytes, SQL);
  try {
    return readThuaRecords(db);
  } finally {
    db.close();
  }
}
