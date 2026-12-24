// Phun điểm đo thành phần tử DGN, đúng quy cách gCadas ghi vào file V8i. Đo từ 4 file DGN đã phun của đội (sybeo15 đến 18).
// Vẽ bằng chung bộ vẽ với bản đồ nên màu, lực nét, bật tắt level giống hệt file DGN.
import { createOverlay } from "./kkdk/oplop.js";
import type { SurveyPoint } from "./survey";
import type { DgnElement, Overlay } from "./sheet-geo";
import type { Point } from "../data/sample";
import { TEXT_EM } from "./text-size";

export const SURVEY_LEVEL = 1;
const CROSS_COLOR = 1, TEXT_COLOR = 2; // xanh dương, xanh lá trong bảng màu V8i
const TEXT_H = 0.5, ARM = 0.624; // mét: chiều cao chữ, nửa cạnh dấu cộng
export const UPM = 1000, GOX = -500_000_000, GOY = -1_000_000_000; // gốc và đơn vị của mọi file DGN trong đội

export type SurveyShow = { name: boolean; height: boolean; code: boolean; size: number }; // size: chiều cao chữ, mét
export const DEFAULT_SHOW: SurveyShow = { name: true, height: true, code: true, size: TEXT_H };

// Từ gốc chữ tới mép phải của nét cuối, tính theo em. V8i ghi bề rộng chữ theo cách này.
export type Measure = (text: string) => number;

export function surveyElements(points: SurveyPoint[], show: SurveyShow, measure: Measure): DgnElement[] {
  const out: DgnElement[] = [], h = show.size * UPM, arm = (ARM * UPM * show.size) / TEXT_H;
  const look = (color: number) => ({ level: SURVEY_LEVEL, order: out.length, closed: false, style: 0, weight: 0, color });
  const line = (a: Point, b: Point) => out.push({ ...look(CROSS_COLOR), pts: [a, b] });
  const text = (value: string, x: number, y: number, right = false) => {
    const len = measure(value) * TEXT_EM * h;
    if (value) out.push({ ...look(TEXT_COLOR), pts: null, text: value, origin: [right ? x - len : x, y], h, len, rot: 0 });
  };
  for (const p of points) {
    const x = p.east * UPM + GOX, y = p.north * UPM + GOY;
    line([x, y - arm], [x, y + arm]);
    line([x + arm, y], [x - arm, y]);
    if (show.height && p.height) text(String(p.height), x, y, true); // bên trái, sát điểm. Độ cao 0 thì gCadas không phun
    if (show.code) text(p.code, x, y); // bên phải
    if (show.name) text(p.name, x, y - h); // ngay dưới điểm
  }
  return out;
}

export function surveyOverlay(points: SurveyPoint[], show: SurveyShow, palette: string[] | null, measure: Measure): Overlay {
  const elements = surveyElements(points, show, measure);
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const e of elements) for (const [x, y] of e.pts ?? []) {
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
  }
  const doc = { elements, extras: [], levels: [], palette, uorPerMaster: UPM, goxUor: GOX, goyUor: GOY, bounds };
  return createOverlay("Điểm đo", doc, new Set()) as unknown as Overlay;
}

// Bản vẽ chưa có gì, dùng khi máy chủ chưa có tờ trống mẫu.
export const blankDoc = () => ({
  elements: [], extras: [], levels: [], palette: null, uorPerMaster: UPM, goxUor: GOX, goyUor: GOY,
  bounds: { minX: 0, minY: 0, maxX: UPM, maxY: UPM },
});
