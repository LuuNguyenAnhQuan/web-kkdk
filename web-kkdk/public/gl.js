// Vẽ nét bản đồ bằng card đồ hoạ (WebGL2): hình học nạp một lần, lăn/kéo chỉ đổi tỉ lệ và vị trí.
// Chữ, nền, tô màu vẫn vẽ bằng canvas 2D. Mỗi đoạn thẳng là một hình chữ nhật vẽ theo lô (instancing).
import { elementColor, lineCap, lineDash, lineWidth, offsetPath } from "./symbology.js";

const FLOATS = 10; // ax ay bx by along base phys dash round color
const DASH_SIZE = 16; // [số đoạn, đơn vị (0 = pixel), độ dài...]
const PROBE = 1e6;

// Kiểu nét đứt của đối tượng: pixel cố định (kiểu 0–7) hoặc theo đơn vị bản vẽ (kiểu riêng).
function dashOf(style, pattern, uorPerMaster) {
  if (style >= 0 && style <= 7) return { unit: 0, list: lineDash(style, null) };
  const list = lineDash(style, pattern, PROBE).map((v) => v / PROBE);
  return { unit: uorPerMaster, list };
}

// Dựng mảng đoạn thẳng theo từng level. Toạ độ tính từ tâm bản vẽ để đủ chính xác trong float32.
export function buildGeometry(doc, byLevel, palette, dark) {
  const b = doc.bounds, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const data = [], levels = [], dashes = [{ unit: 0, list: [] }], dashIds = new Map([["0|", 0]]);
  const colors = new Map();
  for (const [level, list] of byLevel) {
    const start = data.length / FLOATS;
    for (const e of list) {
      if (e.text != null || !e.pts || e.pts.length < 2) continue;
      const sym = e.effectiveSymbology || e;
      let color = colors.get(sym.color);
      if (color === undefined) colors.set(sym.color, color = parseInt(elementColor(palette, sym.color, dark).slice(1), 16));
      const parts = e.linePattern?.parts?.map((p) => ({ offset: p.offset, pattern: { kind: "stroke", strokes: p.strokes } }))
        || [{ offset: 0, pattern: e.linePattern }];
      for (const { offset, pattern } of parts) {
        const base = lineWidth(sym.weight, pattern, 0);
        const wide = lineWidth(sym.weight, pattern, PROBE);
        const phys = wide > base ? (wide / PROBE) * doc.uorPerMaster : 0;
        const dash = dashOf(sym.style, pattern, doc.uorPerMaster);
        const key = `${dash.unit}|${dash.list}`;
        let row = dashIds.get(key);
        if (row === undefined) { dashIds.set(key, row = dashes.length); dashes.push(dash); }
        const round = lineCap(pattern) === "round" ? 1 : 0;
        const pts = offset ? offsetPath(e.pts, offset * doc.uorPerMaster, e.closed) : e.pts;
        const last = pts.length - 1;
        const close = e.closed && (pts[0][0] !== pts[last][0] || pts[0][1] !== pts[last][1]);
        let along = 0;
        for (let i = 0; i < (close ? pts.length : last); i++) {
          const p = pts[i], q = pts[i === last ? 0 : i + 1];
          const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (!length) continue;
          data.push(p[0] - cx, p[1] - cy, q[0] - cx, q[1] - cy, along, base, phys, row, round, color);
          along += length;
        }
      }
    }
    const count = data.length / FLOATS - start;
    if (count) levels.push({ level, start, count });
  }
  return { center: [cx, cy], data: new Float32Array(data), levels, dashes };
}

export function dashTexels(dashes) {
  const texels = new Float32Array(DASH_SIZE * dashes.length);
  dashes.forEach(({ unit, list }, row) => {
    const count = Math.min(list.length, DASH_SIZE - 2) & ~1;
    texels.set([count, unit, ...list.slice(0, count)], row * DASH_SIZE);
  });
  return texels;
}

