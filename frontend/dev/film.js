// The film. seek(t) puts every layer in its state at t seconds; dev/render-film.mjs
// steps through it with a virtual clock, so every frame is exact.
//
// The cut follows a 120 bpm grid: one beat is 0.5 s, one bar is 2 s, the drop is at 32 s.
// The student story is one timeline. Other chapters are timelines of their own, spliced into it (SPLICES):
// the story freezes while they play and then carries on.
//
// Everything shown as a feature exists on the site (tests/test_film_claims.py walks through it);
// what does not exist yet is only in the last chapter, labelled as planned.

import { createThreadScene, pointAt, signalsAt, mix3, smooth } from '../js/gl/thread-scene.js';
import { createCohortField } from '../js/gl/cohort-field.js';

const { gsap } = window;
await Promise.all(['800 100px Archivo', '600 40px Archivo', '500 30px "JetBrains Mono"', 'italic 400 100px "Instrument Serif"'].map((f) => document.fonts.load(f)));
const END = 68; // length of the student story
gsap.config({ force3D: false }); // keeps scaled type and tiles sharp
const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const span = (t, a, b) => clamp((t - a) / (b - a));
const k = (t, a, b) => smooth(span(t, a, b));
const add = (a, b) => a.map((v, i) => v + b[i]);
const keys = (t, list) => {
  if (t <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i += 1) if (t <= list[i][0]) return list[i - 1][1] + (list[i][1] - list[i - 1][1]) * smooth(span(t, list[i - 1][0], list[i][0]));
  return list[list.length - 1][1];
};
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const colors = { low: css('--low'), average: css('--average'), good: css('--good'), excellent: css('--excellent') };

const story = gsap.timeline({ paused: true });
const chapter = (at, length) => ({ at, length, tl: gsap.timeline({ paused: true }) });
const model = chapter(38, 16);
const desk = chapter(55, 10);
const college = chapter(55, 8);
const next = chapter(55, 10);
const SPLICES = [model, desk, college, next];
export const DURATION = END + SPLICES.reduce((sum, c) => sum + c.length, 0);
let tl = story; // the timeline the helpers below write to
let copy = $('#copy'); // where the helpers put their nodes

/** Lines of type that rise out of a mask at `from` and leave through the top at `to`. */
function say(cls, lines, from, to, { gap = 0.08, hard = false } = {}) {
  const p = document.createElement('p');
  p.className = `say display ${cls}`;
  p.innerHTML = lines.map((l) => `<span class="ln"><span>${l}</span></span>`).join('');
  copy.append(p);
  const inner = p.querySelectorAll('.ln > span');
  tl.set(p, { visibility: 'visible' }, from);
  tl.fromTo(inner, { yPercent: 125, rotate: 3 }, { yPercent: 0, rotate: 0, duration: 0.8, ease: 'expo.out', stagger: gap }, from);
  if (hard) tl.set(p, { visibility: 'hidden' }, to);
  else {
    tl.to(inner, { yPercent: -125, duration: 0.36, ease: 'expo.in', stagger: 0.03 }, to - 0.4);
    tl.set(p, { visibility: 'hidden' }, to + 0.1);
  }
  return p;
}
/** A word that lands on a beat: too wide and too big, then snaps to size. */
function slam(node, at, from = {}) {
  tl.set(node, { visibility: 'visible' }, at);
  tl.fromTo(node.firstElementChild || node, { scale: 1.5, fontStretch: '125%', ...from }, { scale: 1, fontStretch: '66%', duration: 0.42, ease: 'expo.out' }, at);
}
function flash(at, color = '#fff', peak = 0.8, length = 0.5) {
  tl.set('#flash', { background: color }, at);
  tl.fromTo('#flash', { opacity: peak }, { opacity: 0, duration: length, ease: 'power2.out', immediateRender: false }, at);
}

// ------------------------------------------------------------------ copy
say('mid centre s', ['This is <em class="serif">one</em> student.'], 1, 4).style.top = '74%';
say('mid', ['And this is', '<em class="serif">everyone.</em>'], 6, 8.6);
say('mid', ['From up here,', 'they all look', '<em class="serif">fine.</em>'], 9, 11.9);

say('top s', ['A few missed classes.'], 14, 15.6);
say('top s', ['One bad internal.'], 15.6, 17.1);
say('top s', ['One backlog.'], 17.1, 18.5);
say('top', ['Nobody', '<em class="serif">notices.</em>'], 19.5, 23.4);
say('top s', ['Not in week eight.'], 23.5, 24.6);
say('top s', ['Not in week twelve.'], 24.6, 25.8);
const low = say('xl mid centre', ['<span class="red">Low.</span>'], 26, 28, { hard: true });
flash(26, '#ff5a4f', 0.75, 0.7);
tl.fromTo(low, { scale: 1.35 }, { scale: 1, duration: 0.5, ease: 'expo.out' }, 26);

say('mid centre', ['What if someone knew', 'in <em class="serif">week four?</em>'], 28.2, 30.3);

