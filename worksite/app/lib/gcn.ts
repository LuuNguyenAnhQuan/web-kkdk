// Đọc ảnh giấy chứng nhận quyền sử dụng đất trên máy: OCR bằng Tesseract, tách trường bằng ocr-scan.js.
import { readPage, type Progress } from "./cccd";
import OcrScan from "./ocr-scan.js";

export type Gcn = {
  found: number;
  soTo?: number | string | null;
  soThua?: number | string | null;
  dienTich?: number | null;
  diaChiThua?: string;
  soPhatHanh?: string;
  soVaoSo?: string;
  mdsd?: { mdsd: string }[];
  chu?: { hoTen?: string; soGiayTo?: string; diaChi?: string } | null;
};
type Parser = { gcn: (text: string, boxes: unknown) => Gcn; gcnPages: (list: Gcn[]) => Gcn | null };
const parser = OcrScan.DocParser as unknown as Parser;

export const readGcn = {
  async page(file: File, onProgress: Progress) {
    const { text, boxes } = await readPage(file, onProgress);
    return { text, gcn: parser.gcn(text, boxes) };
  },
  // Gộp nhiều trang: trang trước có giá trị thì giữ, trang sau điền chỗ trống.
  merge: (pages: Gcn[]) => parser.gcnPages(pages),
};
