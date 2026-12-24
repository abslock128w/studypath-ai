// path-scene.js
// The student's record as a place. Every past subject is a tower of light standing in a dark sea
// (height = its mark). The path is a bundle of light that opens into a tunnel at every step of the
// plan; there the lights gather into a sculpture (path-shapes.js) around a ring whose 96 ticks show
// "now" and the gap to the target, and burst apart as the camera goes through. WebGL2, no dependencies.
//
//   const scene = createPathScene(canvas, { history, weakArea, steps, average, aim, colors });
//   scene.setChapters([{ kind: 'intro' }, { kind: 'semester', at: 0 }, ..., { kind: 'gate', at: 0 }, { kind: 'finale' }]);
//   scene.setPosition(3.4);          // chapters, 3 = the middle of the fourth chapter
//   scene.setReveal(1);              // 0 = all lights wait in a halo, 1 = the whole path stands
//   scene.onFrame = (project) => {}; // project(x, y, z) -> { x, y, depth } in CSS pixels, or null
//
// Returns null when WebGL2 is unavailable; the page then shows its flat version.

import { DOWN_FS, FINAL_FS, FLOOR, LINE_FS, LINE_VS, POINT_FS, POINT_VS, SCREEN_VS, SEA_VS, SKY_FS, UP_FS } from './path-shaders.js';
import { cloud, letters, noise, shapeFor } from './path-shapes.js';

const SEM_GAP = 30;
const GATE_GAP = 34;
const GATE_R = 5.4;
const TICKS = 96;
const TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

function hex(value) {
  const n = parseInt(value.replace('#', ''), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compile(gl, vs, fs) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i += 1) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

/** Where everything stands: pure layout, also used to place the labels. */
export function layoutPath({ history, weakArea, steps, average, aim }) {
  const semesters = [...new Set(history.map((s) => s.semester))].sort((a, b) => a - b);
  const heightOf = (mark) => ((mark - 40) / 60) * 15;
  const nodes = semesters.map((semester, k) => {
    const rows = history.filter((s) => s.semester === semester);
    const mean = rows.reduce((sum, s) => sum + s.total, 0) / rows.length;
    return { semester, rows, mean, x: Math.sin(k * 1.15) * 5, y: heightOf(mean), z: -k * SEM_GAP };
  });
  const towers = nodes.flatMap((node, k) => node.rows.map((s, i) => {
    const side = i % 2 ? 1 : -1;
    const row = Math.floor(i / 2);
    const r = noise(k * 31 + i * 7);
    return {
      ...s, k,
      x: node.x + side * (5.5 + (row % 2) * 5 + r * 2.4),
      z: node.z + 8 - (row / Math.max(1, Math.ceil(node.rows.length / 2))) * 20 - r * 2,
      top: FLOOR + 1 + (clamp(s.total, 0, 100) / 100) * 24,
      weak: s.areas.includes(weakArea), failed: s.result === 'fail',
    };
  }));
  const last = nodes[nodes.length - 1];
  const rise = Math.max(4, heightOf(aim) - heightOf(average) + 4);
  const gates = steps.map((step, i) => {
    const t = (i + 1) / steps.length;
    return { step, x: last.x * (1 - t) + Math.sin(i * 1.5 + 0.8) * 4.5, y: last.y + 2 + rise * smooth(t), z: last.z - 46 - i * GATE_GAP };
  });
  // The path runs under the numbers: low between the towers, and through the foot of every gate.
  const points = [...nodes.map((n) => ({ x: n.x, y: n.y - 3, z: n.z })), ...gates.map((g) => ({ x: g.x, y: g.y - GATE_R * 0.72, z: g.z }))];
  const tail = gates[gates.length - 1];
  const finale = { x: tail.x * 0.4, y: tail.y + 5, z: tail.z - 74 };
  points.push({ x: tail.x * 0.6, y: tail.y - 2, z: tail.z - 30 }, { x: finale.x, y: finale.y - 9, z: finale.z });
  return { nodes, towers, gates, finale, points, end: finale.z };
}

function spline(points, t) {
  const n = points.length - 1;
  const x = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const f = x - i;
  const at = (k, key) => points[clamp(k, 0, n)][key];
  const one = (key) => {
    const [a, b, c, d] = [at(i - 1, key), at(i, key), at(i + 1, key), at(i + 2, key)];
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f);
  };
  return [one('x'), one('y'), one('z')];
}