// the drop
const logo = document.createElement('div');
logo.className = 'logo';
logo.innerHTML = '<b class="display">StudyPath<em class="serif">AI</em></b>';
copy.append(logo);
slam(logo, 32, { scale: 2.1 });
flash(32, '#c8ff4d', 0.95, 0.8);
tl.to(logo.firstElementChild, { letterSpacing: '0.02em', duration: 1.4, ease: 'none' }, 32.42);
tl.set(logo, { visibility: 'hidden' }, 34);

// eight signals, one per beat
const w4 = signalsAt('start', 4);
[['Attendance', `${w4.attendance}%`], ['Previous marks', '58%'], ['Study hours', `${w4.study_hours} h a day`], ['Assignments', `${w4.assignment_score}%`],
  ['Internals', `${w4.internal_score}%`], ['Backlogs', `${w4.backlogs}`], ['Weak subject', 'Maths'], ['Learns by', 'Practice']].forEach(([name, value], i) => {
  const node = document.createElement('div');
  node.className = `beat${i % 2 ? ' inv' : ''}`;
  node.innerHTML = `<b class="display">${name}</b><i>${value}</i>`;
  copy.append(node);
  const at = 34 + i * 0.5;
  const word = node.querySelector('b');
  word.style.fontSize = `${Math.min(330, (330 * 1700) / word.offsetWidth)}px`;
  tl.set(node, { visibility: 'visible' }, at);
  tl.fromTo(node.querySelector('b'), { x: 240, fontStretch: '118%' }, { x: 0, fontStretch: '66%', duration: 0.36, ease: 'expo.out' }, at);
  tl.fromTo(node.querySelector('i'), { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, ease: 'expo.out' }, at + 0.06);
  tl.set(node, { visibility: 'hidden' }, at + 0.5);
});

function bars(rows, from, to) {
  const ul = document.createElement('ul');
  ul.className = 'bars';
  ul.innerHTML = rows.map(([name, share, text, c]) => `<li style="--c:var(--${c})">${name}<span><u data-s="${share}"></u></span><em>${text}</em></li>`).join('');
  copy.append(ul);
  tl.set(ul, { visibility: 'visible' }, from);
  tl.fromTo(ul.children, { y: 70, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'expo.out', stagger: 0.09 }, from);
  ul.querySelectorAll('u').forEach((u, i) => tl.fromTo(u, { scaleX: 0 }, { scaleX: +u.dataset.s, duration: 1, ease: 'expo.out' }, from + 0.12 + i * 0.09));
  tl.to(ul.children, { y: -40, opacity: 0, duration: 0.28, ease: 'power2.in', stagger: 0.02 }, to - 0.36);
  tl.set(ul, { visibility: 'hidden' }, to + 0.1);
}
// The deployed model's answer for week four, and the reasons it gave.
say('top', ['It sees where', 'this is <em class="serif">going.</em>'], 38, 40.9);
bars([['Low', 0.253, '25%', 'low'], ['Average', 0.747, '75%', 'average'], ['Good', 0.004, '0%', 'good'], ['Excellent', 0.004, '0%', 'excellent']], 38.4, 40.9);
say('top', ['Then it tells', 'you <em class="serif">why.</em>'], 41, 43.9);
bars([['Internals 46%', 1, '+20.8 pts', 'average'], ['Attendance 71%', 0.56, '+11.6 pts', 'average'], ['One backlog', 0.51, '+10.6 pts', 'average'], ['Previous marks 58%', 0.21, '+4.4 pts', 'average']], 41.4, 43.9);

// the path
const STEPS = [[45, 5, 'Attendance back', 'over <em class="serif">75%</em>'], [47, 6.6, 'Internals', '46 to <em class="serif">60</em>'], [49, 8.4, 'Three focused', 'hours a <em class="serif">day</em>'], [51, 10.4, 'Clear the', '<em class="serif">backlog</em>']];
STEPS.forEach(([at, , a, b]) => say('top', [a, b], at, at + 1.95, { gap: 0.05 }));
say('xl mid centre', ['<span class="teal">Good.</span>'], 53, 54.6);
flash(53, '#35e0d0', 0.6, 0.7);
say('top', ['Same start.'], 55, 58.9);
say('low', ['Different <em class="serif">ending.</em>'], 56, 58.9);
say('mid centre l', ['Every student', 'is a <em class="serif">signal.</em>'], 59.4, 62.6);

const card = document.createElement('div');
card.className = 'card';
const team = window.FILM_TEAM; // only in the presentation cut, never in the public one
card.innerHTML = `<h1 class="display">StudyPath<em class="serif">AI</em></h1>
  <h2>Student Performance Prediction<br>and Personalised Learning Path</h2>
  <ul>${team ? team.map(([a, b]) => `<li>${a}<small class="mono">${b}</small></li>`).join('') : '<li>Major project<small class="mono">2026</small></li>'}</ul>
  <p>The students in this film are examples with made-up marks. The outcomes shown for the student we follow are the real model’s answers. The model is trained on simulated data and is 91.8% accurate on 1,000 held-out simulated students.</p>`;
