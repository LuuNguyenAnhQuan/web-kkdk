// Cảnh 3D của trang đăng nhập: bay chậm trên địa hình có đường đồng mức, ranh thửa và mốc đo phát sáng.
// Vẽ bằng WebGL2 có sẵn trong trình duyệt, không dùng thư viện ngoài. Chỉ để trang trí.

const GRID = 180; // số ô mỗi chiều của lưới địa hình
const PINS = { cols: 32, rows: 26 }; // vùng ô thửa được xét để cắm mốc
const FRAME_SLOW = 26; // ms mỗi khung hình, chậm hơn thì giảm độ nét

// Hàm dùng chung cho mọi shader. Toạ độ "đất" p = vị trí trên lưới cộng quãng đường đã bay.
const COMMON = `#version 300 es
precision highp float;
uniform mat4 uView; uniform float uTime; uniform float uFly; uniform vec2 uSize;
const float PARCEL = 0.8; // số thửa trên một đơn vị dài
const float FAR = 27.0;
vec2 hash2(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
float hash(vec2 p) { return hash2(p + 7.3).x; }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float height(vec2 p) { float n = noise(p * .16) * .65 + noise(p * .37 + 9.) * .27 + noise(p * .8 + 3.) * .08; return n * (.8 + smoothstep(2.5, 15., abs(p.x)) * 6.); }
vec2 center(vec2 cell) { return cell + .5 + (hash2(cell) - .5) * .46; }
float pinned(vec2 cell) { return step(.9, hash(cell + 41.)); }
vec3 tint(vec2 cell) { float k = hash(cell + 17.); return k < .34 ? vec3(1., .56, .22) : k < .62 ? vec3(.25, .9, .58) : vec3(.3, .8, 1.); }
vec3 sky(float y) { return mix(vec3(.075, .30, .42), vec3(.012, .045, .095), smoothstep(0., .42, y)); }
`;

const SKY_VS = `${COMMON} void main() { vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(p, 0., 1.); }`;
const SKY_FS = `${COMMON} uniform float uHorizon; out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize; float y = max(uv.y - uHorizon, 0.);
  vec3 c = sky(y);
  float glow = exp(-length(vec2((uv.x - .68) * 1.5, y * 3.2)) * 3.4);
  c += vec3(.35, .75, .80) * glow * .30 + vec3(.10, .42, .55) * exp(-y * 16.) * .2;
  vec2 g = gl_FragCoord.xy / uSize.y * 70., cell = floor(g); float s = hash(cell);
  float star = smoothstep(.09, 0., length(fract(g) - .2 - hash2(cell) * .6)) * step(.9, s) * smoothstep(.06, .3, y);
  c += star * (.35 + .35 * sin(uTime * 1.3 + s * 90.));
  color = vec4(c, 1.);
}`;

const LAND_VS = `${COMMON} in vec2 aPos; out vec2 vLand; out vec3 vNormal; out float vHeight; out float vDepth;
void main() {
  vLand = aPos - vec2(0., uFly);
  float h = height(vLand), e = .12;
  vNormal = normalize(vec3(h - height(vLand + vec2(e, 0.)), e, h - height(vLand + vec2(0., e))));
  vHeight = h; vDepth = -aPos.y;
  gl_Position = uView * vec4(aPos.x, h, aPos.y, 1.);
}`;
const LAND_FS = `${COMMON} in vec2 vLand; in vec3 vNormal; in float vHeight; in float vDepth; out vec4 color;
// a là bề rộng một điểm ảnh, để nét không răng cưa.
float line(float d, float w, float a) { return smoothstep(w + a * 1.2, w, d) * clamp(w * 2.5 / a, 0., 1.); }
void main() {
  // Thửa đất là ô Voronoi: tìm tâm gần nhất rồi tính khoảng cách tới ranh.
  vec2 q = vLand * PARCEL, base = floor(q), own = base, to = vec2(0.); float best = 9.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = base + vec2(i, j), r = center(c) - q; float d = dot(r, r); if (d < best) { best = d; own = c; to = r; } }
  float edge = 9.; vec2 side = vec2(1, 0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 r = center(own + vec2(i, j)) - q; if (i == 0 && j == 0) continue; vec2 n = normalize(r - to); float d = dot(.5 * (to + r), n); if (d < edge) { edge = d; side = n; } }
  float pixel = abs(dot(side, dFdx(q))) + abs(dot(side, dFdy(q)));

  float light = clamp(dot(vNormal, normalize(vec3(.55, .55, -.45))), 0., 1.);
  vec3 c = mix(vec3(.010, .050, .085), vec3(.045, .20, .27), light);
  c += vec3(.02, .035, .03) * hash(own + 3.); // mỗi thửa đậm nhạt khác nhau một chút

  float k = vHeight * 3.2, contour = abs(fract(k - .5) - .5) / fwidth(k);
  c += vec3(.10, .36, .44) * (1. - smoothstep(.4, 1.4, contour)) * .42 * smoothstep(1.5, .3, fwidth(k));

  // Vệt quét chạy từ gần ra xa, ranh thửa sáng lên khi vệt đi qua.
  float scan = mod(uTime * 3.2, FAR + 16.) - 6., behind = scan - vDepth;
  float sweep = behind > 0. ? exp(-behind * .38) : exp(behind * 5.);
  c += vec3(.22, .72, .88) * line(edge, .007, pixel) * (.5 + sweep * 1.5);
  c += vec3(.10, .42, .52) * exp(-edge * 15.) * (.14 + sweep * .6);
  c += vec3(.12, .5, .6) * exp(-abs(behind) * 9.) * .35;

  float pulse = .6 + .4 * sin(uTime * 1.1 + hash(own) * 40.);
  c += tint(own) * pinned(own) * pulse * (.12 + .42 * exp(-edge * 9.));

  float fog = smoothstep(7., FAR - 1.5, vDepth);
  color = vec4(mix(c, sky(0.) + vec3(.03, .10, .12), fog * fog * (3. - 2. * fog)), 1.);
}`;

