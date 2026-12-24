"use client";

import { useState } from "react";
import { REG_LABEL, STATUS_LABEL, type Parcel } from "../data/sample";
import { errorText } from "../lib/api";
import { fromDgn, toDxf, toGeoJson, toKml, toPdf, toXlsx, type DxfText, type Feature, type PdfImage } from "../lib/convert";
import { parseDgn } from "../lib/kkdk/dgn.js";
import { downloadFile } from "../lib/report";
import type { SheetGeo } from "../lib/sheet-geo";
import { validMeridian } from "./tool-panels";

type Props = {
  geo: SheetGeo | null;
  parcels: Parcel[];
  reviewer: boolean; // xuất dữ liệu cả tờ chỉ dành cho đội trưởng và admin
  unsaved: number;
  meridian: string;
  onMeridian: (value: string) => void;
  onDone: (text: string, bad?: boolean) => void;
};

// Đọc ảnh, xoay theo hướng chụp, thu về tối đa 2000 điểm ảnh rồi nén JPEG.
async function toJpeg(file: File): Promise<PdfImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // ảnh PNG nền trong suốt không bị thành nền đen
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("Không nén được ảnh.");
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

export function ConvertDialog({ geo, parcels, reviewer, unsaved, meridian, onMeridian, onDone }: Props) {
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  const chosen = parcels.filter((p) => !onlyApproved || p.status === "duyet");

  // Toạ độ bản đồ (UOR) sang mét VN-2000.
  const meters = (p: Parcel) => p.ring.map(([x, y]): [number, number] => [(x - geo!.gox) / geo!.upm, (y - geo!.goy) / geo!.upm]);

  function props(p: Parcel): Record<string, string | number> {
    return {
      "Tờ": geo!.sheetNo, "Thửa": p.no, "Chủ sử dụng": p.owner, "Loại đất": p.landUse, "Diện tích (m²)": Number(p.area.toFixed(1)),
      "Địa chỉ": p.address, "Loại cấp": REG_LABEL[p.regType], "Trạng thái": STATUS_LABEL[p.status], "Người kê khai": p.declaredName,
      ...(personal ? { "Số định danh": p.ownerId, "Điện thoại": p.phone } : {}),
    };
  }

  function exportSheet(kind: "dxf" | "geojson" | "kml" | "xlsx") {
    if (!geo) return onDone("Chưa mở tờ bản đồ nào.", true);
    if (!chosen.length) return onDone("Không có thửa nào để xuất.", true);
    if (unsaved && !confirm(`Còn ${unsaved} thửa sửa chưa lưu; file xuất dùng dữ liệu đã lưu. Vẫn xuất?`)) return;
    if ((kind === "geojson" || kind === "kml") && !validMeridian(meridian)) return onDone("Nhập kinh tuyến trục của tỉnh (ví dụ 107.75) để đổi sang kinh độ, vĩ độ.", true);
    const name = `to${geo.sheetNo}`;
    try {
      const features = (): Feature[] => chosen.map((p) => ({ ring: meters(p), props: props(p) }));
      if (kind === "xlsx") {
        const rows = chosen.map(props);
        downloadFile(`${name}.xlsx`, toXlsx([Object.keys(rows[0]), ...rows.map(Object.values)], `Tờ ${geo.sheetNo}`), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      } else if (kind === "geojson") {
        downloadFile(`${name}.geojson`, toGeoJson(features(), Number(meridian)), "application/geo+json");
      } else if (kind === "kml") {
        downloadFile(`${name}.kml`, toKml(features(), Number(meridian), `Tờ ${geo.sheetNo}`), "application/vnd.google-earth.kml+xml");
      } else {
        const rings = chosen.map((p) => ({ p, pts: meters(p) }));
        const texts = rings.flatMap(({ p, pts }) => {
          const x = pts.reduce((s, q) => s + q[0], 0) / pts.length, y = pts.reduce((s, q) => s + q[1], 0) / pts.length;
          return [String(p.no), p.owner, `${p.landUse} ${p.area.toFixed(1)}`.trim()].filter(Boolean)
            .map((text, i): DxfText => ({ layer: "NHAN", at: [x, y - i * 1.5], text, height: 1.2, angle: 0 }));
        });
        downloadFile(`${name}.dxf`, toDxf(rings.map((r) => ({ layer: "RANH_THUA", pts: r.pts, closed: true })), texts), "application/dxf");
      }
      onDone(`Đã xuất ${chosen.length} thửa của tờ ${geo.sheetNo}.`);
    } catch (e) { onDone(errorText(e), true); }
  }

  async function run(job: () => Promise<string>) {
    setBusy(true);
    try { onDone(await job()); } catch (e) { onDone(`Không chuyển được: ${errorText(e)}`, true); }
    setBusy(false);
  }

  const dgnToDxf = (file: File) => run(async () => {
    const { shapes, texts } = fromDgn(await parseDgn(new Uint8Array(await file.arrayBuffer()), null) as unknown as Parameters<typeof fromDgn>[0]);
    if (!shapes.length && !texts.length) throw new Error("File DGN không có đường nét hay chữ.");
    downloadFile(file.name.replace(/\.dgn$/i, "") + ".dxf", toDxf(shapes, texts), "application/dxf");
    return `Đã chuyển ${file.name}: ${shapes.length} đường, ${texts.length} chữ.`;
  });

  const imagesToPdf = (files: File[]) => run(async () => {
    const pages: PdfImage[] = [];
    for (const file of files) pages.push(await toJpeg(file));
    downloadFile("anh.pdf", toPdf(pages), "application/pdf");
    return `Đã gộp ${pages.length} ảnh thành anh.pdf.`;
  });

  return (
    <div className="convert">
      {reviewer && (
        <section>
          <h3>Tờ đang mở</h3>
          {geo ? (
            <>
              <label className="pick"><input type="checkbox" checked={onlyApproved} onChange={(e) => setOnlyApproved(e.target.checked)} /> Chỉ thửa đã duyệt ({chosen.length} thửa sẽ xuất)</label>
              <label className="pick"><input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} /> Kèm số định danh và điện thoại</label>
              <label>Kinh tuyến trục (°), cần cho GeoJSON và KML<input type="number" min={100} max={112} step="any" placeholder="Ví dụ 107.75" value={meridian} onChange={(e) => onMeridian(e.target.value)} /></label>
              <div className="row">
                <button type="button" onClick={() => exportSheet("xlsx")}>Excel</button>
                <button type="button" onClick={() => exportSheet("dxf")}>DXF (AutoCAD)</button>
                <button type="button" onClick={() => exportSheet("geojson")}>GeoJSON (QGIS)</button>
                <button type="button" onClick={() => exportSheet("kml")}>KML (Google Earth)</button>
              </div>
            </>
          ) : <p className="muted">Chưa mở tờ bản đồ nào.</p>}
        </section>
      )}
      <section>
        <h3>File DGN trên máy sang DXF</h3>
        <input type="file" accept=".dgn" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) dgnToDxf(f); }} />
      </section>
      <section>
        <h3>Ảnh sang PDF</h3>
        <input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) imagesToPdf(f); }} />
        <p className="muted small">Mỗi ảnh một trang A4, theo thứ tự đã chọn.</p>
      </section>
      <p className="muted small">{busy ? "Đang chuyển..." : "File được xử lý ngay trên máy này, không gửi lên máy chủ."}</p>
    </div>
  );
}
