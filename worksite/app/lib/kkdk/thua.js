// Dựng vùng thửa từ các đoạn ranh (đường hở) trong DGN, rồi gán số thửa từ chữ nhãn.
// Cách làm: nối đầu mút trùng nhau (làm tròn 1 UOR), rồi duyệt mặt theo góc quay.
// Hạn chế đã biết: đường cắt nhau giữa hai đầu mút (chữ T) chưa được tách, nên có thể rò một vùng.
// Số vùng không khép và số nhãn không gán được được trả về để kiểm tra.

import { pointInPolygon, polygonAreaM2 } from "./dgn.js";

// Các lớp là ranh thửa theo Thông tư 26/2024/TT-BTNMT, Phụ lục 21: ranh hiện trạng, chỉ giới đường sắt,
// chỉ giới đường, đường bờ, kênh mương, chân đê. Phần xuất DGN dùng chung danh sách này.
export const DEFAULT_BOUNDARY_LEVELS = [10, 21, 23, 31, 32, 38];
export const DEFAULT_LABEL_LEVELS = [13];

export function buildParcels(doc, opts = {}) {
  const boundaryLevels = new Set(opts.boundaryLevels || DEFAULT_BOUNDARY_LEVELS);
  const labelLevels = new Set(opts.labelLevels || DEFAULT_LABEL_LEVELS);
  const minAreaM2 = opts.minAreaM2 ?? 1;

  // 1. Đỉnh và đoạn
  const nodeIndex = new Map();
  const nodeXY = [];
  const nodeOf = (x, y) => {
    const kx = Math.round(x), ky = Math.round(y);
    const key = `${kx},${ky}`;
    let i = nodeIndex.get(key);
    if (i === undefined) {
      i = nodeXY.length;
      nodeIndex.set(key, i);
      nodeXY.push([kx, ky]);
    }
    return i;
  };

  const segKeys = new Set();
  const heFrom = [];
  const heTo = [];
  const heElem = []; // Element ID của đường ranh chứa cạnh này
  const addSeg = (a, b, elemId) => {
    if (a === b) return;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = lo * 2000003 + hi; // khoá đơn giản, đủ cho số đỉnh thực tế
    if (segKeys.has(key)) return;
    segKeys.add(key);
    heFrom.push(a, b);
    heTo.push(b, a);
    heElem.push(elemId, elemId);
  };

  let boundaryElements = 0;
  for (const e of doc.elements) {
    if (!e.pts || e.text !== undefined || !boundaryLevels.has(e.level)) continue;
    boundaryElements++;
    const pts = e.pts;
    for (let k = 0; k + 1 < pts.length; k++) {
      addSeg(nodeOf(pts[k][0], pts[k][1]), nodeOf(pts[k + 1][0], pts[k + 1][1]), e.id);
    }
    if (e.closed && pts.length > 2) {
      addSeg(nodeOf(pts[pts.length - 1][0], pts[pts.length - 1][1]), nodeOf(pts[0][0], pts[0][1]), e.id);
    }
  }

  const nHe = heFrom.length;
  const nNode = nodeXY.length;

  // 2. Danh sách cạnh ra theo đỉnh, sắp theo góc tăng dần
  const out = Array.from({ length: nNode }, () => []);
  for (let h = 0; h < nHe; h++) out[heFrom[h]].push(h);
  const posInOut = new Int32Array(nHe);
  for (let v = 0; v < nNode; v++) {
    const [vx, vy] = nodeXY[v];
    out[v].sort((h1, h2) => {
      const [x1, y1] = nodeXY[heTo[h1]];
      const [x2, y2] = nodeXY[heTo[h2]];
      return Math.atan2(y1 - vy, x1 - vx) - Math.atan2(y2 - vy, x2 - vx);
    });
    out[v].forEach((h, i) => (posInOut[h] = i));
  }

  // 3. Duyệt mặt: cạnh kế tiếp là cạnh ngay sau cạnh đảo chiều theo chiều kim đồng hồ
  const visited = new Uint8Array(nHe);
  const faces = [];
  for (let start = 0; start < nHe; start++) {
    if (visited[start]) continue;
    const loop = [];
    const loopElems = new Set();
    let h = start;
    let guard = 0;
    while (!visited[h] && guard++ < nHe + 5) {
      visited[h] = 1;
      loop.push(heFrom[h]);
      loopElems.add(heElem[h]);
      const v = heTo[h];
      const twin = h ^ 1;
      const list = out[v];
      const n = list.length;
      const ti = posInOut[twin];
      h = list[(ti - 1 + n) % n];
    }
    if (loop.length < 3) continue;
    const pts = loop.map((v) => nodeXY[v]);
    let s2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      s2 += x1 * y2 - x2 * y1;
    }
    if (s2 <= 0) continue; // mặt ngoài (chiều ngược) hoặc suy biến
    const area = polygonAreaM2(doc, pts);
    if (area < minAreaM2) continue;
    faces.push({ pts, area, elemIds: loopElems });
  }

  // 4. Gán số thửa từ chữ nhãn
  const bbox = faces.map((f) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of f.pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return [minX, minY, maxX, maxY];
  });
  const labels = doc.elements.filter(
    (e) => e.text !== undefined && labelLevels.has(e.level) && /^\d+$/.test(e.text.trim()) && e.origin,
  );
  const labelsPerFace = faces.map(() => []);
  let unmatched = 0;
  for (const lab of labels) {
    const [lx, ly] = lab.origin;
    let hit = -1;
    for (let f = 0; f < faces.length; f++) {
      const b = bbox[f];
      if (lx < b[0] || lx > b[2] || ly < b[1] || ly > b[3]) continue;
      if (pointInPolygon(lx, ly, faces[f].pts)) {
        hit = f;
        break;
      }
    }
    if (hit < 0) unmatched++;
    else labelsPerFace[hit].push(lab.text.trim());
  }

  const parcels = faces.map((f, i) => {
    const nums = labelsPerFace[i];
    return {
      index: i,
      pts: f.pts,
      area: f.area,
      elemIds: f.elemIds,
      labels: nums,
      parcelNo: nums.length === 1 ? nums[0] : null,
      status: nums.length === 1 ? "ok" : nums.length === 0 ? "chua_gan_so" : "nhieu_so",
      bbox: bbox[i],
    };
  });

  return {
    parcels,
    stats: {
      boundaryElements,
      nodes: nNode,
      segments: nHe / 2,
      faces: faces.length,
      labels: labels.length,
      labelsUnmatched: unmatched,
      parcelsOk: parcels.filter((p) => p.status === "ok").length,
      parcelsNoLabel: parcels.filter((p) => p.status === "chua_gan_so").length,
      parcelsMultiLabel: parcels.filter((p) => p.status === "nhieu_so").length,
    },
  };
}
