// Đọc bảng toạ độ VN-2000 từ ảnh: OCR bằng Tesseract, bóc X/Y bằng ocr-scan.js. Ảnh không gửi đi đâu.
import { readPage, type Progress } from "./cccd";
import OcrScan from "./ocr-scan.js";
import type { Ring, SheetGeo } from "./sheet-geo";

export type CoordRow = { x: string; y: string; suspect: boolean }; // x: Bắc, y: Đông, mét
type Parsed = { a: number; b: number; suspect: boolean }[] & { warning?: string };
const parse = OcrScan.parseCoordinates as unknown as (text: string, mode: "vn") => Parsed;

const show = (v: number) => (Number.isFinite(v) ? String(v) : "");
export function rowsFromText(text: string): { rows: CoordRow[]; warning: string } {
  const found = parse(text, "vn");
  const rows = [...found].filter((r) => Number.isFinite(r.a) || Number.isFinite(r.b)).map((r) => ({ x: show(r.a), y: show(r.b), suspect: r.suspect }));
  return { rows, warning: found.warning ?? "" };
}

export async function readCoordTable(file: File, onProgress: Progress) {
  const { text } = await readPage(file, onProgress);
  return { text, ...rowsFromText(text) };
}

// Mét (X Bắc, Y Đông) thành số; ô trống hoặc sai trả về null.
export function toMetres(rows: CoordRow[]): [number, number][] | null {
  const out = rows.map((r): [number, number] => [Number(r.y.replace(",", ".")), Number(r.x.replace(",", "."))]);
  return out.every((p, i) => rows[i].x.trim() && rows[i].y.trim() && p.every(Number.isFinite)) ? out : null;
}

export const toRing = (metres: [number, number][], geo: SheetGeo): Ring => metres.map(([e, n]) => [e * geo.upm + geo.gox, n * geo.upm + geo.goy]);
