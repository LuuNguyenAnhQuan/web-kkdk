// Kiểm thử API bằng dữ liệu giả (không dùng dữ liệu thật). Chạy máy chủ HTTP riêng trên cổng tự cấp.
import fs from "node:fs";
import { once } from "node:events";
let BASE = process.env.KKDK_TEST_BASE;
let srv, db;
if (!BASE) {
  const DATA = process.env.KKDK_TEST_DATA || "D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/data-test";
  if (process.env.KKDK_TEST_DATA) {
    if (fs.existsSync(DATA)) throw new Error("Thư mục kiểm thử riêng phải chưa tồn tại.");
  } else fs.rmSync(DATA, { recursive: true, force: true });
  Object.assign(process.env, { KKDK_DATA: DATA, KKDK_ADMIN_USER: "admin_test", KKDK_ADMIN_PASS: "MatKhauThu_2026" });
  const server = await import("../server/server.mjs");
  server.ensureAdmin();
  db = server.db;
  srv = server.createServer();
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  BASE = "http://127.0.0.1:" + srv.address().port;
}
BASE = BASE.replace(/\/$/, "");
console.log("Máy chủ kiểm thử HTTP tại " + BASE);

let failures = 0;
const ok = (cond, name) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

async function call(method, path, body, cookie) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get("set-cookie");
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data, cookie: setCookie ? setCookie.split(";")[0] : null, headers: res.headers };
}

