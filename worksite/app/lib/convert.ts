// Chuyển đổi file ngay trên trình duyệt: DXF, GeoJSON, KML, Excel, PDF. Không gửi gì lên máy chủ.
import { vn2000ToWgs84 } from "./kkdk/vn2000.js";

export type XY = [number, number];
export type DxfShape = { layer: string; pts: XY[]; closed: boolean };
export type DxfText = { layer: string; at: XY; text: string; height: number; angle: number }; // angle tính bằng độ
export type Feature = { ring: XY[]; props: Record<string, string | number> }; // ring: mét VN-2000

// ---------- DXF (bản R12, AutoCAD và MicroStation đều mở được) ----------

// Chữ có dấu ghi dạng \U+XXXX để không phụ thuộc bảng mã của máy đọc.
const dxfText = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
const n3 = (v: number) => v.toFixed(3);

export function toDxf(shapes: DxfShape[], texts: DxfText[]): string {
  const out: (string | number)[] = [];
  const add = (...pairs: (string | number)[]) => out.push(...pairs);
  const layers = [...new Set([...shapes, ...texts].map((e) => e.layer))];
  add(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 0, "ENDSEC");
  add(0, "SECTION", 2, "TABLES");
  add(0, "TABLE", 2, "LTYPE", 70, 1, 0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0, 0, "ENDTAB");
  add(0, "TABLE", 2, "LAYER", 70, layers.length);
  for (const name of layers) add(0, "LAYER", 2, name, 70, 0, 62, 7, 6, "CONTINUOUS");
  add(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  for (const s of shapes) {
    add(0, "POLYLINE", 8, s.layer, 66, 1, 70, s.closed ? 1 : 0, 10, 0, 20, 0, 30, 0);
    for (const [x, y] of s.pts) add(0, "VERTEX", 8, s.layer, 10, n3(x), 20, n3(y), 30, 0);
    add(0, "SEQEND", 8, s.layer);
  }
  for (const t of texts) add(0, "TEXT", 8, t.layer, 10, n3(t.at[0]), 20, n3(t.at[1]), 30, 0, 40, n3(t.height), 1, dxfText(t.text), 50, n3(t.angle));
  add(0, "ENDSEC", 0, "EOF");
  return out.join("\r\n") + "\r\n";
}

// Phần tử đọc từ DGN (lib/kkdk/dgn.js) sang hình và chữ, đơn vị mét.
type DgnDoc = {
  elements: { pts: XY[] | null; text?: string; origin?: XY; h?: number; rot?: number; level: number; closed: boolean }[];
  uorPerMaster: number; goxUor: number; goyUor: number;
};
export function fromDgn(doc: DgnDoc): { shapes: DxfShape[]; texts: DxfText[] } {
  const meters = ([x, y]: XY): XY => [(x - doc.goxUor) / doc.uorPerMaster, (y - doc.goyUor) / doc.uorPerMaster];
  const shapes: DxfShape[] = [], texts: DxfText[] = [];
  for (const e of doc.elements) {
    const layer = `LEVEL_${e.level}`;
    if (e.text !== undefined) {
      if (e.text && e.origin) texts.push({ layer, at: meters(e.origin), text: e.text, height: (e.h ?? 0) / doc.uorPerMaster || 1, angle: ((e.rot ?? 0) * 180) / Math.PI });
    } else if (e.pts && e.pts.length >= 2) shapes.push({ layer, pts: e.pts.map(meters), closed: e.closed });
  }
  return { shapes, texts };
}

// ---------- GeoJSON, KML (kinh độ, vĩ độ WGS84) ----------

// Vòng khép kín [kinh độ, vĩ độ], đi ngược chiều kim đồng hồ.
function lonLatRing(ring: XY[], meridian: number): XY[] {
  const pts = ring.map(([e, n]): XY => { const [lat, lon] = vn2000ToWgs84(e, n, meridian); return [Number(lon.toFixed(8)), Number(lat.toFixed(8))]; });
  const [first, last] = [pts[0], pts[pts.length - 1]];
  if (first[0] === last[0] && first[1] === last[1]) pts.pop();
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    area += (x1 - pts[0][0]) * (y2 - pts[0][1]) - (x2 - pts[0][0]) * (y1 - pts[0][1]);
  }
  if (area < 0) pts.reverse();
  return [...pts, pts[0]];
}

