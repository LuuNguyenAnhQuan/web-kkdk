import { referencePalette } from "./palette-v8i.js";
import { htPalette } from "./palette-ht.js";
import { lineDash, lineWidth, lineCap, offsetPath, elementColor } from "./symbology.js";
import { createRenderer } from "./gl.js";
import { createOverlay, setLevels, setLocked, overlayLevels, converter } from "./oplop.js";
import { drawSatellite, retryFailedTiles } from "./satellite.js";
import { loadWayback, WAYBACK_ATTRIBUTION } from "./wayback.js";
import { overlayChanges, parentIds } from "./biendong.js";
import { snapPoint } from "./batdiem.js";
import { splitPolygon, mergePolygons } from "./hinhthua.js";
import { parseDgn, pointInPolygon, polygonAreaM2, toMeters } from "./dgn.js";
import { buildParcels } from "./thua.js";
import { readGtp } from "./gtp.js";
import { ghepGtp } from "./ghep.js";
import { interiorPoint } from "./nhan.js";
import { labelLevels, readOwnerLabels, attachGeometry } from "./nhanquychu.js";
import { exportDgnWithNodes, exportDgnWithBoundaries } from "./dgnwrite.js";
import { canRememberFolder, savedFolder, chooseFolder, canRead, pickMapFiles, siblingGtp, findGtp } from "./chonfile.js";
import { historyCsv, multiEdited, saveEvents, REG_LABELS } from "./log.js";
import { createFilters } from "./filter.js";
import { addImages, removeImage, uavImages, drawUav, setRedraw } from "./uav.js";

const $ = (s) => document.querySelector(s);

const changeTool = {mode:null, selected:[], line:[], preview:null, busy:false};
const state = {
  me: null,
  meta: null,
  docName: null,     // tên file DGN
  doc: null,         // kết quả parseDgn
  gtp: null,         // kết quả readGtp (thửa, nhãn), hoặc null
  parcels: [],       // kết quả buildParcels, đã ghép GTP nếu có
  rows: [],          // thửa theo nhãn quy chủ (bảng thuộc tính)
  sheetNo: null,     // số tờ đọc từ nhãn
  sheet: null,
  attrs: new Map(),  // parcel_no -> thuộc tính do người dùng nhập (máy chủ)
  selected: null,
  view: { scale: 1, ox: 0, oy: 0 }, // màn hình = (x - minX) * scale + ox ; y lật
  byLevel: new Map(),      // level -> phần tử DGN
  hiddenLevels: new Set(), // level đang tắt
  edits: new Map(),        // thửa đang sửa trên bảng, chưa lưu
  editing: false,
  saving: false,
  activeLevel: null,       // level active (nháy đúp trong bảng lớp)
  satellite: false,
  communeCode: null,
  showFill: localStorage.getItem("kkdk_fill") === "1",      // tô màu thửa theo loại đất
  showDeclarer: localStorage.getItem("kkdk_declarer") === "1", // ghi tên người kê khai lên từng thửa
  blackBg: localStorage.getItem("kkdk_blackbg") !== "0",    // nền đen như V8i khi không tô màu
  overlays: [],            // bản đồ phụ (xem oplop.js)
  overlayHidden: new Set(), // level đang tắt trên bảng chung của bản đồ phụ
  maps: [],                // tờ đã lưu trên máy chủ
};

// Màu theo loại đất (mã đầu tiên của nhãn ghép)
const FIXED = { LUC: "#9bd38b", LUK: "#c8e6a0", LUN: "#a5d6a7", CLN: "#6fbf73", LNP: "#2e7d32", NTS: "#4fc3f7",
  ONT: "#ffcc80", ODT: "#ffab91", TSC: "#ce93d8", DGT: "#bdbdbd", SKC: "#fff176", HNK: "#dce775", BHK: "#dce775" };
const currentPalette = () => state.doc?.palette || referencePalette;
function colorOf(code) {
  if (!code) return "#ffffff";
  const number = state.landColors?.[code];
  if (Number.isInteger(number)) return htPalette[number];
  return defaultLandColor(code);
}
function defaultLandColor(code) {
  if (FIXED[code]) return FIXED[code];
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 78%)`;
}
// ---- Gọi API ---------------------------------------------------------------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* không phải JSON */ }
  if (!res.ok) {
    const err = new Error(data.error || `Lỗi ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---- Đăng nhập -------------------------------------------------------------
function showLogin() {
  $("#app").classList.add("hidden");
  $("#admin").classList.add("hidden");
  $("#login").classList.remove("hidden");
  $("#lPass").value = "";
  $("#lUser").focus();
}

function showApp() {
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#who").textContent = `${state.me.display_name} (${state.me.role_name})`;
  $("#who").title = $("#who").textContent;
  $("#btnAdmin").classList.toggle("hidden", state.me.role !== "admin");
  $("#btnDelete").classList.toggle("hidden", !canUpload());
  $("#mExport").classList.toggle("hidden", !canUpload());
  $("#btnLoad").classList.toggle("hidden", !canUpload());
  resize(); // canvas vừa hiện ra, cần đo lại kích thước
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#lErr").textContent = "";
  try {
    state.me = await api("POST", "/api/login", { username: $("#lUser").value.trim(), password: $("#lPass").value });
    await loadMeta();
    showApp();
    await restoreSheet();
  } catch (err) {
    $("#lErr").textContent = err.message;
  }
});

// ---- Thanh công cụ: menu theo nhóm, form mở khi bấm tên chức năng ----------
function closeDrops(except) {
  for (const menu of document.querySelectorAll(".menu")) {
    if (menu === except) continue;
    menu.querySelector(".drop").classList.add("hidden");
    menu.firstElementChild.setAttribute("aria-expanded", "false");
  }
}
for (const menu of document.querySelectorAll(".menu")) {
  menu.firstElementChild.addEventListener("click", (e) => {
    e.stopPropagation();
    closeDrops(menu);
    const hidden = menu.querySelector(".drop").classList.toggle("hidden");
    menu.firstElementChild.setAttribute("aria-expanded", String(!hidden));
  });
}
document.addEventListener("click", () => closeDrops());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDrops(); closeTools(); } });
for (const b of document.querySelectorAll("dialog [data-close]")) b.addEventListener("click", () => b.closest("dialog").close());
function closeTools() {
  resetChangeTool();
  for (const p of document.querySelectorAll(".tool")) p.classList.add("hidden");
}
for (const b of document.querySelectorAll("[data-close-tool]")) b.addEventListener("click", closeTools);
for (const b of document.querySelectorAll("[data-tool]")) b.addEventListener("click", () => {
  closeTools();
  hideTip();
  $("#" + b.dataset.tool).classList.remove("hidden");
  if (["pSplit","pMerge"].includes(b.dataset.tool)) openChangeTool(b.dataset.tool);
});

$("#btnLogout").addEventListener("click", () => {
  $("#logoutText").textContent = `Đăng xuất tài khoản ${state.me.display_name}?`;
  $("#dLogout").showModal();
});
$("#logoutOk").addEventListener("click", async () => {
  await api("POST", "/api/logout").catch(() => {});
  location.reload();
});
$("#mLogin").addEventListener("click", () => {
  $("#switchForm").reset();
  $("#sErr").textContent = "";
  $("#dLogin").showModal();
});
$("#switchForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!dropEdits()) return;
  try {
    await api("POST", "/api/login", { username: $("#sUser").value.trim(), password: $("#sPass").value });
    location.reload();
  } catch (err) { $("#sErr").textContent = err.message; }
});

async function loadMeta() {
  state.meta = await api("GET", "/api/meta");
  try {
    state.landColors = await api("GET", "/api/land-colors");
  } catch (error) {
    if (error.status !== 404) throw error;
    // Máy chủ phiên cũ có thể vẫn đang chạy trong lúc cập nhật mã nguồn.
    state.landColors = null;
  }
  const list = $("#landList");
  list.innerHTML = "";
  for (const [code, name] of Object.entries(state.meta.land_use)) list.append(new Option(`${code} – ${name}`, code));
  const roleSel = $("#newUser select[name=role]");
  roleSel.innerHTML = "";
  for (const [code, name] of Object.entries(state.meta.roles)) roleSel.append(new Option(name, code));
}

// ---- Nạp tờ BĐĐC (quản trị, người kiểm) và mở tờ đã lưu trên máy chủ -------
const isAdmin = () => state.me.role === "admin";
const canUpload = () => state.me.role === "admin" || state.me.role === "kiem";
const pick = { dgn: null, gtp: null, dgnHandle: null, folder: null };
const pickDlg = $("#pickDlg");

function showPick() {
  $("#folderName").textContent = pick.folder?.name || "chưa chọn";
  $("#dgnName").textContent = pick.dgn?.name || "chưa chọn";
  $("#gtpName").textContent = pick.gtp?.name || (pick.dgn ? "không thấy file cùng tên — chọn nếu có" : "—");
  $("#btnPickOk").disabled = !pick.dgn;
}
const pickFailed = (error) => { if (error.name !== "AbortError") $("#pickError").textContent = error.message; };

$("#btnLoad").addEventListener("click", async () => {
  Object.assign(pick, { dgn: null, gtp: null, dgnHandle: null });
  const remember = canRememberFolder();
  $("#folderRow").classList.toggle("hidden", !remember);
  $("#folderHint").textContent = remember
    ? "Chọn thư mục một lần; sau đó chỉ cần chọn DGN, GTP cùng tên nằm cạnh được tự lấy."
    : "Trình duyệt này không tự tìm được GTP nằm cạnh: hãy chọn cùng lúc DGN và GTP, hoặc chọn GTP ở dòng dưới.";
  if (remember) pick.folder = await savedFolder();
  $("#pickError").textContent = "";
  showPick();
  pickDlg.showModal();
});

async function autoGtp() {
  if (pick.gtp || !pick.dgnHandle || !pick.folder) return;
  try { pick.gtp = await siblingGtp(pick.folder, pick.dgnHandle); }
  catch (error) { pickFailed(error); }
}
$("#btnFolder").addEventListener("click", async () => {
  try {
    pick.folder = await chooseFolder();
    await autoGtp();
    showPick();
  } catch (error) { pickFailed(error); }
});
$("#btnPickDgn").addEventListener("click", async () => {
  $("#pickError").textContent = "";
  if (!canRememberFolder()) return $("#fileSheet").click();
  try {
    // Xin lại quyền đọc thư mục ngay khi còn trong thao tác bấm.
    if (pick.folder) await canRead(pick.folder, true);
    const files = await pickMapFiles(pick.folder);
    if (!files.dgn) throw new Error("Cần chọn file DGN.");
    Object.assign(pick, files);
    await autoGtp();
    showPick();
  } catch (error) { pickFailed(error); }
});
$("#btnPickGtp").addEventListener("click", () => $("#fileGtp").click());
$("#fileSheet").addEventListener("change", (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  const dgn = files.find((f) => /\.dgn$/i.test(f.name));
  if (!dgn) { $("#pickError").textContent = "Cần chọn file DGN."; return; }
  const name = findGtp(dgn.name, files.map((f) => f.name));
  Object.assign(pick, { dgn, dgnHandle: null, gtp: files.find((f) => f.name === name) || null });
  $("#pickError").textContent = "";
  showPick();
});
$("#fileGtp").addEventListener("change", (e) => {
  pick.gtp = e.target.files[0] || pick.gtp;
  e.target.value = "";
  showPick();
});
$("#btnPickCancel").addEventListener("click", () => pickDlg.close());
$("#btnPickOk").addEventListener("click", () => {
  pickDlg.close();
  openSheet({ dgn: pick.dgn, gtp: pick.gtp });
});

let catalogPromise = null;
const loadCatalog = () => catalogPromise ||= fetch("/linestyles.json").then((response) => {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}).catch(() => { catalogPromise = null; return null; }); // lỗi tải không chặn đọc DGN và nhãn

