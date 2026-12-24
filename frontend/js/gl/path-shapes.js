// path-shapes.js
// What each step of the plan looks like when the lights gather around its gate. Pure geometry:
// shapeFor(step) returns { at(i, n), swirl, spin }, where at() gives a light's place relative to the
// middle of the gate. Everything stays outside `INNER`, because the number stands in the middle.

const TAU = Math.PI * 2;
const INNER = 7.3;

/** Repeatable 0..1 noise, so the same record always gives the same place. */
export function noise(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const ring = (angle, radius, z) => [Math.sin(angle) * radius, Math.cos(angle) * radius, z];
const jitter = (p, i, size) => p.map((v, k) => v + (noise(i * 3.7 + k * 17.3) - 0.5) * size);

const SHAPES = {
  // A lecture hall: 40 classes round the ring, five rows deep.
  attendance: { spin: 0.02, at(i) {
    const seat = i % 200;
    const row = seat % 5;
    return jitter(ring(((Math.floor(seat / 5) + 0.5) / 40) * TAU, INNER + 0.2 + row * 0.72, -row * 1.15), i, 0.34);
  } },
  // Hours: arms winding outwards like the hands of a clock over a day.
  hours: { spin: 0.12, at(i, n) {
    const u = (i / n) ** 0.8;
    const arm = i % 4;
    return jitter(ring((arm / 4) * TAU + u * 5.2, INNER + u * 3.6, -u * 7 + 1), i, 0.16 + u * 0.34);
  } },
  // A subject not cleared: a broken ring. Whole pieces fly in and lock together.
  backlog: { spin: 0, swirl: 0, at(i) {
    const piece = i % 15;
    const [u, v, w] = [noise(i + 0.11), noise(i + 0.37), noise(i + 0.71)];
    const edge = noise(i + 0.93) < 0.5;                       // half of the lights draw the edges
    const a = (piece + 0.07 + (edge && u < 0.5 ? Math.round(v) : v) * 0.86) / 15;
    const r = INNER + (edge && u >= 0.5 ? Math.round(w) : w) * (1.5 + noise(piece + 4) * 1.5);
    return ring(a * TAU, r, (noise(i + 0.53) - 0.5) * 1.6);
  }, from(i, home) {
    const piece = i % 15;
    const away = 7 + noise(piece + 0.2) * 13;
    const a = ((piece + 0.5) / 15) * TAU + (noise(piece + 0.6) - 0.5);
    const turn = (noise(piece + 0.4) - 0.5) * 3;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return [home[0] * c - home[2] * s + Math.sin(a) * away, home[1] + Math.cos(a) * away, home[0] * s * 0.6 + home[2] * c + (noise(piece + 0.8) - 0.6) * 26];
  } },
  // Mathematics: one unbroken curve wound around a torus.
  mathematics: { spin: 0.07, at(i, n) {
    const t = (i / n) * TAU;
    const strand = (i % 3) * 0.09;
    const r = 8.75 + (1.45 + strand) * Math.cos(11 * t);
    return jitter(ring(3 * t, r, (1.9 + strand) * Math.sin(11 * t) - 1), i, 0.08);
  } },
  // Programming: open cubes, lined up like cells in memory.
  programming: { spin: 0.04, at(i) {
    const cube = i % 26;
    const half = 0.42 + noise(cube + 0.5) * 0.52;
    const axis = Math.floor(noise(i + 0.21) * 3);
    const corner = [0, 1, 2].map((k) => (k === axis ? noise(i + 0.67) * 2 - 1 : noise(i * 1.3 + k * 5.1) < 0.5 ? -1 : 1) * half);
    const angle = (cube / 26) * TAU;
    const [x, y, z] = ring(angle, 8.7 + (cube % 2) * 0.9, -(cube % 3) * 1.5);
    return [x + corner[0] * Math.cos(angle) + corner[1] * Math.sin(angle), y + corner[1] * Math.cos(angle) - corner[0] * Math.sin(angle), z + corner[2]];
  } },
  // Reading subjects: the open pages of a book, all the way round.
  pages: { spin: 0.05, at(i) {
    const page = i % 44;
    const [u, v] = [noise(i + 0.31), noise(i + 0.77)];
    const lines = Math.round(v * 9) / 9;
    const bend = Math.sin(u * 2.4) * 0.16;
    return ring((page / 44) * TAU + bend, INNER + u * 3.1, 0.6 - lines * 4.4);
  } },
  // Something to hand in: sheets of paper in orbit.
  assignment: { spin: 0.1, at(i) {
    const sheet = i % 46;
    const [a, b, c] = [noise(sheet + 0.13) * TAU, noise(sheet + 0.43) * TAU, noise(sheet + 0.83) * 1.6 - 0.8];
    const line = Math.floor(noise(i + 0.19) * 7);
    const u = (noise(i + 0.57) - 0.5) * 1.15;
    const [x0, y0] = line < 5 ? [u * (line === 4 ? 0.55 : 1), 0.62 - line * 0.3] : [line === 5 ? -0.62 : 0.62, u * 1.45];
    const [x, y, z] = ring(a, 8.7 + (noise(sheet + 0.29) - 0.5) * 2.4, (noise(sheet + 0.61) - 0.6) * 7);
    return [x + x0 * Math.cos(b), y + y0 * Math.cos(c), z + x0 * Math.sin(b) + y0 * Math.sin(c)];
  } },
  // What is coming: a drop on water, in ripples.
  ripple: { spin: 0.03, at(i, n) {
    const u = Math.floor((i / n) * 9) / 9;
    return jitter(ring(noise(i + 0.47) * TAU, INNER + u * 3.4, Math.cos(u * 14) * 1.5 - u * 2), i, 0.1);
  } },
  // Internals: marks stacked test by test.
  stack: { spin: 0.05, at(i) {
    const level = i % 6;
    return jitter(ring(noise(i + 0.47) * TAU, INNER + 0.3 + level * 0.42, 1.5 - level * 1.9), i, 0.12 + (i % 11 === 0 ? 0.9 : 0));
  } },
  // Aim higher: a double helix, climbing round the ring.
  helix: { spin: 0.08, at(i, n) {
    const t = (i / n) * TAU;
    const rung = i % 5 === 0;
    const step = Math.floor((t / TAU) * 90) / 90 * TAU;
    const [angle, side] = rung ? [step, noise(i + 0.3) * 2 - 1] : [t, i % 2 ? 1 : -1];
    return jitter(ring(angle, 8.7 + side * 1.35 * Math.cos(angle * 9), side * 1.5 * Math.sin(angle * 9) - 1), i, 0.07);
  } },
  // The checkpoint: a corona.
  corona: { spin: 0.03, at(i) {
    const ray = i % 150;
    const u = noise(i + 0.59) ** 1.7;
    const long = 0.7 + noise(ray + 0.71) ** 2 * 4.6;
    return jitter(ring((ray / 150) * TAU, INNER - 0.1 + u * long, -u * long * 0.8), i, 0.05);
  } },
};

export function shapeFor(step) {
  const text = `${step.key || ''} ${step.title}`;
  const name = {
    attendance: 'attendance', hours: 'hours', backlog: 'backlog', assignment: 'assignment', upcoming: 'ripple',
    exam_gap: 'ripple', exam: 'ripple', internals: 'stack', checkpoint: 'corona',
    stretch: 'helix', area: /math/i.test(text) ? 'mathematics' : /program/i.test(text) ? 'programming' : 'pages',
  }[step.kind] || 'ripple';
  return { name, swirl: 1, ...SHAPES[name] };
}

/** Where a light waits before its gate forms: a loose cloud, wider than the gate. */
export function cloud(i) {
  const angle = noise(i + 0.17) * TAU;
  return ring(angle, 9 + noise(i + 0.41) ** 0.7 * 24, (noise(i + 0.87) - 0.62) * 40);
}

/** Places on the letters of `text`, from a canvas; null when it cannot be drawn. */
export function letters(text, count, width) {
  const paper = document.createElement('canvas');
  paper.width = 640;
  paper.height = 260;
  const pen = paper.getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  pen.font = '900 230px Archivo, "Arial Black", sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text, 320, 136, 620);
  const pixels = pen.getImageData(0, 0, 640, 260).data;
  const inside = [];
  for (let y = 0; y < 260; y += 2) for (let x = 0; x < 640; x += 2) if (pixels[(y * 640 + x) * 4 + 3] > 128) inside.push([x, y]);
  if (!inside.length) return null;
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = inside[Math.floor(noise(i + 0.23) * inside.length)];
    return [((x - 320 + noise(i + 0.5) * 2) / 640) * width, -((y - 130 + noise(i + 0.8) * 2) / 640) * width, (noise(i + 0.35) - 0.5) * 1.6];
  });
}