const VERTEX = `#version 300 es
layout(location=0) in vec4 aEnds;
layout(location=1) in vec4 aLine;  // along, base, phys, dash
layout(location=2) in vec2 aStyle; // round, color
uniform vec2 uEye, uSize; // uEye: điểm bản vẽ nằm giữa màn hình
uniform float uScale, uDpr;
out vec2 vLocal;
flat out float vLength, vHalf, vAlong, vRound;
flat out int vDash;
flat out vec3 vColor;
void main() {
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
  vLength = len; vHalf = halfWidth; vAlong = aLine.x * uScale; vRound = aStyle.x;
  vDash = int(aLine.w);
  int c = int(aStyle.y);
  vColor = vec3((c >> 16) & 255, (c >> 8) & 255, c & 255) / 255.0;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uDashes;
uniform float uScale, uDpr;
in vec2 vLocal;
flat in float vLength, vHalf, vAlong, vRound;
flat in int vDash;
flat in vec3 vColor;
out vec4 outColor;
float texel(int i) { return texelFetch(uDashes, ivec2(i, vDash), 0).r; }
void main() {
  float ends = max(max(-vLocal.x, vLocal.x - vLength), 0.0);
  float gap = 0.0;
  int count = int(texel(0));
  if (count > 0) {
    float unit = texel(1);
    float px = unit > 0.0 ? unit * uScale : uDpr;
    float total = 0.0;
    for (int i = 0; i < count; i++) total += texel(i + 2) * px;
    // Chu kỳ quá nhỏ thì vẽ liền.
    if (total >= 2.0 * uDpr) {
      float t = mod(vAlong + clamp(vLocal.x, 0.0, vLength), total), from = 0.0;
      for (int i = 0; i < count; i++) {
        float to = from + texel(i + 2) * px;
        if (t < to) { if ((i & 1) == 1) gap = min(t - from, to - t); break; }
        from = to;
      }
      if (vRound < 0.5 && gap > 0.5) discard;
      if (vRound < 0.5) gap = 0.0;
    }
  }
  float d = length(vec2(max(ends, gap), vLocal.y));
  float alpha = clamp(vHalf - d + 0.5, 0.0, 1.0);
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
  const uniforms = { eye: at("uEye"), size: at("uSize"), scale: at("uScale"), dpr: at("uDpr") };
  const cache = new Map(); // doc -> bộ đệm trên card

  function load(doc, byLevel, palette, dark) {
    let entry = cache.get(doc);
    if (entry && entry.dark === dark) return entry;
    if (entry) free(doc);
    const geometry = buildGeometry(doc, byLevel, palette, dark);
    const buffer = gl.createBuffer(), texture = gl.createTexture(), vao = gl.createVertexArray();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.data, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, DASH_SIZE, geometry.dashes.length, 0, gl.RED, gl.FLOAT, dashTexels(geometry.dashes));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    entry = { dark, buffer, texture, vao, center: geometry.center, levels: geometry.levels };
    cache.set(doc, entry);
    return entry;
  }
  function free(doc) {
    const entry = cache.get(doc);
    if (!entry) return;
    gl.deleteBuffer(entry.buffer);
    gl.deleteTexture(entry.texture);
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
    for (const layer of layers) {
      const entry = load(layer.doc, layer.byLevel, layer.palette || palette, dark);
      const [sx, sy] = layer.screen(...entry.center);
      const k = layer.scale * dpr;
      gl.uniform2f(uniforms.eye, (width / 2 - sx * dpr) / k, (sy * dpr - height / 2) / k);
      gl.uniform1f(uniforms.scale, layer.scale * dpr);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.bindVertexArray(entry.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
      for (const { level, start, count } of entry.levels) {
        if (layer.hidden.has(level)) continue;
        // WebGL2 không có baseInstance: trỏ lại thuộc tính tới đầu đoạn của level.
        const base = start * FLOATS * 4;
        [[0, 4, 0], [1, 4, 16], [2, 2, 32]].forEach(([slot, size, offset]) => {
          gl.enableVertexAttribArray(slot);
          gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, base + offset);
          gl.vertexAttribDivisor(slot, 1);
        });
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      }
      gl.bindVertexArray(null);
    }
    return canvas;
  }

  return { render };
}
