// One student, sixteen weeks, two endings.
// Everything on screen is a pure function of the scroll position, so it can be
// scrubbed in both directions and is always right after a refresh or a resize.

import { gsap, reducedMotion, token, clamp, el, $, $$ } from '../core/env.js';
import { splitLines } from '../core/reveal.js';
import { createThreadScene, pointAt, bandPoint, signalsAt, mix3, smooth, BANDS } from '../gl/thread-scene.js';

const ACTS = [0, 0.12, 0.28, 0.49, 0.67, 0.87]; // where each piece of copy takes over
const span = (p, a, b) => clamp((p - a) / (b - a));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const REASONS = [
  { text: 'Internals 46%', at: [0.75, 0.72, 0.4] },
  { text: 'Study 1.5 h a day', at: [1.15, 0.1, 0.4] },
  { text: 'Previous marks 58%', at: [0.7, -0.52, 0.4] },
];
const STEPS = [
  { week: 5, text: 'Attendance back over 75%' },
  { week: 6.6, text: 'Internals 46 → 60' },
  { week: 8.4, text: '3 focused hours a day' },
  { week: 10.4, text: 'Clear the backlog' },
];

/** How far each line has been drawn, and which week the student is in. */
function progressAt(p) {
  const start = span(p, 0.045, 0.27);
  const aloneOut = smooth(span(p, 0.29, 0.455));
  const rewind = smooth(span(p, 0.475, 0.545));
  const last = smooth(span(p, 0.875, 0.935));
  const alone = p < 0.6 ? aloneOut * (1 - rewind) : last;
  const helped = span(p, 0.675, 0.862);
  let branch = 'start';
  let week = 1 + start * 3;
  if (p >= 0.29 && p < 0.545) { branch = 'alone'; week = 4 + alone * 12; }
  if (p >= 0.545) { branch = 'helped'; week = 4 + helped * 12; }
  return { start, alone, helped, branch, week };
}

// Camera: each key says where to stand and look; positions between keys are blended.
const CAMERA = [
  { at: 0, view: (h, w) => ({ eye: [-9.2, 1.9, w ? 3.2 : 4.6], target: pointAt('start', 1), roll: 0 }) },
  { at: 0.07, view: (h) => ({ eye: add(h, [-1.5, 0.75, 3.7]), target: h, roll: 0.02 }) },
  { at: 0.25, view: (h) => ({ eye: add(h, [-0.9, 0.7, 4.3]), target: add(h, [0.2, 0, 0]), roll: -0.02 }) },
  { at: 0.36, view: (h) => ({ eye: add(h, [-3.4, 2.5, 6.6]), target: add(h, [0.2, 0.3, 0]), roll: -0.08 }) },
  { at: 0.455, view: (h) => ({ eye: add(h, [-0.7, 1.5, 4.0]), target: h, roll: -0.05 }) },
  { at: 0.51, view: () => ({ eye: [0.5, 2.6, 12.5], target: [0, 0, 0], roll: 0.03 }) },
  { at: 0.57, view: () => ({ eye: add(pointAt('helped', 4), [0.7, 0.35, 3.9]), target: add(pointAt('helped', 4), [0.45, 0, 0]), roll: 0 }) },
  { at: 0.66, view: () => ({ eye: add(pointAt('helped', 4), [-0.4, 0.2, 3.7]), target: add(pointAt('helped', 4), [0.45, 0, 0]), roll: 0 }) },
  { at: 0.73, view: (h) => ({ eye: add(h, [-2.3, -0.5, 5.0]), target: add(h, [-0.2, 0.1, 0]), roll: 0.05 }) },
  { at: 0.85, view: (h) => ({ eye: add(h, [-3.6, -1.1, 6.4]), target: add(h, [-0.7, 0, 0]), roll: 0.06 }) },
  { at: 0.95, view: (h, w) => ({ eye: [w ? 0.4 : 1.2, 1.4, w ? 20.5 : 20], target: [w ? 1.6 : 0.8, -0.2, 0], roll: 0 }) },
  { at: 1, view: (h, w) => ({ eye: [w ? 2.6 : 1.6, 1.0, w ? 19.4 : 19], target: [w ? 1.6 : 0.8, -0.2, 0], roll: 0 }) },
];

function cameraAt(p, head, wide) {
  let i = 0;
  while (i < CAMERA.length - 2 && p > CAMERA[i + 1].at) i += 1;
  const a = CAMERA[i].view(head, wide);
  const b = CAMERA[i + 1].view(head, wide);
  const t = smooth(span(p, CAMERA[i].at, CAMERA[i + 1].at));
  return { eye: mix3(a.eye, b.eye, t), target: mix3(a.target, b.target, t), roll: a.roll + (b.roll - a.roll) * t };
}

