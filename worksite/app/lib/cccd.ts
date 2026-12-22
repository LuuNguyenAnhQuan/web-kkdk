// Đọc thông tin từ ảnh căn cước công dân, chạy hoàn toàn trên thiết bị: ảnh không gửi đi đâu.
// Ưu tiên mã QR (dò bằng zxing-wasm), không thấy thì OCR. Tách trường và ghép hai mặt dùng ocr-scan.js.
import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
import type { Worker } from "tesseract.js";
import OcrScan from "./ocr-scan.js";

export type Side = "front" | "back";
export type IdCard = { ownerId: string; owner: string; address: string; via: "qr" | "ocr"; warnings: string[] };
// Kết quả đọc một mặt thẻ, theo tên trường của DocParser.
export type SideData = { source: string; soGiayTo?: string; hoTen?: string; diaChi?: string };
export type Progress = (text: string, percent: number) => void;

type Parser = {
  fold: (text: string) => string; // bỏ dấu, chữ thường
  cccd: (text: string, qr?: string[]) => SideData | null;
  cccdBack: (text: string, qr?: string[]) => SideData | null;
  cccdMerge: (front: SideData | null, back: SideData | null) => (SideData & { canhBao: string[] }) | null;
};
const parser = OcrScan.DocParser as unknown as Parser;

export function mergeSides(front: SideData | null, back: SideData | null): IdCard | null {
  const m = parser.cccdMerge(front, back);
  return m && { ownerId: m.soGiayTo ?? "", owner: m.hoTen ?? "", address: m.diaChi ?? "", via: m.source === "qr" ? "qr" : "ocr", warnings: m.canhBao };
}

// Vẽ ảnh (hoặc một phần ảnh) ra canvas, thu phóng theo tỉ lệ k.
function draw(img: ImageBitmap, k: number, [x, y, w, h]: number[] = [0, 0, img.width, img.height]) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}
const fitTo = (max: number, w: number, h: number) => Math.min(1, max / Math.max(w, h));
const pause = () => new Promise((r) => setTimeout(r)); // nhường cho giao diện

// ---- Mã QR ----
// File wasm để trong public, không tải từ mạng ngoài.
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? `/vendor/zxing/${path}` : prefix + path) } });
const QR_OPTIONS: ReaderOptions = { formats: ["QRCode"], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 1 };

// Cả ảnh trước, rồi các ô chồng nhau cỡ 0,6 cạnh ngắn, phóng gấp đôi (mã QR trên thẻ nhỏ và dày).
function qrAreas(w: number, h: number): { area: number[]; k: number }[] {
  const out = [1600, 2600].map((max) => ({ area: [0, 0, w, h], k: fitTo(max, w, h) }));
  const size = Math.round(Math.min(w, h) * 0.6);
  const starts = (length: number) => {
    const n = Math.ceil((length - size) / (size / 2)) + 1;
    return Array.from({ length: n }, (_, i) => Math.round((i * (length - size)) / Math.max(1, n - 1)));
  };
  for (const y of starts(h)) for (const x of starts(w)) out.push({ area: [x, y, size, size], k: Math.min(2, 1400 / size) });
  return out;
}

async function findQr(img: ImageBitmap, onProgress: Progress): Promise<string | null> {
  const areas = qrAreas(img.width, img.height);
  const until = Date.now() + 5000; // quá 5 giây thì chuyển sang đọc chữ
  for (let i = 0; i < areas.length && Date.now() < until; i++) {
    const { canvas, ctx } = draw(img, areas[i].k, areas[i].area);
    const [found] = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), QR_OPTIONS);
    if (found && /^\d{12}\|/.test(found.text)) return found.text;
    onProgress("Đang tìm mã QR", Math.round((30 * (i + 1)) / areas.length));
    await pause();
  }
  return null;
}

// ---- OCR ----
// Bộ đọc chữ chỉ tạo một lần rồi dùng lại, các lần quét sau nhanh hơn nhiều.
let engine: Promise<Worker> | null = null;
let report: (fraction: number) => void = () => {};
export function warmUp() {
  return (engine ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("vie", 1, {
      workerPath: "/vendor/tess/worker.min.js", corePath: "/vendor/tess", langPath: "/vendor/tess",
      logger: (m) => { if (m.status === "recognizing text") report(m.progress); },
    });
    return worker;
  })().catch((e) => { engine = null; throw e; }));
}