// files: { dgn, gtp } là File/Blob có tên. saved: thông tin tờ đã lưu (mở lại, không nạp lên nữa).
async function openSheet({ dgn, gtp: gtpFile }, saved = null) {
  setStatus(`Đang đọc ${[dgn.name, gtpFile?.name].filter(Boolean).join(", ")} trong trình duyệt...`);
  try {
    const bytes = new Uint8Array(await dgn.arrayBuffer()); // giữ bản gốc để xuất bản sao có nhãn
    const doc = await parseDgn(bytes, await loadCatalog());
    let gtp = null, gtpError = "";
    if (gtpFile) {
      try {
        gtp = await readGtp(new Uint8Array(await gtpFile.arrayBuffer()), () => window.initSqlJs({ locateFile: (f) => `/vendor/${f}` }));
      } catch (err) { gtpError = `Không đọc được GTP: ${err.message}. `; }
    }
    let choice = saved && { level: saved.label_level, maXa: saved.ma_xa, tenXa: saved.ten_xa, tinh: saved.tinh };
    if (!choice) {
      const levels = labelLevels(doc);
      if (!levels.length) return setStatus("File DGN không có Text Node nào nên không đọc được nhãn quy chủ.", true);
      choice = await askLoadOptions(doc, levels, gtp, gtpError);
      if (!choice) return setStatus("Đã huỷ nạp tờ.");
    }
    // Chặn ghép nhầm GTP của tờ khác: số tờ trong GTP phải trùng số tờ trên nhãn.
    const gtpNo = gtp?.meta?.soHieuBanDo;
    const sheetNo = readOwnerLabels(doc, choice.level).sheetNo;
    if (!saved && gtpNo != null && String(gtpNo).trim() !== "" && sheetNo != null && Number(gtpNo) !== Number(sheetNo))
      return setStatus(`GTP là tờ ${gtpNo} nhưng nhãn trong DGN là tờ ${sheetNo}: chọn lại file GTP. Chưa nạp gì.`, true);
    if (!dropEdits()) return setStatus("Đã huỷ nạp tờ.");
    state.satellite = false;
    Object.assign(state, { editing: false, dgnBytes: bytes, doc, gtp, docName: dgn.name.replace(/\.dgn$/i, "") });
    state.mapSha=saved?.sha256 || null; state.mapSaved=!!saved;
    await buildSheet(choice, saved ? null : { dgn, gtp: gtp ? gtpFile : null });
  } catch (err) {
    setStatus(`Không nạp được tờ: ${err.message}`, true);
  }
}