export const toGeoJson = (features: Feature[], meridian: number) => JSON.stringify({
  type: "FeatureCollection",
  features: features.map((f) => ({ type: "Feature", properties: f.props, geometry: { type: "Polygon", coordinates: [lonLatRing(f.ring, meridian)] } })),
});

// Bỏ ký tự điều khiển không hợp lệ trong XML rồi đổi ký tự đặc biệt.
const xml = (v: string | number) => String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toKml(features: Feature[], meridian: number, name: string): string {
  const marks = features.map((f) =>
    `<Placemark><name>${xml(`Thửa ${f.props["Thửa"]}`)}</name><styleUrl>#thua</styleUrl><ExtendedData>` +
    Object.entries(f.props).map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`).join("") +
    `</ExtendedData><Polygon><outerBoundaryIs><LinearRing><coordinates>${lonLatRing(f.ring, meridian).map((p) => `${p[0]},${p[1]},0`).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(name)}</name>` +
    `<Style id="thua"><LineStyle><color>ff00ffff</color><width>2</width></LineStyle><PolyStyle><color>2200ffff</color></PolyStyle></Style>\n${marks.join("\n")}\n</Document></kml>\n`;
}

// ---------- Excel (.xlsx là file zip chứa XML) ----------

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const encode = (s: string) => new TextEncoder().encode(s);

// Gói zip không nén.
function zipStore(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const record = (size: number, fields: [number, number, 2 | 4][]) => {
    const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
    for (const [at, value, width] of fields) if (width === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
    return bytes;
  };
  for (const [name, text] of files) {
    const data = encode(text), path = encode(name), crc = crc32(data);
    const head = record(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [12, 0x21, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, path.length, 2]]);
    const entry = record(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 0x21, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, path.length, 2], [42, offset, 4]]);
    local.push(head, path, data);
    central.push(entry, path);
    offset += head.length + path.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = record(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, offset, 4]]);
  return join([...local, ...central, end]);
}

// Dòng đầu là tiêu đề cột. Chữ ghi dạng chuỗi nên Excel không chạy thành công thức.
export function toXlsx(rows: (string | number)[][], sheetName: string): Uint8Array<ArrayBuffer> {
  const widths = rows[0].map((_, i) => Math.min(50, 2 + Math.max(...rows.map((r) => String(r[i]).length))));
  const cell = (v: string | number) => (typeof v === "number" ? `<c><v>${v}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pack = "http://schemas.openxmlformats.org/package/2006";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zipStore([
    ["[Content_Types].xml", `${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${office}"><sheets><sheet name="${xml(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.map((r) => `<row>${r.map(cell).join("")}</row>`).join("")}</sheetData></worksheet>`],
  ]);
}

// ---------- PDF: mỗi ảnh JPEG một trang A4 ----------

export type PdfImage = { jpeg: Uint8Array; width: number; height: number };

export function toPdf(images: PdfImage[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (data: string | Uint8Array) => { const bytes = typeof data === "string" ? encode(data) : data; parts.push(bytes); length += bytes.length; };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    write(`${id} 0 obj\n${body}\n`);
    if (stream) { write("stream\n"); write(stream); write("\nendstream\n"); }
    write("endobj\n");
  };
  write("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  images.forEach((img, i) => {
    const id = 3 + i * 3;
    const wide = img.width > img.height;
    const [pageW, pageH] = wide ? [842, 595] : [595, 842];
    const scale = Math.min((pageW - 40) / img.width, (pageH - 40) / img.height);
    const w = img.width * scale, h = img.height * scale;
    const draw = encode(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((pageW - w) / 2).toFixed(2)} ${((pageH - h) / 2).toFixed(2)} cm /Im0 Do Q`);
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${draw.length} >>`, draw);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>`, img.jpeg);
  });
  const xref = length;
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return join(parts);
}