// Làm phẳng nền: chia độ sáng từng điểm cho nền xung quanh. Hoa văn và bóng đổ nhạt đi, nét dấu giữ nguyên.
function flatten({ canvas, ctx }: ReturnType<typeof draw>) {
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  // Ảnh tích phân để lấy trung bình vùng lân cận nhanh.
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(12, Math.round(Math.max(w, h) / 80));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      const v = (gray[y * w + x] / (mean || 1) - 0.55) * (255 / 0.4); // dưới 55% nền là đen, trên 95% là trắng
      d[(y * w + x) * 4] = d[(y * w + x) * 4 + 1] = d[(y * w + x) * 4 + 2] = v;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

type Line = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } };
const letters = (s: string) => parser.fold(s).replace(/[^a-z]/g, "");

// Đọc cả thẻ, rồi đọc lại riêng từng dòng họ tên và địa chỉ ở độ phóng lớn để giữ được dấu.
async function readText(img: ImageBitmap, onProgress: Progress): Promise<string> {
  onProgress("Đang chuẩn bị bộ đọc chữ", 32);
  const worker = await warmUp();
  const { PSM } = await import("tesseract.js");
  const k = Math.min(2, 2000 / Math.max(img.width, img.height));
  report = (f) => onProgress("Đang đọc chữ", 40 + Math.round(f * 40));
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
  const { data } = await worker.recognize(flatten(draw(img, k)), {}, { text: true, blocks: true });
  report = () => {};

  const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines as Line[]));
  const first = parser.cccd(data.text) ?? parser.cccdBack(data.text);
  const wanted = [first?.hoTen, first?.diaChi].map((v) => letters(v ?? "")).filter((v) => v.length > 3);
  const targets = lines.filter((l) => {
    const t = letters(l.text);
    return t.length > 3 && wanted.some((w) => t.includes(w) || w.includes(t));
  }).slice(0, 4);

  let text = data.text;
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  for (const [i, line] of targets.entries()) {
    onProgress("Đang soát dấu tiếng Việt", 80 + Math.round((18 * i) / targets.length));
    const { x0, y0, x1, y1 } = line.bbox;
    const pad = (y1 - y0) * 0.35; // chừa chỗ cho dấu phía trên và phía dưới
    const box = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad].map((v) => v / k);
    let best = { text: line.text.trim(), confidence: line.confidence };
    for (const height of [90, 130]) {
      const crop = draw(img, height / box[3], box);
      const again = (await worker.recognize(flatten(crop))).data;
      const t = again.text.trim();
      // Chỉ nhận kết quả cùng chữ cái, khác nhau ở dấu, và chắc chắn hơn.
      if (letters(t) === letters(best.text) && again.confidence > best.confidence) best = { text: t, confidence: again.confidence };
    }
    text = text.replace(line.text.trim(), best.text);
  }
  return text;
}

// Họ phổ biến: OCR hay rơi dấu (NGUYỄN thành NGUYÊN), sửa theo danh sách họ.
const SURNAMES = "Nguyễn Trần Lê Phạm Huỳnh Hoàng Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý Đinh Trịnh Đoàn Lương Trương".split(" ");
export function fixName(name: string) {
  const words = name.normalize("NFC").split(" ").filter(Boolean);
  if (words.length < 2) return name;
  const surname = SURNAMES.find((s) => parser.fold(s) === parser.fold(words[0]));
  if (surname) words[0] = surname.toLocaleUpperCase("vi");
  if (words.length > 2) {
    const middle = parser.fold(words[1]);
    if (middle === "thi") words[1] = "THỊ";
    if (middle === "van") words[1] = "VĂN";
  }
  return words.join(" ");
}

// Đọc cả trang giấy tờ (sổ đỏ): trả chữ và vị trí từng từ để bộ tách dựng lại bảng.
export async function readPage(file: File, onProgress: Progress) {
  const img = await createImageBitmap(file);
  onProgress("đang chuẩn bị", 5);
  const worker = await warmUp();
  const { PSM } = await import("tesseract.js");
  const k = Math.min(2, 2600 / Math.max(img.width, img.height));
  report = (f) => onProgress("đang đọc chữ", 10 + Math.round(f * 90));
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: "1" });
  const { data } = await worker.recognize(flatten(draw(img, k)), {}, { text: true, blocks: true });
  report = () => {};
  const boxes = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .map((l) => l.words.map((w) => [w.text, Math.round(w.bbox.x0 / k), Math.round(w.bbox.y0 / k), Math.round(w.bbox.x1 / k), Math.round(w.bbox.y1 / k)]));
  return { text: data.text, boxes };
}

export async function readIdCard(file: File, side: Side, onProgress: Progress): Promise<SideData | null> {
  const img = await createImageBitmap(file);
  const parse = side === "front" ? parser.cccd : parser.cccdBack;
  onProgress("Đang tìm mã QR", 0);
  const qr = await findQr(img, onProgress);
  if (qr) return parse("", [qr]);
  const found = parse(await readText(img, onProgress));
  return found?.hoTen ? { ...found, hoTen: fixName(found.hoTen) } : found;
}
