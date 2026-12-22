// Đọc NHÃN QUY CHỦ: Text Node ở level người dùng chọn. Mỗi node gồm các dòng:
//   1 số tờ, 2 số thửa, 3 loại đất, 4 tên chủ, 5 địa chỉ (dòng sau nữa nối vào địa chỉ).
// Không đọc thông tin từ cell. Hàm thuần: chạy được trong trình duyệt và Node.

import { pointInPolygon, polygonAreaM2 } from "./dgn.js";

const LAND_RE = /^[A-Z]{3}(\+[A-Z]{3})*$/;
const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim();

// Các level có Text Node, kèm số node đọc được đúng mẫu; xếp level hợp nhất lên đầu.
export function labelLevels(doc) {
  const byLevel = new Map();
  for (const n of doc.textNodes) {
    const c = byLevel.get(n.level) || { level: n.level, nodes: 0, ok: 0 };
    c.nodes++;
    if (!parseNode(n).error) c.ok++;
    byLevel.set(n.level, c);
  }
  return [...byLevel.values()].sort((a, b) => b.ok - a.ok || b.nodes - a.nodes);
}

function parseNode(n) {
  const l = n.lines.map((t) => clean(t.text));
  if (l.length < 3) return { error: "ít hơn 3 dòng" };
  if (!/^\d{1,6}$/.test(l[0])) return { error: "dòng 1 không phải số tờ" };
  if (!/^\d{1,6}$/.test(l[1])) return { error: "dòng 2 không phải số thửa" };
  const land = l[2].toUpperCase().replace(/\s+/g, "");
  if (land && !LAND_RE.test(land)) return { error: "dòng 3 không phải mã loại đất" };
  return {
    to: String(Number(l[0])),
    thua: String(Number(l[1])),
    landUse: land,
    owner: l[3] || "",
    address: l.slice(4).filter(Boolean).join(", "),
  };
}

// Vị trí đại diện của node: tâm khung bao các dòng chữ.
function center(n) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of n.lines) {
    if (!t.origin) continue;
    const [x, y] = t.origin;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + (t.len || 0)); y1 = Math.max(y1, y + (t.h || 0));
  }
  return Number.isFinite(x0) ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
}

// Trả về { rows, errors, sheetNo, otherSheets }. Mỗi row là một thửa theo nhãn; face là chỉ số vùng
// thửa dựng được chứa nhãn (hoặc null). Thửa trùng số trong cùng tờ được đánh dấu duplicate.
export function readOwnerLabels(doc, level, parcels = []) {
  const rows = [];
  const errors = [];
  for (const n of doc.textNodes) {
    if (n.level !== level) continue;
    const r = parseNode(n);
    if (r.error) { errors.push({ id: n.id, error: r.error }); continue; }
    const c = center(n);
    let face = null;
    if (c) {
      // vùng nhỏ nhất chứa tâm nhãn
      for (let i = 0; i < parcels.length; i++) {
        const b = parcels[i].bbox;
        if (c[0] < b[0] || c[0] > b[2] || c[1] < b[1] || c[1] > b[3]) continue;
        if (!pointInPolygon(c[0], c[1], parcels[i].pts)) continue;
        if (face === null || parcels[i].area < parcels[face].area) face = i;
      }
    }
    rows.push({ ...r, nodeId: n.id, center: c, face, duplicate: false });
  }
  const seen = new Map();
  for (const r of rows) {
    const k = `${r.to}/${r.thua}`;
    if (seen.has(k)) { r.duplicate = true; seen.get(k).duplicate = true; }
    else seen.set(k, r);
  }
  const count = new Map();
  for (const r of rows) count.set(r.to, (count.get(r.to) || 0) + 1);
  const sorted = [...count].sort((a, b) => b[1] - a[1]);
  return { rows, errors, sheetNo: sorted[0]?.[0] ?? null, otherSheets: sorted.slice(1) };
}

// Gắn hình thửa và diện tích cho từng dòng. Ưu tiên vùng ghép được với GTP (theo đường ranh),
// sau đó tới vùng chứa tâm nhãn. GTP chỉ bổ sung diện tích, không thay thông tin trên nhãn.
export function attachGeometry(doc, rows, parcels) {
  const byGtpNo = new Map();
  for (const p of parcels) if (p.gtp) byGtpNo.set(String(Number(p.gtp.soThuTuThua)), p);
  for (const r of rows) {
    const viaGtp = r.duplicate ? null : byGtpNo.get(r.thua);
    const p = viaGtp || (r.face === null ? null : parcels[r.face]);
    r.parcel = p || null;
    if (viaGtp) { r.area = viaGtp.gtp.dienTich; r.areaSource = "GTP"; }
    else if (p) { r.area = p.area ?? polygonAreaM2(doc, p.pts); r.areaSource = "hình"; }
    else { r.area = null; r.areaSource = ""; }
  }
  return rows;
}
