// Máy chủ KKĐK bản đầu: đăng nhập, phân quyền 3 vai trò, sửa chủ sử dụng/loại đất, lịch sử sửa.
// Không nhận file bản đồ. Chỉ nhận thuộc tính thửa người dùng nhập/sửa.
// Chạy: node server/server.mjs  (biến môi trường: KKDK_PORT, KKDK_HOST, KKDK_DATA, KKDK_HTTPS=1,
//        KKDK_ADMIN_USER, KKDK_ADMIN_PASS — chỉ dùng khi chưa có tài khoản nào).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, "..", "public");
const DATA_DIR = process.env.KKDK_DATA || path.join(ROOT, "data");
const PORT = Number(process.env.KKDK_PORT || 8080);
const HOST = process.env.KKDK_HOST || "127.0.0.1";
const SECURE_COOKIE = process.env.KKDK_HTTPS === "1";

const SESSION_MS = 8 * 60 * 60 * 1000;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;

export const ROLES = { admin: "Quản trị", nhap: "Người nhập", kiem: "Người kiểm" };
// Mã loại đất hiện trạng lấy từ bảng DM75_LoaiDatHienTrang của GTP mẫu (xem public/loai_dat.json).
// Một thửa có thể ghép nhiều mã, ví dụ "ONT+CLN".
export const LAND_USE = JSON.parse(fs.readFileSync(path.join(ROOT, "..", "public", "loai_dat.json"), "utf8"));
const DEFAULT_COLORS = JSON.parse(fs.readFileSync(path.join(PUBLIC, "mau_loai_dat.json"), "utf8"));
const landUseOk = (v) => v.split("+").every((c) => Object.prototype.hasOwnProperty.call(LAND_USE, c));

fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(path.join(DATA_DIR, "kkdk.db"));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','nhap','kiem')),
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  last_login INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS parcels (
  id INTEGER PRIMARY KEY,
  sheet TEXT NOT NULL,
  parcel_no TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL DEFAULT '',
  owner_address TEXT NOT NULL DEFAULT '',
  land_use TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id),
  updated_at INTEGER,
  UNIQUE (sheet, parcel_no)
);
CREATE TABLE IF NOT EXISTS parcel_history (
  id INTEGER PRIMARY KEY,
  parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE TABLE IF NOT EXISTS gtp_sheets (
  id INTEGER PRIMARY KEY,
  sheet TEXT NOT NULL UNIQUE,
  ma_xa TEXT NOT NULL,
  to_ban_do TEXT NOT NULL,
  ten_xa TEXT NOT NULL DEFAULT '',
  thua_count INTEGER NOT NULL,
  imported_by INTEGER REFERENCES users(id),
  imported_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gtp_thua (
  id INTEGER PRIMARY KEY,
  sheet_id INTEGER NOT NULL REFERENCES gtp_sheets(id) ON DELETE CASCADE,
  thua_dat_id TEXT NOT NULL,
  so_thua TEXT NOT NULL,
  dien_tich REAL NOT NULL,
  dia_chi TEXT NOT NULL DEFAULT '',
  owners TEXT NOT NULL DEFAULT '[]',
  ring_elems TEXT NOT NULL DEFAULT '[]',
  label_ids TEXT NOT NULL DEFAULT '{}',
  UNIQUE (sheet_id, thua_dat_id)
);
`);

// Nâng cấp CSDL cũ: thêm cột cho bảng parcels. source: "nhan" = nạp từ nhãn quy chủ, "sua" = đã sửa tay.
const parcelCols = new Set(db.prepare("PRAGMA table_info(parcels)").all().map((c) => c.name));
if (!parcelCols.has("area")) db.exec("ALTER TABLE parcels ADD COLUMN area REAL");
if (!parcelCols.has("source")) {
  db.exec("ALTER TABLE parcels ADD COLUMN source TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE parcels SET source = 'sua' WHERE updated_by IS NOT NULL");
}

// ---- Dữ liệu GTP trên máy chủ ----------------------------------------------
// Chủ sử dụng là dữ liệu cá nhân thật (đã chốt lưu lên máy chủ). Không ghi tên chủ vào nhật ký.
function saveGtpSheet(user, sheet, body) {
  const meta = body.meta || {};
  const maXa = text(meta.MaXa, "Mã xã", 20);
  const toBanDo = text(String(meta.soHieuBanDo ?? ""), "Số tờ", 10);
  const tenXa = text(meta.TenXa, "Tên xã", 100, { required: false });
  if (sheet !== `${maXa}-${toBanDo}`) throw new HttpError(400, "Khoá tờ không khớp mã xã và số tờ.");
  if (!Array.isArray(body.thua) || body.thua.length === 0 || body.thua.length > 20000) {
    throw new HttpError(400, "Danh sách thửa không hợp lệ.");
  }
  const rows = body.thua.map((t) => {
    const thuaId = text(String(t.thuaDatId ?? ""), "Mã thửa", 20);
    const so = text(String(t.soThuTuThua ?? ""), "Số thửa", 10);
    if (!PARCEL_RE.test(so)) throw new HttpError(400, `Số thửa không hợp lệ: ${so}`);
    const dt = Number(t.dienTich);
    if (!Number.isFinite(dt) || dt < 0 || dt > 1e9) throw new HttpError(400, "Diện tích không hợp lệ.");
    const dc = text(String(t.diaChi ?? ""), "Địa chỉ", 300, { required: false });
    const owners = (Array.isArray(t.owners) ? t.owners.slice(0, 4) : [])
      .map((o) => text(String(o), "Chủ sử dụng", 200, { required: false }))
      .filter(Boolean);
    const ring = (Array.isArray(t.ringElems) ? t.ringElems.slice(0, 50000) : []).map(Number).filter(Number.isFinite);
    const li = t.labelIds && typeof t.labelIds === "object" ? t.labelIds : {};
    const labelIds = { soThua: li.soThua ?? null, dienTich: li.dienTich ?? null, loaiDat: li.loaiDat ?? null };
    return [thuaId, so, dt, dc, JSON.stringify(owners), JSON.stringify(ring), JSON.stringify(labelIds)];
  });

  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM gtp_sheets WHERE sheet = ?").run(sheet);
    const r = db
      .prepare("INSERT INTO gtp_sheets (sheet, ma_xa, to_ban_do, ten_xa, thua_count, imported_by, imported_at) VALUES (?,?,?,?,?,?,?)")
      .run(sheet, maXa, toBanDo, tenXa, rows.length, user.id, Date.now());
    const sid = Number(r.lastInsertRowid);
    const ins = db.prepare(
      "INSERT INTO gtp_thua (sheet_id, thua_dat_id, so_thua, dien_tich, dia_chi, owners, ring_elems, label_ids) VALUES (?,?,?,?,?,?,?,?)",
    );
    for (const x of rows) ins.run(sid, ...x);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (String(e.message).includes("UNIQUE")) throw new HttpError(400, "Trùng mã thửa trong GTP.");
    throw e;
  }
  audit(user.id, "gtp_import", `${sheet}: ${rows.length} thửa`);
  return { ok: true, sheet, thua: rows.length };
}

function gtpThuaOut(sheetRow, r) {
  return {
    thuaDatId: r.thua_dat_id,
    soHieuToBanDo: sheetRow.to_ban_do,
    soThuTuThua: r.so_thua,
    dienTich: r.dien_tich,
    diaChi: r.dia_chi,
    owners: JSON.parse(r.owners),
    ringElems: JSON.parse(r.ring_elems),
    labelIds: JSON.parse(r.label_ids),
  };
}

// ---- Mật khẩu và phiên ------------------------------------------------------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(pw, stored) {
  const [scheme, s, h] = String(stored).split("$");
  if (scheme !== "scrypt" || !s || !h) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, "base64"), 64);
  const expected = Buffer.from(h, "base64");
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function audit(userId, action, detail = "") {
  db.prepare("INSERT INTO audit (at, user_id, action, detail) VALUES (?,?,?,?)").run(
    Date.now(),
    userId ?? null,
    action,
    String(detail).slice(0, 500),
  );
}

// ---- Tiện ích HTTP ----------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== "string" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "Content-Type": isJson ? "application/json; charset=utf-8" : headers["Content-Type"] || "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data: blob: https://mt1.google.com; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'",
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, "Dữ liệu gửi lên quá lớn."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "JSON không hợp lệ."));
      }
    });
    req.on("error", reject);
  });
}

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function currentUser(req) {
  const token = parseCookies(req.headers.cookie).kkdk_sid;
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.role, u.active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(sha256(token));
  if (!row || row.expires_at < Date.now() || !row.active) return null;
  return row;
}

function requireUser(req, roles) {
  const u = currentUser(req);
  if (!u) throw new HttpError(401, "Chưa đăng nhập.");
  if (roles && !roles.includes(u.role)) throw new HttpError(403, "Vai trò này không được làm việc đó.");
  return u;
}

// ---- Kiểm tra đầu vào -------------------------------------------------------
const text = (v, name, max, { required = true } = {}) => {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string") throw new HttpError(400, `${name} phải là chữ.`);
  const t = v.trim();
  if (required && !t) throw new HttpError(400, `Thiếu ${name}.`);
  if (t.length > max) throw new HttpError(400, `${name} quá ${max} ký tự.`);
  return t;
};

const SHEET_RE = /^[A-Za-z0-9_.\- ]{1,40}$/;
const PARCEL_RE = /^\d{1,6}$/;

function checkSheet(s) {
  if (!SHEET_RE.test(s || "")) throw new HttpError(400, "Tên tờ bản đồ không hợp lệ.");
  return s;
}
function checkParcelNo(s) {
  if (!PARCEL_RE.test(s || "")) throw new HttpError(400, "Số thửa không hợp lệ.");
  return s;
}

// ---- Tài khoản ban đầu ------------------------------------------------------
export function ensureAdmin() {
  const n = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  if (n > 0) return;
  const user = process.env.KKDK_ADMIN_USER;
  const pass = process.env.KKDK_ADMIN_PASS;
  if (!user || !pass || pass.length < 10) {
    console.error("Chưa có tài khoản. Đặt KKDK_ADMIN_USER và KKDK_ADMIN_PASS (ít nhất 10 ký tự) rồi chạy lại.");
    process.exit(1);
  }
  db.prepare(
    "INSERT INTO users (username, display_name, role, pass_hash, created_at) VALUES (?,?,?,?,?)",
  ).run(user, "Quản trị", "admin", hashPassword(pass), Date.now());
  audit(null, "bootstrap_admin", user);
  console.log(`Đã tạo tài khoản quản trị ban đầu: ${user}`);
}

// ---- Thửa: đọc, sửa, lịch sử ------------------------------------------------
const EDITABLE = ["owner_name", "owner_id", "owner_address", "land_use"];
const LABEL = { owner_name: "Chủ sử dụng", owner_id: "Số định danh", owner_address: "Địa chỉ", land_use: "Loại đất (MĐSD)" };

function parcelRow(sheet, parcelNo) {
  return db.prepare("SELECT * FROM parcels WHERE sheet = ? AND parcel_no = ?").get(sheet, parcelNo);
}

function saveParcel(user, sheet, parcelNo, body) {
  const input = {
    owner_name: text(body.owner_name, "Chủ sử dụng", 500, { required: false }),
    owner_id: text(body.owner_id, "Số định danh", 20, { required: false }),
    owner_address: text(body.owner_address, "Địa chỉ", 500, { required: false }),
    land_use: text(body.land_use, "Loại đất", 60, { required: false }),
  };
  // Mã lạ đọc từ nhãn được giữ nếu người sửa không đổi loại đất.
  const oldLand = parcelRow(sheet, parcelNo)?.land_use;
  if (input.land_use && input.land_use !== oldLand && !landUseOk(input.land_use)) throw new HttpError(400, "Loại đất không có trong danh mục.");
  if (input.owner_id && !/^[0-9A-Za-z]{6,20}$/.test(input.owner_id)) {
    throw new HttpError(400, "Số định danh chỉ gồm chữ và số, 6–20 ký tự.");
  }

  db.exec("BEGIN");
  try {
    let row = parcelRow(sheet, parcelNo);
    const now = Date.now();
    if (!row) {
      db.prepare(
        "INSERT INTO parcels (sheet, parcel_no, owner_name, owner_id, owner_address, land_use, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)",
      ).run(sheet, parcelNo, "", "", "", "", user.id, now);
      row = parcelRow(sheet, parcelNo);
    }
    const changes = [];
    for (const f of EDITABLE) {
      const oldV = row[f] ?? "";
      const newV = input[f];
      if (oldV !== newV) changes.push({ field: f, oldV, newV });
    }
    for (const c of changes) {
      db.prepare("INSERT INTO parcel_history (parcel_id, field, old_value, new_value, user_id, at) VALUES (?,?,?,?,?,?)").run(
        row.id, c.field, c.oldV, c.newV, user.id, now,
      );
    }
    if (changes.length) {
      // Chỉ sửa trường có trong nhãn mới khoá thửa; số định danh không chặn nạp lại.
      const source = changes.some((c) => IMPORT_FIELDS.includes(c.field)) ? "sua" : row.source;
      db.prepare(
        "UPDATE parcels SET owner_name=?, owner_id=?, owner_address=?, land_use=?, updated_by=?, updated_at=?, source=? WHERE id=?",
      ).run(input.owner_name, input.owner_id, input.owner_address, input.land_use, user.id, now, source, row.id);
    }
    db.exec("COMMIT");
    audit(user.id, "save_parcel", `${sheet}/${parcelNo}: ${changes.map((c) => c.field).join(",") || "không đổi"}`);
    return { changed: changes.map((c) => LABEL[c.field]) };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ---- Nạp thuộc tính thửa từ nhãn quy chủ ------------------------------------
// Thửa chưa có: thêm. Thửa đã nạp từ nhãn: cập nhật theo nhãn, có lịch sử.
// Thửa đã sửa tay: KHÔNG đè, chỉ báo lệch. Trùng số thửa trong một lần nạp: bỏ qua và báo.
const IMPORT_FIELDS = ["owner_name", "owner_address", "land_use"];
function importParcels(user, sheet, body) {
  if (!Array.isArray(body.rows) || body.rows.length === 0 || body.rows.length > 20000) {
    throw new HttpError(400, "Danh sách thửa không hợp lệ.");
  }
  const result = { added: 0, updated: 0, unchanged: 0, keptManual: [], duplicates: [], errors: [], missing: [] };
  const counts = new Map();
  for (const r of body.rows) counts.set(String(r?.parcel_no), (counts.get(String(r?.parcel_no)) || 0) + 1);
  result.duplicates = [...counts].filter(([, n]) => n > 1).map(([no]) => no);
  const now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of body.rows) {
      const no = String(r?.parcel_no ?? "");
      if (counts.get(no) > 1) continue;
      let v;
      try {
        checkParcelNo(no);
        v = {
          owner_name: text(r.owner_name ?? "", "Chủ sử dụng", 500, { required: false }),
          owner_address: text(r.owner_address ?? "", "Địa chỉ", 500, { required: false }),
          land_use: text(r.land_use ?? "", "Loại đất", 60, { required: false }),
        };
        if (v.land_use && !/^[A-Z]{3}(\+[A-Z]{3})*$/.test(v.land_use)) throw new HttpError(400, "Mã loại đất không hợp lệ.");
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        result.errors.push({ parcel_no: no.slice(0, 10), error: e.message });
        continue;
      }
      const area = Number(r.area) > 0 && Number(r.area) < 1e9 ? Number(r.area) : null;
      const row = parcelRow(sheet, no);
      if (!row) {
        db.prepare(
          "INSERT INTO parcels (sheet, parcel_no, owner_name, owner_address, land_use, area, source) VALUES (?,?,?,?,?,?,'nhan')",
        ).run(sheet, no, v.owner_name, v.owner_address, v.land_use, area);
        result.added++;
        continue;
      }
      const diff = IMPORT_FIELDS.filter((f) => row[f] !== v[f]);
      if (row.source === "sua") {
        if (diff.length) result.keptManual.push(no);
        else result.unchanged++;
        if (area !== null && area !== row.area) db.prepare("UPDATE parcels SET area=? WHERE id=?").run(area, row.id);
        continue;
      }
      for (const f of diff) {
        db.prepare("INSERT INTO parcel_history (parcel_id, field, old_value, new_value, user_id, at) VALUES (?,?,?,?,?,?)")
          .run(row.id, f, row[f], v[f], user.id, now);
      }
      db.prepare("UPDATE parcels SET owner_name=?, owner_address=?, land_use=?, area=?, source='nhan' WHERE id=?")
        .run(v.owner_name, v.owner_address, v.land_use, area ?? row.area, row.id);
      result[diff.length ? "updated" : "unchanged"]++;
    }
    // Thửa đang có trong CSDL mà lần nạp này không còn nhãn: chỉ báo, không xoá.
    result.missing = db.prepare("SELECT parcel_no FROM parcels WHERE sheet=?").all(sheet).map((x) => x.parcel_no).filter((no) => !counts.has(no));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  audit(user.id, "import_parcels", `${sheet}: +${result.added} ~${result.updated} giữ sửa tay ${result.keptManual.length}`);
  return result;
}

// ---- Bộ định tuyến ----------------------------------------------------------
async function handleApi(req, res, url) {
  const m = req.method;
  const p = url.pathname;

  if (m === "POST" && p === "/api/login") {
    const body = await readJson(req);
    const username = text(body.username, "Tên đăng nhập", 64);
    const password = typeof body.password === "string" ? body.password : "";
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    const now = Date.now();
    // Thông báo chung để không lộ tài khoản nào tồn tại.
    const fail = () => {
      if (user) {
        const cnt = user.failed_count + 1;
        db.prepare("UPDATE users SET failed_count=?, locked_until=? WHERE id=?").run(
          cnt,
          cnt >= LOCK_AFTER ? now + LOCK_MS : 0,
          user.id,
        );
      }
      audit(user?.id ?? null, "login_fail", username);
      throw new HttpError(401, "Sai tên đăng nhập hoặc mật khẩu.");
    };
    if (user && user.locked_until > now) {
      audit(user.id, "login_locked", username);
      throw new HttpError(429, "Tài khoản tạm khoá do nhập sai nhiều lần. Thử lại sau 15 phút.");
    }
    if (!user || !user.active || !verifyPassword(password, user.pass_hash)) fail();

    db.prepare("UPDATE users SET failed_count=0, locked_until=0, last_login=? WHERE id=?").run(now, user.id);
    const token = crypto.randomBytes(32).toString("base64url");
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)").run(sha256(token), user.id, now + SESSION_MS);
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    audit(user.id, "login", username);
    const cookie = `kkdk_sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${SECURE_COOKIE ? "; Secure" : ""}`;
    return { status: 200, body: { username: user.username, display_name: user.display_name, role: user.role, role_name: ROLES[user.role] }, headers: { "Set-Cookie": cookie } };
  }

  if (m === "POST" && p === "/api/logout") {
    const token = parseCookies(req.headers.cookie).kkdk_sid;
    if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
    return { status: 200, body: { ok: true }, headers: { "Set-Cookie": `kkdk_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` } };
  }

  if (m === "GET" && p === "/api/me") {
    const u = requireUser(req);
    return { status: 200, body: { username: u.username, display_name: u.display_name, role: u.role, role_name: ROLES[u.role] } };
  }

  if (p === "/api/land-colors") {
    if (m === "GET") {
      requireUser(req);
      const row = db.prepare("SELECT value FROM settings WHERE key = ?").get("land_colors");
      return { status: 200, body: row ? JSON.parse(row.value) : DEFAULT_COLORS };
    }
    if (m === "PUT" || m === "PATCH") {
      requireUser(req, ["admin"]);
      const colors = await readJson(req);
      if (!colors || typeof colors !== "object" || Array.isArray(colors) || Object.entries(colors).some(([code, value]) => !Object.hasOwn(LAND_USE, code) || (!(m === "PATCH" && value === null) && (!Number.isInteger(value) || value < 0 || value > 255)))) {
        throw new HttpError(400, "Mã đất hoặc số màu không hợp lệ.");
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        let updated = colors;
        if (m === "PATCH") {
          const row = db.prepare("SELECT value FROM settings WHERE key = ?").get("land_colors");
          updated = row ? JSON.parse(row.value) : { ...DEFAULT_COLORS };
          for (const [code, value] of Object.entries(colors)) {
            if (value === null) delete updated[code];
            else updated[code] = value;
          }
        }
        db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("land_colors", JSON.stringify(updated));
        db.exec("COMMIT");
        return { status: 200, body: updated };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  }

  if (m === "GET" && p === "/api/meta") {
    requireUser(req);
    return { status: 200, body: { roles: ROLES, land_use: LAND_USE } };
  }

  if (m === "GET" && p === "/api/parcels") {
    requireUser(req);
    const sheet = checkSheet(url.searchParams.get("sheet"));
    const rows = db
      .prepare("SELECT parcel_no, owner_name, owner_id, owner_address, land_use, area, source, updated_at FROM parcels WHERE sheet = ?")
      .all(sheet);
    return { status: 200, body: { sheet, parcels: rows } };
  }

  const importMatch = p.match(/^\/api\/sheets\/([^/]+)\/import$/);
  if (importMatch && m === "PUT") {
    const u = requireUser(req, ["admin", "nhap"]);
    const sheet = checkSheet(decodeURIComponent(importMatch[1]));
    const body = await readJson(req, 8 * 1024 * 1024);
    return { status: 200, body: importParcels(u, sheet, body) };
  }

  const parcelMatch = p.match(/^\/api\/parcels\/([^/]+)\/([^/]+)(\/history)?$/);
  if (parcelMatch) {
    const sheet = checkSheet(decodeURIComponent(parcelMatch[1]));
    const parcelNo = checkParcelNo(decodeURIComponent(parcelMatch[2]));
    const isHistory = !!parcelMatch[3];
    if (m === "GET" && !isHistory) {
      requireUser(req);
      const row = parcelRow(sheet, parcelNo);
      return { status: 200, body: row ? { ...publicParcel(row) } : { sheet, parcel_no: parcelNo, owner_name: "", owner_id: "", owner_address: "", land_use: "", updated_at: null } };
    }
    if (m === "GET" && isHistory) {
      requireUser(req);
      const row = parcelRow(sheet, parcelNo);
      if (!row) return { status: 200, body: { history: [] } };
      const hist = db
        .prepare(
          `SELECT h.field, h.old_value, h.new_value, h.at, u.display_name AS by_name
           FROM parcel_history h JOIN users u ON u.id = h.user_id WHERE h.parcel_id = ? ORDER BY h.id DESC LIMIT 200`,
        )
        .all(row.id);
      return { status: 200, body: { history: hist.map((h) => ({ ...h, field_label: LABEL[h.field] })) } };
    }
    if (m === "PUT" && !isHistory) {
      const u = requireUser(req, ["admin", "nhap"]);
      const body = await readJson(req);
      const result = saveParcel(u, sheet, parcelNo, body);
      return { status: 200, body: { ok: true, ...result } };
    }
  }

  if (m === "GET" && p === "/api/sheets") {
    requireUser(req);
    const rows = db
      .prepare("SELECT sheet, ma_xa, to_ban_do, ten_xa, thua_count, imported_at FROM gtp_sheets ORDER BY sheet")
      .all();
    return { status: 200, body: { sheets: rows } };
  }

  const sheetGtp = p.match(/^\/api\/sheets\/([^/]+)\/gtp$/);
  if (sheetGtp) {
    const sheet = checkSheet(decodeURIComponent(sheetGtp[1]));
    if (m === "GET") {
      requireUser(req);
      const s = db.prepare("SELECT * FROM gtp_sheets WHERE sheet = ?").get(sheet);
      if (!s) throw new HttpError(404, "Chưa có GTP cho tờ này.");
      const rows = db.prepare("SELECT * FROM gtp_thua WHERE sheet_id = ? ORDER BY id").all(s.id);
      return {
        status: 200,
        body: {
          sheet,
          meta: { MaXa: s.ma_xa, soHieuBanDo: s.to_ban_do, TenXa: s.ten_xa },
          thua: rows.map((r) => gtpThuaOut(s, r)),
        },
      };
    }
    if (m === "PUT") {
      const u = requireUser(req, ["admin", "nhap"]);
      const body = await readJson(req, 8 * 1024 * 1024);
      return { status: 200, body: saveGtpSheet(u, sheet, body) };
    }
  }

  if (p === "/api/users" || p.startsWith("/api/users/")) {
    const u = requireUser(req, ["admin"]);
    if (m === "GET" && p === "/api/users") {
      const rows = db.prepare("SELECT id, username, display_name, role, active, last_login FROM users ORDER BY id").all();
      return { status: 200, body: { users: rows } };
    }
    if (m === "POST" && p === "/api/users") {
      const body = await readJson(req);
      const username = text(body.username, "Tên đăng nhập", 64);
      if (!/^[A-Za-z0-9_.]{3,64}$/.test(username)) throw new HttpError(400, "Tên đăng nhập chỉ gồm chữ, số, dấu chấm, gạch dưới.");
      const displayName = text(body.display_name, "Họ tên", 100);
      const role = text(body.role, "Vai trò", 10);
      if (!ROLES[role]) throw new HttpError(400, "Vai trò không hợp lệ.");
      const pw = typeof body.password === "string" ? body.password : "";
      if (pw.length < 10) throw new HttpError(400, "Mật khẩu ít nhất 10 ký tự.");
      try {
        const r = db
          .prepare("INSERT INTO users (username, display_name, role, pass_hash, created_at) VALUES (?,?,?,?,?)")
          .run(username, displayName, role, hashPassword(pw), Date.now());
        audit(u.id, "create_user", `${username} (${role})`);
        return { status: 201, body: { id: Number(r.lastInsertRowid), username } };
      } catch (e) {
        if (String(e.message).includes("UNIQUE")) throw new HttpError(409, "Tên đăng nhập đã có.");
        throw e;
      }
    }
    const idMatch = p.match(/^\/api\/users\/(\d+)$/);
    if (m === "PATCH" && idMatch) {
      const id = Number(idMatch[1]);
      if (id === u.id) throw new HttpError(400, "Không tự đổi quyền hoặc khoá chính mình ở đây.");
      const body = await readJson(req);
      if (body.role !== undefined) {
        if (!ROLES[body.role]) throw new HttpError(400, "Vai trò không hợp lệ.");
        db.prepare("UPDATE users SET role=? WHERE id=?").run(body.role, id);
      }
      if (body.active !== undefined) db.prepare("UPDATE users SET active=? WHERE id=?").run(body.active ? 1 : 0, id);
      if (body.password !== undefined) {
        if (typeof body.password !== "string" || body.password.length < 10) throw new HttpError(400, "Mật khẩu ít nhất 10 ký tự.");
        db.prepare("UPDATE users SET pass_hash=?, failed_count=0, locked_until=0 WHERE id=?").run(hashPassword(body.password), id);
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
      }
      audit(u.id, "update_user", `id=${id} ${Object.keys(body).join(",")}`);
      return { status: 200, body: { ok: true } };
    }
  }

  throw new HttpError(404, "Không có API này.");
}

function publicParcel(row) {
  return {
    sheet: row.sheet,
    parcel_no: row.parcel_no,
    owner_name: row.owner_name,
    owner_id: row.owner_id,
    owner_address: row.owner_address,
    land_use: row.land_use,
    area: row.area,
    source: row.source,
    updated_at: row.updated_at,
  };
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm", ".json": "application/json; charset=utf-8" };

function serveStatic(res, pathname) {
  const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const full = path.normalize(path.join(PUBLIC, rel));
  if (!full.startsWith(PUBLIC + path.sep) && full !== PUBLIC) return send(res, 403, "Cấm.");
  fs.readFile(full, (err, data) => {
    if (err) return send(res, 404, "Không thấy tệp.");
    send(res, 200, data, { "Content-Type": MIME[path.extname(full)] || "application/octet-stream" });
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      if (url.pathname.startsWith("/api/")) {
        const out = await handleApi(req, res, url);
        return send(res, out.status, out.body, out.headers || {});
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Không cho phép.");
      serveStatic(res, url.pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: "Lỗi máy chủ." });
    }
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("server.mjs")) {
  ensureAdmin();
  createServer().listen(PORT, HOST, () => {
    console.log(`KKĐK chạy tại http://${HOST}:${PORT}`);
  });
}