async function uploadMap(sheet, { level, maXa, tenXa, tinh }, files) {
  const form = new FormData();
  form.append("ma_xa", maXa || "");
  form.append("ten_xa", tenXa || "");
  form.append("tinh", tinh || "");
  form.append("label_level", String(level));
  form.append("dgn", files.dgn, files.dgn.name);
  if (files.gtp) form.append("gtp", files.gtp, files.gtp.name);
  const res = await fetch(`/api/maps/${encodeURIComponent(sheet)}`, { method: "PUT", body: form });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Lỗi ${res.status}`);
  return res.json();
}

async function listMaps() {
  state.maps = (await api("GET", "/api/maps")).maps;
}

async function openSaved(sheet) {
  const info = state.maps.find((m) => m.sheet === sheet);
  if (!info || !dropEdits()) return;
  setStatus(`Đang tải tờ ${sheet} từ máy chủ...`);
  const download = async (kind, name) => {
    const res = await fetch(`/api/maps/${encodeURIComponent(sheet)}/${kind}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Lỗi ${res.status}`);
    return new File([await res.blob()], name);
  };
  try {
    await openSheet({ dgn: await download("dgn", info.dgn_name), gtp: info.gtp_name ? await download("gtp", info.gtp_name) : null }, info);
  } catch (err) {
    setStatus(`Không mở được tờ ${sheet}: ${err.message}`, true);
  }
}
// ---- Chọn đơn vị hành chính: Tỉnh → Xã → Tờ ---------------------------------
const provinceOf = (m) => m.tinh || "(chưa ghi tỉnh)";
const communeOf = (m) => m.ten_xa ? `${m.ten_xa} (${m.ma_xa})` : `Xã ${m.ma_xa}`;
function fillSelect(sel, items, wanted) {
  sel.replaceChildren(...items.map(([value, text]) => new Option(text, value)));
  if (items.some(([value]) => value === wanted)) sel.value = wanted;
}
function fillUnits(changed) {
  const current = changed ? null : state.maps.find((m) => m.sheet === state.sheet);
  if (!changed)
    fillSelect($("#unitProvince"), [...new Set(state.maps.map(provinceOf))].map((p) => [p, p]), current && provinceOf(current));
  const inProvince = state.maps.filter((m) => provinceOf(m) === $("#unitProvince").value);
  if (changed !== "commune")
    fillSelect($("#unitCommune"), [...new Map(inProvince.map((m) => [m.ma_xa, communeOf(m)]))], current?.ma_xa);
  fillSelect($("#unitSheet"), inProvince.filter((m) => m.ma_xa === $("#unitCommune").value)
    .map((m) => [m.sheet, `Tờ ${m.sheet.slice(m.sheet.lastIndexOf("-") + 1)} (${m.dgn_name})`]), state.sheet);
  $("#unitOpen").disabled = !$("#unitSheet").value;
}
$("#unitProvince").addEventListener("change", () => fillUnits("province"));
$("#unitCommune").addEventListener("change", () => fillUnits("commune"));
$("#mUnit").addEventListener("click", async () => {
  await listMaps().catch((err) => setStatus(`Không lấy được danh sách tờ: ${err.message}`, true));
  fillUnits();
  $("#dUnit").showModal();
});
$("#unitOpen").addEventListener("click", () => {
  const sheet = $("#unitSheet").value;
  $("#dUnit").close();
  openSaved(sheet);
});

// ---- Quản lý bản đồ ----------------------------------------------------------
function buildMaps() {
  const body = $("#mapsBody");
  body.replaceChildren();
  for (const m of state.maps) {
    const tr = body.insertRow();
    for (const text of [m.tinh || "—", communeOf(m), m.sheet, m.dgn_name, new Date(m.uploaded_at).toLocaleString("vi-VN")])
      tr.insertCell().textContent = text;
    const actions = tr.insertCell();
    const button = (text, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.addEventListener("click", onClick);
      actions.append(b, " ");
    };
    button("Mở", () => { $("#dMaps").close(); openSaved(m.sheet); });
    if (isAdmin()) button("Xoá", async () => {
      if (!confirm(`Xoá tờ ${m.sheet} khỏi danh sách bản đồ? Dữ liệu kê khai và lịch sử vẫn được giữ.`)) return;
      try {
        await api("DELETE", `/api/maps/${encodeURIComponent(m.sheet)}`);
        if (localStorage.getItem("kkdk_sheet") === m.sheet) localStorage.removeItem("kkdk_sheet");
        await listMaps();
        buildMaps();
      } catch (err) { $("#mapsError").textContent = err.message; }
    });
  }
  if (!state.maps.length) body.insertRow().insertCell().textContent = "Chưa có tờ nào.";
}
$("#mMaps").addEventListener("click", async () => {
  $("#mapsError").textContent = "";
  await listMaps().catch((err) => { $("#mapsError").textContent = err.message; });
  buildMaps();
  $("#dMaps").showModal();
});

// Sau khi đăng nhập hoặc tải lại trang: mở lại tờ đang xem.
async function restoreSheet() {
  try {
    await listMaps();
    const last = localStorage.getItem("kkdk_sheet");
    const sheet = state.maps.find((m) => m.sheet === last)?.sheet || (state.maps.length === 1 ? state.maps[0].sheet : null);
    if (sheet) await openSaved(sheet);
  } catch (err) {
    setStatus(`Không lấy được danh sách tờ: ${err.message}`, true);
  }
}

// Hỏi level nhãn quy chủ (và mã xã khi không có GTP).
function askLoadOptions(doc, levels, gtp, gtpError) {
  const dlg = $("#loadDlg");
  const sel = $("#labelLevel");
  sel.innerHTML = "";
  const names = new Map(doc.levels.map((l) => [l.level, l.name]));
  for (const l of levels) sel.append(new Option(`${names.get(l.level) || `Level ${l.level}`} — ${l.ok}/${l.nodes} nhãn đúng mẫu`, String(l.level)));
  const xa = gtp?.meta?.MaXa || "";
  $("#maXa").value = xa || localStorage.getItem("kkdk_maxa") || "";
  $("#maXa").readOnly = !!xa;
  $("#tenXa").value = gtp?.meta?.TenXa || localStorage.getItem("kkdk_tenxa") || "";
  $("#tinh").value = localStorage.getItem("kkdk_tinh") || "";
  const warn = $("#loadWarn");
  warn.textContent = gtp ? "" : `${gtpError}Không có GTP: diện tích lấy theo hình vẽ (không phải diện tích hồ sơ), ` +
    "vùng thửa chỉ ghép theo vị trí nhãn, và phải nhập mã xã bằng tay. Nhập sai mã xã sẽ lưu thành một tờ khác.";
  warn.classList.toggle("hidden", !warn.textContent);
  dlg.returnValue = "";
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener("close", () => {
      if (dlg.returnValue !== "ok") return resolve(null);
      const maXa = $("#maXa").value.trim();
      const tenXa = $("#tenXa").value.trim(), tinh = $("#tinh").value.trim();
      if (maXa) localStorage.setItem("kkdk_maxa", maXa);
      localStorage.setItem("kkdk_tenxa", tenXa);
      localStorage.setItem("kkdk_tinh", tinh);
      resolve({ level: Number(sel.value), maXa, tenXa, tinh });
    }, { once: true });
  });
}

const canEdit = () => state.me.role === "admin" || state.me.role === "nhap";

async function buildSheet(choice, files = null) {
  const { level, maXa } = choice;
  const result = buildParcels(state.doc);
  if (state.gtp) ghepGtp(state.doc, result, state.gtp);
  const read = readOwnerLabels(state.doc, level, result.parcels);
  if (!read.rows.length) throw new Error("Level đã chọn không có nhãn đúng mẫu (tờ, thửa, loại đất, tên chủ).");
  attachGeometry(state.doc, read.rows, result.parcels);
  state.parcels = result.parcels;
  resetChangeTool(false); state.rows = read.rows; state.baseRows = read.rows; state.changes = [];
  for (const p of document.querySelectorAll(".tool")) p.classList.add("hidden");
  state.sheetNo = read.sheetNo;
  state.sheet = `${maXa || "xa"}-${read.sheetNo}`;
  state.labelLevel = level;
  setupSatellite(maXa);

  const mine = state.rows.filter((r) => r.to === state.sheetNo);
  let saved = canEdit() ? "Đã mở bản đồ lưu trên máy chủ." : "Tài khoản chỉ xem.";
  if (files && canUpload()) {
    try {
      const uploaded=await uploadMap(state.sheet, choice, files);
      state.mapSha=uploaded.sha256; state.mapSaved=true;
      const r = await api("PUT", `/api/sheets/${encodeURIComponent(state.sheet)}/import`, {
        rows: mine.map((x) => ({ parcel_no: x.thua, owner_name: x.owner, owner_address: x.address, land_use: x.landUse, area: x.area })),
      });
      saved = `CSDL: thêm ${r.added}, cập nhật ${r.updated}, giữ ${r.keptManual.length} bản sửa tay` +
        (r.duplicates.length ? `, KHÔNG ghi số thửa bị trùng: ${some(r.duplicates)}` : "") +
        (r.missing.length ? `, ${r.missing.length} thửa có trong CSDL nhưng không còn nhãn: ${some(r.missing)}` : "") +
        (r.errors.length ? `, ${r.errors.length} dòng lỗi` : "") + ".";
    } catch (err) { saved = `KHÔNG lưu được lên máy chủ: ${err.message}.`; }
  }
  await loadAttrs();
  await loadChanges();
  localStorage.setItem("kkdk_sheet", state.sheet);
  await listMaps().catch(() => {});
  state.mapSaved = !!state.mapSha && state.maps.some(m=>m.sheet===state.sheet && m.sha256===state.mapSha);

  state.selected = null;
  hideTip();
  filters.reset();
  fitView();
  buildLayers();
  buildGrid();
  draw();
  const noShape = state.rows.filter((r) => !r.parcel).length;
  const other = read.otherSheets.map(([to, n]) => `tờ ${to} (${n})`).join(", ");
  const unsupported = Object.entries(state.doc.stats.unsupportedStyles);
  const missingLevel = Object.values(state.doc.stats.unresolvedByLevel).reduce((a, b) => a + b, 0);
  const styleWarning = unsupported.length ? ` Chưa giải mã nét: ${some(unsupported.map(([id, count]) => `${id} (${count})`))}.` : "";
  const levelWarning = missingLevel ? ` ${missingLevel} thuộc tính ByLevel chưa đọc được.` : "";
  setStatus(`Tờ ${state.sheet}: ${state.rows.length} thửa theo nhãn` +
    (noShape ? `, ${noShape} thửa chưa xác định được vùng` : "") +
    (read.errors.length ? `, ${read.errors.length} nhãn sai mẫu bị bỏ qua` : "") +
    (other ? `, lẫn ${other} (không ghi CSDL)` : "") +
    (state.gtp ? "" : ". KHÔNG CÓ GTP: diện tích theo hình vẽ") + `. ${saved}${styleWarning}${levelWarning}${changeWarning()}`, !state.gtp || read.errors.length > 0 || !!changeWarning());
  for (const id of ["#mLog", "#mOverlay", "#mUav", "#mExport"]) $(id).disabled = false;
  fillLevelSel();
}

const some = (list) => list.slice(0, 10).join(", ") + (list.length > 10 ? "..." : "");

async function loadAttrs() {
  const attrs = await api("GET", `/api/parcels?sheet=${encodeURIComponent(state.sheet)}`).catch(() => ({ parcels: [] }));
  state.attrs = new Map(attrs.parcels.map((p) => [p.parcel_no, p]));
}

// Giá trị hiển thị của một dòng: CSDL (nếu có) là nguồn chính, chưa có thì theo nhãn.
function view(r) {
  const inSheet = r.to === state.sheetNo && !r.duplicate;
  const db = inSheet ? state.attrs.get(r.thua) : null;
  return {
    to: r.to,
    thua: r.thua,
    owner: db ? db.owner_name : r.owner,
    ownerId: db?.owner_id || "",
    landUse: db ? db.land_use : r.landUse,
    address: db ? db.owner_address : r.address,
    phone: db?.phone || "",
    regType: db?.reg_type || "",
    version: db?.version ?? 0,
    declared: db?.declared_user || "",
    area: r.area,
    source: r.duplicate ? "Trùng số thửa" : r.to !== state.sheetNo ? "Tờ khác" : r.change ? (r.change.status==="cho"?"Biến động chờ duyệt":"Biến động đã duyệt") : !db ? "Nhãn (chưa lưu)" : db.source === "sua" ? "Đã sửa" : "Nhãn",
    editable: inSheet && !db?.removed && canEdit(),
  };
}

// Danh sách level để đặt nhãn chủ khi xuất DGN: chỉ level 1-63.
// Mặc định level 60 nếu còn trống, nếu không thì level trống cao nhất.
function fillLevelSel() {
  const sel = $("#levelSel");
  sel.innerHTML = "";
  const usable = state.doc.levels.filter((l) => l.level >= 1 && l.level <= 63);
  for (const l of usable) sel.append(new Option(l.name, String(l.level)));
  const def = usable.find((l) => l.level === 60 && !l.count) || usable.filter((l) => !l.count).pop();
  if (def) sel.value = String(def.level);
  setActiveLevel(Number(sel.value));
}

function setStatus(msg, bad = false) {
  const el = $("#status");
  el.textContent = msg;
  el.style.background = bad ? "#fde7e5" : "#fff8e1";
}

// ---- Ảnh vệ tinh -----------------------------------------------------------
const meridianInput = $("#centralMeridian");
const satelliteButton = $("#satelliteToggle");
const opacityInput = $("#satelliteOpacity");
const satelliteSource = $("#satelliteSource");
const waybackTime = $("#waybackTime");
let releases = [], selectedRelease = null, waybackId = null;
let sourceRevision = 0;
function updateSatelliteCredit() {
  $("#satelliteCredit").textContent = satelliteSource.value === "esri" && selectedRelease
    ? "Nguồn: " + WAYBACK_ATTRIBUTION : "Nguồn: Google vệ tinh";
}
function updateWaybackDate() {
  selectedRelease = releases[Number(waybackTime.value)] || null;
  waybackId = selectedRelease?.id ?? waybackId;
  $("#waybackDate").textContent = selectedRelease?.date || "";
  updateSatelliteCredit();
}
satelliteSource.addEventListener("change", async () => {
  const revision = ++sourceRevision;
  retryFailedTiles();
  const esri = satelliteSource.value === "esri";
  $("#waybackControls").classList.toggle("hidden", !esri);
  $("#satelliteStatus").textContent = "";
  selectedRelease = null;
  waybackTime.disabled = true;
  updateSatelliteCredit();
  draw();
  if (!esri) return;
  $("#satelliteCredit").textContent = "";
  $("#satelliteStatus").textContent = "Đang tải danh sách mốc ảnh Esri…";
  try {
    releases = await loadWayback();
    if (revision !== sourceRevision) return;
    const keep = releases.findIndex((r) => r.id === waybackId); // quay lại đúng mốc đang xem
    waybackTime.max = String(releases.length - 1);
    waybackTime.value = keep < 0 ? waybackTime.max : String(keep);
    waybackTime.disabled = false;
    updateWaybackDate();
    $("#satelliteStatus").textContent = "";
    draw();
  } catch {
    if (revision !== sourceRevision) return;
    satelliteSource.value = "google";
    $("#waybackControls").classList.add("hidden");
    updateSatelliteCredit();
    $("#satelliteStatus").textContent = "Không tải được danh sách mốc Esri. Đã chuyển sang Google.";
    draw();
  }
});
waybackTime.addEventListener("input", () => {
  ++sourceRevision;
  updateWaybackDate();
  $("#satelliteStatus").textContent = "";
  draw();
});
updateSatelliteCredit();
function updateSatelliteButton() {
  satelliteButton.setAttribute("aria-pressed", String(state.satellite));
  satelliteButton.textContent = state.satellite ? "Ảnh vệ tinh: Bật" : "Ảnh vệ tinh: Tắt";
}
function setupSatellite(maXa) {
  state.communeCode = maXa || null;
  state.satellite = false;
  const unavailable = !state.communeCode || state.landColors === null;
  meridianInput.disabled = unavailable;
  satelliteButton.disabled = unavailable;
  opacityInput.disabled = unavailable;
  meridianInput.value = state.communeCode ? localStorage.getItem("kkdk_meridian_" + state.communeCode) || "" : "";
  $("#satelliteStatus").textContent = "";
  updateSatelliteButton();
}
function validMeridian() {
  return meridianInput.value !== "" && meridianInput.checkValidity();
}
meridianInput.addEventListener("change", () => {
  if (validMeridian() && state.communeCode) {
    localStorage.setItem("kkdk_meridian_" + state.communeCode, meridianInput.value);
    $("#satelliteStatus").textContent = "";
  } else {
    if (state.communeCode) localStorage.removeItem("kkdk_meridian_" + state.communeCode);
    state.satellite = false;
    $("#satelliteStatus").textContent = "Nhập kinh tuyến trục hợp lệ của xã.";
    updateSatelliteButton();
  }
  draw();
});
satelliteButton.addEventListener("click", () => {
  if (!state.satellite && !validMeridian()) {
    $("#satelliteStatus").textContent = "Nhập kinh tuyến trục của xã trước khi bật ảnh.";
    meridianInput.focus();
    return;
  }
  state.satellite = !state.satellite;
  if (state.satellite) retryFailedTiles();
  if ($("#satelliteStatus").textContent.startsWith("Có ô ảnh tải thất bại.")) $("#satelliteStatus").textContent = "";
  updateSatelliteButton();
  updateSatelliteCredit();
  draw();
});
opacityInput.addEventListener("input", draw);

// ---- Thu gọn / kéo ra hai bảng (nhớ theo trình duyệt) ------------------------
for (const [button, box, name, shown, folded] of [
  ["#foldAttr", ".attr", "bảng thuộc tính", "▼", "▲"],
  ["#foldLayers", "#layers", "bảng phân lớp", "▶", "◀"],
]) {
  const btn = $(button), key = `kkdk_fold_${button.slice(5)}`;
  const apply = (fold) => {
    $(box).classList.toggle("folded", fold);
    btn.textContent = fold ? folded : shown;
    btn.title = `${fold ? "Kéo ra" : "Thu gọn"} ${name}`;
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-expanded", String(!fold));
  };
  apply(localStorage.getItem(key) === "1");
  btn.addEventListener("click", () => {
    const fold = !$(box).classList.contains("folded");
    localStorage.setItem(key, fold ? "1" : "0");
    apply(fold);
    resize(); // bản đồ rộng ra hoặc hẹp lại
  });
}

for (const id of ["ovSection", "ovLevelSection"]) {
  const box = $("#" + id), key = `kkdk_fold_${id}`;
  box.open = localStorage.getItem(key) !== "1";
  box.addEventListener("toggle", () => localStorage.setItem(key, box.open ? "0" : "1"));
}

// ---- Vẽ bản đồ ------------------------------------------------------------
const canvas = $("#map");
const ctx = canvas.getContext("2d");

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
window.addEventListener("resize", resize);

// ---- Kéo giãn các bảng (nhớ theo trình duyệt, nháy đúp về mặc định) -------
for (const [handle, panel, prop, key, sign, min, max] of [
  ["#sizeAttr", ".attr", "height", "attr", -1, 80, () => innerHeight - 220],
  ["#sizeLayers", "#layers", "width", "layers", -1, 150, () => innerWidth * 0.4],
  ["#sizeChanges", "#changes", "width", "changes", 1, 220, () => innerWidth * 0.45],
]) {
  const grip = $(handle), box = $(panel), store = `kkdk_size_${key}`, axis = prop === "height" ? "clientY" : "clientX";
  const set = (v) => {
    const size = Math.round(Math.max(min, Math.min(max(), v)));
    box.style.setProperty("--size", `${size}px`); localStorage.setItem(store, size); resize();
  };
  const now = () => box.getBoundingClientRect()[prop];
  const saved = Number(localStorage.getItem(store));
  if (saved) box.style.setProperty("--size", `${Math.min(saved, max())}px`);
  grip.addEventListener("pointerdown", (e) => {
    const start = e[axis], size = now();
    const move = (m) => set(size + sign * (m[axis] - start));
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("lostpointercapture", () => grip.removeEventListener("pointermove", move), { once: true });
  });
  grip.addEventListener("dblclick", () => { box.style.removeProperty("--size"); localStorage.removeItem(store); resize(); });
  grip.addEventListener("keydown", (e) => {
    const d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); set(now() + sign * d * 20); }
  });
}

function fitView() {
  if (!state.doc) return;
  // Thu theo vùng các thửa (không tính khung tờ và bảng phụ nằm ngoài); không có thửa thì theo toàn file
  const b = state.doc.bounds;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of state.parcels) {
    x0 = Math.min(x0, p.bbox[0]); y0 = Math.min(y0, p.bbox[1]);
    x1 = Math.max(x1, p.bbox[2]); y1 = Math.max(y1, p.bbox[3]);
  }
  if (!Number.isFinite(x0)) [x0, y0, x1, y1] = [b.minX, b.minY, b.maxX, b.maxY];
  const r = canvas.getBoundingClientRect();
  const w = x1 - x0 || 1, h = y1 - y0 || 1;
  const s = Math.min(r.width / w, r.height / h) * 0.95;
  state.view.scale = s;
  state.view.ox = (r.width - w * s) / 2 + (b.minX - x0) * s;
  state.view.oy = (r.height - h * s) / 2 + (y1 - b.maxY) * s;
}

function toScreen(x, y) {
  const b = state.doc.bounds;
  return [(x - b.minX) * state.view.scale + state.view.ox, (b.maxY - y) * state.view.scale + state.view.oy];
}
function toWorld(sx, sy) {
  const b = state.doc.bounds;
  return [(sx - state.view.ox) / state.view.scale + b.minX, b.maxY - (sy - state.view.oy) / state.view.scale];
}

function tracePath(pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const [sx, sy] = toScreen(x, y);
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
}

// Chữ vẽ đúng chiều cao, bề rộng, góc xoay trong file; gốc là mép trái-đáy. Nhỏ hơn 3 px thì bỏ.
function drawText(e, W, H, map, scale) {
  const px = (e.h || 0) * scale;
  if (px < 3 || !e.text) return;
  const [sx, sy] = toScreen(...map(e.origin[0], e.origin[1]));
  const wide = Math.max((e.len || 0) * scale, px);
  if (sx < -wide || sy < -wide || sx > W + wide || sy > H + wide) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-(e.rot || 0));
  ctx.font = `${px * 1.2}px Arial`;
  ctx.fillText(e.text, 0, 0, e.len > 0 ? e.len * scale : undefined);
  ctx.restore();
}

// Khung bao của đối tượng, tính một lần rồi nhớ.
const boundsCache = new WeakMap();
function boundsOf(pts) {
  let b = boundsCache.get(pts);
  if (b) return b;
  b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  boundsCache.set(pts, b);
  return b;
}

// Nét vẽ bằng WebGL nếu có; không có (hoặc mất ngữ cảnh đồ hoạ) thì vẽ bằng canvas 2D.
// localStorage kkdk_gl="0" để tắt WebGL khi card đồ hoạ vẽ lỗi.
let renderer = localStorage.getItem("kkdk_gl") === "0" ? null : createRenderer(() => { renderer = null; draw(); });

// Vẽ một bản đồ. map đổi toạ độ của file sang UOR tờ chính; scale = px trên một UOR của file.
function drawElements(doc, byLevel, hidden, map, scale, dark, W, H, lines = true) {
  const palette = doc.palette || referencePalette;
  const pixelsPerMaster = scale * doc.uorPerMaster;
  // Gộp các nét liền nhau cùng kiểu vào một lần stroke (nhanh hơn nhiều, giữ nguyên thứ tự vẽ).
  let key = null;
  const flush = () => { if (key !== null) ctx.stroke(); key = null; };
  for (const [lv, list] of byLevel) {
    if (hidden.has(lv)) continue;
    for (const e of list) {
      if (!lines || e.text != null || !e.pts || e.pts.length < 2) continue;
      const sym = e.effectiveSymbology || e;
      // Bỏ đối tượng nằm hẳn ngoài màn hình (lề rộng cho nét dày và đường song song).
      const box = boundsOf(e.pts);
      const [ax, ay] = toScreen(...map(box[0], box[1])), [bx, by] = toScreen(...map(box[2], box[3]));
      const pad = 40 + 20 * pixelsPerMaster * (e.linePattern?.parts ? 1 : 0);
      if (Math.max(ax, bx) < -pad || Math.min(ax, bx) > W + pad || Math.max(ay, by) < -pad || Math.min(ay, by) > H + pad) continue;
      const color = elementColor(palette, sym.color, dark);
      // Kiểu ghép: mỗi thành phần là một đường song song có nét riêng.
      const parts = e.linePattern?.parts?.map((p) => ({ offset: p.offset, pattern: { kind: "stroke", strokes: p.strokes } }))
        || [{ offset: 0, pattern: e.linePattern }];
      for (const { offset, pattern } of parts) {
        const width = lineWidth(sym.weight, pattern, pixelsPerMaster), cap = lineCap(pattern);
        const dash = lineDash(sym.style, pattern, pixelsPerMaster);
        const next = `${color}|${width}|${cap}|${dash}`;
        if (next !== key) {
          flush();
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = cap; ctx.setLineDash(dash);
          ctx.beginPath();
          key = next;
        }
        const pts = offset ? offsetPath(e.pts, offset * doc.uorPerMaster, e.closed) : e.pts;
        pts.forEach(([x, y], i) => {
          const [sx, sy] = toScreen(...map(x, y));
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        if (e.closed) ctx.closePath();
      }
    }
    flush();
    for (const e of list) if (e.text != null && e.origin) {
      ctx.fillStyle = elementColor(palette, (e.effectiveSymbology || e).color, dark);
      drawText(e, W, H, map, scale);
    }
  }
  ctx.setLineDash([]);
  ctx.lineCap = "butt";
}

// Đang kéo hoặc lăn chuột: chỉ dán lại ảnh đã vẽ (đổi vị trí, cỡ) như bản đồ web;
// dừng tay 160 ms mới vẽ nét lại từ dữ liệu.
let drawn = null, snap = null, redrawTimer = 0, frame = 0, drawMs = 0;
function previewDraw() {
  if (!drawn) return draw();
  // Vẽ đủ nhanh (WebGL) thì vẽ lại thật mỗi khung: nét luôn rõ.
  if (renderer && drawMs < 30) {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
    return;
  }
  if (!snap) {
    const image = document.createElement("canvas");
    image.width = canvas.width; image.height = canvas.height;
    image.getContext("2d").drawImage(canvas, 0, 0);
    snap = { image, ...drawn };
  }
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(draw, 160);
  if (!frame) frame = requestAnimationFrame(paintPreview);
}
function paintPreview() {
  frame = 0;
  if (!snap) return;
  const dpr = window.devicePixelRatio || 1, k = state.view.scale / snap.scale;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = snap.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(snap.image, (state.view.ox - snap.ox * k) * dpr, (state.view.oy - snap.oy * k) * dpr, canvas.width * k, canvas.height * k);
  ctx.restore();
  placeTip();
}

function draw() {
  const started = performance.now();
  render();
  drawMs = performance.now() - started;
}
function render() {
  clearTimeout(redrawTimer);
  cancelAnimationFrame(frame);
  frame = 0;
  snap = drawn = null;
  const r = canvas.getBoundingClientRect();
  const dark = !!state.doc && state.blackBg && !state.showFill;
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.fillStyle = dark ? "#000" : "#fff";
  ctx.fillRect(0, 0, r.width, r.height);
  if (!state.doc) return;
  drawn = { ...state.view, background: dark ? "#000" : "#fff" };
  placeTip();
  if (state.satellite && validMeridian() && (satelliteSource.value === "google" || selectedRelease)) {
    const screenToMeters = (x, y) => toMeters(state.doc, ...toWorld(x, y));
    const metersToScreen = (e, n) => toScreen(e * state.doc.uorPerMaster + state.doc.goxUor, n * state.doc.uorPerMaster + state.doc.goyUor);
    const revision = sourceRevision;
    drawSatellite(ctx, r.width, r.height, Number(meridianInput.value), Number(opacityInput.value) / 100, screenToMeters, metersToScreen, draw, () => {
      if (state.satellite && revision === sourceRevision) $("#satelliteStatus").textContent = "Có ô ảnh tải thất bại. Tắt rồi bật lại để thử lại.";
    }, selectedRelease);
  }

  if (uavImages().length) {
    drawUav(ctx, r.width, r.height,
      (e, n) => toScreen(e * state.doc.uorPerMaster + state.doc.goxUor, n * state.doc.uorPerMaster + state.doc.goyUor),
      Number($("#uavOpacity").value) / 100, window.devicePixelRatio || 1);
  }

  // Tô màu thửa theo loại đất (lớp phụ trợ, không phải level của DGN)
  if (state.showFill) {
    ctx.globalAlpha = 0.5;
    for (const row of state.rows) {
      const code = view(row).landUse.split("+")[0];
      if (!code || !row.parcel) continue;
      tracePath(row.parcel.pts);
      ctx.fillStyle = colorOf(code);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.setLineDash([]);
  const layers = [{ doc: state.doc, byLevel: state.byLevel, hidden: state.hiddenLevels, map: (x, y) => [x, y], scale: state.view.scale },
    ...state.overlays.filter((o) => o.visible).map((o) => ({ doc: o.doc, byLevel: o.byLevel, hidden: o.hidden,
      map: converter(o.doc, state.doc), scale: state.view.scale * state.doc.uorPerMaster / o.doc.uorPerMaster }))];
  if (renderer) {
    for (const layer of layers) {
      layer.screen = (x, y) => toScreen(...layer.map(x, y));
      layer.palette = layer.doc.palette || referencePalette;
    }
    const dpr = window.devicePixelRatio || 1;
    const image = renderer.render(canvas.width, canvas.height, dpr, layers, referencePalette, dark);
    ctx.drawImage(image, 0, 0, r.width, r.height);
  }
  for (const l of layers) drawElements(l.doc, l.byLevel, l.hidden, l.map, l.scale, dark, r.width, r.height, !renderer);

  if (state.showDeclarer) drawDeclarers(r.width, r.height, dark);

  drawChangeTools();
  if (state.selected?.parcel) {
    tracePath(state.selected.parcel.pts);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#ff6f00";
    ctx.stroke();
  }
}

// Tên đăng nhập của người kê khai, ghi giữa thửa; thửa quá nhỏ trên màn hình thì bỏ.
const labelAt = new WeakMap();
function drawDeclarers(width, height, dark) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 12px Arial";
  ctx.lineWidth = 3;
  ctx.strokeStyle = dark ? "#000" : "#fff";
  ctx.fillStyle = dark ? "#00e5ff" : "#0d47a1";
  for (const row of state.rows) {
    const p = row.parcel;
    const name = p && view(row).declared;
    if (!name) continue;
    const [x0, y0] = toScreen(p.bbox[0], p.bbox[3]), [x1, y1] = toScreen(p.bbox[2], p.bbox[1]);
    if (x1 < 0 || y1 < 0 || x0 > width || y0 > height || x1 - x0 < ctx.measureText(name).width * 0.8 || y1 - y0 < 12) continue;
    let at = labelAt.get(p);
    if (!at) labelAt.set(p, (at = interiorPoint(p.pts)));
    const [x, y] = toScreen(at[0], at[1]);
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  }
  ctx.restore();
}

// ---- Ốp bản đồ phụ (chỉ đọc trên máy, không lưu lên máy chủ) --------------
function buildOverlayPanel() {
  $("#overlayBox").classList.toggle("hidden", !state.overlays.length);
  const files = $("#overlayFiles"), levels = $("#overlayLevels");
  files.innerHTML = "";
  levels.innerHTML = "";
  for (const o of state.overlays) {
    const row = addToggle(files, o.name, o.visible, (v) => { o.visible = v; draw(); });
    row.classList.add("has");
    row.title = o.name;
    row.querySelector("span").className = "name";
    const button = (text, label, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = label;
      b.setAttribute("aria-label", `${label}: ${o.name}`);
      b.addEventListener("click", onClick);
      row.append(b);
      return b;
    };
    button(o.locked ? "🔒" : "🔓", o.locked ? "Đang khoá lớp của file này" : "Khoá lớp của file này",
      () => { setLocked(o, !o.locked, state.overlayHidden); buildOverlayPanel(); draw(); })
      .setAttribute("aria-pressed", String(o.locked));
    button("✕", "Gỡ bản đồ ốp", () => { state.overlays = state.overlays.filter((x) => x !== o); buildOverlayPanel(); draw(); });
  }
  for (const [level, name] of overlayLevels(state.overlays)) {
    const row = addToggle(levels, name, !state.overlayHidden.has(level), (v) => {
      setLevels(state.overlays, state.overlayHidden, [level], v);
      draw();
    });
    row.classList.add("has");
    row.title = `Level ${level}`;
  }
}
function setAllOverlayLevels(on) {
  setLevels(state.overlays, state.overlayHidden, overlayLevels(state.overlays).map(([level]) => level), on);
  buildOverlayPanel();
  draw();
}
$("#ovAllOn").addEventListener("click", () => setAllOverlayLevels(true));
$("#ovAllOff").addEventListener("click", () => setAllOverlayLevels(false));
$("#overlayBox").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  e.stopPropagation();
  showMenu($("#overlayMenu"), e);
});
$("#mOverlay").addEventListener("click", () => $("#dOverlay").showModal());
$("#fileOverlay").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  $("#dOverlay").close();
  const failed = [];
  for (const file of files) {
    setStatus(`Đang đọc bản đồ ốp ${file.name}...`);
    try {
      const doc = await parseDgn(new Uint8Array(await file.arrayBuffer()), await loadCatalog());
      state.overlays = state.overlays.filter((o) => o.name !== file.name);
      state.overlays.push(createOverlay(file.name, doc, state.overlayHidden));
    } catch (err) { failed.push(`${file.name}: ${err.message}`); }
  }
  buildOverlayPanel();
  draw();
  setStatus(`Đang ốp ${state.overlays.length} bản đồ.` + (failed.length ? ` KHÔNG đọc được: ${some(failed)}` : ""), failed.length > 0);
});

// ---- Bảng lớp (bật/tắt) ---------------------------------------------------
function addGroup(box, title) {
  const h = document.createElement("div");
  h.className = "grp";
  h.textContent = title;
  box.append(h);
}
// Một dòng: ô bật/tắt và tên. Tên nằm ngoài <label> để nháy đúp không làm đổi ô.
function addToggle(box, text, checked, onChange) {
  const row = document.createElement("div");
  row.className = "lv";
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = checked;
  cb.setAttribute("aria-label", text);
  cb.addEventListener("change", () => onChange(cb.checked));
  const name = document.createElement("span");
  name.textContent = text;
  row.append(cb, name);
  box.append(row);
  return row;
}

function buildLayers() {
  const box = $("#layerList");
  box.innerHTML = "";
  if (!state.doc) return;
  state.byLevel = new Map();
  for (const e of state.doc.elements) {
    if (!state.byLevel.has(e.level)) state.byLevel.set(e.level, []);
    state.byLevel.get(e.level).push(e);
  }
  state.byLevel = new Map([...state.byLevel].sort((a, b) => a[0] - b[0]));

  addGroup(box, "Level");
  // Đủ Default và level 1-63 như V8i, cộng level khác có dữ liệu. Level có dữ liệu in đậm.
  const known = new Map(state.doc.levels.map((l) => [l.level, l]));
  const ids = [...new Set([...Array(64).keys(), ...state.doc.levels.filter((l) => l.count).map((l) => l.level)])];
  for (const id of ids.sort((a, b) => a - b)) {
    const lv = known.get(id) || { level: id, name: id === 0 ? "Default" : `Level ${id}`, count: 0 };
    const row = addToggle(box, lv.name, !state.hiddenLevels.has(id), (v) => {
      if (v) state.hiddenLevels.delete(id); else state.hiddenLevels.add(id);
      draw();
    });
    row.dataset.level = id;
    row.classList.toggle("has", lv.count > 0);
    row.classList.toggle("active", id === state.activeLevel);
    row.title = `Level ${id}${lv.count ? "" : " (trống)"} — nháy đúp để đặt active`;
    row.addEventListener("dblclick", () => setActiveLevel(id));
  }
  addGroup(box, "Phụ trợ");
  addToggle(box, "Tô màu thửa theo loại đất", state.showFill, (v) => { state.showFill = v; localStorage.setItem("kkdk_fill", v ? "1" : "0"); draw(); }).classList.add("has");
  addToggle(box, "Hiện tên người kê khai", state.showDeclarer, (v) => { state.showDeclarer = v; localStorage.setItem("kkdk_declarer", v ? "1" : "0"); draw(); }).classList.add("has");
  addToggle(box, "Nền đen như V8i (khi không tô màu)", state.blackBg, (v) => { state.blackBg = v; localStorage.setItem("kkdk_blackbg", v ? "1" : "0"); draw(); }).classList.add("has");
}

// Level active (như V8i): luôn bật; nếu là level 1-63 thì cũng là level đặt nhãn khi xuất DGN.
function setActiveLevel(id) {
  state.activeLevel = id;
  state.hiddenLevels.delete(id);
  if (id >= 1 && id <= 63) $("#levelSel").value = String(id);
  buildLayers();
  draw();
}

// Chuột phải trên bảng lớp: bật hoặc tắt toàn bộ. Tắt tất cả vẫn giữ level active.
$("#layers").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (state.doc) showMenu($("#layerMenu"), e);
});
function setAllLevels(on) {
  state.hiddenLevels.clear();
  if (!on) {
    for (const row of $("#layerList").querySelectorAll("[data-level]")) {
      const id = Number(row.dataset.level);
      if (id !== state.activeLevel) state.hiddenLevels.add(id);
    }
  }
  buildLayers();
  draw();
}
$("#lvAllOn").addEventListener("click", () => setAllLevels(true));
$("#lvAllOff").addEventListener("click", () => setAllLevels(false));

// ---- Bảng thuộc tính (sửa trực tiếp trên bảng) ------------------------------
// Cột sửa được: tên trường trong CSDL và khoá tương ứng trong view().
const FIELDS = { owner_name: "owner", owner_id: "ownerId", phone: "phone", land_use: "landUse", owner_address: "address", reg_type: "regType" };
const MAX_LENGTH = { owner_name: 500, owner_id: 20, phone: 20, land_use: 60, owner_address: 500 };

// Ghi nhận một ô vừa đổi; trả về true nếu khác giá trị đang lưu.
function setEdit(row, field, value) {
  const change = state.edits.get(row) || {};
  if (value === view(row)[FIELDS[field]]) delete change[field]; else change[field] = value;
  if (Object.keys(change).length) state.edits.set(row, change); else state.edits.delete(row);
  updateEditButtons();
  return field in change;
}

// Giá trị chữ của từng cột, đúng thứ tự tiêu đề (dùng cho bộ lọc).
function cellsOf(row) {
  const v = view(row), change = state.edits.get(row) || {};
  const now = (field) => change[field] ?? v[FIELDS[field]];
  return [v.to, v.thua, now("owner_name"), now("owner_id"), now("phone"), now("land_use"), v.area == null ? "—" : v.area.toFixed(1),
    now("owner_address"), now("reg_type") === "moi" ? "✓" : "", now("reg_type") === "doi" ? "✓" : "", v.declared, v.source].map(String);
}
const filters = createFilters({
  table: $("#grid"), pop: $("#filterPop"), button: $("#btnFilter"), clear: $("#btnClearFilter"),
  values: (i) => state.rows.map((row) => cellsOf(row)[i]),
  changed: () => buildGrid(),
});

const byNo = new Intl.Collator("vi", { numeric: true }).compare; // tạo một lần cho nhanh
function buildGrid() {
  const body = $("#gridBody");
  const q = $("#gridSearch").value.trim().toLowerCase();
  body.innerHTML = "";
  let n = 0;
  // Sắp theo số tờ rồi số thửa, tăng dần.
  for (const row of [...state.rows].sort((a, b) => byNo(view(a).to ?? "", view(b).to ?? "") || byNo(view(a).thua ?? "", view(b).thua ?? ""))) {
    const v = view(row);
    // Thửa đang sửa dở luôn hiện, để không bị lưu mà không nhìn thấy.
    if (!state.edits.has(row)) {
      if (q && ![v.thua, v.owner, v.landUse, v.address].join(" ").toLowerCase().includes(q)) continue;
      if (!filters.match(cellsOf(row))) continue;
    }
    const tr = document.createElement("tr");
    tr._p = row;
    const cell = (text) => {
      const td = document.createElement("td");
      td.textContent = text;
      td.title = text;
      tr.append(td);
      return td;
    };
    const current = (field) => state.edits.get(row)?.[field] ?? v[FIELDS[field]];
    // Ô luôn là input không viền: khoá thì chỉ đọc, mở khoá thì gõ thẳng vào dòng.
    const edit = (field) => {
      const value = current(field);
      if (!v.editable) return cell(value);
      const input = document.createElement("input");
      input.type = "text";
      input.value = value;
      input.title = value;
      input.maxLength = MAX_LENGTH[field];
      input.readOnly = !state.editing;
      input.classList.toggle("short", field === "owner_id" || field === "phone" || field === "land_use");
      input.classList.toggle("changed", value !== v[FIELDS[field]]);
      if (field === "land_use") input.setAttribute("list", "landList");
      input.setAttribute("aria-label", `${field} thửa ${v.thua}`);
      input.addEventListener("input", () => input.classList.toggle("changed", setEdit(row, field, input.value)));
      cell("").append(input);
    };
    const ticks = {};
    const tick = (type) => {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = current("reg_type") === type;
      box.disabled = !state.editing || !v.editable;
      box.setAttribute("aria-label", `${REG_LABELS[type]} thửa ${v.thua}`);
      box.addEventListener("change", () => {
        const next = box.checked ? type : "";
        const changed = setEdit(row, "reg_type", next);
        for (const [other, el] of Object.entries(ticks)) {
          el.checked = other === next;
          el.parentElement.classList.toggle("sel", changed);
        }
      });
      ticks[type] = box;
      const td = cell("");
      td.className = "tick";
      td.append(box);
    };
    cell(v.to);
    cell(v.thua);
    edit("owner_name");
    edit("owner_id");
    edit("phone");
    edit("land_use");
    cell(v.area == null ? "—" : v.area.toFixed(1));
    edit("owner_address");
    tick("moi");
    tick("doi");
    cell(v.declared);
    cell(v.source);
    tr.addEventListener("click", (e) => {
      if (e.target.tagName !== "INPUT") focusRow(row);
      else if (state.selected !== row) selectRow(row);
    });
    body.append(tr);
    n++;
  }
  $("#gridCount").textContent = `${n} thửa`;
  markGridSelection();
  updateEditButtons();
}

function updateEditButtons() {
  const edit = $("#btnEdit");
  edit.disabled = !state.doc || !canEdit();
  edit.textContent = state.editing ? "Khoá dữ liệu" : "Mở khoá";
  edit.setAttribute("aria-pressed", String(state.editing));
  $("#grid").classList.toggle("unlocked", state.editing);
  $("#btnSave").disabled = !state.edits.size || state.saving;
  $("#btnSave").textContent = state.edits.size ? `Lưu (${state.edits.size})` : "Lưu";
}

// Bỏ các sửa chưa lưu nếu người dùng đồng ý; trả về false nếu họ muốn giữ.
function dropEdits() {
  if (state.edits.size && !confirm(`Còn ${state.edits.size} thửa sửa chưa lưu. Bỏ các sửa đó?`)) return false;
  state.edits.clear();
  return true;
}

$("#btnEdit").addEventListener("click", () => {
  const dropping = state.editing && state.edits.size > 0;
  if (state.editing && !dropEdits()) return;
  state.editing = !state.editing;
  if (dropping) return buildGrid();
  for (const input of $("#gridBody").querySelectorAll("input")) {
    if (input.type === "checkbox") input.disabled = !state.editing;
    else input.readOnly = !state.editing;
  }
  updateEditButtons();
});

const deleted = (r) => r.to === state.sheetNo && state.attrs.get(r.thua)?.removed === 2;

$("#btnDelete").addEventListener("click", async () => {
  const row = state.selected;
  if (!row || row.to !== state.sheetNo || !canUpload()) return;
  if (!confirm(`Xoá thửa ${row.thua}, tờ ${row.to} khỏi bảng dữ liệu? Trên web hiện chưa có nút khôi phục.`)) return;
  try { await api("DELETE", `/api/parcels/${encodeURIComponent(state.sheet)}/${encodeURIComponent(row.thua)}`); }
  catch (err) { return setStatus(`Không xoá được: ${err.message}`, true); }
  await loadAttrs();
  for (const r of state.rows) if (deleted(r)) state.edits.delete(r);
  state.rows = state.rows.filter((r) => !deleted(r));
  state.selected = null;
  $("#btnDelete").disabled = true;
  hideTip(); buildGrid(); updateEditButtons(); draw();
  setStatus(`Đã xoá thửa ${row.thua}.`);
});

$("#btnSave").addEventListener("click", async () => {
  // Thửa do người khác kê khai trước: báo cho người đang lưu biết.
  const others = [...state.edits.keys()].map((row) => ({ row, d: state.attrs.get(row.thua) }))
    .filter((x) => x.d?.declared_user && x.d.declared_user !== state.me.username);
  if (others.length && !confirm(others.slice(0, 10).map(({ row, d }) => `Thửa đất số ${row.thua} đã được ${d.declared_name || d.declared_user} sửa.`).join("\n")
    + (others.length > 10 ? `\n... và ${others.length - 10} thửa khác.` : "") + "\n\nBạn vẫn muốn lưu?")) return;
  state.saving = true;
  updateEditButtons();
  // Khoá ô nhập khi đang lưu để chữ gõ thêm không bị mất.
  for (const input of $("#gridBody").querySelectorAll("input")) input.disabled = true;
  const failed = [];
  let saved = 0;
  for (const [row, change] of [...state.edits]) {
    const v = view(row);
    const body = {};
    for (const [field, key] of Object.entries(FIELDS)) body[field] = String(change[field] ?? v[key]).trim();
    body.land_use = body.land_use.toUpperCase();
    body.version = v.version;
    try {
      await api("PUT", `/api/parcels/${encodeURIComponent(state.sheet)}/${encodeURIComponent(row.thua)}`, body);
      state.edits.delete(row);
      saved++;
    } catch (err) {
      failed.push(`thửa ${row.thua}: ${err.message}`);
    }
  }
  state.saving = false;
  await loadAttrs();
  buildGrid();
  draw();
  if (state.selected) selectRow(state.selected, $("#tip").classList.contains("hidden") ? null : tipAt);
  setStatus(`Đã lưu ${saved} thửa.` + (failed.length ? ` KHÔNG lưu được ${failed.length}: ${some(failed)}` : ""), failed.length > 0);
});
window.addEventListener("beforeunload", (e) => { if (state.edits.size) e.preventDefault(); });

function markGridSelection() {
  for (const tr of $("#gridBody").children) tr.classList.toggle("sel", tr._p === state.selected);
  $("#btnDelete").disabled = !state.selected || state.selected.to !== state.sheetNo;
}

// Đưa thửa vào giữa bản đồ và chọn
function focusRow(row) {
  const c = row.parcel ? centroid(row.parcel.pts) : row.center;
  if (c) {
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(c[0], c[1]);
    state.view.ox += r.width / 2 - sx;
    state.view.oy += r.height / 2 - sy;
  }
  selectRow(row);
}
function centroid(pts) {
  let x = 0, y = 0;
  for (const [px, py] of pts) { x += px; y += py; }
  return [x / pts.length, y / pts.length];
}

// Chuột: kéo để di chuyển, cuộn để phóng/thu, bấm để chọn thửa
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  drag = { x: e.clientX, y: e.clientY, ox: state.view.ox, oy: state.view.oy, moved: false };
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add("drag");
});
// ---- Bắt điểm khi vẽ đường cắt
const snapping = () => changeTool.mode === "tach" && changeTool.selected.length > 0 && !changeTool.preview;
function snapAt(cursor) {
  const tol = 12 / state.view.scale, segments = [];
  const add = (pts, closed) => {
    for (let i = 0; i + (closed ? 0 : 1) < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.min(a[0], b[0]) <= cursor[0] + tol && Math.max(a[0], b[0]) >= cursor[0] - tol &&
          Math.min(a[1], b[1]) <= cursor[1] + tol && Math.max(a[1], b[1]) >= cursor[1] - tol) segments.push([a, b]);
    }
  };
  for (const row of state.rows) if (row.parcel) add(row.parcel.pts, true);
  for (const e of state.doc.elements) if (e.pts && e.text === undefined && !state.hiddenLevels.has(e.level)) add(e.pts, e.closed);
  return snapPoint(cursor, segments, $("#snapMode").value, tol, changeTool.line.at(-1) || null);
}
function showSnap(found) {
  const mark = $("#snapMark");
  mark.classList.toggle("hidden", !found);
  if (!found) return;
  const [x, y] = toScreen(...found.pt), r = canvas.getBoundingClientRect();
  mark.style.left = `${r.left + x}px`;
  mark.style.top = `${r.top + y}px`;
}
let snapFrame = 0, snapCursor = null; // mỗi khung hình chỉ bắt điểm một lần
canvas.addEventListener("pointerleave", () => { snapCursor = null; showSnap(null); });
canvas.addEventListener("pointermove", (e) => {
  if (!drag) {
    if (!snapping()) return showSnap(null);
    const rect = canvas.getBoundingClientRect();
    snapCursor = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    snapFrame ||= requestAnimationFrame(() => { snapFrame = 0; if (snapping() && snapCursor) showSnap(snapAt(snapCursor)); });
    return;
  }
  snapCursor = null;
  showSnap(null);
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
  state.view.ox = drag.ox + dx;
  state.view.oy = drag.oy + dy;
  previewDraw();
});
canvas.addEventListener("pointerup", (e) => {
  const wasClick = drag && !drag.moved;
  drag = null;
  canvas.classList.remove("drag");
  if (snap) draw();
  if (wasClick && state.doc) {
    const rect = canvas.getBoundingClientRect();
    const [x, y] = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    closeDrops();
    const hit=state.rows.find((r) => r.parcel && pointInPolygon(x, y, r.parcel.pts)) || null;
    if (changeTool.mode) changeClick(hit, snapping() ? snapAt([x,y])?.pt || [x,y] : [x,y]); else selectRow(hit,[x,y]);
  }
});
// Mất con trỏ giữa chừng (chuyển cửa sổ, chạm bị huỷ): bỏ trạng thái đang kéo.
for (const type of ["pointercancel", "lostpointercapture"]) canvas.addEventListener(type, () => {
  if (!drag) return;
  drag = null;
  canvas.classList.remove("drag");
  if (snap) draw();
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (!state.doc) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  const [wx, wy] = toWorld(sx, sy);
  state.view.scale *= Math.exp(-e.deltaY * 0.0015);
  const [nx, ny] = toScreen(wx, wy);
  state.view.ox += sx - nx;
  state.view.oy += sy - ny;
  previewDraw();
}, { passive: false });

// ---- Bảng ghi chú thửa (hiện phía trên con trỏ) ------------------------------
function infoLine(label, value) {
  const div = document.createElement("div");
  const b = document.createElement("b");
  b.textContent = `${label}: `;
  div.append(b, document.createTextNode(value || "—"));
  return div;
}

let tipAt = null; // toạ độ bản đồ của điểm neo, để bảng đi theo khi kéo, phóng
function hideTip() {
  tipAt = null;
  $("#tip").classList.add("hidden");
}
function placeTip() {
  const tip = $("#tip");
  if (!tipAt || !state.doc) return;
  const box = $("#mapWrap").getBoundingClientRect();
  const [x, y] = toScreen(...tipAt);
  tip.classList.toggle("off", x < 0 || y < 0 || x > box.width || y > box.height);
  const above = y - tip.offsetHeight - 12;
  tip.style.left = `${Math.max(4, Math.min(x - tip.offsetWidth / 2, box.width - tip.offsetWidth - 4))}px`;
  tip.style.top = `${Math.max(4, above >= 4 ? above : Math.min(y + 16, box.height - tip.offsetHeight - 4))}px`;
}
function showTip(row, at) {
  if (!row || !at) return hideTip();
  const v = view(row);
  const title = document.createElement("h2");
  title.textContent = `Thửa ${v.thua} — tờ ${v.to}`;
  $("#tipBody").replaceChildren(title,
    infoLine("Chủ sử dụng", v.owner),
    infoLine("Số định danh", v.ownerId),
    infoLine("Số điện thoại", v.phone),
    infoLine("Cấp giấy", REG_LABELS[v.regType]),
    infoLine("Người kê khai", v.declared),
    infoLine("Địa chỉ", v.address),
    infoLine("Loại đất", v.landUse),
    infoLine(row.areaSource === "GTP" ? "Diện tích GTP" : "Diện tích theo hình vẽ", row.area == null ? "" : `${row.area.toFixed(1)} m²`),
    infoLine("Nguồn", v.source),
  );
  $("#tipHistory").classList.toggle("hidden", v.source === "Tờ khác");
  tipAt = at;
  $("#tip").classList.remove("hidden");
  placeTip();
}
$("#tipClose").addEventListener("click", () => selectRow(null));

// at: điểm người dùng bấm; chọn từ bảng thì neo vào giữa thửa.
function selectRow(row, at = null) {
  state.selected = row;
  draw();
  markGridSelection();
  showTip(row, at); // ghi chú chỉ hiện khi bấm thẳng vào thửa trên bản đồ (có toạ độ bấm)
}

$("#tipHistory").addEventListener("click", async () => {
  const row = state.selected;
  if (!row) return;
  const body = $("#historyBody");
  body.replaceChildren();
  $("#historyTitle").textContent = `Lịch sử sửa thửa ${row.thua}`;
  const line = (cells) => {
    const tr = body.insertRow();
    for (const text of cells) tr.insertCell().textContent = text;
  };
  $("#dHistory").showModal();
  try {
    const { history } = await api("GET", `/api/parcels/${encodeURIComponent(state.sheet)}/${encodeURIComponent(row.thua)}/history`);
    const events = saveEvents(history);
    body.replaceChildren();
    for (const e of events) line([e.by_name, new Date(e.at).toLocaleDateString("vi-VN"), new Date(e.at).toLocaleTimeString("vi-VN")]);
    if (!events.length) line(["Chưa có lần sửa nào.", "", ""]);
  } catch (err) {
    line([err.message, "", ""]);
  }
});

// ---- Menu chuột phải (bảng lớp) ---------------------------------------------
function showMenu(menu, e) {
  closeMenu();
  menu.classList.remove("hidden");
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 4)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 4)}px`;
}
function closeMenu() {
  for (const m of document.querySelectorAll(".ctx")) m.classList.add("hidden");
}
document.addEventListener("click", closeMenu);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
document.addEventListener("scroll", closeMenu, true);

