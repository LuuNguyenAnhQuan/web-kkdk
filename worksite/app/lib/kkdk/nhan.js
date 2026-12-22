// Nhãn quy chủ: vị trí đặt nhãn trong từng thửa và danh sách nhãn để xuất.
// Bước này chỉ tạo danh sách (JSON). Ghi nhãn vào file DGN V8 là bước riêng.

import { pointInPolygon, toMeters } from "./dgn.js";

// Điểm nằm trong thửa: lấy giữa đoạn cắt ngang dài nhất ở độ cao giữa thửa.
// Nếu không đạt (thửa lõm), lấy trung bình đỉnh.
export function interiorPoint(pts) {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const y = (minY + maxY) / 2;
  const xs = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    if (y1 > y !== y2 > y) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
  }
  xs.sort((a, b) => a - b);
  let best = null, bestW = -1;
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const w = xs[k + 1] - xs[k];
    if (w > bestW) {
      bestW = w;
      best = [(xs[k] + xs[k + 1]) / 2, y];
    }
  }
  if (best && pointInPolygon(best[0], best[1], pts)) return best;
  let sx = 0, sy = 0;
  for (const [x, yy] of pts) { sx += x; sy += yy; }
  return [sx / n, sy / n];
}

// Danh sách nhãn chủ cho các thửa đã ghép GTP.
export function buildOwnerLabels(doc, parcels, sheet) {
  const out = [];
  for (const p of parcels) {
    if (!p.gtp) continue;
    const [x, y] = interiorPoint(p.pts);
    const [mx, my] = toMeters(doc, x, y);
    out.push({
      tờ: sheet,
      thửa: p.parcelNo,
      chủ_sử_dụng: p.gtp.owners.join(" ; "),
      diện_tích_gtp_m2: p.gtp.dienTich,
      vị_trí_uor: [Math.round(x), Math.round(y)],
      vị_trí_m: [Number(mx.toFixed(3)), Number(my.toFixed(3))],
    });
  }
  return out;
}
