// Đọc tờ bản đồ thật (DGN, GTP) trong trình duyệt, dùng lại các module đọc của web-kkdk (lib/kkdk).
// Toạ độ giữ nguyên đơn vị UOR của file DGN để khớp với các biến động web-kkdk đã lưu.
import { parseDgn } from "./kkdk/dgn.js";
import { readSharedCells } from "./kkdk/cell.js";
import { createOverlay } from "./kkdk/oplop.js";
import { readGtp } from "./kkdk/gtp.js";
import { buildParcels } from "./kkdk/thua.js";
import { ghepGtp } from "./kkdk/ghep.js";
import { attachGeometry, labelLevels, readOwnerLabels } from "./kkdk/nhanquychu.js";
import { blankDoc } from "./survey-dgn";
import type { Point } from "../data/sample";

export type Ring = Point[];
export type Bounds = [number, number, number, number]; // x0, y0, x1, y1

// Dòng thuộc tính đọc từ nhãn quy chủ, dùng để nạp vào CSDL.
export type SheetRow = { parcel_no: string; owner_name: string; owner_address: string; land_use: string; area: number | null };
export type GeoLevel = { level: number; name: string; count: number };
export type GeoLine = { level: number; pts: Ring; closed: boolean };

// Phần tử DGN đủ thông tin để vẽ như V8i: màu, kiểu nét, lực nét, chữ đúng cỡ và góc xoay.
export type DgnElement = {
  level: number; order?: number; pts: Ring | null; closed: boolean; text?: string;
  origin?: Point; h?: number; len?: number; rot?: number;
  style: number; weight: number; color: number; effectiveSymbology?: { style: number; weight: number; color: number };
  linePattern?: { parts: unknown[]; symbols: unknown[] } | null; // kiểu nét riêng, xem tools/tao-kieu-net.mjs
  styleScale?: number; styleShift?: number; // tỷ lệ, khoảng dời kiểu nét của riêng đối tượng
  fill?: number; inChain?: boolean;
};
export type DgnDoc = {
  elements: DgnElement[]; extras: DgnElement[]; levels: GeoLevel[]; palette: string[] | null;
  uorPerMaster: number; goxUor: number; goyUor: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};
// Bản đồ để vẽ: phần tử gom theo level.
export type Drawing = { doc: DgnDoc; byLevel: Map<number, DgnElement[]> };

// Danh mục kiểu nét của V8i, tải một lần. Không tải được thì vẽ nét liền.
let catalog: Promise<unknown> | null = null;
const loadCatalog = () => (catalog ??= fetch("/linestyles.json").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((c) => { if (!c) catalog = null; return c; }));

// Đọc DGN: doc giữ nguyên như file để dựng thửa, drawing có thêm cung tròn, chuỗi ghép và cell dùng chung để vẽ.
async function readDgn(bytes: Uint8Array): Promise<{ doc: DgnDoc; drawing: Drawing }> {
  const styles = await loadCatalog();
  const doc = await parseDgn(bytes, styles as null) as unknown as DgnDoc;
  const cells = await readSharedCells(bytes, styles) as unknown as DgnElement[];
  const byLevel = new Map<number, DgnElement[]>();
  for (const list of [doc.elements, doc.extras, cells]) for (const e of list) {
    if (e.inChain) continue; // đã nối vào chuỗi trong extras
    const level = byLevel.get(e.level);
    if (level) level.push(e); else byLevel.set(e.level, [e]);
  }
  return { doc, drawing: { doc, byLevel: new Map([...byLevel].sort((a, b) => a[0] - b[0])) } };
}

export type SheetGeo = {
  blank?: boolean; // tờ phun điểm nối vẽ, chưa có thửa
  sheetNo: string;
  maXa: string;
  tenXa: string;
  labelLevel: number;
  upm: number; // UOR trên một mét
  gox: number; // gốc toạ độ (UOR) để đổi sang mét, dùng cho ảnh vệ tinh
  goy: number;
  rings: Map<string, Ring>; // ranh gốc theo số thửa
  rows: SheetRow[];
  baseNos: string[];
  bounds: Bounds; // khung bao các thửa
  levels: GeoLevel[];
  lines: GeoLine[];
  warnings: string[];
  dgn: Uint8Array; // file gốc, dùng khi xuất bản sao
  drawing: Drawing; // toàn bộ nét, chữ, cell để vẽ
};

let sqlReady: Promise<void> | null = null;
function loadSqlJs(): Promise<void> {
  const w = window as unknown as { initSqlJs?: unknown };
  if (w.initSqlJs) return Promise.resolve();
  return (sqlReady ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "/vendor/sql-wasm.js";
    s.onload = () => resolve();
    s.onerror = () => { sqlReady = null; reject(new Error("Không tải được thư viện đọc GTP.")); };
    document.head.append(s);
  }));
}

type Gtp = { thua: unknown[]; meta: Record<string, string> };
async function openGtp(bytes: Uint8Array): Promise<Gtp> {
  await loadSqlJs();
  const init = (window as unknown as { initSqlJs: (c: unknown) => Promise<unknown> }).initSqlJs;
  return readGtp(bytes, () => init({ locateFile: (f: string) => `/vendor/${f}` })) as Promise<Gtp>;
}
// Mã xã, tên xã ghi trong GTP, để điền sẵn vào hộp nạp tờ.
export async function readGtpInfo(bytes: Uint8Array) {
  const { meta } = await openGtp(bytes);
  return { maXa: String(meta.MaXa ?? "").trim(), tenXa: String(meta.TenXa ?? "").trim() };
}