const PIN_VS = `${COMMON} out vec2 vUv; flat out float vTall; flat out vec3 vTint; flat out float vFade;
void main() {
  // Mỗi mốc là một tấm đứng luôn quay về phía người xem, cắm ở tâm thửa.
  ivec2 id = ivec2(gl_InstanceID % ${PINS.cols}, gl_InstanceID / ${PINS.cols});
  vec2 cell = vec2(id) + vec2(-${PINS.cols / 2}., floor((4. - uFly) * PARCEL) - ${PINS.rows - 1}.);
  vec2 land = center(cell) / PARCEL, at = land + vec2(0., uFly);
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vTint = tint(cell); vFade = pinned(cell) * smoothstep(-FAR + 3., -13., at.y) * smoothstep(4., 1., at.y);
  vTall = 1.1 + hash(cell + 5.) * 1.1;
  gl_Position = vFade <= 0. ? vec4(2., 2., 2., 1.) : uView * vec4(at.x + (vUv.x - .5) * .5, height(land) + vUv.y * vTall, at.y, 1.);
}`;
const PIN_FS = `${COMMON} in vec2 vUv; flat in float vTall; flat in vec3 vTint; flat in float vFade; out vec4 color;
void main() {
  float x = abs(vUv.x - .5) * .5, y = vUv.y;
  float stem = exp(-x * 90.) * step(y * vTall, vTall - .25) * (.35 + .65 * y);
  float d = length(vec2(x, y * vTall - (vTall - .25)));
  float head = smoothstep(.05, .03, d) + exp(-d * 17.) * .5;
  float edge = smoothstep(.25, .12, x) * smoothstep(vTall, vTall - .12, y * vTall);
  color = vec4((vTint * (stem * .8 + head) + smoothstep(.03, .012, d) * .6) * vFade * edge, 1.);
}`;

type Mat = number[]; // ma trận 4x4, xếp theo cột
type Vec = [number, number, number];

function multiply(a: Mat, b: Mat): Mat {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
}