$("#gridSearch").addEventListener("input", buildGrid);

// ---- Quản lý tài khoản (quản trị) -----------------------------------------
$("#btnAdmin").addEventListener("click", () => { $("#admin").classList.remove("hidden"); loadUsers(); });
$("#btnAdminClose").addEventListener("click", () => $("#admin").classList.add("hidden"));

async function loadUsers() {
  const tbody = $("#userTable tbody");
  tbody.innerHTML = "";
  const { users } = await api("GET", "/api/users");
  usedNames = new Set(users.map((u) => u.username.toLowerCase()));
  for (const u of users) {
    const tr = document.createElement("tr");
    for (const c of [u.username, u.display_name]) {
      const td = document.createElement("td");
      td.textContent = c;
      tr.append(td);
    }
    const roleTd = document.createElement("td");
    const roleSel = document.createElement("select");
    for (const [code, name] of Object.entries(state.meta.roles)) roleSel.append(new Option(name, code, false, code === u.role));
    roleSel.addEventListener("change", () => patchUser(u.id, { role: roleSel.value }));
    roleTd.append(roleSel);
    tr.append(roleTd);
    const actTd = document.createElement("td");
    const act = document.createElement("button");
    act.textContent = u.active ? "Khoá" : "Mở khoá";
    act.addEventListener("click", () => patchUser(u.id, { active: !u.active }));
    actTd.append(act);
    tr.append(actTd);
    const lastTd = document.createElement("td");
    lastTd.textContent = u.last_login ? new Date(u.last_login).toLocaleString("vi-VN") : "—";
    tr.append(lastTd);
    const pwTd = document.createElement("td");
    const pw = document.createElement("button");
    pw.textContent = "Đặt lại mật khẩu";
    pw.addEventListener("click", () => {
      const np = prompt(`Mật khẩu mới cho ${u.username} (ít nhất 10 ký tự):`);
      if (np) patchUser(u.id, { password: np });
    });
    pwTd.append(pw);
    tr.append(pwTd);
    tbody.append(tr);
  }
}

