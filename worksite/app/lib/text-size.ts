// Cỡ chữ của V8i. Chữ cao h thì cỡ phông Arial là 1,376 h: đo từ bề rộng của hơn 3.000 chữ số trong các tờ thật.
export const TEXT_EM = 1.376;

const REF = 200; // px, cỡ phông dùng để đo
let ctx: CanvasRenderingContext2D | null = null;
const known = new Map<string, number>();

// Từ gốc chữ tới mép phải của nét cuối, tính theo em.
export function textRight(text: string): number {
  let right = known.get(text);
  if (right === undefined) {
    ctx ??= document.createElement("canvas").getContext("2d")!;
    ctx.font = `${REF}px Arial`;
    if (known.size > 50_000) known.clear();
    known.set(text, right = ctx.measureText(text).actualBoundingBoxRight / REF);
  }
  return right;
}

// Tỷ lệ co giãn ngang để chữ rộng đúng bằng bề rộng ghi trong file. Số bất thường thì giữ nguyên phông.
export function textStretch(text: string, len: number, h: number): number {
  const right = textRight(text) * TEXT_EM * h, k = right > 0 && len > 0 ? len / right : 1;
  return k > 0.3 && k < 1.6 ? k : Math.min(1, Math.max(k, 0.3));
}
