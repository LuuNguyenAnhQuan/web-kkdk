// Kiểm thử: lưu GTP lên máy chủ thử (DB riêng), đọc lại, ghép với DGN, xuất nhãn. Chỉ in số liệu.
import fs from "node:fs";
import { spawn } from "node:child_process";
import initSqlJs from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/sqljs/node_modules/sql.js/dist/sql-wasm.js";
import { unmaskGtp, readThuaRecords } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/gtp.js";
import { parseDgn } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/dgn.js";
import { buildParcels } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/thua.js";
import { ghepGtp, sheetKeyOf } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/ghep.js";
import { buildOwnerLabels } from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/nhan.js";
const external = process.env.KKDK_TEST_BASE;
const BASE = (external || "http://127.0.0.1:8793").replace(/\/$/, "");
const gtpFile = process.env.KKDK_TEST_GTP;
const dgnFile = process.env.KKDK_TEST_DGN;
if (!gtpFile || !dgnFile) throw new Error("Đặt KKDK_TEST_GTP và KKDK_TEST_DGN trỏ tới bộ mẫu kiểm thử được phép.");
const env = { ...process.env, KKDK_PORT: "8793", KKDK_DATA: "D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/data-gtp-test", KKDK_ADMIN_USER: "admin_gtp", KKDK_ADMIN_PASS: "MatKhauGtp_2026" };
const srv = external ? null : spawn(process.execPath, ["D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/server/server.mjs"], { env, stdio: "ignore" });
if (srv) await new Promise((r) => setTimeout(r, 800));
let fail = 0;
const ok = (c, n) => { console.log(c ? "PASS" : "FAIL", n); if (!c) fail++; };
try {
  const login = await fetch(BASE + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: external ? "admin_test" : "admin_gtp", password: external ? "MatKhauThu_2026" : "MatKhauGtp_2026" }) });
  const ck = login.headers.get("set-cookie").split(";")[0];
  const H = { "Content-Type": "application/json", Cookie: ck };

  // Đọc trực tiếp từ file để so sánh
  const SQL = await initSqlJs();
  const db = unmaskGtp(new Uint8Array(fs.readFileSync(gtpFile)), SQL);
  const gtp = readThuaRecords(db); db.close();
  const doc = await parseDgn(new Uint8Array(fs.readFileSync(dgnFile)));
  const sheet = sheetKeyOf(gtp, gtp.thua[0]);
  const direct = ghepGtp(doc, buildParcels(doc), gtp).stats;

  const put = await fetch(`${BASE}/api/sheets/${encodeURIComponent(sheet)}/gtp`, { method: "PUT", headers: H, body: JSON.stringify({ meta: gtp.meta, thua: gtp.thua }) });
  const putBody = await put.json();
  ok(put.status === 200 && putBody.thua === gtp.thua.length, `lưu GTP lên máy chủ: ${putBody.thua ?? putBody.error} thửa`);

  const list = await (await fetch(BASE + "/api/sheets", { headers: H })).json();
  ok(list.sheets.some((s) => s.sheet === sheet), "danh sách tờ có tờ vừa lưu");

  const get = await (await fetch(`${BASE}/api/sheets/${encodeURIComponent(sheet)}/gtp`, { headers: H })).json();
  ok(get.thua.length === gtp.thua.length, "đọc lại đủ số thửa");
  const viaServer = ghepGtp(doc, buildParcels(doc), { thua: get.thua, meta: get.meta }).stats;
  ok(viaServer.ghepElementId === direct.ghepElementId && viaServer.chuaGhep === direct.chuaGhep, `ghép sau khi đọc máy chủ giống trực tiếp (${viaServer.ghepElementId}/${direct.ghepElementId})`);

  // Xuất nhãn (dùng kết quả đọc từ máy chủ)
  const res = buildParcels(doc);
  ghepGtp(doc, res, { thua: get.thua, meta: get.meta });
  const labels = buildOwnerLabels(doc, res.parcels, sheet);
  ok(labels.length === get.thua.length, `xuất ${labels.length} nhãn chủ, bằng số thửa GTP`);
  ok(labels.every((l) => Array.isArray(l.vị_trí_m) && Number.isFinite(l.vị_trí_m[0])), "mọi nhãn có toạ độ mét");

  // Ghi đè và kiểm tra quyền
  const kiem = await fetch(`${BASE}/api/sheets/${encodeURIComponent(sheet)}/gtp`, { method: "PUT", headers: { ...H }, body: JSON.stringify({ meta: gtp.meta, thua: [] }) });
  ok(kiem.status === 400, "thửa rỗng bị từ chối");
  const bad = await fetch(`${BASE}/api/sheets/99-99/gtp`, { method: "PUT", headers: H, body: JSON.stringify({ meta: gtp.meta, thua: gtp.thua }) });
  ok(bad.status === 400, "khoá tờ không khớp bị từ chối");
  const anon = await fetch(`${BASE}/api/sheets/${encodeURIComponent(sheet)}/gtp`);
  ok(anon.status === 401, "không đăng nhập không đọc được GTP");
} catch (e) { console.error(e); fail++; }
finally { if (srv) { srv.kill(); await new Promise((r)=>setTimeout(r,500)); try { (await import("node:fs")).rmSync("D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/data-gtp-test",{recursive:true,force:true}); } catch {} } // xoá DB thử do Node mở
  console.log(fail ? `${fail} lỗi` : "Tất cả đạt"); process.exit(fail ? 1 : 0); }