async function patchUser(id, body) {
  try {
    await api("PATCH", `/api/users/${id}`, body);
    $("#aMsg").textContent = "Đã lưu.";
    loadUsers();
  } catch (err) {
    $("#aMsg").textContent = err.message;
  }
}

// Gợi ý tên đăng nhập: họ tên không dấu, viết liền. Người tạo đã tự gõ thì không đè.
let usedNames = new Set();
const plainName = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 64);
$("#newUser").addEventListener("input", (e) => {
  const f = $("#newUser").elements;
  if (e.target === f.username) f.username.dataset.typed = f.username.value ? "1" : "";
  if (e.target === f.display_name && !f.username.dataset.typed) {
    const base = plainName(f.display_name.value);
    let name = base;
    for (let n = 2; base && usedNames.has(name); n++) name = base + n; // trùng họ tên thì thêm số
    f.username.value = name;
  }
});

$("#newUser").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await api("POST", "/api/users", {
      username: f.username.value.trim(),
      display_name: f.display_name.value.trim(),
      role: f.role.value,
      password: f.password.value,
    });
    e.target.reset();
    f.username.dataset.typed = "";
    $("#aMsg").textContent = "Đã tạo tài khoản.";
    loadUsers();
  } catch (err) {
    $("#aMsg").textContent = err.message;
  }
});

