// Vẽ nét bản đồ bằng card đồ hoạ (WebGL2): hình học nạp một lần, lăn/kéo chỉ đổi tỉ lệ và vị trí.
// Chữ, nền, tô màu vẫn vẽ bằng canvas 2D. Mỗi đoạn thẳng là một hình chữ nhật vẽ theo lô (instancing).
import { shapesOf } from "./kieunet.js";
import { DASHES, elementColor } from "./symbology.js";

const FLOATS = 11; // ax ay bx by along px width dash caps color level
const DASH_SIZE = 8; // [số đoạn, độ dài theo pixel...]
const START = 1, END = 2; // đầu nào của đoạn được bo tròn (góc nối, chấm tròn); đầu còn lại cắt vuông như V8i

// Dựng mảng đoạn thẳng theo đúng thứ tự trong file (đối tượng sau đè lên trước như V8i). Toạ độ tính từ tâm bản vẽ để đủ chính xác trong float32.
export function buildGeometry(doc, byLevel, palette, dark) {
  const b = doc.bounds, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const data = [], levels = [...byLevel.keys()], colors = new Map();
  const colorOf = (index) => {
    let color = colors.get(index);
    if (color === undefined) colors.set(index, color = parseInt(elementColor(palette, index, dark).slice(1), 16));
    return color;
  };
  const items = [];
  levels.forEach((level, slot) => { for (const e of byLevel.get(level)) if (e.text == null && e.pts) items.push({ e, slot }); });
  items.sort((p, q) => (p.e.order || 0) - (q.e.order || 0));
  for (const { e, slot } of items) {
    const { lines, discs } = shapesOf(e, doc.uorPerMaster), color = colorOf((e.effectiveSymbology || e).color);
    // Hình tròn đặc là đoạn dài 0 với hai đầu bo tròn.
    for (const { x, y, r, color: own } of discs) {
      data.push(x - cx, y - cy, x - cx, y - cy, 0, 1, r * 2, 0, START | END, own === undefined ? color : colorOf(own), slot);
    }
    for (const { pts, closed, width, px, round, dash = 0 } of lines) {
      const last = pts.length - 1;
      const loop = pts[0][0] === pts[last][0] && pts[0][1] === pts[last][1];
      const count = closed && !loop ? pts.length : last, whole = closed || loop || round;
      let along = 0;
      for (let i = 0; i < count; i++) {
        const p = pts[i], q = pts[i === last ? 0 : i + 1];
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!length && !round) continue;
        const caps = (whole || i > 0 ? START : 0) | (whole || i < count - 1 ? END : 0);
        data.push(p[0] - cx, p[1] - cy, q[0] - cx, q[1] - cy, along, px, width, dash, caps, color, slot);
        along += length;
      }
    }
  }
  return { center: [cx, cy], data: new Float32Array(data), levels };
}

export function dashTexels() {
  const texels = new Float32Array(DASH_SIZE * DASHES.length);
  DASHES.forEach((list, row) => texels.set([list.length, ...list], row * DASH_SIZE));
  return texels;
}

const VERTEX = `#version 300 es
layout(location=0) in vec4 aEnds;
layout(location=1) in vec4 aLine;  // along, px, width, dash
layout(location=2) in vec3 aStyle; // caps, color, level
uniform sampler2D uShown; // mỗi ô một level: 1 = đang hiện
uniform vec2 uEye, uSize; // uEye: điểm bản vẽ nằm giữa màn hình
uniform float uScale, uDpr;
out vec2 vLocal;
flat out float vLength, vHalf, vAlong;
flat out int vDash, vCaps;
flat out vec3 vColor;
void main() {
  if (texelFetch(uShown, ivec2(int(aStyle.z), 0), 0).r < 0.5) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  // Trừ toạ độ trước rồi mới nhân tỉ lệ: phóng sâu không bị lệch vì số lớn trong float32.
  vec2 a = uSize * 0.5 + (aEnds.xy - uEye) * vec2(uScale, -uScale);
  vec2 b = uSize * 0.5 + (aEnds.zw - uEye) * vec2(uScale, -uScale);
  float len = length(b - a);
  vec2 dir = len > 1e-6 ? (b - a) / len : vec2(1.0, 0.0);
  vec2 normal = vec2(-dir.y, dir.x);
  float halfWidth = max(aLine.y * uDpr, aLine.z * uScale) * 0.5;
  float pad = halfWidth + 1.0;
  vec2 corner = vec2((gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4) ? 1.0 : 0.0,
                     (gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5) ? 1.0 : -1.0);
  float x = mix(-pad, len + pad, corner.x), y = corner.y * pad;
  vec2 p = a + dir * x + normal * y;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
  vLocal = vec2(x, y);
  vLength = len; vHalf = halfWidth; vAlong = aLine.x * uScale;
  vDash = int(aLine.w); vCaps = int(aStyle.x);
  int c = int(aStyle.y);
  vColor = vec3((c >> 16) & 255, (c >> 8) & 255, c & 255) / 255.0;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uDashes;
uniform float uDpr;
in vec2 vLocal;
flat in float vLength, vHalf, vAlong;
flat in int vDash, vCaps;
flat in vec3 vColor;
out vec4 outColor;
float texel(int i) { return texelFetch(uDashes, ivec2(i, vDash), 0).r; }
void main() {
  // Kiểu nét chuẩn: độ dài gạch tính bằng pixel, không đổi khi lăn.
  int count = int(texel(0));
  if (count > 0) {
    float total = 0.0;
    for (int i = 0; i < count; i++) total += texel(i + 1) * uDpr;
    float t = mod(vAlong + clamp(vLocal.x, 0.0, vLength), total), from = 0.0;
    for (int i = 0; i < count; i++) {
      float to = from + texel(i + 1) * uDpr;
      if (t < to) { if ((i & 1) == 1) discard; break; }
      from = to;
    }
  }
  float before = -vLocal.x, after = vLocal.x - vLength;
  float beyond = 0.0, cover = 1.0;
  // Gạch ngắn hơn 1 px vẫn chiếm đủ 1 px như V8i.
  float extra = max(0.0, (1.0 - vLength) * 0.5);
  if ((vCaps & 1) == 1) beyond = max(beyond, before); else cover = min(cover, clamp(0.5 - before + extra, 0.0, 1.0));
  if ((vCaps & 2) == 2) beyond = max(beyond, after); else cover = min(cover, clamp(0.5 - after + extra, 0.0, 1.0));
  float alpha = min(cover, clamp(vHalf - length(vec2(beyond, vLocal.y)) + 0.5, 0.0, 1.0));
  if (alpha <= 0.0) discard;
  outColor = vec4(vColor * alpha, alpha);
}`;