export function initSemester(stage) {
  const section = $('#semester');
  if (!section) return;
  const pin = $('.semester__pin', section);
  const canvas = $('#thread');
  const acts = $$('.act', section);
  const hud = $('.vitals', section);
  const tags = $('.semester__tags', section);
  const out = Object.fromEntries($$('[data-vital]', hud).map((node) => [node.dataset.vital, node]));

  if (reducedMotion) {
    // No pinning and no camera: the six pieces of copy read as a plain list.
    section.classList.add('is-static');
    return;
  }

  let scene = null;
  try {
    scene = createThreadScene(canvas, {
      colors: { low: token('--low'), average: token('--average'), good: token('--good'), excellent: token('--excellent') },
      maxDpr: 1.75,
      crowd: window.innerWidth < 720 ? 130 : 240,
      dust: window.innerWidth < 720 ? 350 : 900,
    });
  } catch (error) {
    console.warn('[semester] 3D scene unavailable, continuing with the text only:', error);
  }
  if (!scene) section.classList.add('no-scene');

  // -------------------------------------------------------------- pinned labels
  const make = (cls, text) => {
    const node = el('span', { class: `tag ${cls}` }, [el('i'), el('b', { text })]);
    tags.append(node);
    return node;
  };
  const reasonTags = REASONS.map((r) => make('tag--reason', r.text));
  const stepTags = STEPS.map((s) => make('tag--step', s.text));
  const endAlone = make('tag--end tag--low', 'Nobody noticed');
  const endHelped = make('tag--end tag--good', 'Noticed in week 4');
  const bandTags = ['Low', 'Average', 'Good', 'Excellent'].map((name) => make('tag--band', name));
  const sizes = new Map();

  // -------------------------------------------------------------- copy
  const parts = acts.map((act) => {
    const split = splitLines($('.act__title', act));
    return { lines: split ? split.lines : [$('.act__title', act)], rest: [$('.act__no', act), $('.act__text', act)] };
  });
  let current = 0;
  function show(index) {
    if (index === current) return;
    const direction = index > current ? 1 : -1;
    const from = parts[current];
    const to = parts[index];
    const leaving = acts[current];
    current = index;
    acts.forEach((act, i) => { if (act !== leaving && i !== index) act.classList.remove('is-active'); });
    gsap.killTweensOf(parts.flatMap((part) => [...part.lines, ...part.rest]));
    gsap.to(from.lines, { yPercent: -112 * direction, duration: 0.5, ease: 'expo.in', stagger: 0.04 });
    gsap.to(from.rest, { opacity: 0, y: -16 * direction, duration: 0.36, ease: 'power2.in', onComplete: () => leaving !== acts[current] && leaving.classList.remove('is-active') });
    acts[index].classList.add('is-active');
    gsap.fromTo(to.lines, { yPercent: 112 * direction, rotateX: -50 * direction }, { yPercent: 0, rotateX: 0, transformPerspective: 900, duration: 1.05, ease: 'expo.out', stagger: 0.08, delay: 0.28 });
    gsap.fromTo(to.rest, { opacity: 0, y: 20 * direction }, { opacity: 1, y: 0, duration: 0.85, ease: 'expo.out', stagger: 0.07, delay: 0.44 });
  }

  // -------------------------------------------------------------- write only what changed
  const written = new WeakMap();
  function write(node, key, value) {
    let seen = written.get(node);
    if (!seen) written.set(node, (seen = {}));
    if (seen[key] === value) return;
    seen[key] = value;
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('data-')) node.setAttribute(key, value);
    else node.style[key] = value;
  }
  function pinTag(node, world, alpha, dx = 0, dy = 0, centre = false) {
    const at = alpha > 0.01 && scene ? scene.project(world) : null;
    write(node, 'opacity', at ? alpha.toFixed(2) : '0.00');
    if (!at) return;
    const size = sizes.get(node) || { w: 0, h: 0 };
    const x = clamp(at.x + dx - (centre ? size.w / 2 : 0), 12, Math.max(12, view.w - size.w - 12));
    write(node, 'transform', `translate3d(${x.toFixed(1)}px, ${(at.y + dy - size.h / 2).toFixed(1)}px, 0)`);
  }

  // -------------------------------------------------------------- layout
  const view = { top: 0, length: 1, w: 1, h: 1, wide: true };
  function measure() {
    view.top = section.getBoundingClientRect().top + window.scrollY;
    view.w = pin.clientWidth;
    view.h = pin.clientHeight;
    view.length = Math.max(1, section.offsetHeight - view.h);
    // Same query as the stacked layout in semester.css.
    view.wide = !window.matchMedia('(max-width: 720px), (max-aspect-ratio: 1/1)').matches;
    for (const node of tags.children) sizes.set(node, { w: node.offsetWidth, h: node.offsetHeight });
    if (scene) scene.resize();
  }
  measure();
  window.addEventListener('resize', measure);
  window.ScrollTrigger.addEventListener('refresh', measure);
  if (document.fonts) document.fonts.ready.then(measure);

  // -------------------------------------------------------------- frame
  let shown = 0; // eased copy of the scroll progress: gives the camera some weight
  let covered = false;
  function frame(time, delta) {
    const y = window.scrollY;
    const near = y > view.top - view.h && y < view.top + view.length + view.h;
    // While this scene fills the screen, the cohort behind it cannot be seen: let it rest.
    const covers = scene !== null && y > view.top + 4 && y < view.top + view.length - 4;
    if (covers !== covered) {
      covered = covers;
      if (covers) stage.field.stop(); else stage.field.start();
    }
    if (!near) return;

    const goal = clamp((y - view.top) / view.length);
    const gap = goal - shown;
    shown = Math.abs(gap) > 0.25 || Math.abs(gap) < 0.00004 ? goal : shown + gap * (1 - Math.exp(-Math.min(delta, 60) * 0.009));
    const p = shown;

    let index = 0;
    for (let i = 0; i < ACTS.length; i += 1) if (p >= ACTS[i]) index = i;
    show(index);

    const s = progressAt(p);
    const vitals = signalsAt(s.branch, s.week);
    write(out.week, 'text', String(Math.min(16, Math.floor(s.week + 0.001))).padStart(2, '0'));
    write(out.attendance, 'text', `${Math.round(vitals.attendance)}%`);
    write(out.internal, 'text', `${Math.round(vitals.internal_score)}%`);
    write(out.hours, 'text', `${(Math.round(vitals.study_hours * 2) / 2).toFixed(1)} h`);
    write(out.backlogs, 'text', String(vitals.backlogs));
    write(out.outcome, 'text', vitals.outcome);
    write(out.sure, 'text', `${vitals.sure}% sure`);
    write(hud, 'data-outcome', vitals.outcome);
    write(hud, 'opacity', smooth(span(p, 0.03, 0.07)).toFixed(2));
    if (!scene) return;

    const head = pointAt(s.branch, s.week);
    const cam = cameraAt(p, head, view.wide);
    const wideView = smooth(span(p, 0.87, 0.94));
    const flagged = span(p, 0.555, 0.6) * (1 - span(p, 0.66, 0.7));
    const wave = (time * 0.55) % 1;
    const score = scene.scoreAt(s.branch, s.week);
    const fork = pointAt('helped', 4);

    const dots = [{ p: head, size: 0.36 + 0.03 * Math.sin(time * 3), color: score, alpha: 1 }];
    if (flagged > 0.01) {
      dots.push({ p: fork, size: 0.3 + wave * 1.5, color: 80, alpha: flagged * (1 - wave) * 0.9, ring: true });
      dots.push({ p: fork, size: 0.3 + ((wave + 0.5) % 1) * 1.5, color: 80, alpha: flagged * (1 - ((wave + 0.5) % 1)) * 0.9, ring: true });
    }
    STEPS.forEach((step, i) => {
      const lit = smooth(span(s.week, step.week - 0.15, step.week + 0.35));
      const at = pointAt('helped', step.week);
      if (s.branch === 'helped' && lit > 0) {
        dots.push({ p: at, size: 0.3 * lit, color: 78, alpha: lit * 0.9 });
        dots.push({ p: at, size: 0.42 + 0.5 * (1 - lit), color: 78, alpha: 0.35 * lit, ring: true });
      }
      const passed = span(s.week, step.week + 1.9, step.week + 2.7);
      pinTag(stepTags[i], at, s.branch === 'helped' ? lit * (1 - passed) * (1 - wideView) : 0, 22, i % 2 ? 40 : -40);
    });
    if (wideView > 0) dots.push({ p: pointAt('alone', 4 + 12 * s.alone), size: 0.34, color: 34, alpha: wideView });

    scene.render({
      ...cam,
      fov: 42,
      shift: view.wide ? [0.3 + 0.04 * wideView, 0.02 + 0.12 * wideView] : [0, 0.3],
      start: s.start,
      alone: s.alone,
      helped: s.helped,
      aloneAlpha: p < 0.6 ? 1 : 0.85,
      crowd: 0.55 + 0.45 * smooth(span(p, 0, 0.06)),
      crowdHead: 1.05,
      tint: 0.25 + 0.5 * wideView,
      rules: smooth(span(p, 0.1, 0.2)) * 0.9,
      dots,
    }, time);

    REASONS.forEach((reason, i) => {
      const t = smooth(span(p, 0.565 + i * 0.022, 0.595 + i * 0.022)) * (1 - span(p, 0.65, 0.675));
      pinTag(reasonTags[i], add(fork, view.wide ? reason.at : [reason.at[0] * 0.5, reason.at[1], reason.at[2]]), t);
    });
    pinTag(endHelped, pointAt('helped', 16), smooth(span(p, 0.92, 0.95)), 0, -40, true);
    pinTag(endAlone, pointAt('alone', 16), smooth(span(p, 0.92, 0.95)), 0, 40, true);
    // Each band is named just above the line where it begins; Low just under the first one.
    [BANDS[0], ...BANDS].forEach((score, i) => pinTag(bandTags[i], bandPoint(score, 5.4), wideView * 0.9, 0, i ? -11 : 13));
  }
  gsap.ticker.add(frame);
}