$("#levelSel").addEventListener("change", (e) => setActiveLevel(Number(e.target.value)));

// ---- Xuất nhãn chủ ---------------------------------------------------------
const exportRows = (changes) => overlayChanges(state.baseRows,changes,state.sheetNo,true)
  .map((row) => ({ row, v: view(row) }))
  .filter(({ row }) => !deleted(row) && (row.parcel || row.center)); // mọi thửa đều có nhãn

// Xuất BẢN SAO DGN có thêm nhãn chủ; file gốc không bị sửa
$("#btnExportDgn").addEventListener("click", async () => {
  if (!state.dgnBytes) return;
  const level = Number($("#levelSel").value);
  const withLog = $("#exportWithLog").checked;
  const info = state.doc.levels.find((l) => l.level === level);
  if (info?.count && !confirm(`Level "${info.name}" đã có ${info.count} phần tử. Vẫn đặt nhãn vào level này?`)) return;
  if (state.edits.size && !confirm(`Còn ${state.edits.size} thửa sửa chưa lưu; file xuất dùng dữ liệu đã lưu trước đó. Vẫn xuất?`)) return;
  $("#dExport").close();
  await loadAttrs(); // lấy bản mới nhất trên máy chủ
  let changes;
  try { ({changes}=await api("GET",`/api/changes?sheet=${encodeURIComponent(state.sheet)}`)); } catch(err) { return setStatus(err.message,true); }
  const used = new Set(); // hai dòng nhãn chung một thửa chỉ đặt một khối chữ
  const noShape = [];
  const labels = exportRows(changes).filter(({ row }) => !row.parcel || (!used.has(row.parcel.pts) && used.add(row.parcel.pts))).map(({ row, v }) => {
    const [x, y] = row.parcel ? interiorPoint(row.parcel.pts) : row.center;
    if (!row.parcel) noShape.push(v.thua);
    // Text Node 6 dòng: số tờ, số thửa, tên chủ, địa chỉ, số điện thoại, người kê khai
    return { x, y, lines: [v.to, v.thua, v.owner, v.address, v.phone, v.declared], ring: row.parcel?.pts };
  });
  const approved = changes.filter((c) => c.status === "duyet");
  if (!labels.length && !approved.length) return setStatus("Không có thửa nào để đặt nhãn.", true);
  setStatus(`Đang ghi ${labels.length} nhãn vào bản sao DGN...`);
  try {
    const opts = { level, uorPerMaster: state.doc.uorPerMaster };
    // Ghi ranh trước rồi mới đặt nhãn lên bản sao đó.
    const lines = approved.length ? await exportDgnWithBoundaries(state.dgnBytes, approved, opts) : null;
    const base = lines ? lines.bytes : state.dgnBytes;
    const r = labels.length ? await exportDgnWithNodes(base, labels, opts) : { bytes: base, count: 0 };
    // Thửa không bảo đảm được nhãn nằm trọn thì hỏi trước khi tải file.
    const bad = [...noShape, ...(r.failed || []).map((i) => labels[i].lines[1])];
    if (bad.length && !confirm(`${bad.length} thửa không bảo đảm được nhãn nằm trọn trong ranh (chưa dựng được ranh hoặc quá hẹp): ${some(bad)}. Vẫn xuất?`)) return setStatus("Đã dừng xuất DGN.", true);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([r.bytes], { type: "application/octet-stream" }));
    a.download = `${state.docName}_${lines ? "bien_dong" : "nhan_chu"}.dgn`;
    a.click();
    URL.revokeObjectURL(a.href);
    // Kèm log của tờ; trình duyệt có thể hỏi cho phép tải nhiều file (còn mục "Xuất lịch sử kê khai").
    const logged = withLog ? await exportLog("all").catch(() => -1) : 0;
    setStatus(`Đã xuất ${a.download}: ${r.count} Text Node ở level "${info?.name}"` +
      (r.small ? `, ${r.small} thửa nhỏ hoặc hẹp nên chữ bé` : "") +
      (bad.length ? `, ${bad.length} thửa nhãn có thể ra ngoài ranh: ${some(bad)}` : "") +
      (lines ? `; ranh: thêm ${lines.added}, xoá ${lines.removed} đường` + (lines.warnings.length ? `. CHÚ Ý: ${lines.warnings.join(" ")}` : "") : "") +
      (logged > 0 ? `, kèm log ${logged} dòng` : logged < 0 ? ". KHÔNG xuất được log, vào Hệ thống → Xuất lịch sử kê khai" : "") + ". File gốc không bị sửa.", logged < 0 || !!lines?.warnings.length);
  } catch (err) {
    setStatus(`Không xuất được DGN: ${err.message}`, true);
  }
});

