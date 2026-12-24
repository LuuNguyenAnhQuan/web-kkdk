// Dựng file DGN của bản nối vẽ từ điểm mia và nét vẽ.
import { writeShapes } from "../kkdk/noive-dgn.js";
import type { SurveyPoint } from "../survey";
import { DEFAULT_SHOW, GOX, GOY, UPM, surveyElements, type Measure } from "../survey-dgn";
import { TEXT_EM, textRight } from "../text-size";
import { isLine, KINDS, LEVEL, NODE_COLOR, TEXT_COLOR, type Item } from "./model";

export type Sheet = { points: SurveyPoint[]; items: Item[] };

const toUor = ([e, n]: readonly [number, number]): [number, number] => [e * UPM + GOX, n * UPM + GOY];

// Phần tử DGN của một bản đo, tính bằng UOR.
export function sheetShapes({ points, items }: Sheet, measure: Measure) {
  const shapes: object[] = [];
  for (const p of points) {
    const [cross, , ...texts] = surveyElements([p], DEFAULT_SHOW, measure); // hai đoạn đầu là dấu cộng
    shapes.push({ cross: toUor([p.east, p.north]), level: cross.level, color: cross.color });
    for (const t of texts) shapes.push({ text: t.text, x: t.origin![0], y: t.origin![1], h: t.h, len: t.len, level: t.level, color: t.color });
  }
  for (const i of items) {
    if (isLine(i)) { shapes.push({ line: i.p.map(toUor), level: LEVEL, color: KINDS[i.k].color, style: KINDS[i.k].style }); continue; }
    const [x, y] = toUor(i.at), h = i.h * UPM, len = (s: string) => measure(s) * TEXT_EM * h;
    if (i.k === "text") shapes.push({ text: i.s, x: x - len(i.s) / 2, y: y - h / 2, h, len: len(i.s), level: LEVEL, color: TEXT_COLOR });
    else shapes.push({ node: i.s.map((text) => ({ text, len: len(text) })), x, y, h, level: LEVEL, color: NODE_COLOR });
  }
  return shapes;
}

export const sheetsToDgn = (blank: Uint8Array, sheets: Sheet[], measure: Measure = textRight): Promise<Uint8Array<ArrayBuffer>> =>
  writeShapes(blank, sheets.flatMap((s) => sheetShapes(s, measure)));