// Tờ phun điểm nối vẽ: bản sao của tờ trống mẫu, chưa có thửa. Điểm đo và nét vẽ nằm ở lớp riêng.
export async function blankGeo(key: string, name: string, dgn: Uint8Array | null): Promise<SheetGeo> {
  const empty = blankDoc() as unknown as DgnDoc;
  const { doc, drawing } = dgn ? await readDgn(dgn) : { doc: empty, drawing: { doc: empty, byLevel: new Map() } };
  return {
    blank: true, sheetNo: key.slice(key.lastIndexOf("-") + 1), maXa: key, tenXa: name, labelLevel: 0,
    upm: doc.uorPerMaster, gox: doc.goxUor, goy: doc.goyUor, rings: new Map(), rows: [], baseNos: [], bounds: [0, 0, 1, 1],
    levels: doc.levels, lines: [], warnings: [], dgn: dgn ?? new Uint8Array(), drawing,
  };
}

export type LoadOptions = { maXa?: string; tenXa?: string; labelLevel?: number };

// Đọc DGN và GTP (nếu có) thành dữ liệu bản đồ. Ném lỗi tiếng Việt khi file sai.
export async function loadSheetGeo(dgn: Uint8Array, gtpBytes: Uint8Array | null, opts: LoadOptions = {}): Promise<SheetGeo> {
  const { doc, drawing } = await readDgn(dgn);
  const warnings: string[] = [];

  let gtp: Gtp | null = null;
  if (gtpBytes) {
    try {
      gtp = await openGtp(gtpBytes);
    } catch (e) {
      warnings.push(`Không đọc được GTP: ${e instanceof Error ? e.message : String(e)}.`);
    }
  }

  const levelsFound = labelLevels(doc);
  if (!levelsFound.length) throw new Error("File DGN không có nhãn quy chủ (Text Node) nên không đọc được thửa.");
  const labelLevel = opts.labelLevel ?? levelsFound[0].level;

  const result = buildParcels(doc);
  if (gtp) ghepGtp(doc, result, gtp);
  const read = readOwnerLabels(doc, labelLevel, result.parcels);
  if (!read.rows.length) throw new Error("Level nhãn không có nhãn đúng mẫu (tờ, thửa, loại đất, tên chủ).");
  attachGeometry(doc, read.rows, result.parcels);
  const sheetNo = String(read.sheetNo);

  type LabelRow = { to: string; thua: string; owner: string; address: string; landUse: string; area: number | null; duplicate: boolean; parcel: { pts: Ring } | null };
  const mine = (read.rows as unknown as LabelRow[]).filter((r) => r.to === sheetNo && !r.duplicate);
  const rings = new Map<string, Ring>();
  let noShape = 0;
  for (const r of mine) {
    if (r.parcel) rings.set(r.thua, r.parcel.pts); else noShape++;
  }
  if (noShape) warnings.push(`${noShape} thửa chưa xác định được ranh.`);
  if (read.errors.length) warnings.push(`${read.errors.length} nhãn sai mẫu bị bỏ qua.`);
  if (!gtp) warnings.push("Không có GTP: diện tích lấy theo hình vẽ.");

  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const pts of rings.values()) for (const [x, y] of pts) {
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  if (!Number.isFinite(x0)) { const b = doc.bounds; [x0, y0, x1, y1] = [b.minX, b.minY, b.maxX, b.maxY]; }

  const lines: GeoLine[] = [];
  for (const e of doc.elements) {
    if (e.pts && e.text === undefined && e.pts.length >= 2) lines.push({ level: e.level, pts: e.pts, closed: e.closed });
  }

  return {
    sheetNo,
    maXa: String(opts.maXa || gtp?.meta?.MaXa || ""),
    tenXa: String(opts.tenXa || gtp?.meta?.TenXa || ""),
    labelLevel,
    upm: doc.uorPerMaster,
    gox: doc.goxUor,
    goy: doc.goyUor,
    rings,
    rows: mine.map((r) => ({
      parcel_no: r.thua, owner_name: r.owner, owner_address: r.address, land_use: r.landUse, area: r.area,
    })),
    baseNos: [...rings.keys()],
    bounds: [x0, y0, x1, y1],
    levels: doc.levels,
    lines,
    warnings,
    dgn,
    drawing,
  };
}

// Bản đồ ốp giống web-kkdk: hidden là level đang tắt của riêng file, locked là giữ nguyên lớp đang hiện.
export type Overlay = Drawing & { name: string; visible: boolean; locked: boolean; hidden: Set<number> };

// Đọc một file DGN để ốp lên tờ đang mở. Chỉ đọc trên máy, không gửi lên máy chủ.
export async function loadOverlay(name: string, dgn: Uint8Array, sharedHidden: Set<number>): Promise<Overlay> {
  const { doc, drawing } = await readDgn(dgn);
  return { ...(createOverlay(name, doc, sharedHidden) as unknown as Overlay), byLevel: drawing.byLevel };
}
// Diện tích (m²) của một vòng toạ độ UOR.
export function areaM2(ring: Ring, upm: number): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2 / (upm * upm);
}

// Điểm nằm trong vòng (ray casting).
export function inRing(pt: Point, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
