const DEG = Math.PI / 180;
const A = 6378137;
const E2 = 0.0066943799901413165;
const ECC = Math.sqrt(E2);
const N = 0.0016792203863837047;
const N2 = N * N, N3 = N2 * N, N4 = N3 * N;
const R = A / (1 + N) * (1 + N2 / 4 + N4 / 64);
const K0 = 0.9999;
const FE = 500000;
// Nguồn: Vn2000Math.cs, BO_SUNG.md. Phép chiếu ngang đồng góc,
// dịch chuyển Helmert 7 tham số (rad, mét, hệ số tỷ lệ).
const ALPHA = [N / 2 - 2 * N2 / 3 + 5 * N3 / 16 + 41 * N4 / 180, 13 * N2 / 48 - 3 * N3 / 5 + 557 * N4 / 1440, 61 * N3 / 240 - 103 * N4 / 140, 49561 * N4 / 161280];
const BETA = [N / 2 - 2 * N2 / 3 + 37 * N3 / 96 - N4 / 360, N2 / 48 + N3 / 15 - 437 * N4 / 1440, 17 * N3 / 480 - 37 * N4 / 840, 4397 * N4 / 161280];
const DELTA = [2 * N - 2 * N2 / 3 - 2 * N3 + 116 * N4 / 45, 7 * N2 / 3 - 8 * N3 / 5 - 227 * N4 / 45, 56 * N3 / 15 - 136 * N4 / 35, 4279 * N4 / 630];
const DX = -191.90441429, DY = -39.30318279, DZ = -111.45032835;
const RX = -4.50312400307057e-8, RY = 9.57739245944585e-8, RZ = -2.071957925231446e-8, S = 1.000000252906278;

function cartesian(lat, lon) {
  const sin = Math.sin(lat), cos = Math.cos(lat);
  const radius = A / Math.sqrt(1 - E2 * sin * sin);
  return [radius * cos * Math.cos(lon), radius * cos * Math.sin(lon), radius * (1 - E2) * sin];
}
function geographic(x, y, z) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2));
  for (let i = 0; i < 10; i++) {
    const radius = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    const h = p / Math.cos(lat) - radius;
    lat = Math.atan2(z, p * (1 - E2 * radius / (radius + h)));
  }
  return [lat, Math.atan2(y, x)];
}

// Thứ tự easting (ngang), northing (dọc) theo toMeters() của DGN.
export function vn2000ToWgs84(easting, northing, meridian) {
  const xi = northing / (K0 * R), eta = (easting - FE) / (K0 * R);
  let xi0 = xi, eta0 = eta;
  for (let i = 1; i <= 4; i++) {
    xi0 -= BETA[i - 1] * Math.sin(2 * i * xi) * Math.cosh(2 * i * eta);
    eta0 -= BETA[i - 1] * Math.cos(2 * i * xi) * Math.sinh(2 * i * eta);
  }
  const chi = Math.asin(Math.sin(xi0) / Math.cosh(eta0));
  let lat = chi;
  for (let i = 1; i <= 4; i++) lat += DELTA[i - 1] * Math.sin(2 * i * chi);
  const lon = meridian * DEG + Math.atan2(Math.sinh(eta0), Math.cos(xi0));
  const [x, y, z] = cartesian(lat, lon);
  const wgs = geographic(DX + S * (x - RZ * y + RY * z), DY + S * (RZ * x + y - RX * z), DZ + S * (-RY * x + RX * y + z));
  return [wgs[0] / DEG, wgs[1] / DEG];
}

export function wgs84ToVn2000(lat, lon, meridian) {
  const [wx, wy, wz] = cartesian(lat * DEG, lon * DEG);
  const x = (wx - DX) / S, y = (wy - DY) / S, z = (wz - DZ) / S;
  const [phi, lambda] = geographic(x + RZ * y - RY * z, -RZ * x + y + RX * z, RY * x - RX * y + z);
  const l = lambda - meridian * DEG;
  const sin = Math.sin(phi);
  const tau = Math.sinh(Math.atanh(sin) - ECC * Math.atanh(ECC * sin));
  const xi0 = Math.atan2(tau, Math.cos(l)), eta0 = Math.atanh(Math.sin(l) / Math.sqrt(1 + tau * tau));
  let xi = xi0, eta = eta0;
  for (let i = 1; i <= 4; i++) {
    xi += ALPHA[i - 1] * Math.sin(2 * i * xi0) * Math.cosh(2 * i * eta0);
    eta += ALPHA[i - 1] * Math.cos(2 * i * xi0) * Math.sinh(2 * i * eta0);
  }
  return [FE + K0 * R * eta, K0 * R * xi];
}

export function mercatorPixel(lat, lon, zoom) {
  const size = 256 * 2 ** zoom;
  const phi = Math.max(-85.05112878, Math.min(85.05112878, lat)) * DEG;
  return [(lon + 180) / 360 * size, (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * size];
}
export function pixelToWgs84(x, y, zoom) {
  const size = 256 * 2 ** zoom;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) / DEG, 360 * x / size - 180];
}