copy.append(card);
tl.set(card, { visibility: 'visible' }, 63);
tl.fromTo(card.children, { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: 'expo.out', stagger: 0.12 }, 63);
tl.to('#shade', { opacity: 1, duration: 0.8 }, END - 0.8);
tl.to(card, { opacity: 0, duration: 0.7 }, END - 0.75);
tl.to({}, { duration: 0.01 }, END);

// ------------------------------------------------------------------ the teacher's ten seconds
tl = desk.tl;
copy = $('#chapters');
say('top', ['Sixty students.', 'One <em class="serif">teacher.</em>'], 0, 2.45);
say('top', ['Upload the marks', '<em class="serif">once.</em>'], 2.5, 4.95);
say('top', ['See who needs', 'you <em class="serif">first.</em>'], 5, 6.95);
say('top', ['Give each one', 'a <em class="serif">path.</em>'], 7, 8.45);
say('top', ['Watch every', 'step <em class="serif">land.</em>'], 8.5, 9.95);

let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const COLS = 12;
const PITCH = [143.5, 106];
const spot = (i) => ({ x: 110 + (i % COLS) * PITCH[0], y: 452 + Math.floor(i / COLS) * PITCH[1] });
const LOW = [9, 17, 28, 38, 43, 55]; // an example class: six of sixty are in trouble
const tiles = Array.from({ length: 60 }, (_, i) => {
  const band = LOW.includes(i) ? 0 : rand() < 0.36 ? 1 : rand() < 0.62 ? 2 : 3;
  const slope = [-34, -8, 12, 24][band];
  const points = Array.from({ length: 9 }, (__, j) => `${10 + j * 14.2},${(48 - (slope * j) / 8 + (rand() - 0.5) * 13 + (band === 0 ? -12 : 4)).toFixed(1)}`).join(' ');
  const node = document.createElement('div');
  node.className = 'tile';
  node.style.setProperty('--c', `var(--${['low', 'average', 'good', 'excellent'][band]})`);
  node.innerHTML = `<b class="mono">${String(i + 1).padStart(2, '0')}</b><svg viewBox="0 0 134 90"><polyline class="off" points="${points}"/><polyline class="on" pathLength="1" points="${points}"/></svg><u></u>`;
  copy.append(node);
  return { node, band, i };
});
const scan = document.createElement('div');
scan.className = 'scan';
copy.append(scan);

for (const { node, i } of tiles) {
  const at = spot(i);
  const delay = 0.1 + (i % COLS) * 0.035 + Math.floor(i / COLS) * 0.07;
  tl.set(node, { visibility: 'visible' }, delay);
  tl.fromTo(node, { x: at.x + (rand() - 0.5) * 900, y: at.y + 500 + rand() * 500, rotation: (rand() - 0.5) * 90, opacity: 0 }, { x: at.x, y: at.y, rotation: 0, opacity: 1, duration: 1.05, ease: 'expo.out' }, delay);
  // The scan passes and the tile says what it knows.
  const hit = 2.75 + ((at.x - 110) / 1700) * 1.35;
  tl.fromTo(node.querySelector('.on'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.5, ease: 'power2.out' }, hit);
  tl.fromTo(node.querySelector('u'), { opacity: 0 }, { opacity: 0.2, duration: 0.12 }, hit);
  tl.to(node.querySelector('u'), { opacity: 0.08, duration: 0.5 }, hit + 0.12);
}
tl.set(scan, { visibility: 'visible' }, 2.65);
tl.fromTo(scan, { x: 60 }, { x: 1860, duration: 1.55, ease: 'none' }, 2.65);
tl.set(scan, { visibility: 'hidden' }, 4.2);

// Sort by who needs help, then keep only them.
[...tiles].sort((a, b) => a.band - b.band || a.i - b.i).forEach(({ node, band }, rank) => {
  tl.to(node, { ...spot(rank), duration: 0.85, ease: 'expo.inOut' }, 5 + rank * 0.004);
  if (band > 0) {
    tl.to(node, { opacity: 0, y: `+=${60 + rand() * 120}`, duration: 0.4, ease: 'power2.in' }, 6 + rand() * 0.12);
    return;
  }
  const x = 110 + rank * 290.4;
  tl.to(node, { x, y: 520, scale: 248 / 134, duration: 0.6, ease: 'expo.inOut' }, 6.1 + rank * 0.03);
  const path = document.createElement('div');
  path.className = 'path';
  path.style.left = `${x}px`;
  path.innerHTML = '<span></span>' + '<i></i>'.repeat(4);
  copy.append(path);
  tl.set(path, { visibility: 'visible' }, 7);
  tl.fromTo(path.querySelector('span'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: 'expo.out' }, 7 + rank * 0.125);
  tl.fromTo(path.querySelectorAll('i'), { scale: 0 }, { scale: 1, duration: 0.4, ease: 'back.out(3)', stagger: 0.07 }, 7.04 + rank * 0.125);
  tl.to([node, path], { opacity: 0, y: '-=70', duration: 0.35, ease: 'power2.in' }, 9.55 + rank * 0.015);
});