// ---- Log sửa của tờ -------------------------------------------------------
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
async function exportLog(mode) {
  const { history } = await api("GET", `/api/sheets/${encodeURIComponent(state.sheet)}/history`);
  const rows = mode === "multi" ? multiEdited(history) : history;
  const name = mode === "multi" ? "log_sua_nhieu_lan" : "log_toan_bo";
  if (rows.length) download(new Blob([historyCsv(state.sheet, rows)], { type: "text/csv;charset=utf-8" }), `${name}_${state.sheet}.csv`);
  return rows.length;
}
$("#mLog").addEventListener("click", () => {
  $("#logError").textContent = "";
  $("#dLog").showModal();
});
$("#logExport").addEventListener("click", async () => {
  const mode = document.querySelector("input[name=logMode]:checked").value;
  try {
    const count = await exportLog(mode);
    if (!count) {
      $("#logError").textContent = mode === "multi" ? "Tờ này chưa có thửa nào bị từ 2 tài khoản sửa." : "Tờ này chưa có lần kê khai nào.";
      return;
    }
    $("#dLog").close();
    setStatus(`Đã xuất log ${count} dòng.`);
  } catch (err) { $("#logError").textContent = `Không xuất được log: ${err.message}`; }
});

$("#mExport").addEventListener("click", () => { if (canUpload()) $("#dExport").showModal(); });



// ---- Ảnh UAV (GeoTIFF trên máy) ----------------------------------------------
setRedraw(() => draw());
function buildUavPanel() {
  const images = uavImages();
  $("#uavBox").classList.toggle("hidden", !images.length);
  const box = $("#uavList");
  box.replaceChildren();
  for (const image of images) {
    const row = addToggle(box, image.name, image.visible, (on) => { image.visible = on; draw(); });
    row.classList.add("has");
    row.querySelector("span").className = "name";
    row.title = `${image.name} — nháy đúp để đưa bản đồ tới ảnh`;
    row.addEventListener("dblclick", () => goToImage(image));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕";
    remove.title = "Gỡ ảnh";
    remove.setAttribute("aria-label", `Gỡ ảnh ${image.name}`);
    remove.addEventListener("click", () => { removeImage(image.name); buildUavPanel(); draw(); });
    row.append(remove);
  }
}
// Khung ảnh theo đơn vị của tờ bản đồ.
function imageBox(image) {
  const { x0, y0, px, py, width, height } = image.tiff;
  const { uorPerMaster: u, goxUor, goyUor } = state.doc;
  return [x0 * u + goxUor, (y0 - height * py) * u + goyUor, (x0 + width * px) * u + goxUor, y0 * u + goyUor];
}
function goToImage(image) {
  const [x0, y0, x1, y1] = imageBox(image), r = canvas.getBoundingClientRect();
  state.view.scale = Math.min(r.width / (x1 - x0), r.height / (y1 - y0)) * 0.95;
  const [sx, sy] = toScreen((x0 + x1) / 2, (y0 + y1) / 2);
  state.view.ox += r.width / 2 - sx;
  state.view.oy += r.height / 2 - sy;
  draw();
}
async function loadUav(e) {
  const files = [...e.target.files];
  e.target.value = "";
  $("#uavStatus").textContent = "Đang đọc ảnh...";
  const { added, failed } = await addImages(files);
  buildUavPanel();
  draw();
  // Ảnh không chạm vùng các thửa thường là sai hệ toạ độ hoặc khác mảnh.
  const [x0, y0, x1, y1] = state.parcels.reduce((b, p) => [Math.min(b[0], p.bbox[0]), Math.min(b[1], p.bbox[1]), Math.max(b[2], p.bbox[2]), Math.max(b[3], p.bbox[3])],
    [Infinity, Infinity, -Infinity, -Infinity]);
  const touching = uavImages().filter((i) => { const b = imageBox(i); return b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0; }).length;
  const note = `Đã thêm ${added} ảnh, ${touching} ảnh chạm vùng thửa của tờ đang mở.` + (failed.length ? ` KHÔNG đọc được: ${some(failed)}` : "");
  $("#uavStatus").textContent = failed.length || !touching ? note : "";
  setStatus(note, failed.length > 0 || !touching);
  if (added && !failed.length && touching) $("#dUav").close();
}
$("#mUav").addEventListener("click", () => { $("#uavStatus").textContent = ""; $("#dUav").showModal(); });
$("#fileUav").addEventListener("change", loadUav);
$("#dirUav").addEventListener("change", loadUav);
$("#uavOpacity").addEventListener("input", draw);

// ---- Khởi động -------------------------------------------------------------
(async function init() {
  try {
    state.me = await api("GET", "/api/me");
    await loadMeta();
    showApp();
  } catch {
    showLogin();
    return;
  }
  resize();
  await restoreSheet();
})();


// ---- Biến động thửa --------------------------------------------------------

