// Lớp ảnh UAV (GeoTIFF trên máy): vẽ đúng vị trí VN2000 dưới nét bản đồ, chỉ đọc ô đang nhìn thấy.
import { openGeoTiff, readTile } from "./geotiff.js";

const images = [];        // { name, tiff, visible, broken }
const cache = new Map();  // khoá ô -> ImageBitmap | null (ô trống) | "đang đọc"
const MAX_TILES = 400, MAX_PER_DRAW = 300, PARALLEL = 4;
let queue = [], running = 0, redraw = () => {}, pending = 0, seq = 0;

export const uavImages = () => images;
export const setRedraw = (fn) => { redraw = fn; };

const stem = (name) => name.replace(/\.(tiff?|tfw|tifw|ovr|tif\.ovr|tiff\.ovr)$/i, "").toLowerCase();

// files: danh sách File người dùng chọn (tif, kèm tfw/ovr nếu có). Trả về số ảnh thêm được và lỗi.
export async function addImages(files) {
  const side = new Map();
  for (const f of files) if (/\.(tfw|tifw|ovr)$/i.test(f.name)) {
    side.set(`${stem(f.name)}|${/\.ovr$/i.test(f.name) ? "ovr" : "tfw"}`, f);
  }
  let added = 0;
  const failed = [];
  for (const f of files) {
    if (/\.ecw$/i.test(f.name)) { failed.push(`${f.name}: trình duyệt không đọc được ECW, hãy đổi sang GeoTIFF bằng tools\\ecw2tif.ps1`); continue; }
    if (!/\.tiff?$/i.test(f.name)) continue;
    try {
      const tfw = side.get(`${stem(f.name)}|tfw`);
      const tiff = await openGeoTiff(f, { tfw: tfw ? await tfw.text() : null, ovr: side.get(`${stem(f.name)}|ovr`) || null });
      removeImage(f.name);
      images.push({ id: ++seq, name: f.name, tiff, visible: true, broken: "" });
      added++;
    } catch (error) { failed.push(`${f.name}: ${error.message}`); }
  }
  return { added, failed };
}

export function removeImage(name) {
  const at = images.findIndex((i) => i.name === name);
  if (at < 0) return;
  const prefix = `${images[at].id}/`;
  for (const [key, bitmap] of cache) if (key.startsWith(prefix)) { bitmap?.close?.(); cache.delete(key); }
  images.splice(at, 1);
}
export function clearImages() {
  for (const { name } of [...images]) removeImage(name);
}

function pump() {
  while (running < PARALLEL && queue.length) {
    const job = queue.shift();
    if (cache.has(job.key)) continue;
    cache.set(job.key, "đang đọc");
    running++;
    readTile(job.level, job.col, job.row)
      .then((bitmap) => {
        if (!images.includes(job.image)) { bitmap?.close?.(); cache.delete(job.key); return; }
        cache.set(job.key, bitmap);
        trim();
      })
      .catch((error) => { job.image.broken = error.message; cache.set(job.key, null); })
      .finally(() => {
        running--;
        pump();
        if (!pending) pending = requestAnimationFrame(() => { pending = 0; redraw(); });
      });
  }
}
function trim() {
  for (const [key, bitmap] of cache) {
    if (cache.size <= MAX_TILES) break;
    if (bitmap === "đang đọc") continue;
    bitmap?.close?.();
    cache.delete(key);
  }
}

// toScreen(metersE, metersN) -> [x, y] trên canvas (điểm ảnh CSS); ảnh hướng Bắc nên chỉ cần tỉ lệ.
export function drawUav(ctx, width, height, toScreen, opacity, dpr) {
  queue = [];
  const [ax] = toScreen(0, 0), [bx] = toScreen(1, 0);
  const ppm = bx - ax; // điểm ảnh màn hình trên một mét
  if (!(ppm > 0)) return;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = true;
  let budget = MAX_PER_DRAW;
  for (const image of images) {
    if (!image.visible) continue;
    const { levels, x0, y0, px, py, width: w, height: h } = image.tiff;
    const [left, top] = toScreen(x0, y0);
    const right = left + w * px * ppm, bottom = top + h * py * ppm;
    if (right < 0 || bottom < 0 || left > width || top > height) continue;
    // Mức thô nhất mà vẫn đủ nét cho màn hình.
    let best = 0;
    levels.forEach((l, i) => { if (l.px * ppm * dpr <= 1.25) best = i; });
    const tiles = (index) => {
      const l = levels[index], tw = l.tileW * l.px * ppm, th = l.tileH * l.py * ppm;
      const c0 = Math.max(0, Math.floor(-left / tw)), c1 = Math.min(l.across - 1, Math.floor((width - left) / tw));
      const r0 = Math.max(0, Math.floor(-top / th)), r1 = Math.min(l.down - 1, Math.floor((height - top) / th));
      return { l, tw, th, c0, c1, r0, r1, count: Math.max(0, c1 - c0 + 1) * Math.max(0, r1 - r0 + 1) };
    };
    // Lót bằng mức thô nhất (rất ít ô) để không bị trống trong lúc đọc mức nét.
    const passes = [tiles(levels.length - 1), tiles(best)].filter((t, i, a) => !i || t.l !== a[0].l);
    let shown = false;
    for (const t of passes) {
      if (t.count > budget) continue;
      budget -= t.count;
      for (let row = t.r0; row <= t.r1; row++) for (let col = t.c0; col <= t.c1; col++) {
        const key = `${image.id}/${levels.indexOf(t.l)}/${col}/${row}`;
        const bitmap = cache.get(key);
        if (bitmap === undefined) queue.push({ key, image, level: t.l, col, row });
        else if (bitmap && bitmap !== "đang đọc") {
          cache.delete(key); cache.set(key, bitmap); // mới dùng thì giữ lại
          const x = left + col * t.tw, y = top + row * t.th;
          // Ô ở mép có phần đệm ngoài ảnh: cắt đúng bề rộng ảnh.
          const sw = Math.min(bitmap.width, t.l.width - col * t.l.tileW), sh = Math.min(bitmap.height, t.l.height - row * t.l.tileH);
          ctx.drawImage(bitmap, 0, 0, sw, sh, x, y, sw * t.l.px * ppm + 0.5, sh * t.l.py * ppm + 0.5);
          shown = true;
        }
      }
    }
    // Chưa vẽ được gì (ảnh quá nhiều ô khi thu nhỏ, hoặc đang đọc): vẽ khung và tên.
    if (!shown) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#29b6f6";
      ctx.lineWidth = 1;
      ctx.strokeRect(left, top, right - left, bottom - top);
      if (right - left > 80) { ctx.fillStyle = "#29b6f6"; ctx.font = "11px Arial"; ctx.fillText(image.broken || image.name, left + 4, top + 14); }
      ctx.globalAlpha = opacity;
    }
  }
  ctx.restore();
  pump();
}
