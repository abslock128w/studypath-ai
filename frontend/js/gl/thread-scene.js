// thread-scene.js
// One student's semester as a glowing line through a class of faint ones.
//
// The renderer holds no story state: render(state, time) draws exactly what it
// is told, so the page can drive it from the scroll position and the film can
// drive it frame by frame.

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { const x = clamp(t); return x * x * (3 - 2 * x); };

// ------------------------------------------------------------------ the student

// Inputs for the example student at the weeks where the model was asked, with the
// answers of the deployed model (SVM v3.1). Previous marks 58, weak subject maths,
// learns by practice. "sure" is rounded and never shown above 99. tests/test_film_claims.py re-asks the model and compares.
export const CHECKPOINTS = {
  start: [
    { week: 1, attendance: 84, study_hours: 2.5, assignment_score: 64, internal_score: 60, backlogs: 0, outcome: 'Good', sure: 89 },
    { week: 4, attendance: 71, study_hours: 1.5, assignment_score: 55, internal_score: 46, backlogs: 1, outcome: 'Average', sure: 75 },
  ],
  alone: [
    { week: 8, attendance: 66, study_hours: 1.5, assignment_score: 50, internal_score: 43, backlogs: 1, outcome: 'Low', sure: 91 },
    { week: 16, attendance: 58, study_hours: 1, assignment_score: 42, internal_score: 36, backlogs: 2, outcome: 'Low', sure: 99 },
  ],
  helped: [
    { week: 8, attendance: 78, study_hours: 2.5, assignment_score: 64, internal_score: 56, backlogs: 1, outcome: 'Average', sure: 97 },
    { week: 12, attendance: 84, study_hours: 3.5, assignment_score: 74, internal_score: 68, backlogs: 0, outcome: 'Good', sure: 99 },
    { week: 16, attendance: 88, study_hours: 4, assignment_score: 80, internal_score: 76, backlogs: 0, outcome: 'Good', sure: 85 },
  ],
};

const NUMBERS = ['attendance', 'study_hours', 'assignment_score', 'internal_score', 'backlogs'];

/** The student's numbers at any week. The outcome is always the latest one the model really gave. */
export function signalsAt(branch, week) {
  const points = branch === 'start' ? CHECKPOINTS.start : [...CHECKPOINTS.start, ...CHECKPOINTS[branch]];
  let i = 0;
  while (i < points.length - 1 && week >= points[i + 1].week) i += 1;
  const a = points[i];
  const b = points[Math.min(i + 1, points.length - 1)];
  const t = b === a ? 0 : clamp((week - a.week) / (b.week - a.week));
  const out = { week, outcome: a.outcome, sure: a.sure };
  for (const key of NUMBERS) out[key] = key === 'backlogs' ? a[key] : lerp(a[key], b[key], t);
  return out;
}

// Height of the line: an overall percentage, kept inside the band the model answered with.
const LINES = {
  start: [[1, 64, 0.0], [2, 63, 0.3], [3, 58.5, 0.1], [4, 52, 0]],
  alone: [[4, 52, 0], [5, 49.5, -0.1], [6.5, 46.5, -0.4], [8, 42, -0.7], [10, 38.5, -1.0], [12, 33, -1.0], [14, 29, -1.3], [16, 25, -1.5]],
  helped: [[4, 52, 0], [5, 51.5, 0.2], [6.5, 54.5, 0.6], [8, 57.5, 0.9], [10, 63, 1.1], [12, 67.5, 1.4], [14, 71, 1.5], [16, 73.5, 1.8]],
};
export const BANDS = [45, 60, 75];
const X = (week) => (week - 8.5) * 1.15;
const Y = (score) => (score - 50) * 0.13;

function catmull(points, week) {
  let i = 0;
  while (i < points.length - 2 && week > points[i + 1][0]) i += 1;
  const p1 = points[i];
  const p2 = points[i + 1];
  const p0 = points[i - 1] || [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]];
  const p3 = points[i + 2] || [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];
  const t = clamp((week - p1[0]) / (p2[0] - p1[0]));
  const f = (k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
  return [f(1), f(2)];
}

const range = (branch) => [LINES[branch][0][0], LINES[branch][LINES[branch].length - 1][0]];