try {
  // Đăng nhập admin
  const a = await call("POST", "/api/login", { username: "admin_test", password: "MatKhauThu_2026" });
  ok(a.status === 200 && a.cookie, "admin đăng nhập, nhận cookie");
  const adminCk = a.cookie;
  ok(a.headers.get("set-cookie").includes("HttpOnly") && a.headers.get("set-cookie").includes("SameSite=Strict"), "cookie HttpOnly + SameSite=Strict");

  // Tạo tài khoản người nhập và người kiểm
  const u1 = await call("POST", "/api/users", { username: "nguoi_nhap", display_name: "Người nhập thử", role: "nhap", password: "MatKhauNhap_2026" }, adminCk);
  const u2 = await call("POST", "/api/users", { username: "nguoi_kiem", display_name: "Người kiểm thử", role: "kiem", password: "MatKhauKiem_2026" }, adminCk);
  ok(u1.status === 201 && u2.status === 201, "admin tạo được 2 tài khoản");
  for (const body of [[], "x", 5]) {
    const patch = await call("PATCH", `/api/users/${u1.data.id}`, body, adminCk);
    ok(patch.status === 200 && patch.data?.ok === true, `PATCH tài khoản với body ${JSON.stringify(body)} trả 200`);
  }
  const dup = await call("POST", "/api/users", { username: "nguoi_nhap", display_name: "x", role: "nhap", password: "MatKhauNhap_2026" }, adminCk);
  ok(dup.status === 409, "trùng tên đăng nhập bị từ chối");
  const concurrentUsers = await Promise.all(Array.from({length: 2}, () =>
    call("POST", "/api/users", { username: "trung_thu", display_name: "Thử đồng thời", role: "nhap", password: "MatKhauNhap_2026" }, adminCk)));
  ok(concurrentUsers.map(r => r.status).sort().join() === "201,409", "tạo trùng tên đăng nhập đồng thời: 201 và 409");
  const weak = await call("POST", "/api/users", { username: "yeu", display_name: "x", role: "nhap", password: "ngan" }, adminCk);
  ok(weak.status === 400, "mật khẩu ngắn bị từ chối");

  const nhap = await call("POST", "/api/login", { username: "nguoi_nhap", password: "MatKhauNhap_2026" });
  const kiem = await call("POST", "/api/login", { username: "nguoi_kiem", password: "MatKhauKiem_2026" });
  const nhapCk = nhap.cookie, kiemCk = kiem.cookie;

  const colors0 = await call("GET", "/api/land-colors", null, adminCk);
  ok(colors0.status === 200 && colors0.data.LUC === 5 && colors0.data.ONT === 41, "Bảng màu đất mặc định theo Phụ lục V");
  const colorsPut = await call("PUT", "/api/land-colors", { LUC: 0, ONT: 255 }, adminCk);
  ok(colorsPut.status === 200, "Admin lưu màu 0 và 255");
  const colorsRead = await call("GET", "/api/land-colors", null, kiemCk);
  ok(colorsRead.status === 200 && colorsRead.data.LUC === 0 && colorsRead.data.ONT === 255, "Đọc lại bảng màu");
  ok((await call("PUT", "/api/land-colors", { LUC: 1 }, nhapCk)).status === 403, "Người nhập không sửa màu");
  ok((await call("PUT", "/api/land-colors", { LUC: 1 }, kiemCk)).status === 403, "Người kiểm không sửa màu");
  ok((await call("PUT", "/api/land-colors", { LUC: 256 }, adminCk)).status === 400, "Chặn số màu ngoài phạm vi");
  ok((await call("GET", "/api/land-colors")).status === 401, "Bảng màu cần đăng nhập");

  const patched = await Promise.all([call("PATCH", "/api/land-colors", { LUC: 12 }, adminCk), call("PATCH", "/api/land-colors", { ONT: 34 }, adminCk)]);
  const merged = await call("GET", "/api/land-colors", null, kiemCk);
  ok(patched.every(r => r.status === 200) && merged.data.LUC === 12 && merged.data.ONT === 34, "Hai thay đổi khác mã được giữ");
  ok((await call("PATCH", "/api/land-colors", { LUC: null }, adminCk)).status === 200 && !(Object.hasOwn((await call("GET", "/api/land-colors", null, adminCk)).data, "LUC")), "Xóa cấu hình mã đất riêng");
  ok((await call("PATCH", "/api/land-colors", { LUC: 1 }, nhapCk)).status === 403 && (await call("PATCH", "/api/land-colors", { LUC: 1 }, kiemCk)).status === 403, "PATCH màu chỉ dành cho admin");
  // Người kiểm không được sửa
  const kiemPut = await call("PUT", "/api/parcels/TEST01/1", { owner_name: "Chủ giả A", land_use: "LUC" }, kiemCk);
  ok(kiemPut.status === 403, "người kiểm bị cấm sửa (403)");
  // Người nhập sửa được, có lịch sử
  const put1 = await call("PUT", "/api/parcels/TEST01/1", { owner_name: "Chủ giả A", owner_id: "123456789", owner_address: "Địa chỉ giả", land_use: "LUC" }, nhapCk);
  ok(put1.status === 200 && put1.data.changed.length === 4, "người nhập lưu được, ghi 4 trường đổi");
  const put2 = await call("PUT", "/api/parcels/TEST01/1", { owner_name: "Chủ giả B", owner_id: "123456789", owner_address: "Địa chỉ giả", land_use: "ONT" }, adminCk);
  ok(put2.status === 200 && put2.data.changed.length === 2, "sửa lần 2 chỉ ghi 2 trường đổi");
  const hist = await call("GET", "/api/parcels/TEST01/1/history", null, kiemCk);
  const rows = hist.data.history;
  ok(rows.length === 6 && rows.some((h) => h.field === "land_use" && h.old_value === "LUC" && h.new_value === "ONT"), "lịch sử có giá trị cũ/mới, người sửa");
  const list = await call("GET", "/api/parcels?sheet=TEST01", null, kiemCk);
  ok(list.data.parcels.length === 1 && list.data.parcels[0].owner_name === "Chủ giả B", "người kiểm xem được thuộc tính đã lưu");

  // Dữ liệu không hợp lệ
  const badUse = await call("PUT", "/api/parcels/TEST01/2", { land_use: "XYZ" }, nhapCk);
  ok(badUse.status === 400, "loại đất ngoài danh mục bị từ chối");
  const badId = await call("PUT", "/api/parcels/TEST01/2", { owner_id: "a b" }, nhapCk);
  ok(badId.status === 400, "số định danh sai định dạng bị từ chối");
  const badSheet = await call("GET", "/api/parcels?sheet=../../etc", null, nhapCk);
  ok(badSheet.status === 400, "tên tờ có ../ bị từ chối");
  const badNo = await call("PUT", "/api/parcels/TEST01/1a", { owner_name: "x" }, nhapCk);
  ok(badNo.status === 400, "số thửa không phải số bị từ chối");
  ok((await call("GET", "/api/parcels/X/1%0A", null, nhapCk)).status === 400, "số thửa có ký tự xuống dòng bị từ chối");
  const concurrentParcels = await Promise.all(["A", "B"].map(owner_name =>
    call("PUT", "/api/parcels/TEST-CONCURRENT/1", { owner_name, land_use: "ONT" }, nhapCk)));
  const concurrentStored = await call("GET", "/api/parcels?sheet=TEST-CONCURRENT", null, nhapCk);
  ok(concurrentParcels.every(r => r.status === 200) && concurrentStored.data?.parcels?.length === 1, "lưu cùng một thửa đồng thời, không lỗi và không trùng");

  // Không đăng nhập / không phải admin
  ok((await call("GET", "/api/parcels?sheet=TEST01")).status === 401, "không cookie: 401");
  ok((await call("GET", "/api/users", null, nhapCk)).status === 403, "người nhập không xem được danh sách tài khoản");

  // Nạp thuộc tính từ nhãn quy chủ
  const imp = (rows, ck = adminCk) => call("PUT", "/api/sheets/TEST-2/import", { rows }, ck);
  const r1 = { parcel_no: "1", owner_name: "Chủ giả 1", owner_address: "Xóm giả", land_use: "ONT+CLN", area: 100.5 };
  const r2 = { parcel_no: "2", owner_name: "Chủ giả 2", land_use: "XYZ", area: 50 };
  ok(!!srv || (await imp([r1], nhapCk)).status === 403, "người nhập không được nạp");
  const i1 = await imp([r1, r2]);
  ok(i1.status === 200 && i1.data.added === 2, "nạp lần đầu thêm 2 thửa");
  const i2 = await imp([r1, r2]);
  ok(i2.data.added === 0 && i2.data.unchanged === 2, "nạp lại không nhân đôi");
  const keep = await call("PUT", "/api/parcels/TEST-2/2", { owner_name: "Chủ sửa tay", land_use: "XYZ" }, nhapCk);
  ok(keep.status === 200 && keep.data.changed.length === 1, "sửa tay được, giữ nguyên mã đất lạ");
  ok((await call("PUT", "/api/parcels/TEST-2/2", { land_use: "QQQ" }, nhapCk)).status === 400, "đổi sang mã đất lạ bị từ chối");
  const i3 = await imp([{ ...r1, owner_name: "Chủ giả 1 mới" }, r2]);
  ok(i3.data.updated === 1 && i3.data.keptManual.join() === "2", "nạp lại: cập nhật theo nhãn, không đè bản sửa tay");
  const l2 = (await call("GET", "/api/parcels?sheet=TEST-2", null, kiemCk)).data.parcels;
  const p2 = l2.find((x) => x.parcel_no === "2"), p1 = l2.find((x) => x.parcel_no === "1");
  ok(p2.owner_name === "Chủ sửa tay" && p2.source === "sua" && p1.owner_name === "Chủ giả 1 mới" && p1.area === 100.5, "dữ liệu trong CSDL đúng");
  const i4 = await imp([{ ...r1, parcel_no: "9" }, { ...r1, parcel_no: "9" }, { ...r1, parcel_no: "abc" }]);
  ok(i4.data.added === 0 && i4.data.duplicates.join() === "9" && i4.data.errors.length === 1, "trùng số thửa và số thửa sai được báo, không ghi");
  // Khoá sau 5 lần sai
  const long = Array(12).fill("ONT").join("+"); // 47 ký tự
  const t = (rows) => call("PUT", "/api/sheets/TEST-3/import", { rows }, adminCk);
  const get = async (no) => (await call("GET", "/api/parcels?sheet=TEST-3", null, nhapCk)).data.parcels.find((x) => x.parcel_no === no);
  await t([{ parcel_no: "1", owner_name: "A", land_use: long, area: 10 }, { parcel_no: "2", owner_name: "B" }]);
  ok((await call("PUT", "/api/parcels/TEST-3/1", { owner_name: "A", land_use: long, owner_id: "123456789" }, nhapCk)).status === 200, "sửa được thửa có mã đất dài");
  const again = await t([{ parcel_no: "1", owner_name: "A mới", land_use: long }]);
  const p3 = await get("1");
  ok(again.data.updated === 1 && p3.owner_name === "A mới" && p3.owner_id === "123456789", "chỉ sửa số định danh thì vẫn cập nhật theo nhãn");
  ok(p3.area === 10, "nạp lại không có diện tích thì giữ diện tích cũ");
  ok(again.data.missing.join() === "2", "báo thửa không còn nhãn");
  const orderImport = rows => call("PUT", "/api/sheets/TEST-ORDER/import", { rows }, adminCk);
  const orderFirst = await orderImport(["9", "2", "5"].map(parcel_no => ({ parcel_no })));
  const orderNext = await orderImport(["5", "7"].map(parcel_no => ({ parcel_no })));
  ok(orderFirst.status === 200 && orderFirst.data.added === 3 && orderNext.status === 200 &&
    orderNext.data.added === 1 && orderNext.data.missing.slice().sort().join() === "2,9", "missing đúng danh sách, không lẫn thửa mới");
  // GTP giả: giữ đúng tên trường, JSON lồng và rollback khi trùng mã.
  const gtpMeta = { MaXa: "99", soHieuBanDo: 1, TenXa: "Xã thử" };
  const gtpRow = { thuaDatId: 101, soThuTuThua: 1, dienTich: "12.5", diaChi: "Địa chỉ giả",
    owners: ["A", "B"], ringElems: [4, "5", "sai"], labelIds: { soThua: 6, dienTich: 7 } };
  const gtpPath = "/api/sheets/99-1/gtp";
  if (!srv) ok((await call("PUT", gtpPath, { meta: gtpMeta, thua: [gtpRow] }, nhapCk)).status === 403, "người nhập không ghi đè được GTP");
  const gtpPut = await call("PUT", gtpPath, { meta: gtpMeta, thua: [gtpRow] }, adminCk);
  const gtpGet = await call("GET", gtpPath, null, kiemCk);
  ok(gtpPut.status === 200 && gtpGet.status === 200 &&
    gtpGet.data.meta.MaXa === "99" && gtpGet.data.meta.TenXa === "Xã thử" &&
    gtpGet.data.thua[0].owners.join() === "A,B" && gtpGet.data.thua[0].ringElems.join() === "4,5" &&
    gtpGet.data.thua[0].labelIds.loaiDat === null, "GTP giữ tên trường và kiểu JSON");
  const gtpDup = await call("PUT", gtpPath, { meta: gtpMeta, thua: [gtpRow, gtpRow] }, adminCk);
  const gtpAfter = await call("GET", gtpPath, null, kiemCk);
  ok(gtpDup.status === 400 && gtpAfter.data?.thua?.length === 1, "GTP trùng mã bị từ chối, giữ dữ liệu cũ");
  const gtpUnicode = { ...gtpRow, owners: ["Chủ giả Á", "Chủ giả Bình"], labelIds: { ...gtpRow.labelIds, loaiDat: "Nhãn giả" } };
  const unicodePut = await call("PUT", gtpPath, { meta: gtpMeta, thua: [gtpUnicode] }, adminCk);
  const unicodeGet = await call("GET", gtpPath, null, kiemCk);
  ok(unicodePut.status === 200 && unicodeGet.status === 200 &&
    unicodeGet.data.thua[0].owners.join() === "Chủ giả Á,Chủ giả Bình" &&
    unicodeGet.data.thua[0].labelIds.loaiDat === "Nhãn giả", "GTP đọc lại tiếng Việt trong owners và labelIds");
  if (!srv) { // các tính năng từ đợt 2 chỉ có ở máy chủ C#
  // Số điện thoại, cấp mới/đổi, người kê khai, chống ghi đè, log của tờ
  const u9 = "/api/parcels/TEST-9/1";
  const n1 = await call("PUT", u9, { owner_name: "Chủ giả", phone: "0900000001", reg_type: "moi", version: 0 }, nhapCk);
  const g1 = (await call("GET", u9, null, kiemCk)).data;
  ok(n1.status === 200 && g1.phone === "0900000001" && g1.reg_type === "moi" && g1.declared_name === "Người nhập thử" && g1.version === 1, "lưu số điện thoại (giữ số 0), loại cấp, người kê khai");
  const n2 = await call("PUT", u9, { owner_name: "Chủ giả", reg_type: "doi", version: 1 }, adminCk);
  const g2 = (await call("GET", u9, null, kiemCk)).data;
  ok(n2.status === 200 && g2.reg_type === "doi" && g2.phone === "0900000001" && g2.declared_name === "Người nhập thử", "sửa sau giữ người kê khai đầu tiên, trường không gửi giữ nguyên");
  ok((await call("PUT", u9, { owner_name: "x", version: 1 }, nhapCk)).status === 409, "bản cũ ghi đè bị chặn (409)");
  ok((await call("PUT", u9, { reg_type: "ca hai" }, nhapCk)).status === 400 && (await call("PUT", u9, { phone: "abc" }, nhapCk)).status === 400, "chặn loại cấp và số điện thoại sai");
  const log = await call("GET", "/api/sheets/TEST-9/history", null, kiemCk);
  ok(log.status === 200 && log.data.history.some(h => h.field === "reg_type" && h.old_value === "moi" && h.new_value === "doi" && h.username === "admin_test"), "log của tờ có account sửa sau");
  // Lưu bản đồ: chỉ quản trị
  const upload = async (ck, bytes, gtp) => {
    const form = new FormData();
    form.append("ma_xa", "99"); form.append("label_level", "6");
    form.append("dgn", new Blob([bytes]), "../to thử.dgn");
    if (gtp) form.append("gtp", new Blob([gtp]), "to thử.gtp");
    const res = await fetch(BASE + "/api/maps/99-7", { method: "PUT", headers: ck ? { Cookie: ck } : {}, body: form });
    return res.status;
  };
  const fake = new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 1, 2, 3]);
  ok(await upload(null, fake) === 401 && await upload(nhapCk, fake) === 403, "người nhập không nạp được bản đồ");
  ok(await upload(kiemCk, fake) === 200, "người kiểm nạp được bản đồ");
  ok(await upload(adminCk, new Uint8Array(20)) === 400, "file không phải DGN V8 bị từ chối");
  ok(await upload(adminCk, fake, new Uint8Array([9, 9])) === 200, "quản trị nạp bản đồ");
  ok(await upload(adminCk, fake) === 200, "nạp lại cùng tờ được");
  const maps = (await call("GET", "/api/maps", null, kiemCk)).data.maps.filter(m => m.sheet === "99-7");
  ok(maps.length === 1 && maps[0].dgn_name === "to thử.dgn" && maps[0].label_level === 6 && maps[0].gtp_name === "", "danh sách tờ lấy bản mới nhất, tên file đã bỏ đường dẫn");
  const got = await fetch(BASE + "/api/maps/99-7/dgn", { headers: { Cookie: kiemCk } });
  ok(got.status === 200 && Buffer.from(await got.arrayBuffer()).equals(Buffer.from(fake)), "tải lại đúng file");
  ok((await fetch(BASE + "/api/maps/99-7/dgn")).status === 401 && (await call("GET", "/api/maps/99-7/gtp", null, kiemCk)).status === 404 &&
    (await call("GET", "/api/maps/..%2F..%2Fx/dgn", null, kiemCk)).status === 400, "tải file cần đăng nhập, chặn đường dẫn lạ");
  const del = (ck) => call("DELETE", "/api/maps/99-7", null, ck);
  ok((await del(kiemCk)).status === 403 && (await del(nhapCk)).status === 403, "chỉ admin được xoá bản đồ");
  const gone = await del(adminCk);
  const after = (await call("GET", "/api/maps", null, kiemCk)).data.maps.filter(m => m.sheet === "99-7");
  ok(gone.status === 200 && after.length === 0 && (await call("GET", "/api/maps/99-7/dgn", null, kiemCk)).status === 404 && (await del(adminCk)).status === 404, "xoá thì ẩn khỏi danh sách và không tải được");
  ok(await upload(adminCk, fake) === 200 && (await call("GET", "/api/maps", null, kiemCk)).data.maps.some(m => m.sheet === "99-7"), "nạp lại thì tờ hiện lại");
  // Biến động trên tờ giả đã nạp ở trên.
  const shp=(no,x,w)=>({no,ring:[[x,0],[x+w,0],[x+w,10],[x,10]],area:w*10});
  const change=(body,ck)=>call("POST","/api/changes/99-7",body,ck);
  const review=(id,action,ck)=>call("POST",`/api/changes/${id}/${action}`,{},ck);
  await call("PUT","/api/sheets/99-7/import",{rows:[{parcel_no:"99",owner_name:"Chủ giả 99",land_use:"ONT",area:123},{parcel_no:"100",owner_name:"Chủ giả 100",land_use:"ONT",area:50}]},adminCk);
  const bd={kind:"tach",before:[shp("99",0,10)],rings:[shp("",0,6),shp("",6,4)],landUse:"ONT",maxNo:99,parents:[]};
  ok((await change(bd)).status===401,"biến động cần đăng nhập");
  ok((await change({...bd,rings:[shp("",0,6)]},adminCk)).status===400,"tách thiếu mảnh bị chặn");
  ok((await change({...bd,before:[{...shp("99",0,10),area:0}]},adminCk)).status===400,"diện tích dương");
  ok((await change({...bd,before:[{...shp("99",0,10),ring:[[0,0],[1,1]]}]},adminCk)).status===400,"ít hơn ba đỉnh bị chặn");
    ok((await change({...bd,before:[{...shp("99",0,10),ring:[[0,0],[1,null],[2,2]]}]},adminCk)).status===400,"toạ độ phải hữu hạn dạng số");
  ok((await change({...bd,before:[{...shp("99",0,10),ring:Array.from({length:5001},(_,i)=>[i,i])}]},adminCk)).status===400,"giới hạn 5000 đỉnh");
  ok((await change({kind:"gop",before:[shp("99",0,10),shp("99",0,10)],rings:[shp("",0,10)],maxNo:99,parents:[]},adminCk)).status===400,"gộp phải có số khác nhau");
  ok((await call("POST","/api/changes/TO-CHUA-LUU",bd,adminCk)).status===409,"tờ chưa lưu bị chặn");
  const split=await change(bd,nhapCk);
  ok(split.status===201&&split.data.data.after.map(s=>s.no).join()==="99,101","người nhập tách, cấp 101 sau 100");
    const sid=split.data.id;
  const splitRows=(await call("GET","/api/parcels?sheet=99-7",null,adminCk)).data.parcels;
  const old=splitRows.find(p=>p.parcel_no==="99"), fresh=splitRows.find(p=>p.parcel_no==="101");
  ok(old.owner_name==="Chủ giả 99"&&old.area===60&&fresh.owner_name===""&&fresh.owner_address===""&&fresh.land_use==="ONT"&&fresh.area===40,"tách giữ thuộc tính và mảnh lớn, thửa mới trống chủ");
  const missingAfterSplit=await call("PUT","/api/sheets/99-7/import",{rows:[{parcel_no:"100",owner_name:"Chủ giả 100",land_use:"ONT"}]},adminCk);
  ok(!missingAfterSplit.data.missing.includes("99")&&!missingAfterSplit.data.missing.includes("101"),"missing bỏ số có biến động");
  ok((await change(bd,adminCk)).status===409,"cha cũ bị chặn");
  ok((await review(sid,"approve",nhapCk)).status===403,"người nhập không duyệt");
  const child=await change({kind:"gop",before:[shp("99",0,6),shp("101",6,4)],rings:[shp("",0,10)],landUse:"ONT",maxNo:101,parents:[sid]},kiemCk);
  ok(child.status===201&&child.data.data.after[0].no==="99","người kiểm gộp giữ số nhỏ");
  const cid=child.data.id;
  ok((await review(cid,"cancel",nhapCk)).status===403,"người nhập không huỷ biến động của người khác");
  ok((await review(cid,"approve",kiemCk)).status===409,"cha chưa duyệt");
  ok((await review(sid,"cancel",adminCk)).status===409,"không huỷ khi có con");
  ok((await review(sid,"approve",kiemCk)).status===200,"người kiểm duyệt cha");
  ok((await review(cid,"approve",adminCk)).status===200,"admin duyệt con");
  const removed=await call("GET","/api/parcels?sheet=99-7",null,adminCk);
  ok(removed.data.parcels.find(p=>p.parcel_no==="101")?.removed===1,"gộp đánh dấu removed");
  ok((await call("PUT","/api/parcels/99-7/101",{owner_name:"X"},nhapCk)).status===409,"save thửa đã bỏ bị chặn");
  await call("PUT","/api/sheets/99-7/import",{rows:[{parcel_no:"101",owner_name:"X",area:999},{parcel_no:"99",area:999}]},adminCk);
  const imported=(await call("GET","/api/parcels?sheet=99-7",null,adminCk)).data.parcels;
  ok(imported.find(p=>p.parcel_no==="101").removed===1&&imported.find(p=>p.parcel_no==="99").area===100,"import không làm sống lại hoặc đổi diện tích");
  ok((await review(cid,"cancel",kiemCk)).status===200,"huỷ gộp");
  const restored=(await call("GET","/api/parcels?sheet=99-7",null,adminCk)).data.parcels;
  ok(restored.find(p=>p.parcel_no==="101").removed===0&&restored.find(p=>p.parcel_no==="99").area===60,"huỷ gộp phục hồi thửa và diện tích");
  await call("PUT","/api/parcels/99-7/101",{owner_name:"Chủ thử",land_use:"ONT"},nhapCk);
  ok((await review(sid,"cancel",adminCk)).status===409,"huỷ tách có chủ bị chặn");
  await call("PUT","/api/parcels/99-7/101",{owner_name:"",land_use:"ONT"},nhapCk);
  ok((await review(sid,"cancel",adminCk)).status===200,"huỷ tách sau xoá chủ");
  ok((await call("GET","/api/parcels/99-7/99",null,adminCk)).data.area===123,"huỷ trả diện tích CSDL trước biến động");
  const coSan=await change({...bd,onMap:["101"]},adminCk);
  ok(coSan.status===201&&coSan.data.data.after[1].no!=="101","số đã huỷ nhưng có trên bản đồ thì không dùng lại");
  ok((await review(coSan.data.id,"cancel",adminCk)).status===200,"huỷ lần tách trên");
  const next=await change(bd,adminCk);
  ok(next.status===201&&next.data.data.after[1].no==="101","dùng lại số của lần tách đã huỷ");
  ok((await call("GET","/api/changes?sheet=99-7",null,kiemCk)).data.changes.length===1,"danh sách chỉ biến động chưa huỷ");
  ok((await review(next.data.id,"cancel",adminCk)).status===200,"huỷ biến động tiếp theo");
  await call("PUT","/api/sheets/99-7/gtp",{meta:{...gtpMeta,soHieuBanDo:"7"},thua:[{...gtpRow,soThuTuThua:"120"}]},adminCk);
  const gtpSplit=await change(bd,nhapCk);
  ok(gtpSplit.status===201&&gtpSplit.data.data.after[1].no==="101","còn số đã huỷ thì dùng lại trước");
  const them=await change({...bd,before:[shp("100",20,10)],rings:[shp("",20,6),shp("",26,4)],maxNo:101,onMap:["102"]},adminCk);
  ok(them.status===201&&them.data.data.after[1].no==="121","hết số trống thì cấp sau số lớn nhất GTP");
  ok((await review(them.data.id,"cancel",adminCk)).status===200,"huỷ lần tách thử");
  ok((await review(gtpSplit.data.id,"cancel",nhapCk)).status===200,"người tạo tự huỷ biến động chờ duyệt");
  const lichSu=async()=>(await call("GET","/api/changes?all=1&sheet=99-7",null,adminCk)).data.changes;
  const soHuy=(await lichSu()).filter(x=>x.status==="huy").length, tong=(await lichSu()).length;
  ok((await call("DELETE",`/api/changes/${them.data.id}`,null,nhapCk)).status===403,"người nhập không xoá lịch sử");
  ok((await call("DELETE","/api/changes?sheet=99-7",null,nhapCk)).status===403,"người nhập không xoá tất cả");
  ok((await call("DELETE",`/api/changes/${them.data.id}`,null,adminCk)).status===200,"xoá một biến động đã huỷ");
  ok((await lichSu()).length===tong-1,"mục đã xoá không còn trong bảng");
  const xoaHet=await call("DELETE","/api/changes?sheet=99-7",null,adminCk);
  ok(xoaHet.status===200&&xoaHet.data.deleted===soHuy-1,"xoá tất cả mục đã huỷ còn lại");
  ok((await lichSu()).length===tong-soHuy&&(await lichSu()).every(x=>x.status!=="huy"),"giữ lại mục chưa huỷ");
  const conLai=(await lichSu()).find(x=>x.status!=="huy");
  if(conLai) ok((await call("DELETE",`/api/changes/${conLai.id}`,null,adminCk)).status===409,"không xoá mục chưa huỷ");
  const lai=await change(bd,nhapCk);
  ok(lai.status===201&&lai.data.data.after[1].no==="101","số đã huỷ vẫn dùng lại sau khi xoá lịch sử");
  ok((await review(lai.data.id,"cancel",nhapCk)).status===200,"huỷ lần thử lại");
  ok((await call("GET","/api/parcels/99-7/99/history",null,adminCk)).data.history.some(h=>h.kind==="bd"),"lịch sử biến động");
  ok(log.data.history.every(h => h.kind === "sua"), "lịch sử lưu tay được đánh dấu kind=sua");
  }
  for (let i = 0; i < 5; i++) await call("POST", "/api/login", { username: "nguoi_kiem", password: "sai_sai_sai_1" });
  const locked = await call("POST", "/api/login", { username: "nguoi_kiem", password: "MatKhauKiem_2026" });
  ok(locked.status === 429, "sai 5 lần thì khoá 15 phút, kể cả đúng mật khẩu");
  // Xoá thửa: chỉ admin, người kiểm; thửa đã xoá không sống lại
  await call("PUT", "/api/parcels/TEST-XOA/1", { owner_name: "Chủ giả xoá", land_use: "ONT" }, nhapCk);
  ok((await call("DELETE", "/api/parcels/TEST-XOA/1", null, nhapCk)).status === 403, "người nhập không xoá được thửa");
  ok((await call("DELETE", "/api/parcels/TEST-XOA/1", null, kiemCk)).status === 200, "người kiểm xoá được thửa");
  ok((await call("DELETE", "/api/parcels/TEST-XOA/2", null, adminCk)).status === 200, "admin xoá được thửa chưa có dữ liệu");
  ok((await call("PUT", "/api/parcels/TEST-XOA/1", { owner_name: "x", land_use: "ONT" }, nhapCk)).status === 409, "không lưu đè lên thửa đã xoá");
  await call("PUT", "/api/sheets/TEST-XOA/import", { rows: [{ parcel_no: "1", owner_name: "Nhãn", owner_address: "", land_use: "ONT" }] }, adminCk);
  const sauXoa = await call("GET", "/api/parcels?sheet=TEST-XOA", null, adminCk);
  ok(sauXoa.data.parcels.filter((p) => p.removed === 2).length === 2, "nạp lại nhãn không làm sống lại thửa đã xoá");
  ok((await call("PUT", "/api/maps/TEST-XOA", {}, nhapCk)).status === 403, "người nhập không nạp được DGN lên máy chủ");
  ok((await call("PUT", "/api/sheets/TEST-XOA/import", { rows: [{ parcel_no: "9" }] }, nhapCk)).status === 403, "người nhập không nạp được nhãn tờ");

  const parallelAccount = await call("POST", "/api/users", { username: "khoa_song_song", display_name: "Thử khóa", role: "kiem", password: "MatKhauKiem_2026" }, adminCk);
  const parallelFailures = await Promise.all(Array.from({length: 5}, () => call("POST", "/api/login", {username: "khoa_song_song", password: "sai_sai_sai_1"})));
  const parallelLocked = await call("POST", "/api/login", {username: "khoa_song_song", password: "MatKhauKiem_2026"});
  ok(parallelAccount.status === 201 && parallelFailures.every(r => r.status === 401) && parallelLocked.status === 429, "đăng nhập sai 5 lần đồng thời vẫn khoá");

  // Tắt tài khoản thì không vào được
  const off = await call("PATCH", `/api/users/${u1.data.id}`, { active: false }, adminCk);
  ok(off.status === 200, "admin khoá tài khoản");
  ok((await call("GET", "/api/me", null, nhapCk)).status === 401, "phiên của tài khoản bị khoá không dùng được");

  // Đăng xuất
  const lo = await call("POST", "/api/logout", null, adminCk);
  ok((await call("GET", "/api/me", null, adminCk)).status === 401, "đăng xuất xong phiên không dùng được");

  // Tệp tĩnh
  const idx = await fetch(BASE + "/");
  ok(idx.status === 200 && (await idx.text()).includes("Kê khai đăng ký đất đai"), "trang chính tải được");
  const trav = await fetch(BASE + "/..%2Fserver%2Fserver.mjs");
  ok(trav.status !== 200 || !(await trav.text()).includes("createServer"), "không đọc được tệp ngoài thư mục public");
  const staticHeaders = (await fetch(BASE + "/app.js")).headers;
  ok(staticHeaders.get("content-security-policy")?.includes("script-src 'self'") ?? false, "CSP được gửi kèm");
  ok(staticHeaders.get("content-security-policy")?.includes("img-src 'self' data: blob: https://mt1.google.com https://wayback.maptiles.arcgis.com;") && staticHeaders.get("referrer-policy") === "no-referrer", "CSP ảnh chỉ thêm máy chủ tile, không gửi referrer");
} catch (e) {
  console.error(e); failures++;
} finally {
  if (srv) await new Promise((resolve, reject) => srv.close(error => error ? reject(error) : resolve()));
  if (db) db.close();
  console.log(failures ? `\n${failures} lỗi` : "\nTất cả kiểm thử đạt");
  process.exit(failures ? 1 : 0);
}




