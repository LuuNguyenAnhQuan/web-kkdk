// Tìm tỉnh, xã chứa các điểm đo: đổi toạ độ VN-2000 ra kinh độ, vĩ độ theo kinh tuyến trục rồi dò trong ranh giới xã.
// Ranh giới ở public/ranh-xa, dựng bằng tools/tao-ranh-xa.mjs, đơn vị 0,00001 độ.
import { vn2000ToWgs84 } from "../kkdk/vn2000.js";
import type { SurveyPoint } from "../survey";

type BBox = [number, number, number, number];
type Ward = [xa: string, box: BBox, rings: number[][]];
type Index = [tinh: string, file: string, box: BBox][];
export type Place = { tinh: string; xa: string; count: number; others: string[] }; // others: các xã khác cũng có điểm đo

const inBox = ([x0, y0, x1, y1]: BBox, x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

// Mỗi vòng ghi điểm đầu, rồi độ lệch so với điểm trước. Đếm số lần tia ngang cắt cạnh.
export function insideRings(rings: number[][], x: number, y: number): boolean {
  let inside = false;
  for (const r of rings) {
    let ax = r[0], ay = r[1];
    for (let i = 2; i < r.length; i += 2) {
      const bx = ax + r[i], by = ay + r[i + 1];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      ax = bx; ay = by;
    }
  }
  return inside;
}

async function loadJson(name: string) {
  const r = await fetch(`/ranh-xa/${name}`);
  if (!r.ok) throw new Error("Không tải được ranh giới xã.");
  return r.json();
}

// Xã có nhiều điểm đo nhất. null khi không điểm nào nằm trong xã nào.
export async function findPlace(points: Pick<SurveyPoint, "north" | "east">[], meridian: number, load: (name: string) => Promise<unknown> = loadJson): Promise<Place | null> {
  const spots = points.map((p) => { const [lat, lon] = vn2000ToWgs84(p.east, p.north, meridian); return [lon * 1e5, lat * 1e5]; });
  const found: { tinh: string; xa: string; count: number }[] = [];
  for (const [tinh, file, box] of await load("index.json") as Index) {
    if (!spots.some(([x, y]) => inBox(box, x, y))) continue;
    for (const [xa, wardBox, rings] of await load(file) as Ward[]) {
      const count = spots.filter(([x, y]) => inBox(wardBox, x, y) && insideRings(rings, x, y)).length;
      if (count) found.push({ tinh, xa, count });
    }
  }
  const [best, ...rest] = found.sort((a, b) => b.count - a.count);
  return best ? { ...best, others: rest.map((f) => f.xa) } : null;
}