// Trả về null nếu trình duyệt không có WebGL2 (khi đó app vẽ bằng canvas 2D như cũ).
export function createRenderer(onLost) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, failIfMajorPerformanceCaveat: true }); // không nhận vẽ bằng CPU
  if (!gl) return null;
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) {
    console.error("WebGL:", err.message);
    return null;
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); onLost(); });
  const at = (name) => gl.getUniformLocation(program, name);
  const uniforms = { eye: at("uEye"), size: at("uSize"), scale: at("uScale"), dpr: at("uDpr"), shown: at("uShown"), dashes: at("uDashes") };
  const cache = new Map(); // doc -> bộ đệm trên card

  function load(doc, byLevel, palette, dark) {
    let entry = cache.get(doc);
    if (entry && entry.dark === dark) return entry;
    if (entry) free(doc);
    const geometry = buildGeometry(doc, byLevel, palette, dark);
    const buffer = gl.createBuffer(), texture = gl.createTexture(), shown = gl.createTexture(), vao = gl.createVertexArray();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.data, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, DASH_SIZE, DASHES.length, 0, gl.RED, gl.FLOAT, dashTexels());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, shown);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindVertexArray(vao);
    [[0, 4, 0], [1, 4, 16], [2, 3, 32]].forEach(([slot, size, offset]) => {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(slot, 1);
    });
    gl.bindVertexArray(null);
    entry = { dark, buffer, texture, shown, vao, center: geometry.center, levels: geometry.levels, count: geometry.data.length / FLOATS };
    cache.set(doc, entry);
    return entry;
  }
  function free(doc) {
    const entry = cache.get(doc);
    if (!entry) return;
    gl.deleteBuffer(entry.buffer);
    gl.deleteTexture(entry.texture);
    gl.deleteTexture(entry.shown);
    gl.deleteVertexArray(entry.vao);
    cache.delete(doc);
  }

  // layers: [{doc, byLevel, hidden, scale (px màn hình / UOR của file), screen(x, y) -> [sx, sy]}]
  function render(width, height, dpr, layers, palette, dark) {
    for (const doc of cache.keys()) if (!layers.some((l) => l.doc === doc)) free(doc);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform1f(uniforms.dpr, dpr);
    gl.uniform1i(uniforms.dashes, 0);
    gl.uniform1i(uniforms.shown, 1);
    for (const layer of layers) {
      const entry = load(layer.doc, layer.byLevel, layer.palette || palette, dark);
      const [sx, sy] = layer.screen(...entry.center);
      const k = layer.scale * dpr;
      gl.uniform2f(uniforms.eye, (width / 2 - sx * dpr) / k, (sy * dpr - height / 2) / k);
      gl.uniform1f(uniforms.scale, layer.scale * dpr);
      if (!entry.count) continue;
      const shown = Float32Array.from(entry.levels, (level) => (layer.hidden.has(level) ? 0 : 1));
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, entry.shown);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, shown.length, 1, 0, gl.RED, gl.FLOAT, shown);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.bindVertexArray(entry.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, entry.count);
      gl.bindVertexArray(null);
    }
    return canvas;
  }

  return { render };
}