/** Position on a branch at a week, in world space. */
export function pointAt(branch, week) {
  const [from, to] = range(branch);
  const w = clamp(week, from, to);
  const [score, z] = catmull(LINES[branch], w);
  const wobble = (Math.sin(w * 5.1) * 0.05 + Math.sin(w * 11.3) * 0.022) * clamp(Math.abs(w - 4) * 2);
  return [X(w), Y(score) + wobble, z];
}
export const bandPoint = (score, week, z = 0) => [X(week), Y(score), z];

// ------------------------------------------------------------------ small matrix kit

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function viewProjection(eye, target, fovDeg, roll, aspect, shift) {
  const f = norm(sub(target, eye));
  const up = [Math.sin(roll), Math.cos(roll), 0];
  const s = norm(cross(f, up));
  const u = cross(s, f);
  // Portrait screens widen the lens so the line keeps its horizontal room.
  const half = Math.tan((fovDeg * Math.PI) / 360) * (aspect < 1 ? lerp(1, 1 / aspect, 0.55) : 1);
  const sx = 1 / (half * aspect);
  const sy = 1 / half;
  const n = 0.1;
  const far = 90;
  const a = -(far + n) / (far - n);
  const b = (-2 * far * n) / (far - n);
  const rows = [
    [s[0], s[1], s[2], -dot(s, eye)],
    [u[0], u[1], u[2], -dot(u, eye)],
    [-f[0], -f[1], -f[2], dot(f, eye)],
  ];
  const w = rows[2].map((v) => -v);
  const r0 = rows[0].map((v, i) => v * sx + w[i] * shift[0]);
  const r1 = rows[1].map((v, i) => v * sy + w[i] * shift[1]);
  const r2 = rows[2].map((v, i) => v * a + (i === 3 ? b : 0));
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) { m[c * 4] = r0[c]; m[c * 4 + 1] = r1[c]; m[c * 4 + 2] = r2[c]; m[c * 4 + 3] = w[c]; }
  return m;
}

// ------------------------------------------------------------------ shaders

const HEAD = '#version 300 es\nprecision highp float;\n';