function changeWarning() {
  return state.changes?.some(c=>c.map_sha!==state.mapSha) ? " Bản đồ đã được nạp lại, kiểm tra thửa biến động." : "";
}
async function loadChanges() {
  const {changes}=await api("GET",`/api/changes?sheet=${encodeURIComponent(state.sheet)}`);
  state.changes=changes;
  state.rows=overlayChanges(state.baseRows,changes,state.sheetNo).filter(r=>!deleted(r));
  const waiting=changes.filter(c=>c.status==="cho").length;
  $("#mChanges").textContent=$("#changesTitle").textContent="Lịch sử biến động"+(waiting?` (${waiting} chờ duyệt)`:"");
  if(!$("#changes").classList.contains("hidden")) await renderChanges();
}
function resetChangeTool(redraw=true) {
  $("#snapMark").classList.add("hidden");
  Object.assign(changeTool,{mode:null,selected:[],line:[],preview:null});
  if(redraw && state.doc) draw();
}
function openChangeTool(id) {
  if(state.edits.size) { $(id==="pSplit"?"#splitInfo":"#mergeInfo").textContent="Lưu hoặc huỷ các sửa thuộc tính trước khi biến động."; return; }
  changeTool.mode=id==="pSplit"?"tach":"gop";
  changeInfo(!state.mapSaved?"Tờ chưa lưu trên máy chủ.":"Chọn thửa trên bản đồ.");
}
function changeInfo(msg) {
  const split=changeTool.mode==="tach";
  $(split?"#splitInfo":"#mergeInfo").textContent=msg;
  $(split?"#splitSave":"#mergeSave").disabled=!changeTool.preview||changeTool.busy||!state.mapSaved;

}
function changeClick(row,pt) {
  if(!state.mapSaved) return changeInfo("Tờ chưa lưu trên máy chủ.");
  if(changeTool.busy) return;
  // Đã xem trước: bấm vào mảnh nào thì mảnh đó giữ số cũ.
  if(changeTool.mode==="tach" && changeTool.preview) {
    const i=changeTool.preview.findIndex(p=>pointInPolygon(pt[0],pt[1],p.ring));
    if(i===1) changeTool.preview.reverse();
    if(i>=0) { describePreview(); draw(); }
    return;
  }
  changeTool.preview=null;
  if(changeTool.mode==="tach" && changeTool.selected.length) {
    changeTool.line.push(pt);
    changeInfo(`Thửa ${changeTool.selected[0].thua}; đường cắt có ${changeTool.line.length} điểm.`);
  } else {
    if(!row || row.duplicate || row.to!==state.sheetNo || !row.parcel) return changeInfo("Chọn thửa có vùng, cùng tờ và không trùng số.");
    const i=changeTool.selected.indexOf(row);
    if(i>=0) changeTool.selected.splice(i,1); else changeTool.selected.push(row);
    changeInfo("Đang chọn: "+changeTool.selected.map(r=>r.thua).join(", "));
  }
  draw();
}
function previewChange() {
  if(!state.mapSaved || changeTool.busy) return;
  try {
    const rows=changeTool.selected;
    if(changeTool.mode==="tach" && (!rows.length || changeTool.line.length<2)) throw new Error("Chọn thửa và vẽ ít nhất hai điểm cắt.");
    const tol=state.doc.uorPerMaster/1000;
    const rings=changeTool.mode==="tach" ? splitPolygon(rows[0]?.parcel.pts||[],changeTool.line,tol) :
      [mergePolygons(rows.map(r=>r.parcel.pts),tol)];
    changeTool.preview=rings.map(ring=>({ring,area:polygonAreaM2(state.doc,ring)}));
    describePreview();
  } catch(err) { changeTool.preview=null; changeInfo(err.message); }
  draw();
}
function describePreview() {
  const [a,b]=changeTool.preview;
  changeInfo(changeTool.mode==="tach"
    ? `Giữ số ${changeTool.selected[0].thua}: ${a.area.toFixed(2)} m². Thửa mới: ${b.area.toFixed(2)} m². Bấm vào mảnh muốn giữ số cũ.`
    : "Diện tích: "+a.area.toFixed(2)+" m²");
}
async function refreshChanges() {
  await loadAttrs(); await loadChanges();
  state.selected=null; hideTip(); buildGrid(); draw();
  if(changeWarning()) setStatus(changeWarning(),true);
}
async function saveChange() {
  if(!changeTool.preview || changeTool.busy || !state.mapSaved) return;
  const before=changeTool.selected.map(r=>({no:r.thua,landUse:view(r).landUse,ring:r.parcel.pts,area:r.area||polygonAreaM2(state.doc,r.parcel.pts)}));
  const kind=changeTool.mode;
  changeTool.busy=true; changeInfo("Đang lưu...");
  try {
    await api("POST",`/api/changes/${encodeURIComponent(state.sheet)}`,{kind,before,rings:changeTool.preview,
      landUse:view(changeTool.selected[0]).landUse,onMap:state.baseRows.filter(r=>r.to===state.sheetNo).map(r=>String(r.thua)),maxNo:Math.max(0,...state.rows.filter(r=>r.to===state.sheetNo).map(r=>Number(r.thua))),
      parents:parentIds(state.changes,before),map_sha:state.mapSha});
    await refreshChanges(); closeTools(); setStatus("Đã lưu, đang chờ duyệt. Vào Công cụ → Thửa biến động để duyệt."+changeWarning());
  } catch(err) { changeInfo(err.message); }
  finally { changeTool.busy=false; if(changeTool.mode) changeInfo(changeTool.mode==="tach"?$("#splitInfo").textContent:$("#mergeInfo").textContent); }
}
$("#splitUndo").addEventListener("click",()=>{
  changeTool.line.pop(); changeTool.preview=null; changeInfo(`Đường cắt có ${changeTool.line.length} điểm.`); draw();
});
for(const id of ["split","merge"]) {
  $("#"+id+"Preview").addEventListener("click",previewChange);
  $("#"+id+"Save").addEventListener("click",saveChange);
}
function drawChangeTools() {
  ctx.save();
  ctx.lineWidth=2.5;
  for(const row of state.rows) if(row.change && row.parcel) {
    ctx.strokeStyle="#00b9ff";ctx.setLineDash(row.change.status==="cho"?[7,5]:[]);
    tracePath(row.parcel.pts);ctx.stroke();
  }
  // Số thửa mới chưa có chữ trong DGN nên web tự ghi.
  ctx.font="bold 15px Arial";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#00e5ff";
  for(const row of state.rows) if(row.change && row.parcel && !row.change.data.before.some(p=>p.no===row.thua)) ctx.fillText(row.thua,...toScreen(...row.center));
  ctx.strokeStyle="#ffab00";ctx.setLineDash([]);
  for(const row of changeTool.selected) {tracePath(row.parcel.pts);ctx.stroke();}
  if(changeTool.line.length) {
    ctx.beginPath();changeTool.line.forEach((p,i)=>i?ctx.lineTo(...toScreen(...p)):ctx.moveTo(...toScreen(...p)));ctx.stroke();
  }
  for(const [i,p] of (changeTool.preview||[]).entries()) {
    ctx.strokeStyle="#49e56b";tracePath(p.ring);ctx.stroke();
    if(changeTool.mode!=="tach") continue;
    ctx.fillStyle="#49e56b";
    ctx.fillText(i?"Thửa mới":"Giữ số "+changeTool.selected[0].thua,...toScreen(...interiorPoint(p.ring)));
  }
  ctx.restore();
}
const CHANGE_STATUS = { cho: "Chờ duyệt", duyet: "Đã duyệt", huy: "Đã huỷ" };
let changeFilter = "", viewedChange = 0;
async function renderChanges() {
  const list = $("#changesList"), info = $("#changesInfo");
  if (!state.doc) { list.replaceChildren(); $("#changeFilters").replaceChildren(); info.textContent = "Chưa mở bản đồ."; return; }
  let changes;
  try { ({changes} = await api("GET", `/api/changes?all=1&sheet=${encodeURIComponent(state.sheet)}`)); }
  catch (err) { info.textContent = err.message; return; }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const pick = make("select");
  pick.setAttribute("aria-label", "Lọc theo trạng thái");
  pick.append(...[["", "Tất cả"], ...Object.entries(CHANGE_STATUS)].map(([key, label]) =>
    new Option(`${label} (${changes.filter((c) => !key || c.status === key).length})`, key, false, changeFilter === key)));
  pick.addEventListener("change", () => { changeFilter = pick.value; renderChanges(); });
  $("#changeFilters").replaceChildren(pick);
  const reviewer = ["admin", "kiem"].includes(state.me.role);
  const cancelled = changes.filter((c) => c.status === "huy").length;
  $("#changesClear").classList.toggle("hidden", !reviewer);
  $("#changesClear").disabled = !cancelled;
  $("#changesClear").onclick = async () => {
    if (!confirm(`Xoá ${cancelled} biến động đã huỷ khỏi lịch sử? Biến động chờ duyệt và đã duyệt được giữ lại.`)) return;
    try { await api("DELETE", `/api/changes?sheet=${encodeURIComponent(state.sheet)}`); await renderChanges(); }
    catch (err) { info.textContent = err.message; }
  };
  const shown = changes.filter((c) => !changeFilter || c.status === changeFilter).reverse();
  info.textContent = shown.length ? "" : "Chưa có biến động.";
  const when = (t) => (t ? new Date(t).toLocaleString("vi-VN") : "");
  const scroll = list.scrollTop;
  list.replaceChildren(...shown.map((c) => {
    const item = make("div", "change-item" + (c.id === viewedChange ? " sel" : ""));
    const top = make("div", "change-top");
    top.append(make("strong", "", `${c.kind === "tach" ? "Tách" : "Gộp"} ${c.data.before.map((s) => s.no).join(", ")} → ${c.data.after.map((s) => s.no).join(", ")}`),
      make("span", "chip " + c.status, CHANGE_STATUS[c.status] || c.status));
    const meta = [c.data.after.map((s) => s.area.toFixed(2) + " m²").join(" · "), `${c.created_name} · ${when(c.created_at)}`];
    if (c.reviewed_name) meta.push(`${c.status === "huy" ? "Huỷ" : "Duyệt"}: ${c.reviewed_name} · ${when(c.reviewed_at)}`);
    const actions = make("div", "change-actions");
    const view = () => {
      viewedChange = c.id;
      for (const other of list.children) other.classList.toggle("sel", other === item);
      zoomChange(c); // bảng vẫn mở để xem lần lượt
    };
    const button = (label, fn, cls) => {
      const b = make("button", cls || "", label); b.type = "button";
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); actions.append(b);
    };
    const act = async (action) => {
      try { await api("POST", `/api/changes/${c.id}/${action}`, {}); await refreshChanges(); }
      catch (err) { info.textContent = err.message; }
    };
    button("Xem", view);
    if (reviewer && c.status === "cho") button("Duyệt", () => act("approve"), "primary");
    if (c.status !== "huy" && (reviewer || (c.status === "cho" && c.created_user === state.me.username))) button("Huỷ", () => act("cancel"));
    if (reviewer && c.status === "huy") button("Xoá", async () => {
      if (!confirm("Xoá biến động đã huỷ này khỏi lịch sử?")) return;
      try { await api("DELETE", `/api/changes/${c.id}`); await renderChanges(); }
      catch (err) { info.textContent = err.message; }
    });
    item.append(top, make("div", "change-meta", meta.join("\n")), actions);
    item.addEventListener("click", view);
    return item;
  }));
  list.scrollTop = scroll;
}
function showChanges(open) {
  $("#changes").classList.toggle("hidden", !open);
  $("#sizeChanges").classList.toggle("hidden", !open);
  localStorage.setItem("kkdk_changes", open ? "1" : "0");
  resize();
  if (open) renderChanges();
}
$("#mChanges").addEventListener("click", () => showChanges(true));
$("#changesClose").addEventListener("click", () => showChanges(false));
// Lần trước để mở thì mở lại; nội dung được vẽ khi tải xong tờ (loadChanges).
if (localStorage.getItem("kkdk_changes") === "1") for (const id of ["#changes", "#sizeChanges"]) $(id).classList.remove("hidden");
function zoomChange(change) {
  const points=change.data.after.flatMap(s=>s.ring);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const b=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  const rect=canvas.getBoundingClientRect();
  state.view.scale=Math.min(rect.width/Math.max(1,b[2]-b[0]),rect.height/Math.max(1,b[3]-b[1]))*.65;
  const [x,y]=toScreen((b[0]+b[2])/2,(b[1]+b[3])/2);
  state.view.ox+=rect.width/2-x; state.view.oy+=rect.height/2-y; draw();
}






