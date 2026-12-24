import { vn2000ToWgs84, wgs84ToVn2000, mercatorPixel, pixelToWgs84 } from "./vn2000.js";

// URL từ Web GIS ghi tại BO_SUNG.md; chưa xác minh URL của GGBG.
export const SATELLITE_URL = "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}";
import { tileUrl } from "./wayback.js";
// Có khoá NEXT_PUBLIC_GOOGLE_TILES_KEY thì dùng Google Map Tiles API (đường chính thức).
// Khoá nằm trong mã gửi xuống trình duyệt nên phải giới hạn theo địa chỉ web trong Google Cloud.
const TILES_KEY = process.env.NEXT_PUBLIC_GOOGLE_TILES_KEY;
let session = null; // { id, until }
let asking = false;
function officialReady(redraw, onError) {
  if (session && Date.now() < session.until) return true;
  if (!asking) {
    asking = true;
    fetch(`https://tile.googleapis.com/v1/createSession?key=${TILES_KEY}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mapType: "satellite", language: "vi", region: "VN" }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { session = { id: d.session, until: Number(d.expiry) * 1000 - 60000 }; asking = false; redraw(); })
      .catch(() => onError()); // giữ asking = true: khoá sai thì không gọi lặp lại
  }
  return false;
}
function googleUrl(x, y, zoom) {
  if (TILES_KEY) return `https://tile.googleapis.com/v1/2dtiles/${zoom}/${x}/${y}?session=${session.id}&key=${TILES_KEY}`;
  return SATELLITE_URL.replace("{x}", x).replace("{y}", y).replace("{z}", zoom);
}
const cache = new Map();
const MAX_CACHE = 320;
const RETRY_MS = 5000; // ô tải lỗi thì lần vẽ sau 5 giây thử lại
const keyOf = (x, y, zoom, release) => JSON.stringify([release ? "esri" : "google", release?.id, release?.template, zoom, x, y]);
const ready = (image) => !!image?.complete && image.naturalWidth > 0;
function tileImage(x, y, zoom, redraw, onError, release) {
  const key = keyOf(x, y, zoom, release), old = cache.get(key);
  if (old && !(old.failed && Date.now() - old.failed > RETRY_MS)) {
    cache.delete(key); cache.set(key, old); // ô vừa dùng xếp xuống cuối để không bị bỏ trước
    return old;
  }
  cache.delete(key);
  const image = new Image();
  image.referrerPolicy = TILES_KEY && !release ? "strict-origin-when-cross-origin" : "no-referrer"; // khoá giới hạn theo địa chỉ web
  if (!release) image.crossOrigin = "anonymous"; // máy chủ Esri không phải ô nào cũng gửi CORS
  image.onload = redraw;
  image.onerror = () => { image.failed = Date.now(); onError(); };
  cache.set(key, image);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  image.src = release ? tileUrl(release, x, y, zoom) : googleUrl(x, y, zoom);
  return image;
}

// Ô chưa tải xong thì mượn phần ảnh tương ứng của ô lớn hơn đã có, để lúc phóng to không bị đen.
function standIn(x, y, zoom, release) {
  for (let up = 1; up <= 5 && up <= zoom; up++) {
    const image = cache.get(keyOf(x >> up, y >> up, zoom - up, release)), size = 256 / 2 ** up;
    if (ready(image)) return { image, crop: [(x % 2 ** up) * size, (y % 2 ** up) * size, size] };
  }
  return null;
}

// Vẽ ảnh ở hệ VN2000 bằng hai tam giác mỗi ô nhỏ, giữ xoay và biến dạng chiếu. crop: phần ảnh lấy ra (trái, trên, cạnh).
function drawTriangle(ctx, image, crop, source, target) {
  const [a, b, c] = source;
  const [p, q, r] = target;
  const u = b[0]-a[0], v = b[1]-a[1], w = c[0]-a[0], t = c[1]-a[1];
  const det = u*t-v*w;
  const gx = ((q[0]-p[0])*t-(r[0]-p[0])*v)/det;
  const gy = ((q[1]-p[1])*t-(r[1]-p[1])*v)/det;
  const hx = ((r[0]-p[0])*u-(q[0]-p[0])*w)/det;
  const hy = ((r[1]-p[1])*u-(q[1]-p[1])*w)/det;
  ctx.save();
  ctx.beginPath();
  // Nới vùng cắt ra 1 điểm ảnh để các mảnh đè mép nhau, không còn khe trắng mờ giữa các ô ảnh.
  const cx = (p[0]+q[0]+r[0])/3, cy = (p[1]+q[1]+r[1])/3;
  const [pp, qq, rr] = [p, q, r].map(([x, y]) => {
    const d = Math.hypot(x-cx, y-cy) || 1;
    return [x+(x-cx)/d, y+(y-cy)/d];
  });
  ctx.moveTo(...pp); ctx.lineTo(...qq); ctx.lineTo(...rr); ctx.closePath();
  ctx.clip();
  ctx.transform(gx, gy, hx, hy, p[0]-gx*a[0]-hx*a[1], p[1]-gy*a[0]-hy*a[1]);
  if (crop) ctx.drawImage(image, crop[0], crop[1], crop[2], crop[2], -1, -1, 258, 258);
  else ctx.drawImage(image, -1, -1, 258, 258); // tràn 1 điểm ảnh để mép hai ô ảnh chồng lên nhau
  ctx.restore();
}

export function drawSatellite(ctx, width, height, meridian, opacity, screenToMeters, metersToScreen, redraw, onError = () => {}, release = null) {
  if (!Number.isFinite(meridian) || meridian < 100 || meridian > 112 || width <= 0 || height <= 0 || opacity <= 0) return;
  if (TILES_KEY && !release && !officialReady(redraw, onError)) return;
  const toWgs = (x,y) => vn2000ToWgs84(...screenToMeters(x,y), meridian);
  const center = toWgs(width/2,height/2);
  if (!center.every(Number.isFinite) || center[0] < 8 || center[0] > 24 || center[1] < 100 || center[1] > 112) return;
  const [e0,n0] = screenToMeters(0,0), [e1,n1] = screenToMeters(width,height);
  const metresPerPixel = Math.max(Math.abs(e1-e0)/width,Math.abs(n1-n0)/height);
  if (!Number.isFinite(metresPerPixel) || metresPerPixel <= 0) return;
  let zoom = Math.max(0,Math.min(19,Math.round(Math.log2(156543.033928 * Math.cos(center[0]*Math.PI/180)/metresPerPixel))));
  const wgsCorners = [[0,0],[width,0],[0,height],[width,height]].map(([x,y]) => toWgs(x,y));
  if (!wgsCorners.flat().every(Number.isFinite)) return;
  let x0, x1, y0, y1;
  while (true) {
    const corners = wgsCorners.map(([lat,lon]) => mercatorPixel(lat,lon,zoom));
    const limit = 2 ** zoom - 1;
    const bounds = axis => [Math.max(0,Math.floor(Math.min(...corners.map(p=>p[axis]))/256)), Math.min(limit,Math.floor(Math.max(...corners.map(p=>p[axis]))/256))];
    [x0,x1] = bounds(0);
    [y0,y1] = bounds(1);
    if ((x1-x0+1)*(y1-y0+1) <= 64 || zoom === 0) break;
    zoom--;
  }
  ctx.save();
  ctx.globalAlpha = opacity;
  let waiting = false;
  for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++) {
    const tile = tileImage(x,y,zoom,redraw,onError,release);
    if (!ready(tile) && !tile.failed) waiting = true;
    const { image, crop } = ready(tile) ? { image: tile, crop: null } : standIn(x,y,zoom,release) ?? {};
    if (!image) continue;
    const subdivisions = zoom >= 15 ? 1 : 4;
    const step = 256 / subdivisions;
    const project = (i,j) => metersToScreen(...wgs84ToVn2000(...pixelToWgs84(x*256+i,y*256+j,zoom),meridian));
    for (let j=0;j<256;j+=step) for (let i=0;i<256;i+=step) {
      const a=[i,j], b=[i+step,j], c=[i,j+step], d=[i+step,j+step];
      const p=project(...a), q=project(...b), r=project(...c), s=project(...d);
      if (![...p,...q,...r,...s].every(Number.isFinite)) continue;
      drawTriangle(ctx,image,crop,[a,b,c],[p,q,r]);
      drawTriangle(ctx,image,crop,[b,d,c],[q,s,r]);
    }
  }
  ctx.restore();
  if (waiting || release) return;
  // Phần đang xem đã đủ ảnh: tải trước một vòng ô xung quanh và các ô của mức thu nhỏ kế tiếp.
  const last = 2 ** zoom - 1, quiet = () => {};
  for (let y=Math.max(0,y0-1);y<=Math.min(last,y1+1);y++) for (let x=Math.max(0,x0-1);x<=Math.min(last,x1+1);x++) {
    if (x<x0||x>x1||y<y0||y>y1) tileImage(x,y,zoom,redraw,quiet,release);
    if (zoom > 0) tileImage(x>>1,y>>1,zoom-1,redraw,quiet,release);
  }
}