const RIBBON_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aTan; layout(location=2) in vec2 aSideU; layout(location=3) in vec3 aCol;
uniform mat4 uVP; uniform vec2 uView; uniform float uWidth, uTime;
out float vS; out float vU; out vec3 vC; out float vFog;
void main(){
  vec4 c = uVP * vec4(aPos, 1.0), d = uVP * vec4(aPos + aTan * 0.05, 1.0);
  vec2 dir = (d.xy / d.w - c.xy / c.w) * uView; dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1.0, 0.0);
  float w = clamp(uWidth * uView.y / max(c.w, 0.2), uView.y * 0.017, uView.y * 0.09);
  c.xy += vec2(-dir.y, dir.x) * aSideU.x * w / uView * 2.0 * c.w;
  gl_Position = c; vS = aSideU.x; vU = aSideU.y; vC = aCol; vFog = 1.0 - smoothstep(16.0, 42.0, c.w);
}`;
const RIBBON_FS = `${HEAD}
in float vS; in float vU; in vec3 vC; in float vFog; out vec4 o;
uniform float uHead, uAlpha, uTime, uFlow;
void main(){
  if (vU > uHead) discard;
  float d = abs(vS);
  float core = exp(-d * d * 190.0), glow = exp(-d * d * 15.0) * 0.26 * (1.0 - d);
  float behind = uHead - vU;
  float fresh = exp(-behind * 16.0);
  float beat = pow(0.5 + 0.5 * sin(vU * 58.0 - uTime * 2.6), 14.0) * uFlow;
  float a = uAlpha * vFog;
  vec3 c = vC * (glow * (0.9 + 1.5 * fresh + 0.9 * beat) + core * 0.95) + vec3(1.0) * core * (0.22 + 0.7 * fresh + 0.55 * beat);
  c *= a; o = vec4(c, max(max(c.r, c.g), c.b));
}`;

const CROWD_VS = `${HEAD}
layout(location=0) in vec4 aA; layout(location=1) in float aT;
uniform mat4 uVP; uniform float uTime, uHead, uLift, uAlpha; uniform vec3 uCols[4]; uniform float uTint;
out vec3 vC;
void main(){
  // aA: start score, end score, depth, seed
  float s = aA.w, t = aT;
  float score = mix(aA.x, mix(aA.y, max(aA.y, 58.0 + s * 26.0), uLift), t * t * (3.0 - 2.0 * t));
  score += sin(t * (7.0 + s * 9.0) + s * 40.0 + uTime * 0.18) * 2.4 + sin(t * 23.0 * (0.6 + s) + s * 91.0) * 1.1;
  vec3 p = vec3((t * 15.0 + 1.0 - 8.5) * 1.15, (score - 50.0) * 0.13, aA.z);
  p.y += sin(uTime * 0.25 + s * 30.0 + t * 3.0) * 0.05;
  vec4 c = uVP * vec4(p, 1.0); gl_Position = c;
  vec3 band = score < 45.0 ? uCols[0] : score < 60.0 ? uCols[1] : score < 75.0 ? uCols[2] : uCols[3];
  float shown = smoothstep(uHead, uHead - 0.05, t);
  float tip = exp(-pow((t - uHead) * 26.0, 2.0)) * step(uHead, 0.995);
  float fog = 1.0 - smoothstep(10.0, 34.0, c.w);
  float near = smoothstep(0.8, 3.6, c.w);
  vC = mix(vec3(0.62, 0.68, 0.8), band, uTint) * (0.13 + 0.12 * s + tip * 0.8) * (shown + tip) * fog * near * uAlpha;
}`;
const FLAT_FS = `${HEAD}in vec3 vC; out vec4 o; void main(){ o = vec4(vC, max(max(vC.r, vC.g), vC.b)); }`;

const RULE_VS = `${HEAD}
layout(location=0) in vec4 aP; uniform mat4 uVP; uniform float uAlpha; uniform vec3 uCols[4]; out vec3 vC;
void main(){
  vec4 c = uVP * vec4(aP.xyz, 1.0); gl_Position = c;
  vec3 k = aP.w < 0.0 ? vec3(0.6, 0.66, 0.78) * 0.16 : uCols[int(aP.w)] * 0.34;
  vC = k * uAlpha * (1.0 - smoothstep(12.0, 34.0, c.w)) * smoothstep(0.6, 3.0, c.w);
}`;

const DOT_VS = `${HEAD}
layout(location=0) in vec4 aP; layout(location=1) in vec4 aC;
uniform mat4 uVP; uniform vec2 uView; out vec4 vC;
void main(){
  vec4 c = uVP * vec4(aP.xyz, 1.0); gl_Position = c; vC = aC;
  gl_PointSize = clamp(aP.w * uView.y / max(c.w, 0.3), 0.0, 420.0);
}`;
const DOT_FS = `${HEAD}
in vec4 vC; out vec4 o;
void main(){
  float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard;
  float edge = 1.0 - r;
  // alpha above 1 asks for a ring instead of a dot
  float v = vC.a > 1.0 ? exp(-pow((r - 0.82) / 0.05, 2.0)) * (vC.a - 1.0)
                       : (exp(-r * r * 90.0) * 1.6 + exp(-r * r * 9.0) * 0.42 * edge) * vC.a;
  vec3 c = mix(vC.rgb, vec3(1.0), exp(-r * r * 120.0) * 0.8) * v; o = vec4(c, max(max(c.r, c.g), c.b));
}`;

const DUST_VS = `${HEAD}
layout(location=0) in vec4 aP; uniform mat4 uVP; uniform vec2 uView; uniform float uTime, uAlpha; out vec3 vC;
void main(){
  vec3 p = aP.xyz; float h = aP.w;
  p.x = mod(p.x + uTime * (0.08 + 0.16 * h) + 16.0, 32.0) - 16.0;
  p.y += sin(uTime * 0.3 + h * 50.0) * 0.18;
  vec4 c = uVP * vec4(p, 1.0); gl_Position = c;
  gl_PointSize = clamp((0.010 + 0.022 * h) * uView.y / max(c.w, 0.4), 1.0, 26.0);
  float big = smoothstep(4.0, 1.0, c.w);
  vC = vec3(0.72, 0.8, 0.95) * uAlpha * (0.1 + 0.38 * h) * mix(1.0, 0.2, big) * (1.0 - smoothstep(10.0, 30.0, c.w)) * (0.7 + 0.3 * sin(uTime * (0.6 + h) + h * 80.0));
}`;
const DUST_FS = `${HEAD}in vec3 vC; out vec4 o; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); float v = max(0.0, 1.0 - r); vec3 c = vC * v * v * 1.6; o = vec4(c, max(max(c.r, c.g), c.b)); }`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i += 1) {
    const { name } = gl.getActiveUniform(p, i);
    u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

function rgb(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

// Same sequence every time, so the crowd looks identical on every visit and in every film frame.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ renderer

export function createThreadScene(canvas, { colors, maxDpr = 2, crowd = 240, dust = 900 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const palette = ['low', 'average', 'good', 'excellent'].map((k) => rgb(colors[k]));
  const flatPalette = new Float32Array(palette.flat());
  const colourOf = (score) => {
    const stops = [[34, 0], [46, 0.35], [52, 1], [59, 1.25], [66, 2], [72, 2.35], [80, 3]];
    let i = 0;
    while (i < stops.length - 2 && score > stops[i + 1][0]) i += 1;
    const v = lerp(stops[i][1], stops[i + 1][1], clamp((score - stops[i][0]) / (stops[i + 1][0] - stops[i][0])));
    const k = Math.min(2, Math.floor(v));
    return mix3(palette[k], palette[k + 1], v - k);
  };

  let prog = {};
  let geo = {};
  let lost = false;

  function vao(buffers, index) {
    const v = gl.createVertexArray();
    gl.bindVertexArray(v);
    const made = buffers.map(({ data, layout, usage }) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
      const stride = layout.reduce((s, [, n]) => s + n, 0) * 4;
      let off = 0;
      for (const [loc, n] of layout) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off * 4);
        off += n;
      }
      return b;
    });
    if (index) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return { v, buffers: made };
  }

  function build() {
    prog = {
      ribbon: program(gl, RIBBON_VS, RIBBON_FS),
      crowd: program(gl, CROWD_VS, FLAT_FS),
      rule: program(gl, RULE_VS, FLAT_FS),
      dot: program(gl, DOT_VS, DOT_FS),
      dust: program(gl, DUST_VS, DUST_FS),
    };
    geo = {};
    for (const branch of Object.keys(LINES)) {
      const [from, to] = range(branch);
      const n = branch === 'start' ? 120 : 340;
      const data = [];
      for (let i = 0; i <= n; i += 1) {
        const w = lerp(from, to, i / n);
        const p = pointAt(branch, w);
        const q = pointAt(branch, w + 0.02);
        const r = pointAt(branch, w - 0.02);
        const tan = norm(sub(q, r));
        const col = colourOf(catmull(LINES[branch], w)[0]);
        for (const side of [-1, 1]) data.push(...p, ...tan, side, i / n, ...col);
      }
      geo[branch] = { ...vao([{ data: new Float32Array(data), layout: [[0, 3], [1, 3], [2, 2], [3, 3]] }]), n: (n + 1) * 2 };
    }

    const rnd = seeded(20260911);
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 0.9;
    const STEPS = 72;
    const lines = [];
    const index = [];
    for (let i = 0; i < crowd; i += 1) {
      const start = 58 + gauss() * 17;
      const end = start + gauss() * 20;
      let z = gauss() * 9 - 1.5;
      if (Math.abs(z) < 0.8) z += z < 0 ? -0.9 : 0.9;
      const seed = rnd();
      for (let j = 0; j <= STEPS; j += 1) {
        lines.push(start, end, z, seed, j / STEPS);
        if (j < STEPS) index.push(i * (STEPS + 1) + j, i * (STEPS + 1) + j + 1);
      }
    }
    geo.crowd = { ...vao([{ data: new Float32Array(lines), layout: [[0, 4], [1, 1]] }], new Uint32Array(index)), n: index.length };

    const rules = [];
    BANDS.forEach((score, i) => {
      for (let w = 0.5; w < 16.6; w += 0.22) rules.push(X(w), Y(score), 0, i + 1, X(w + 0.1), Y(score), 0, i + 1);
    });
    for (let w = 1; w <= 16; w += 1) rules.push(X(w), Y(20), 0, -1, X(w), Y(w % 4 === 0 ? 24 : 21.8), 0, -1);
    geo.rules = { ...vao([{ data: new Float32Array(rules), layout: [[0, 4]] }]), n: rules.length / 4 };

    const specks = [];
    for (let i = 0; i < dust; i += 1) specks.push((rnd() - 0.5) * 32, (rnd() - 0.5) * 12, (rnd() - 0.5) * 22, rnd());
    geo.dust = { ...vao([{ data: new Float32Array(specks), layout: [[0, 4]] }]), n: dust };
    geo.dots = vao([{ data: new Float32Array(8 * 24), layout: [[0, 4], [1, 4]], usage: gl.DYNAMIC_DRAW }]);
  }
  build();

  const onLost = (event) => { event.preventDefault(); lost = true; };
  const onRestored = () => { build(); lost = false; };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  let width = 1;
  let height = 1;
  let vp = null;
  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  resize();

  /** World position -> CSS pixels inside the canvas (null when behind the camera). */
  function project(p) {
    if (!vp) return null;
    const c = [0, 1, 3].map((r) => vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]);
    if (c[2] < 0.1) return null;
    return { x: (c[0] / c[2] * 0.5 + 0.5) * width, y: (0.5 - (c[1] / c[2]) * 0.5) * height, depth: c[2] };
  }

  const dots = new Float32Array(8 * 24);

  /**
   * state: { eye, target, fov, roll, shift:[x,y], fade,
   *          start, alone, helped   : how far each line is drawn, 0..1
   *          aloneAlpha, helpedAlpha, flow, crowd, crowdHead, tint, lift, rules, dust,
   *          dots: [{ p, size, color, alpha, ring }] }
   */
  function render(state, time) {
    if (lost) return;
    const s = { fov: 42, roll: 0, shift: [0, 0], fade: 1, start: 0, alone: 0, helped: 0, startAlpha: 1, aloneAlpha: 1, helpedAlpha: 1, flow: 1, crowd: 1, crowdHead: 1, tint: 0, lift: 0, rules: 0, dust: 1, dots: [], ...state };
    vp = viewProjection(s.eye, s.target, s.fov, s.roll, width / height, s.shift);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (s.fade <= 0.001) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    const use = ({ p, u }) => {
      gl.useProgram(p);
      gl.uniformMatrix4fv(u.uVP, false, vp);
      if (u.uView) gl.uniform2f(u.uView, canvas.width, canvas.height);
      if (u.uTime) gl.uniform1f(u.uTime, time);
      if (u.uCols) gl.uniform3fv(u.uCols, flatPalette);
      return u;
    };

    if (s.dust > 0) {
      const u = use(prog.dust);
      gl.uniform1f(u.uAlpha, s.dust * s.fade);
      gl.bindVertexArray(geo.dust.v);
      gl.drawArrays(gl.POINTS, 0, geo.dust.n);
    }
    if (s.crowd > 0) {
      const u = use(prog.crowd);
      gl.uniform1f(u.uAlpha, s.crowd * s.fade);
      gl.uniform1f(u.uHead, s.crowdHead);
      gl.uniform1f(u.uLift, s.lift);
      gl.uniform1f(u.uTint, s.tint);
      gl.bindVertexArray(geo.crowd.v);
      gl.drawElements(gl.LINES, geo.crowd.n, gl.UNSIGNED_INT, 0);
    }
    if (s.rules > 0) {
      const u = use(prog.rule);
      gl.uniform1f(u.uAlpha, s.rules * s.fade);
      gl.bindVertexArray(geo.rules.v);
      gl.drawArrays(gl.LINES, 0, geo.rules.n);
    }
    const u = use(prog.ribbon);
    gl.uniform1f(u.uWidth, 0.17);
    for (const [branch, head, alpha] of [['start', s.start, s.startAlpha], ['alone', s.alone, s.aloneAlpha], ['helped', s.helped, s.helpedAlpha]]) {
      if (head <= 0 || alpha <= 0) continue;
      gl.uniform1f(u.uHead, head);
      gl.uniform1f(u.uAlpha, alpha * s.fade);
      gl.uniform1f(u.uFlow, s.flow);
      gl.bindVertexArray(geo[branch].v);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, geo[branch].n);
    }
    // A fully faded ring would otherwise be read as a solid dot by the shader.
    const drawn = s.dots.filter((d) => d.alpha * s.fade > 0.004);
    const count = Math.min(24, drawn.length);
    if (count) {
      for (let i = 0; i < count; i += 1) {
        const d = drawn[i];
        dots.set([...d.p, d.size, ...(typeof d.color === 'number' ? colourOf(d.color) : d.color), (d.ring ? 1 : 0) + Math.max(0, d.alpha) * s.fade], i * 8);
      }
      use(prog.dot);
      gl.bindVertexArray(geo.dots.v);
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.dots.buffers[0]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dots, 0, count * 8);
      gl.drawArrays(gl.POINTS, 0, count);
    }
    gl.bindVertexArray(null);
  }

  return {
    render, resize, project,
    scoreAt: (branch, week) => catmull(LINES[branch], clamp(week, ...range(branch)))[0],
    destroy() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    },
  };
}