function perspective(fov: number, aspect: number, near: number, far: number): Mat {
  const f = 1 / Math.tan(fov / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}

function lookAt(eye: Vec, target: Vec): Mat {
  const unit = (v: Vec): Vec => { const n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n]; };
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = unit([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const p = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  }
  gl.bindAttribLocation(p, 0, "aPos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? "program");
  const at = (name: string) => gl.getUniformLocation(p, name);
  return { p, view: at("uView"), time: at("uTime"), fly: at("uFly"), size: at("uSize"), horizon: at("uHorizon") };
}

// Lưới địa hình: x từ -20 đến 20, z từ 5 (gần) đến -27 (xa).
function landMesh() {
  const points = new Float32Array((GRID + 1) ** 2 * 2), index = new Uint32Array(GRID * GRID * 6);
  for (let j = 0, k = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { points[k++] = (i / GRID - 0.5) * 40; points[k++] = 5 - (j / GRID) * 32; }
  for (let j = 0, k = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const a = j * (GRID + 1) + i, b = a + GRID + 1;
    index.set([a, a + 1, b, b, a + 1, b + 1], k); k += 6;
  }
  return { points, index };
}

// Bắt đầu vẽ lên canvas. Trả về hàm dừng, hoặc null nếu máy không có WebGL2 (khi đó còn nền màu của CSS).
export function startLoginScene(canvas: HTMLCanvasElement): (() => void) | null {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sky = program(gl, SKY_VS, SKY_FS), land = program(gl, LAND_VS, LAND_FS), pin = program(gl, PIN_VS, PIN_FS);
  const mesh = landMesh(), empty = gl.createVertexArray(), landArray = gl.createVertexArray();
  gl.bindVertexArray(landArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);

  let frame = 0, last = 0, time = 12, slow = 0, quality = Math.min(devicePixelRatio || 1, 1.5);
  const mouse = { x: 0, y: 0 }, eased = { x: 0, y: 0 };

  function draw() {
    const w = Math.max(1, Math.round(canvas.clientWidth * quality)), h = Math.max(1, Math.round(canvas.clientHeight * quality));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl!.viewport(0, 0, w, h);
    const eye: Vec = [Math.sin(time * 0.09) * 1.1 + eased.x * 1.3, 4.3 - eased.y * 0.6, 7.5];
    const target: Vec = [Math.sin(time * 0.09) * 0.4 - eased.x * 0.5, 1.3, -8];
    const view = multiply(perspective(0.86, w / h, 0.1, 60), lookAt(eye, target));
    // Đường chân trời trên màn hình: chiếu một điểm rất xa ngang tầm mắt.
    const far = [eye[0], eye[1], -5000], clip = (r: number) => view[r] * far[0] + view[4 + r] * far[1] + view[8 + r] * far[2] + view[12 + r];
    const use = (s: ReturnType<typeof program>) => {
      gl!.useProgram(s.p); gl!.uniformMatrix4fv(s.view, false, view);
      gl!.uniform1f(s.time, time); gl!.uniform1f(s.fly, time * 0.22); gl!.uniform2f(s.size, w, h); gl!.uniform1f(s.horizon, (clip(1) / clip(3)) * 0.5 + 0.5);
    };
    gl!.clear(gl!.DEPTH_BUFFER_BIT);
    gl!.disable(gl!.BLEND); gl!.disable(gl!.DEPTH_TEST);
    gl!.bindVertexArray(empty); use(sky); gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.enable(gl!.DEPTH_TEST);
    gl!.bindVertexArray(landArray); use(land); gl!.drawElements(gl!.TRIANGLES, mesh.index.length, gl!.UNSIGNED_INT, 0);
    gl!.enable(gl!.BLEND); gl!.blendFunc(gl!.ONE, gl!.ONE); gl!.depthMask(false);
    gl!.bindVertexArray(empty); use(pin); gl!.drawArraysInstanced(gl!.TRIANGLE_STRIP, 0, 4, PINS.cols * PINS.rows);
    gl!.depthMask(true);
  }

  function tick(now: number) {
    const gap = last ? now - last : 16;
    last = now;
    time += Math.min(gap, 50) / 1000;
    // Máy yếu: chậm liên tục thì giảm độ nét, tối thiểu 0,6.
    slow = gap > FRAME_SLOW && gap < 500 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && quality > 0.6) { quality = Math.max(0.6, quality * 0.8); slow = 0; }
    eased.x += (mouse.x - eased.x) * 0.04; eased.y += (mouse.y - eased.y) * 0.04;
    draw();
    frame = requestAnimationFrame(tick);
  }

  const onMove = (e: PointerEvent) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; };
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(frame); canvas.style.opacity = "0"; }; // mất card đồ hoạ thì còn nền CSS
  canvas.addEventListener("webglcontextlost", onLost);
  if (still) { draw(); addEventListener("resize", draw); }
  else { addEventListener("pointermove", onMove); frame = requestAnimationFrame(tick); } // tab ẩn thì trình duyệt tự ngừng gọi tick

  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", onMove); removeEventListener("resize", draw);
    canvas.removeEventListener("webglcontextlost", onLost);
    for (const s of [sky, land, pin]) gl.deleteProgram(s.p);
  };
}
