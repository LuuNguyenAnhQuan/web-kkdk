// Xuất bản sao DGN: thêm ranh của các thửa mới vẽ, các lần tách, gộp đã duyệt và một Text Node nhãn chủ cho mỗi thửa.
// File gốc không bị sửa. Cách làm giống web-kkdk.
import { api, errorText } from "./api";
import { exportDgnWithBoundaries, exportDgnWithNodes } from "./kkdk/dgnwrite.js";
import { toUor } from "./drawing";
import { interiorPoint } from "./kkdk/nhan.js";
import type { Ring, SheetGeo } from "./sheet-geo";

type Shape = { no: string; ring: Ring; area: number };
type ChangeRow = { id: number; status: string; data: { before: Shape[]; after: Shape[] } };
type DrawingRow = { id: number; kind: string; status: string; parcel_no: string; area: number; points: Ring };
type ParcelRow = { parcel_no: string; owner_name: string; owner_address: string; phone: string; declared_user: string | null; removed: number; status: string };
type Written = { bytes: Uint8Array; count: number; failed?: number[] };

// onlyApproved: chỉ đặt nhãn cho thửa đã duyệt. Ranh tách, gộp thì luôn chỉ lấy lần đã duyệt.
export async function buildExportDgn(geo: SheetGeo, key: string, level: number, onlyApproved: boolean) {
  const sheet = encodeURIComponent(key);
  const [{ parcels }, { changes }, { drawings }] = await Promise.all([
    api<{ parcels: ParcelRow[] }>("GET", `/api/parcels?sheet=${sheet}`),
    api<{ changes: ChangeRow[] }>("GET", `/api/changes?sheet=${sheet}`),
    api<{ drawings: DrawingRow[] }>("GET", `/api/drawings?sheet=${sheet}`),
  ]);
  const gone = new Set(parcels.filter((p) => p.removed === 2).map((p) => p.parcel_no));
  // Thửa mới coi như biến động "không có gì thành thửa đó", xếp trước mọi lần tách, gộp.
  const added = drawings.filter((d) => d.kind === "thua" && d.status === "duyet" && !gone.has(d.parcel_no))
    .map((d): ChangeRow => ({ id: d.id - 1e9, status: "duyet", data: { before: [], after: [{ no: d.parcel_no, ring: d.points.map((p) => toUor(geo, p)), area: d.area }] } }));
  const approved = [...added, ...changes.filter((c) => c.status === "duyet")].sort((a, b) => a.id - b.id);

  // Ranh theo bản đồ gốc cộng các lần biến động đã duyệt.
  const rings = new Map(geo.rings);
  for (const c of approved) {
    for (const s of c.data.before) if (!c.data.after.some((a) => a.no === s.no)) rings.delete(s.no);
    for (const s of c.data.after) rings.set(s.no, s.ring);
  }
  const byNo = new Map(parcels.map((p) => [p.parcel_no, p]));
  const wanted = (no: string) => byNo.get(no)?.removed !== 2 && (!onlyApproved || byNo.get(no)?.status === "duyet");
  const labels = [...rings].filter(([no]) => wanted(no)).map(([no, ring]) => {
    const p = byNo.get(no);
    const [x, y] = interiorPoint(ring) as [number, number];
    // Text Node 6 dòng: số tờ, số thửa, tên chủ, địa chỉ, số điện thoại, người kê khai
    return { x, y, ring, lines: [geo.sheetNo, no, p?.owner_name ?? "", p?.owner_address ?? "", p?.phone ?? "", p?.declared_user ?? ""] };
  });
  if (!labels.length && (onlyApproved || !approved.length)) throw new Error(onlyApproved ? "Tờ này chưa có thửa nào được duyệt." : "Không có thửa nào để đặt nhãn.");

  const opts = { level, uorPerMaster: geo.upm };
  // Ghi ranh trước rồi mới đặt nhãn lên bản sao đó.
  // Bộ ghi còn giới hạn với một số file: không ghi được ranh thì vẫn xuất nhãn và báo rõ.
  let bounded: { bytes: Uint8Array; warnings: string[] } = { bytes: geo.dgn, warnings: [] };
  if (approved.length) {
    try { bounded = await exportDgnWithBoundaries(geo.dgn, approved, opts); }
    catch (e) { bounded.warnings.push(`CHƯA ghi được ranh thửa mới, ranh tách, gộp vào file này, bản xuất chỉ có nhãn (${errorText(e)}).`); }
  }
  const result: Written = labels.length ? ((await exportDgnWithNodes(bounded.bytes, labels, opts)) as Written) : { bytes: bounded.bytes, count: 0 };
  return { bytes: result.bytes, count: result.count, warnings: bounded.warnings, failed: (result.failed ?? []).map((i) => labels[i].lines[1]) };
}