// ------------------------------------------------------------------ how it knows: eleven models, one winner
const facts = await fetch('film-model.json').then((r) => r.json());
tl = model.tl;
const make = (cls, html = '') => { const n = document.createElement('div'); n.className = cls; n.innerHTML = html; n.style.visibility = 'hidden'; copy.append(n); return n; };
const show = (node, from, to) => { tl.set(node, { visibility: 'visible' }, from); tl.set(node, { visibility: 'hidden' }, to); };

const slice = document.createElement('canvas');
slice.width = 1920; slice.height = 1080; slice.className = 'slice';
copy.append(slice);
say('mid centre l', ['But how does', 'it <em class="serif">know?</em>'], 0, 1.95);
say('top', ['Eleven models.', 'One <em class="serif">exam.</em>'], 2, 4.45);
say('top', ['The winner:', 'an <span class="lime">SVM.</span>'], 4.5, 6.95);
const race = make('race', '<p class="mono">Accuracy in cross-validation. Bars start at 80%.</p>');
// They start in the order they were tried and end in the order they scored.
const ORDER = ['Logistic Regression', 'Random Forest', 'Extra Trees', 'Histogram Gradient Boosting', 'k-Nearest Neighbours', 'SVM (RBF)', 'Neural Network (MLP)', 'CatBoost', 'XGBoost', 'Soft Voting Ensemble', 'Stacking Ensemble'];
const lanes = facts.models.map(([name, score], rank) => {
  const node = document.createElement('div');
  node.className = `lane${rank === 0 ? ' won' : ''}`;
  node.innerHTML = `<span>${name}</span><i><u></u></i><em class="mono"></em>`;
  race.append(node);
  return { node, bar: node.querySelector('u'), text: node.querySelector('em'), score, rank, from: ORDER.indexOf(name) };
});
show(race, 2.2, 6.95);
tl.fromTo(race, { opacity: 0 }, { opacity: 1, duration: 0.3 }, 2.2);
tl.to(race, { opacity: 0, duration: 0.25 }, 6.7);

say('top', ['It finds the <em class="serif">curves</em>', 'between them.'], 7, 10.95);
const note = make('note mono', 'Support vector machine, RBF kernel<br>The real model’s answers for one kind of student<br>Dots: training students, coloured by outcome');
show(note, 7.4, 10.95);
const axes = make('axes mono', '<span>Attendance →</span><span>Internal marks →</span>');
show(axes, 7.4, 10.95);