const LINE_SIZE = 14;
const POINT_SIZE = 15;

export function createPathScene(canvas, data) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const world = layoutPath(data);
  const color = Object.fromEntries(Object.entries(data.colors).map(([k, v]) => [k, hex(v)]));
  const blendRgb = (a, b, t) => a.map((v, k) => mix(v, b[k], t));
  const far = -world.end + 40;
  // A phone gets fewer lights and no reflections.
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const many = (n) => Math.round(n * (small ? 0.45 : 1));

  // ----- lines
  const lines = [];
  const line = (a, b, rgb, alpha, width, kind, id = 0, param = 0) => lines.push(...a, ...b, ...rgb, alpha, width, kind, id, param);
  const seams = world.points.length - 1;
  const cut = seams ? (world.nodes.length - 1) / seams : 0; // where the past ends
  const PIECES = seams * 16;
  for (let i = 0; i < PIECES; i += 1) {
    const [t0, t1] = [i / PIECES, (i + 1) / PIECES];
    const walked = t1 <= cut + 1e-6;
    line(spline(world.points, t0), spline(world.points, t1), walked ? color.focus : color.accent, walked ? 0.7 : 0.8, walked ? 0.13 : 0.11, walked ? 1 : 2, 0, (i % 8) / 2);
  }
  // The bundle: thin round the path, and as wide as the gate wherever the path meets one.
  const bundle = (t) => {
    const [x, y, z] = spline(world.points, t);
    let open = 0;
    let gate = world.gates[0];
    for (const g of world.gates) {
      const near = Math.exp(-(((z - g.z) / 12) ** 2));
      if (near > open) [open, gate] = [near, g];
    }
    const fan = smooth(clamp((world.gates[world.gates.length - 1].z - 26 - z) / 46));
    return { x: mix(x, gate.x, open), y: mix(y, gate.y, open), z, r: mix(0.42, GATE_R * 1.45, open) + fan * 17, id: (world.gates[0].z - z) / GATE_GAP };
  };
  const STRANDS = many(64);
  const FINE = seams * 26;
  const spine = Array.from({ length: FINE + 1 }, (_, i) => bundle(i / FINE));
  for (let s = 0; s < STRANDS; s += 1) {
    const [seed, angle] = [noise(s + 0.9), (s / STRANDS) * Math.PI * 2];
    const at = (p, i) => {
      const a = angle + i * 0.017 * (s % 2 ? 1 : -1); // two families that cross: a woven tunnel
      const r = p.r * (s % 2 ? 1 : 1.07);
      return [p.x + Math.sin(a) * r, p.y + Math.cos(a) * r, p.z];
    };
    for (let i = 0; i < FINE; i += 1) {
      const past = i / FINE < cut;
      if (past && s % 3) continue;
      const ahead = clamp(spine[i].id / Math.max(1, world.gates.length - 1));
      const rgb = past ? blendRgb(color.neutral, color.good, seed * 0.6) : blendRgb(blendRgb(color.good, color.accent, ahead), color.focus, seed * 0.25);
      line(at(spine[i], i), at(spine[i + 1], i + 1), rgb, past ? 0.2 : 0.17, 0.014, 6, spine[i].id, seed + i * 0.026);
    }
  }
  const weak = world.towers.filter((t) => t.weak);
  for (let i = 1; i < weak.length; i += 1) {
    const [a, b] = [weak[i - 1], weak[i]];
    line([a.x, a.top, a.z], [b.x, b.top, b.z], color.average, 1, 0.08, 5);
  }
  const hues = world.gates.map((_, g) => blendRgb(color.good, color.accent, world.gates.length > 1 ? g / (world.gates.length - 1) : 1));
  world.gates.forEach((gate, g) => {
    const m = gate.step.metric;
    const [now, goal] = m ? [clamp(m.now / m.max), clamp(m.target / m.max)] : [0, 1];
    for (let i = 0; i < TICKS; i += 1) {
      const frac = (i + 0.5) / TICKS;
      const role = frac < now ? 1 : frac < goal ? 2 : 0;
      const [sin, cos] = [Math.sin(frac * TAU), Math.cos(frac * TAU)];
      const out = GATE_R + (role === 2 ? 1.3 : 0.85);
      const rgb = role === 2 ? color.accent : color.focus;
      const [from, to] = [[gate.x + sin * GATE_R, gate.y + cos * GATE_R, gate.z], [gate.x + sin * out, gate.y + cos * out, gate.z]];
      line(from, to, rgb, role === 1 ? 0.8 : 1, 0.06, 4, g, role + Math.min(0.999, frac));
      // Every tick is a bar seen from the front: it runs on into the tunnel.
      if (role) line(to, [to[0], to[1], gate.z - (role === 2 ? 9 : 6)], rgb, role === 2 ? 0.55 : 0.22, 0.035, 8, g, role + Math.min(0.999, frac));
    }
  });
  for (let i = 0; i < many(900); i += 1) {
    line([(noise(i + 0.1) - 0.5) * 220, FLOOR + 3 + noise(i + 0.2) ** 1.4 * 78, noise(i + 0.3) * 260], [0, 0, 0], color.neutral, 0.55, 0.05 + noise(i + 0.5) * 0.09, 7, 0, noise(i + 0.7));
  }

  // ----- points: towers first, then the lights of each gate, so that far gates need not be drawn
  const points = [];
  const point = (p, rgb, alpha, size, kind, bits = 0, seed = 0, from = [0, 0, 0], rise = 0) => points.push(...p, ...from, ...rgb, alpha, size, kind, bits, seed, rise);
  const halo = (i) => {
    const [a, r] = [noise(i + 0.15) * TAU, 11.4 + (noise(i + 0.45) + noise(i + 0.65) - 1) * 3.4];
    return [Math.sin(a) * r, Math.cos(a) * r, (noise(i + 0.85) - 0.5) * 9];
  };
  world.towers.forEach((t, k) => {
    const rgb = t.failed || t.total < 50 ? color.low : t.total < 60 ? color.average : t.total < 75 ? color.good : color.excellent;
    const bits = (t.weak ? 1 : 0) + (t.failed ? 2 : 0);
    line([t.x, FLOOR, t.z], [t.x, t.top, t.z], rgb, 0.8, 0.16, 3, bits);
    const count = many(clamp(14000 / world.towers.length, 120, 700));
    for (let i = 0; i < count; i += 1) {
      const id = k * 977 + i;
      const [a, r] = [noise(id + 0.25) * TAU, 0.28 + noise(id + 0.55) ** 2 * 0.62];
      point([t.x + Math.sin(a) * r, t.top, t.z + Math.cos(a) * r], rgb, 0.85, 0.07 + noise(id + 0.75) * 0.08, 0, bits, noise(id + 0.95), halo(id), noise(id + 0.35));
    }
    point([t.x, t.top, t.z], rgb, 1, 2.1, 1, bits);
  });
  const sun = world.finale;
  point([sun.x, sun.y - 3, sun.z - 60], color.accent, 0.7, 90, 3);
  const SPARKS = 46;
  const sparkAt = points.length / POINT_SIZE;
  for (let i = 0; i < SPARKS; i += 1) point([0, 0, 0], color.accent, 1, 0.3, 2);
  const still = points.length / POINT_SIZE;
  const groups = world.gates.map((gate, g) => {
    const shape = shapeFor(gate.step);
    const count = many(11000);
    const start = points.length / POINT_SIZE;
    for (let i = 0; i < count; i += 1) {
      const home = shape.at(i, count);
      const white = noise(i + 0.66) < 0.14 ? 1 : noise(i + 0.67) * 0.3;
      point(home, [white, 0, 0], 0.62, 0.045 + noise(i + 0.76) ** 3 * 0.12, 4, 0, noise(i + 0.96), shape.from ? shape.from(i, home) : cloud(i));
    }
    return { id: g, at: [gate.x, gate.y, gate.z], start, count, tint: hues[g], cold: shape.name === 'backlog' ? color.low : blendRgb(hues[g], color.good, 0.5), swirl: shape.swirl, spin: shape.spin, shape: shape.name };
  });
  const word = letters(`${Math.round(data.aim)}%`, many(20000), small ? 27 : 44);
  if (word) {
    const start = points.length / POINT_SIZE;
    word.forEach((home, i) => {
      const wide = cloud(i).map((v) => v * 1.9);
      point(home, [noise(i + 0.67) * 0.6, 0, 0], 1.25, 0.1 + noise(i + 0.76) ** 3 * 0.2, 4, 0, noise(i + 0.96), wide);
    });
    groups.push({ id: world.gates.length, at: [sun.x, sun.y, sun.z], start, count: word.length, tint: color.accent, cold: color.good, swirl: 0.7, spin: 0, shape: 'word' });
  }
  const pointData = new Float32Array(points);
  const lineCount = lines.length / LINE_SIZE;

  // ----- GPU
  const kit = {};
  let pointBuffer;
  let float = false;
  function setup() {
    float = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    Object.assign(kit, {
      line: compile(gl, LINE_VS, LINE_FS), point: compile(gl, POINT_VS, POINT_FS), sea: compile(gl, SEA_VS, POINT_FS),
      sky: compile(gl, SCREEN_VS, SKY_FS), down: compile(gl, SCREEN_VS, DOWN_FS), up: compile(gl, SCREEN_VS, UP_FS), final: compile(gl, SCREEN_VS, FINAL_FS),
    });
    const attribute = (program, name, size, stride, offset, divisor) => {
      const at = gl.getAttribLocation(program, name);
      if (at < 0) return;
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
      gl.vertexAttribDivisor(at, divisor);
    };
    const buffer = (values, usage) => {
      const id = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, id);
      gl.bufferData(gl.ARRAY_BUFFER, values, usage);
      return id;
    };
    const array = (program) => {
      program.vao = gl.createVertexArray();
      gl.bindVertexArray(program.vao);
      return program;
    };
    const quad = new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]);
    const { program } = array(kit.line);
    buffer(quad, gl.STATIC_DRAW);
    attribute(program, 'aCorner', 2, 2, 0, 0);
    buffer(new Float32Array(lines), gl.STATIC_DRAW);
    [['aA', 3, 0], ['aB', 3, 3], ['aColor', 4, 6], ['aMeta', 4, 10]].forEach(([n, s, o]) => attribute(program, n, s, LINE_SIZE, o, 1));
    array(kit.point);
    pointBuffer = buffer(pointData, gl.DYNAMIC_DRAW);
    [['aPos', 3, 0], ['aFrom', 3, 3], ['aColor', 4, 6], ['aMeta', 4, 10], ['aRise', 1, 14]].forEach(([n, s, o]) => attribute(kit.point.program, n, s, POINT_SIZE, o, 0));
    array(kit.sea);
    for (const name of ['sky', 'down', 'up', 'final']) {
      array(kit[name]);
      buffer(quad, gl.STATIC_DRAW);
      attribute(kit[name].program, 'aCorner', 2, 2, 0, 0);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 1);
  }
  try {
    setup();
  } catch (error) {
    console.warn('[path] the 3D path is unavailable:', error.message);
    return null;
  }
  // The picture, and five ever smaller copies of it for the glow.
  let layers = [];
  function targets() {
    layers.forEach((l) => { gl.deleteTexture(l.map); gl.deleteFramebuffer(l.buffer); });
    layers = Array.from({ length: 7 }, (_, i) => {
      const [w, h] = [Math.max(2, canvas.width >> i), Math.max(2, canvas.height >> i)];
      const map = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, map);
      if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
      return { w, h, map, buffer };
    });
    if (float && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      float = false;
      targets();
    }
  }

  // ----- camera: one pose per chapter, eased between them
  const DEEP = [0.1, 0.17, 0.62];
  const toneOf = (mark) => (mark < 50 ? color.low : mark < 60 ? color.average : mark < 75 ? color.good : color.excellent);
  let poses = [];
  const size = { w: 1, h: 1, dpr: 1, cap: small ? 1.75 : 2 };
  const narrow = () => size.w < 860;
  function pose(chapter) {
    const side = narrow() ? [0, 0.34] : [0.34, 0];
    const base = { yaw: 0, pitch: 0, weak: 0, back: 0, gate: -9, focus: 24 };
    if (chapter.kind === 'semester') {
      const n = world.nodes[chapter.at];
      const lean = chapter.at % 2 ? 1 : -1;
      // Always looking down on the path, however high the marks have taken it.
      const above = Math.max(6.2, ...world.nodes.slice(Math.max(0, chapter.at - 1), chapter.at + 2).map((m) => m.y + 5));
      return { ...base, p: [n.x * 0.5 + lean * 2.4, above, n.z + 23], yaw: -lean * 0.07, pitch: -0.06, shift: [0, narrow() ? 0.16 : 0], moodA: DEEP, moodB: toneOf(n.mean) };
    }
    if (chapter.kind === 'weak' || chapter.kind === 'backlog') {
      const back = chapter.kind === 'backlog';
      // From above and to the side, far enough back that every semester is in view.
      const span = -world.nodes[world.nodes.length - 1].z;
      const reach = 30 + span * (narrow() ? 0.72 : 0.3);
      return {
        ...base, p: [reach * (back ? -0.62 : 0.78), 14 + reach * (back ? 0.36 : 0.5), reach * (back ? 0.62 : 0.5) - span * (back ? 0.08 : 0.42)],
        yaw: back ? 0.66 : -0.86, pitch: back ? -0.36 : -0.42, shift: side.map((v) => v * 1.05), weak: back ? 0 : 1, back: back ? 1 : 0, focus: 58,
        moodA: back ? [0.36, 0.03, 0.2] : [0.26, 0.08, 0.5], moodB: back ? color.low : color.average,
      };
    }
    if (chapter.kind === 'gate') {
      const g = world.gates[chapter.at];
      return { ...base, p: [g.x, g.y + 0.3, g.z + (narrow() ? 27 : 17.5)], pitch: -0.01, shift: side, gate: chapter.at, focus: narrow() ? 27 : 17.5, moodA: blendRgb(DEEP, color.good, 0.25), moodB: hues[chapter.at] };
    }
    if (chapter.kind === 'finale') {
      return { ...base, p: [sun.x, sun.y - 1, sun.z + (narrow() ? 62 : 37)], shift: [0, narrow() ? 0.3 : 0.24], gate: world.gates.length, focus: narrow() ? 62 : 37, moodA: color.good, moodB: color.accent };
    }
    return { ...base, p: [0, 9.5, 31], pitch: -0.16, shift: [0, 0], moodA: DEEP, moodB: color.good, focus: 30 };
  }
  const HALO = [0, 9.5 - Math.sin(0.16) * 30, 31 - Math.cos(0.16) * 30];
  const PARTS = ['yaw', 'pitch', 'weak', 'back', 'gate', 'focus'];
  const LISTS = ['p', 'shift', 'moodA', 'moodB'];
  function blend(position) {
    const x = clamp(position, 0, poses.length - 1);
    const i = Math.min(poses.length - 2, Math.floor(x));
    if (i < 0) return poses[0];
    const t = mix(x - i, smooth(x - i), 0.75);
    const [a, b] = [poses[i], poses[i + 1]];
    const out = {};
    LISTS.forEach((key) => { out[key] = a[key].map((v, k) => mix(v, b[key][k], t)); });
    PARTS.forEach((key) => { out[key] = mix(a[key], b[key], t); });
    // From one gate to the next: line up with this ring first, go through its middle, then steer.
    if (a.gate >= 0 && b.gate >= 0) {
      const steer = smooth(clamp((t - 0.5) / 0.5));
      out.p[0] = mix(a.p[0], b.p[0], steer);
      out.p[1] = mix(a.p[1], b.p[1], steer);
      const cross = (a.p[2] - world.gates[a.gate].z) / (a.p[2] - b.p[2]); // `gate` is a half exactly inside the ring
      out.gate = a.gate + (t < cross ? (t / cross) * 0.5 : 0.5 + ((t - cross) / (1 - cross)) * 0.5);
      // In the ring the view is centred on it, so the tunnel closes round the whole screen.
      const inside = Math.exp(-(((out.gate - a.gate - 0.5) / 0.2) ** 2));
      out.shift = out.shift.map((v) => v * (1 - inside));
      out.roll = Math.sin(t * Math.PI) * 0.34 * (a.gate % 2 ? 1 : -1);
      return out;
    }
    if (a.gate < 0 && b.gate >= 0) out.gate = b.gate - 1.6 * (1 - t);
    // Bank a little when moving sideways.
    out.roll = clamp((b.p[0] - a.p[0]) * 0.03, -0.16, 0.16) * Math.sin(t * Math.PI);
    return out;
  }

  const state = { position: 0, target: 0, reveal: 0, core: 0, flash: 0, rush: 0, speed: 0, pointer: [0, 0], lean: [0, 0], offset: null };
  let view = null;
  function look(time) {
    const c = blend(state.position);
    const o = state.offset || { p: [0, 0, 0], pitch: 0 };
    const yaw = c.yaw + state.lean[0] * 0.06 + Math.sin(time * 0.21) * 0.008;
    const pitch = c.pitch + o.pitch + state.lean[1] * 0.04 + Math.sin(time * 0.27) * 0.006;
    const f = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const r0 = [Math.cos(yaw), 0, Math.sin(yaw)];
    const u0 = [r0[1] * f[2] - r0[2] * f[1], r0[2] * f[0] - r0[0] * f[2], r0[0] * f[1] - r0[1] * f[0]];
    const [cs, sn] = [Math.cos(c.roll || 0), Math.sin(c.roll || 0)];
    const warp = clamp(state.speed * 0.42 + state.rush);
    const focal = (narrow() ? 1.55 : 1.5) * (1 - 0.24 * warp); // speed widens the view
    const g = c.gate;
    const inside = g >= 0 ? g - Math.floor(g) : 0;
    const shock = clamp((inside - 0.47) / 0.36);
    const last = world.gates[Math.min(world.gates.length - 1, Math.max(0, Math.floor(g)))];
    view = {
      c: c.p.map((v, k) => v + o.p[k] + (k === 1 ? Math.sin(time * 0.4) * 0.12 : 0)), f,
      r: r0.map((v, k) => v * cs + u0[k] * sn), u: u0.map((v, k) => v * cs - r0[k] * sn),
      focal: [focal / (size.w / size.h), focal], shift: c.shift, weak: c.weak, back: c.back, gate: g, focus: c.focus, warp,
      moodA: c.moodA, moodB: c.moodB, shock: [shock * 1.25, shock > 0 ? (1 - shock) ** 1.5 : 0],
      flash: state.flash + (g >= 0 ? 0.55 * Math.exp(-(((inside - 0.5) / 0.045) ** 2)) : 0),
      ring: [last.x, last.z, inside * 70, g >= 0 && inside > 0.02 ? Math.sin(inside * Math.PI) : 0], tint: hues[Math.min(hues.length - 1, Math.max(0, Math.round(g)))],
    };
  }
  function project(x, y, z) {
    const d = [x - view.c[0], y - view.c[1], z - view.c[2]];
    const dot = (v) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
    const depth = dot(view.f);
    if (depth < 2) return null;
    return {
      x: ((dot(view.r) * view.focal[0]) / depth + view.shift[0] + 1) * 0.5 * size.w,
      y: (1 - (dot(view.u) * view.focal[1]) / depth - view.shift[1]) * 0.5 * size.h,
      depth,
    };
  }

  function use(program, time) {
    const u = program.uniforms;
    gl.useProgram(program.program);
    gl.bindVertexArray(program.vao);
    if (u.uC) gl.uniform3fv(u.uC, view.c);
    gl.uniform3fv(u.uR, view.r); gl.uniform3fv(u.uU, view.u); gl.uniform3fv(u.uF, view.f);
    gl.uniform2fv(u.uFocal, view.focal); gl.uniform2fv(u.uShift, view.shift); gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform3fv(u.uMoodA, view.moodA); gl.uniform3fv(u.uMoodB, view.moodB); gl.uniform3fv(u.uTint, view.tint); gl.uniform3fv(u.uHalo, HALO);
    gl.uniform2f(u.uPointer, state.lean[0], state.lean[1]);
    const values = { uTime: time, uReveal: state.reveal, uFar: far, uWeak: view.weak, uBack: view.back, uGate: view.gate, uWarp: view.warp, uFocus: view.focus, uCore: state.core, uMirror: 0 };
    for (const [name, value] of Object.entries(values)) if (u[name]) gl.uniform1f(u[name], value);
    return u;
  }
  function gather(u) {
    for (const g of groups) {
      const d = view.gate - g.id;
      if (d < -3.2 || d > 1.05) continue;
      gl.uniform1f(u.uId, g.id); gl.uniform1f(u.uSwirl, g.swirl); gl.uniform1f(u.uSpin, g.spin);
      gl.uniform3fv(u.uCenter, g.at); gl.uniform3fv(u.uTint, g.tint); gl.uniform3fv(u.uCold, g.cold);
      gl.drawArrays(gl.POINTS, g.start, d < -1.5 ? Math.round(g.count / 3) : g.count);
    }
  }
  const seaSize = small ? 120 : 230;
  function draw(time) {
    for (let i = 0; i < SPARKS; i += 1) pointData.set(spline(world.points, (i / SPARKS + time * 0.016) % 1), (sparkAt + i) * POINT_SIZE);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, sparkAt * POINT_SIZE * 4, pointData, sparkAt * POINT_SIZE, SPARKS * POINT_SIZE);

    const [picture] = layers;
    gl.bindFramebuffer(gl.FRAMEBUFFER, picture.buffer);
    gl.viewport(0, 0, picture.w, picture.h);
    gl.disable(gl.BLEND);
    use(kit.sky, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    let u = use(kit.sea, time);
    gl.uniform1f(u.uGrid, seaSize); gl.uniform1f(u.uCell, small ? 1.9 : 1.25); gl.uniform4fv(u.uRing, view.ring);
    gl.drawArrays(gl.POINTS, 0, seaSize * seaSize);
    for (const mirror of small ? [0] : [1, 0]) {
      u = use(kit.line, time);
      gl.uniform1f(u.uMirror, mirror);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lineCount);
      u = use(kit.point, time);
      gl.uniform1f(u.uMirror, mirror);
      gl.drawArrays(gl.POINTS, 0, still);
      if (!mirror) gather(u);
    }

    // The glow: shrink the picture step by step, then add the copies back up.
    const copy = (program, from, to, extra) => {
      gl.useProgram(program.program);
      gl.bindVertexArray(program.vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.map);
      gl.uniform2f(program.uniforms.uStep, 1 / from.w, 1 / from.h);
      extra(program.uniforms);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.BLEND);
    for (let i = 1; i < layers.length; i += 1) copy(kit.down, layers[i - 1], layers[i], (n) => gl.uniform1f(n.uFirst, i === 1 ? 1 : 0));
    gl.enable(gl.BLEND);
    for (let i = layers.length - 1; i > 1; i -= 1) copy(kit.up, layers[i], layers[i - 1], (n) => gl.uniform1f(n.uGain, 0.82));

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(kit.final.program);
    gl.bindVertexArray(kit.final.vao);
    const n = kit.final.uniforms;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, layers[1].map);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture.map);
    gl.uniform1i(n.uMap, 0); gl.uniform1i(n.uGlow, 1);
    gl.uniform2f(n.uCenter2, 0.5 + view.shift[0] * 0.5, 0.5 + view.shift[1] * 0.5); gl.uniform2f(n.uSize2, canvas.width, canvas.height);
    gl.uniform3fv(n.uBg, color.bg); gl.uniform2fv(n.uShock, view.shock);
    gl.uniform1f(n.uSpeed, view.warp); gl.uniform1f(n.uFlash, view.flash); gl.uniform1f(n.uTime, time); gl.uniform1f(n.uTaps, small ? 6 : 9);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  // ----- loop: runs only while on screen, and lowers its resolution when frames get slow
  let frame = 0;
  let before = 0;
  let clock = 0;
  let slow = 0;
  let pace = 16;
  let trial = null; // { cap, pace, frames }: the resolution was lowered, did that help?
  let settled = false;
  function watch(ms) {
    pace += (ms - pace) * 0.06;
    if (settled) return;
    if (trial) {
      trial.frames += 1;
      if (trial.frames < 70) return;
      // A screen or browser that is capped at 30 frames stays there: give the sharpness back.
      if (pace > trial.pace * 0.88) {
        size.cap = trial.cap;
        settled = true;
        api.resize();
      }
      trial = null;
      return;
    }
    slow = ms > 22 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 24 && size.cap > 0.75) {
      trial = { cap: size.cap, pace, frames: 0 };
      size.cap = Math.max(0.75, Math.min(size.cap, window.devicePixelRatio || 1) - 0.25);
      slow = 0;
      api.resize();
    }
  }
  let running = false;
  const api = {
    world, project, onFrame: null,
    setChapters(list) { api.chapters = list; poses = list.map(pose); },
    setPosition(value, jump = false) {
      state.target = value;
      if (jump) state.position = value;
    },
    setReveal(value) { state.reveal = value; },
    /** For the opening: the halo falls into its middle (0..1), a flash, and a sense of speed. */
    setOpening({ core = 0, flash = 0, rush = 0 } = {}) { Object.assign(state, { core, flash, rush }); },
    /** Extra camera move on top of the chapter pose, for the opening flight. */
    setOffset(offset) { state.offset = offset; },
    setPointer(x, y) { state.pointer = [x, y]; },
    get position() { return state.position; },
    get view() { return view; },
    get stats() { return { width: canvas.width, height: canvas.height, cap: size.cap, lines: lineCount, points: pointData.length / POINT_SIZE, float, shapes: groups.map((g) => g.shape) }; },
    resize() {
      const box = canvas.getBoundingClientRect();
      size.w = Math.max(1, box.width);
      size.h = Math.max(1, box.height);
      size.dpr = Math.min(window.devicePixelRatio || 1, size.cap);
      const [w, h] = [Math.round(size.w * size.dpr), Math.round(size.h * size.dpr)];
      if (w !== canvas.width || h !== canvas.height || !layers.length) {
        canvas.width = w;
        canvas.height = h;
        targets();
      }
      if (api.chapters) poses = api.chapters.map(pose);
    },
    step(ms) {
      const dt = Math.max(0.001, Math.min(0.05, ms / 1000));
      clock += dt;
      const was = state.position;
      state.position += (state.target - state.position) * (1 - Math.exp(-dt * 4.6));
      state.speed += (Math.min(3, Math.abs(state.position - was) / dt) - state.speed) * (1 - Math.exp(-dt * 7));
      state.lean = state.lean.map((v, k) => v + (state.pointer[k] - v) * (1 - Math.exp(-dt * 3.4)));
      look(clock);
      draw(clock);
      if (api.onFrame) api.onFrame(project, view);
    },
    start() {
      if (running) return;
      running = true;
      before = performance.now();
      const loop = (now) => {
        if (!running) return;
        frame = requestAnimationFrame(loop);
        const ms = now - before;
        before = now;
        if (ms < 200) watch(ms);
        api.step(ms);
      };
      frame = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
    destroy() {
      api.stop();
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    },
  };
  return api;
}