const score = make('score', '<b class="display">91.8%</b><p>right on 1,000 simulated students<br>it had never seen</p><ul class="mono"><li><b>1 ms</b>per answer</li><li><b>67 KB</b>model size</li><li><b>92%</b>best possible here</li></ul>');
show(score, 11, 13.95);
tl.fromTo(score.children, { y: 90, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'expo.out', stagger: 0.14 }, 11);
tl.fromTo(score.firstElementChild, { fontStretch: '125%' }, { fontStretch: '66%', duration: 0.6, ease: 'expo.out' }, 11);
const MATRIX = [[243, 15, 0, 0], [14, 233, 21, 0], [0, 10, 270, 10], [0, 0, 12, 172]];
const matrix = make('matrix', `<h6 class="mono">Confusion matrix · Low to Excellent</h6><div>${MATRIX.flatMap((row, y) => row.map((v, x) => `<i class="${x === y ? 'hit' : v ? 'near' : ''}">${v}</i>`)).join('')}</div><p>When it is wrong, it is<br>only <em class="serif">one</em> band away.</p>`);
show(matrix, 11.4, 13.95);
[...matrix.querySelectorAll('i')].forEach((cell, i) => tl.fromTo(cell, { scale: 0, rotation: -25 }, { scale: 1, rotation: 0, duration: 0.5, ease: 'back.out(1.8)' }, 11.4 + ((i % 4) + Math.floor(i / 4)) * 0.09));
tl.fromTo(matrix.querySelector('p'), { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out' }, 12.5);
tl.to([score, matrix], { opacity: 0, y: -60, duration: 0.3, ease: 'power2.in' }, 13.62);
say('mid centre l', ['It tells you how', '<em class="serif">sure</em> it is.'], 14, 15.95);

// The decision map, drawn once at half size: soft regions, bright borders.
const [MW, MH] = [960, 540];
const chance = (c, u, v) => {
  const gx = u * (facts.cols - 1); const gy = v * (facts.rows - 1);
  const x0 = Math.min(facts.cols - 2, Math.floor(gx)); const y0 = Math.min(facts.rows - 2, Math.floor(gy));
  const fx = gx - x0; const fy = gy - y0; const p = (x, y) => facts.p[y * facts.cols + x][c];
  return (p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy;
};
const RGB = Object.values(colors).map((c) => { const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data]; });
const map = document.createElement('canvas');
map.width = MW; map.height = MH;
{
  const g = map.getContext('2d');
  const image = g.createImageData(MW, MH);
  for (let y = 0; y < MH; y += 1) for (let x = 0; x < MW; x += 1) {
    const p = [0, 1, 2, 3].map((c) => chance(c, x / (MW - 1), 1 - y / (MH - 1)));
    const best = p.indexOf(Math.max(...p));
    const edge = p[best] - Math.max(...p.filter((_, c) => c !== best));
    const line = Math.exp(-((edge / 0.05) ** 2));
    const glow = 0.13 + 0.16 * Math.exp(-edge * 4);
    for (let c = 0; c < 3; c += 1) image.data[(y * MW + x) * 4 + c] = RGB[best][c] * (1 - line) + 245 * line;
    image.data[(y * MW + x) * 4 + 3] = 255 * Math.min(1, glow + line * 0.9);
  }
  g.putImageData(image, 0, 0);
}
const pen = slice.getContext('2d');
function drawModel(u) {
  for (const lane of lanes) {
    const grow = 1 - (1 - span(u, 2.3 + lane.from * 0.03, 4.2)) ** 3;
    const value = 80 + (lane.score - 80) * grow;
    const place = lane.from + (lane.rank - lane.from) * k(u, 3.3, 4.4);
    const won = lane.rank === 0 ? k(u, 4.5, 4.8) : 0;
    lane.node.style.transform = `translateY(${(place * 50).toFixed(2)}px)`;
    lane.node.style.opacity = lane.rank === 0 ? 1 : (1 - 0.72 * k(u, 4.5, 4.9)).toFixed(3);
    lane.node.style.setProperty('--won', won.toFixed(3));
    lane.bar.style.transform = `scaleX(${((value - 80) / 12).toFixed(4)})`;
    lane.text.textContent = `${value.toFixed(1)}%`;
  }
  pen.clearRect(0, 0, 1920, 1080);
  if (u < 6.9 || u > 11) return;
  const out = 1 - k(u, 10.6, 10.95);
  const open = k(u, 8, 9.5);
  if (open > 0) {
    pen.save();
    pen.globalAlpha = out;
    pen.beginPath();
    pen.arc(1050, 600, 1400 * open, 0, 7);
    pen.clip();
    pen.drawImage(map, 0, 0, 1920, 1080);
    pen.restore();
  }
  facts.dots.forEach(([a, i, c], n) => {
    const from = (n * 7919) % 97 / 97;
    const t = 1 - (1 - span(u, 6.95 + from * 0.55, 7.95 + from * 0.55)) ** 4;
    if (t <= 0) return;
    const x = ((a - facts.x[0]) / (facts.x[1] - facts.x[0])) * 1920;
    const y = (1 - (i - facts.y[0]) / (facts.y[1] - facts.y[0])) * 1080;
    const angle = n * 2.4;
    pen.globalAlpha = t * out;
    pen.fillStyle = Object.values(colors)[c];
    pen.beginPath();
    pen.arc(x + Math.cos(angle) * 900 * (1 - t), y + Math.sin(angle) * 900 * (1 - t), 7, 0, 7);
    pen.fill();
  });
  // Keeps the headline readable over the map.
  const shade = pen.createRadialGradient(430, 230, 0, 430, 230, 900);
  shade.addColorStop(0, 'rgba(7,8,10,0.86)');
  shade.addColorStop(0.55, 'rgba(7,8,10,0.6)');
  shade.addColorStop(1, 'rgba(7,8,10,0)');
  pen.globalAlpha = 1;
  pen.fillStyle = shade;
  pen.fillRect(0, 0, 1400, 1080);
}

// ------------------------------------------------------------------ the college: the same class, zoomed out to 10,000
tl = college.tl;
const campus = document.createElement('canvas');
campus.width = 1920; campus.height = 1080; campus.className = 'slice';
copy.append(campus);
say('top', ['Now the whole', '<em class="serif">college.</em>'], 0, 2.45);
say('top', ['10,000 students.', 'One <em class="serif">file.</em>'], 2.5, 4.95);
say('top', ['Every one of them', 'gets a <em class="serif">mentor.</em>'], 5, 7.95);
const dot = campus.getContext('2d');
let bands = null; // filled from cohort.bin below: the model's answers for the 10,000-row demo file
function drawCollege(u) {
  dot.clearRect(0, 0, 1920, 1080);
  if (u <= 0 || u >= 8) return;
  const zoom = u < 5 ? Math.exp(Math.log(22) * (1 - k(u, 0, 1.9))) : 1 + 3.4 * k(u, 5, 7) + 0.25 * span(u, 7, 8);
  // Starts on the first class filling the frame and pulls back until all of them fit.
  const pull = (zoom - 1) / 21;
  const at = (x, y) => [110 + (x - 110) * zoom + 130 * pull, 452 + (y - 452) * zoom];
  const scanX = 60 + 1800 * k(u, 2.6, 4.3);
  const tie = k(u, 5, 6.2);
  const out = 1 - k(u, 7.6, 7.95);
  const list = Object.values(colors);
  for (let n = 0; n < 10000; n += 1) {
    const room = Math.floor(n / 60); const seat = n % 60;
    const bx = 110 + (room % 21) * 81.6; const by = 452 + Math.floor(room / 21) * 68;
    let [x, y] = at(bx + (seat % 12) * 5.6, by + Math.floor(seat / 12) * 7.4);
    if (x < -40 || x > 1960 || y < 380 || y > 1120) continue;
    const seen = x < scanX && u > 2.6;
    // Three mentors to a class, about twenty students each: their students gather round them.
    const group = Math.floor((seat % 12) / 4);
    const [mx, my] = at(bx + group * 22.4 + 8.4, by + 14.8);
    const angle = seat * 2.39996; const reach = 1.9 * zoom * Math.sqrt(Math.floor(seat / 3) + 1.5);
    x += (mx + Math.cos(angle) * reach - x) * tie; y += (my + Math.sin(angle) * reach * 1.5 - y) * tie;
    const near = Math.exp(-(((x - scanX) / 26) ** 2)) * (u > 2.6 && u < 4.35 ? 1 : 0);
    dot.globalAlpha = (seen ? 0.92 : 0.42) * out;
    dot.fillStyle = seen ? list[bands[n]] : '#8d93a1';
    dot.beginPath();
    dot.arc(x, y, Math.min(9, 1.9 * Math.sqrt(zoom)) + near * 1.8, 0, 7);
    dot.fill();
  }
  if (tie > 0.3) {
    dot.fillStyle = '#ffffff';
    dot.globalAlpha = k(tie, 0.3, 1) * out;
    for (let room = 0; room < 167; room += 1) for (let g = 0; g < 3; g += 1) {
      dot.beginPath();
      const [x, y] = at(110 + (room % 21) * 81.6 + g * 22.4 + 8.4, 452 + Math.floor(room / 21) * 68 + 14.8);
      if (x > 1990 || y > 1110) continue;
      dot.arc(x, y, 2 + 2 * zoom, 0, 7);
      dot.fill();
    }
  }
  if (u > 2.6 && u < 4.35) {
    const glow = dot.createLinearGradient(scanX - 60, 0, scanX + 10, 0);
    glow.addColorStop(0, 'rgba(200,255,77,0)');
    glow.addColorStop(1, 'rgba(200,255,77,0.35)');
    dot.globalAlpha = 1;
    dot.fillStyle = glow;
    dot.fillRect(scanX - 60, 430, 62, 580);
    dot.fillStyle = colors.excellent;
    dot.fillRect(scanX, 430, 3, 580);
  }
  dot.globalAlpha = 1;
}

// ------------------------------------------------------------------ what comes next: planned, and labelled so
tl = next.tl;
say('mid centre l', ['What comes', '<em class="serif">next?</em>'], 0, 1.95);
const strip = make('strip', [
  ['Real college', 'data', 'Retrained and tested on real, anonymised records, with consent.'],
  ['ERP and', 'VTU results', 'Attendance and marks arrive on their own. No files at all.'],
  ['Early', 'alerts', 'The mentor hears about it in the week a student starts to slip.'],
  ['<span class="kn">ಕನ್ನಡ</span>', 'and more', 'Reasons and steps in the student’s own language.'],
].map(([a, b, text], i) => `<section class="${i % 2 ? 'inv' : ''}"><p class="mono">Planned · ${i + 1} of 4</p><h3 class="display">${a}<br><em class="serif">${b}</em></h3><h4>${text}</h4><i></i></section>`).join(''));
show(strip, 2, 10);
[...strip.children].forEach((panel, i) => {
  const at = 2 + i * 2;
  tl.fromTo(strip, { x: i ? -1920 * (i - 1) : 1920 }, { x: -1920 * i, duration: 0.6, ease: 'expo.inOut', immediateRender: false }, at - (i ? 0.3 : 0));
  tl.fromTo(panel.querySelector('h3'), { x: 260, fontStretch: '120%' }, { x: 0, fontStretch: '66%', duration: 0.8, ease: 'expo.out' }, at + (i ? 0 : 0.15));
  tl.fromTo(panel.querySelector('h4'), { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'expo.out' }, at + 0.3);
  tl.fromTo(panel.querySelector('i'), { scaleX: 0 }, { scaleX: 1, duration: 1.7, ease: 'none' }, at + 0.2);
});
tl.to(strip, { yPercent: -100, duration: 0.35, ease: 'expo.in' }, 9.64);
for (const c of SPLICES) c.tl.to({}, { duration: 0.01 }, c.length);

// ------------------------------------------------------------------ canvases
let field;
const thread = createThreadScene($('#thread'), { colors, maxDpr: 2, crowd: 420, dust: 1300 });
const out = Object.fromEntries([...document.querySelectorAll('[data-v]')].map((n) => [n.dataset.v, n]));

function drawField(t) {
  const intensity = keys(t, [[3.9, 0], [5.9, 1], [11.4, 1], [12.2, 0], [31.6, 0], [32, 1], [37.6, 1], [38.4, 0.2], [43.6, 0.2], [44.2, 0], [62.4, 0], [64, 0.42], [67, 0.42], [68, 0]]);
  field.setIntensity(intensity);
  $('#field').style.opacity = String(Math.min(1, intensity * 1.02));
  field.setProgress(keys(t, [[31.5, 0], [31.51, 1.6], [33.4, 2], [35, 2], [38, 3], [44, 3], [44.1, 4]]));
  field.setColorMix(keys(t, [[31.4, 0], [31.5, 1]]));
  field.setOffset(keys(t, [[11.9, 0.26], [31, 0], [62, 0], [62.4, 0.3]]), 0);
}

function drawThread(t, clock, dim) {
  const alpha = Math.max(1 - k(t, 5.2, 6.2), k(t, 11.6, 12.4) * (1 - k(t, 31.7, 31.95)) * (1 - 0.72 * k(t, 25.95, 26.05) * (1 - k(t, 27.9, 28.1))) * (1 - 0.94 * k(t, 27.9, 28.2) * (1 - k(t, 29.9, 30.4))), k(t, 43.8, 44.5) * (1 - 0.72 * k(t, 62.4, 63.4)) * (1 - k(t, 67, 68)));
  const node = $('#thread');
  node.style.opacity = (alpha * dim).toFixed(3);
  $('#hud').style.opacity = Math.max(k(t, 12.8, 13.4) * (1 - k(t, 25.8, 26)), k(t, 30.2, 30.4) * (1 - k(t, 31.7, 31.9)), k(t, 44.2, 44.6) * (1 - k(t, 52.8, 53))).toFixed(3);
  if (alpha <= 0) return;

  const first = pointAt('start', 1);
  const fork = pointAt('helped', 4);
  let week = 1; let branch = 'start'; let alone = 0; let helped = 0;
  if (t < 19.4) week = keys(t, [[12.6, 1], [14, 1.6], [15.6, 2.5], [17.1, 3.3], [18.9, 4]]);
  else if (t < 30) { branch = 'alone'; const x = span(t, 19.4, 26); week = 4 + 12 * (0.45 * x + 0.55 * x * x); }
  else if (t < 40) { branch = 'alone'; week = 16 - 12 * k(t, 30, 31.8); }
  else { branch = 'helped'; week = keys(t, [[44.2, 4], [45, 5], [46.2, 5.6], [47, 6.6], [48.2, 7.2], [49, 8.4], [50.2, 9.1], [51, 10.4], [52.3, 11], [53, 12.05], [55.4, 16]]); }
  if (branch === 'alone') alone = (week - 4) / 12;
  if (branch === 'helped') { helped = (week - 4) / 12; alone = k(t, 55, 56.8); }
  const start = branch === 'start' ? (week - 1) / 3 : 1;
  const head = pointAt(branch, week);

  let cam;
  const breathe = [Math.sin(t * 0.7) * 0.08, Math.cos(t * 0.53) * 0.06, 0];
  const views = [
    [0, () => [add(first, [0, 0, 2.6]), first, 0]],
    [4.1, () => [add(first, [0, 0, 3.3]), first, 0]],
    [6.2, () => [add(first, [2, 3, 26]), first, 0.2]],
    [11.5, () => [add(first, [-3, 1.4, 7]), first, 0.1]],
    [13.4, () => [add(head, [-1.4, 0.7, 3.6]), add(head, [0.3, -0.1, 0]), 0.03]],
    [18.8, () => [add(head, [-0.9, 1.0, 4.4]), add(head, [0.3, 0.1, 0]), -0.05]],
    [22, () => [add(head, [-4.2, 2.8, 5.8]), add(head, [0.6, 0.3, 0]), -0.13]],
    [25.6, () => [add(head, [-1.6, 0.9, 3.0]), head, -0.16]],
    [28, () => [add(head, [-0.8, 0.5, 2.4]), head, -0.1]],
    [30, () => [add(head, [1.5, 1.8, 6]), head, -0.06]],
    [31.9, () => [add(fork, [0.2, 0.1, 2.2]), fork, 0]],
    [43.8, () => [add(fork, [0.8, 0.2, 2.6]), fork, 0]],
    [46, () => [add(head, [-2.0, -0.5, 4.2]), add(head, [0.2, 0.25, 0]), 0.06]],
    [49.5, () => [add(head, [1.6, -1.3, 4.6]), add(head, [-0.1, 0.25, 0]), -0.05]],
    [52.6, () => [add(head, [-2.8, -1.4, 5.0]), add(head, [0.1, 0.2, 0]), 0.09]],
    [54, () => [add(head, [-1.2, 0, 3.6]), head, 0.04]],
    [57, () => [[0.5, 1.4, 16.5], [0.1, 0.1, 0], 0]],
    [59.2, () => [[0.9, 1.0, 15.4], [0.1, 0.1, 0], 0]],
    [63, () => [[-6, -1.2, 10], [2, 1.2, -1], 0.06]],
    [68, () => [[-7.5, -1.6, 8.6], [2, 1.5, -1], 0.08]],
  ];
  let i = 0;
  while (i < views.length - 2 && t > views[i + 1][0]) i += 1;
  const [ta, va] = views[i]; const [tb, vb] = views[i + 1];
  const a = va(); const b = vb(); const m = k(t, ta, tb);
  cam = { eye: add(mix3(a[0], b[0], m), breathe), target: mix3(a[1], b[1], m), roll: a[2] + (b[2] - a[2]) * m };

  // Knocks the camera on the big hits.
  const hit = [26, 45, 47, 49, 51, 53].reduce((s, h) => s + (t >= h ? Math.exp(-(t - h) * 9) * (h === 26 ? 0.22 : 0.07) : 0), 0);
  cam.eye = add(cam.eye, [Math.sin(t * 97) * hit, Math.cos(t * 83) * hit, 0]);

  const heart = t < 5 ? Math.exp(-((t % 1) * 5)) + 0.6 * Math.exp(-(((t + 0.72) % 1) * 7)) : 0;
  const dots = [{ p: head, size: 0.36 + 0.3 * heart + 0.05 * Math.exp(-((t % 0.5) * 7)), color: t < 6 ? [0.95, 0.97, 1] : thread.scoreAt(branch, week), alpha: k(t, 0.1, 0.7) }];
  for (const [at, w] of STEPS) {
    if (t < at || branch !== 'helped') continue;
    const age = t - at;
    dots.push({ p: pointAt('helped', w), size: 0.32, color: 78, alpha: 0.9 });
    dots.push({ p: pointAt('helped', w), size: 0.4 + age * 2.6, color: 78, alpha: Math.exp(-age * 2.6), ring: true });
  }
  if (t > 55) dots.push({ p: pointAt('alone', 4 + 12 * alone), size: 0.34, color: 34, alpha: alone > 0 ? 1 : 0 });
  const everyone = k(t, 58.8, 62.4);
  thread.render({
    ...cam, fov: 44, start, alone, helped,
    shift: t < 12 ? [0, 0.08 * k(t, 0, 1)] : t > 55 ? [0, 0] : [0.04, -0.03],
    startAlpha: t < 12 ? 0 : 1,
    aloneAlpha: t > 55 ? 1 - 0.75 * everyone : 1,
    crowd: t < 12 ? k(t, 11.6, 12.4) : 1 + 1.5 * everyone,
    crowdHead: keys(t, [[11.6, 0], [15, 1.05]]),
    tint: keys(t, [[12, 0.2], [55, 0.3], [57, 0.75], [61, 1]]),
    lift: everyone,
    rules: k(t, 55, 57) * (1 - everyone),
    dust: 1,
    dots,
  }, clock);

  const v = signalsAt(branch, week);
  out.week.textContent = String(Math.min(16, Math.floor(week + 0.001))).padStart(2, '0');
  out.attendance.textContent = `${Math.round(v.attendance)}%`;
  out.internal.textContent = `${Math.round(v.internal_score)}%`;
  out.hours.textContent = `${(Math.round(v.study_hours * 2) / 2).toFixed(1)} h`;
  out.backlogs.textContent = v.backlogs;
}

window.seek = (now) => {
  let t = now;
  let playing = null;
  for (const c of SPLICES) {
    const u = t - c.at;
    // A chapter keeps its last frame off screen and its first frame waiting.
    c.tl.time(clamp(playing ? 0 : u, 0, c.length), false);
    c.u = playing ? -1 : u;
    if (playing || u < 0) continue;
    if (u < c.length) { playing = c; t = c.at - 0.001; } else t -= c.length;
  }
  t = Math.min(t, END - 0.001);
  $('#copy').style.display = playing ? 'none' : 'block';
  $('#chapters').style.display = playing ? 'block' : 'none';
  story.time(t, false);
  drawModel(playing === model ? model.u : -1);
  drawCollege(playing === college ? college.u : -1);
  drawField(t);
  if (playing === model) {
    const dim = 1 - k(model.u, 1.7, 2.1) * (1 - 0.8 * k(model.u, 13.9, 14.4));
    $('#field').style.opacity = dim.toFixed(3);
    field.setIntensity(dim);
  }
  // Behind the teacher, the college and the plans, the thread is only a shadow.
  const shadow = playing && playing !== model ? 0.9 * (playing === desk ? k(desk.u, 0, 0.3) : 1) : 0;
  drawThread(t, now, 1 - Math.max(shadow, now > DURATION - 13.02 ? 0.9 * (1 - k(now, DURATION - 13, DURATION - 12.7)) : 0));
};

const [meta, buffer] = await Promise.all([fetch('../assets/data/cohort.json').then((r) => r.json()), fetch('../assets/data/cohort.bin').then((r) => r.arrayBuffer())]);
{ const bytes = new Uint8Array(buffer); bands = Uint8Array.from({ length: meta.count }, (_, n) => bytes[n * meta.stride + 6]); }
field = createCohortField($('#field'), { data: new Uint8Array(buffer), stride: meta.stride, count: meta.count, colors: { ...colors, neutral: css('--neutral'), focus: '#ffffff' }, maxDpr: 1, reducedMotion: false });
field.start();
window.seek(0);
window.filmReady = true;
