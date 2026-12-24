// "Every student is a signal": one mark per student, placed by average, shaped and coloured by risk.
//
// A canvas beeswarm. The marks fly in once, then stand still; changing the grouping moves each
// student to their new place. Nothing here is the only way to read a value: the Students section
// holds the same people as a table, and the shapes repeat what the colours say.

import { el, clamp } from '../core/env.js';
import { motionOK, onFirstView } from '../app/motion.js';
import { segmented, formatPercent, RISKS } from '../app/ui.js';
import { whenAttached, count } from '../classroom/util.js';

const RISK_ORDER = ['high', 'medium', 'low'];
const COLOUR = { high: '#ff5a4f', medium: '#ffb238', low: '#35e0d0' };
const PAD = { left: 18, right: 18, top: 34, bottom: 34 };
const DURATION = 1000;

const ease = (t) => 1 - (1 - t) ** 4;

/** Draw one mark: a diamond for high risk, a ring for medium, a dot for low. */
function mark(g, risk, x, y, r) {
  g.beginPath();
  if (risk === 'high') {
    const d = r * 1.3;
    g.moveTo(x, y - d);
    g.lineTo(x + d, y);
    g.lineTo(x, y + d);
    g.lineTo(x - d, y);
    g.closePath();
    g.fill();
  } else if (risk === 'medium') {
    g.lineWidth = Math.max(2, r * 0.5);
    g.arc(x, y, r - g.lineWidth / 2 + 0.6, 0, Math.PI * 2);
    g.stroke();
  } else {
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
}

/** A soft light per risk, drawn once and stamped, so a frame never blurs anything itself. */
function glowSprites(size) {
  return Object.fromEntries(RISK_ORDER.map((risk) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const light = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    light.addColorStop(0, `${COLOUR[risk]}66`);
    light.addColorStop(0.4, `${COLOUR[risk]}1f`);
    light.addColorStop(1, `${COLOUR[risk]}00`);
    g.fillStyle = light;
    g.fillRect(0, 0, size, size);
    return [risk, c];
  }));
}

/** Place points of one row: each takes the free spot nearest the middle line. */
function swarm(points, xOf, middle, r, room) {
  const gap = r * 2 + 3;
  const placed = [];
  for (const p of points.slice().sort((a, b) => a.average - b.average || a.id - b.id)) {
    const x = xOf(p.average);
    const near = placed.filter((q) => Math.abs(q.x - x) < gap);
    let best = 0;
    const options = [0];
    for (const q of near) {
      const dy = Math.sqrt(Math.max(0, gap * gap - (q.x - x) ** 2)) + 0.01;
      options.push(q.dy + dy, q.dy - dy);
    }
    options.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    for (const dy of options) {
      if (near.every((q) => (q.x - x) ** 2 + (q.dy - dy) ** 2 >= gap * gap - 0.5)) {
        best = dy;
        break;
      }
    }
    placed.push({ p, x, dy: clamp(best, -room, room) });
  }
  return placed.map((q) => [q.p.id, { x: q.x, y: middle + q.dy }]);
}

export function studentField({ students, classes, average, onOpen }) {
  const people = students.filter((s) => s.average !== null && s.average !== undefined);
  const missing = students.length - people.length;
  const byId = new Map(people.map((s) => [s.id, s]));
  const rooms = classes.filter((room) => people.some((s) => s.class_id === room.id));
  const floor = Math.max(0, Math.floor((Math.min(100, ...people.map((s) => s.average)) - 4) / 10) * 10);
  const ceiling = Math.min(100, Math.ceil((Math.max(0, ...people.map((s) => s.average)) + 4) / 10) * 10);

  const canvas = el('canvas', { class: 'fd__canvas', role: 'img' });
  const g = canvas.getContext('2d');
  const tip = el('div', { class: 'fd__tip', 'aria-hidden': 'true' });
  const stage = el('div', { class: 'fd__stage' }, [canvas, tip]);
  const sprites = glowSprites(64);

  let mode = 'all';
  let lit = null; // a risk picked in the legend
  let hot = null; // the student under the pointer
  let size = { w: 0, h: 0, r: 6 };
  let target = new Map();
  let from = new Map();
  let at = new Map();
  let started = 0;
  let frame = 0;
  let shown = !motionOK;

  const xOf = (value) => PAD.left + ((value - floor) / (ceiling - floor || 1)) * (size.w - PAD.left - PAD.right);

  function layout() {
    const w = stage.clientWidth;
    if (!w) return false;
    const narrow = w < 640;
    const row = narrow ? 128 : 138;
    const h = mode === 'all' ? (narrow ? 420 : 380) : PAD.top + PAD.bottom + rooms.length * row;
    const crowd = Math.sqrt(120 / Math.max(120, people.length));
    size = { w, h, row, tick: narrow ? 20 : 10, r: (narrow ? 4 : 6.6) * crowd };
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    canvas.style.height = `${h}px`;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (mode === 'all') {
      const room = (h - PAD.top - PAD.bottom) / 2 - size.r;
      target = new Map(swarm(people, xOf, PAD.top + (h - PAD.top - PAD.bottom) / 2, size.r, room));
    } else {
      target = new Map(rooms.flatMap((c, i) => swarm(
        people.filter((s) => s.class_id === c.id), xOf, PAD.top + row * i + row / 2 + 10, size.r, row / 2 - 20 - size.r)));
    }
    return true;
  }

  function paint(now) {
    const { w, h, r } = size;
    g.clearRect(0, 0, w, h);
    g.font = '500 11px "JetBrains Mono", monospace';
    g.textBaseline = 'alphabetic';
    // grid and axis
    g.lineWidth = 1;
    for (let v = floor; v <= ceiling; v += 10) {
      const x = Math.round(xOf(v)) + 0.5;
      g.strokeStyle = 'rgba(255,255,255,0.07)';
      g.beginPath();
      g.moveTo(x, PAD.top - 8);
      g.lineTo(x, h - PAD.bottom + 6);
      g.stroke();
      if ((v - floor) % size.tick) continue;
      g.fillStyle = '#8f97a7';
      g.textAlign = v === floor ? 'left' : v === ceiling ? 'right' : 'center';
      g.fillText(`${v}%`, x, h - 10);
    }
    if (mode === 'class') {
      rooms.forEach((c, i) => {
        const y = PAD.top + size.row * i;
        g.textAlign = 'left';
        g.fillStyle = '#eef0f4';
        g.font = '600 13px Archivo, sans-serif';
        g.fillText(c.name, PAD.left, y + 12);
        const nameWidth = g.measureText(c.name).width;
        g.fillStyle = '#9aa2b1';
        g.font = '500 11px "JetBrains Mono", monospace';
        g.fillText(`average ${formatPercent(c.average)}`, PAD.left + nameWidth + 12, y + 12);
        if (i) {
          g.strokeStyle = 'rgba(255,255,255,0.09)';
          g.beginPath();
          g.moveTo(0, y - 6.5);
          g.lineTo(w, y - 6.5);
          g.stroke();
        }
      });
    } else if (average !== null && average !== undefined) {
      const x = xOf(average);
      g.strokeStyle = 'rgba(238,240,244,0.55)';
      g.setLineDash([3, 5]);
      g.beginPath();
      g.moveTo(x, PAD.top - 6);
      g.lineTo(x, h - PAD.bottom);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#eef0f4';
      g.textAlign = x > w - 130 ? 'right' : 'left';
      g.fillText(`Average ${formatPercent(average)}`, x + (x > w - 130 ? -8 : 8), PAD.top - 14);
    }
    // students
    let moving = false;
    const total = Math.max(1, people.length);
    const drawn = people.map((s, i) => {
      const end = target.get(s.id);
      const start = from.get(s.id) || end;
      const t = motionOK ? clamp((now - started - (i / total) * 420) / DURATION) : 1;
      if (t < 1) moving = true;
      const k = ease(t);
      const pos = { x: start.x + (end.x - start.x) * k, y: start.y + (end.y - start.y) * k, a: from.size || !motionOK ? 1 : k };
      at.set(s.id, pos);
      return [s, pos];
    });
    for (const [s, pos] of drawn) {
      const dim = lit && s.risk !== lit;
      g.globalAlpha = (dim ? 0.1 : 0.9) * pos.a;
      if (!dim) g.drawImage(sprites[s.risk], pos.x - r * 3.4, pos.y - r * 3.4, r * 6.8, r * 6.8);
    }
    for (const [s, pos] of drawn) {
      g.globalAlpha = (lit && s.risk !== lit ? 0.18 : 1) * pos.a;
      g.fillStyle = COLOUR[s.risk];
      g.strokeStyle = COLOUR[s.risk];
      mark(g, s.risk, pos.x, pos.y, r);
    }
    g.globalAlpha = 1;
    if (hot) {
      const pos = at.get(hot.id);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(pos.x, pos.y, r + 5, 0, Math.PI * 2);
      g.stroke();
    }
    return moving;
  }

  function run() {
    cancelAnimationFrame(frame);
    const step = (now) => {
      if (!canvas.isConnected) return;
      if (paint(now)) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function describe() {
    const n = (risk) => people.filter((s) => s.risk === risk).length;
    canvas.setAttribute('aria-label', `${count(people.length, 'student')} placed by average mark, from ${floor} to ${ceiling} percent. ${n('high')} at high risk, ${n('medium')} at medium risk, ${n('low')} at low risk. The Students section lists every one of them.`);
  }

  function regroup(next) {
    from = new Map(at);
    mode = next;
    hot = null;
    tip.classList.remove('is-on');
    if (!layout()) return;
    started = performance.now();
    run();
  }

  function nearest(event) {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best = null;
    let distance = 22 ** 2; // the hit area is wider than the mark
    for (const s of people) {
      if (lit && s.risk !== lit) continue;
      const pos = at.get(s.id);
      if (!pos) continue;
      const d = (pos.x - x) ** 2 + (pos.y - y) ** 2;
      if (d < distance) {
        distance = d;
        best = s;
      }
    }
    return best;
  }

  function point(event) {
    if (!shown) return;
    const next = nearest(event);
    if (next === hot) return;
    hot = next;
    canvas.style.cursor = hot ? 'pointer' : '';
    if (hot) {
      const pos = at.get(hot.id);
      const room = classes.find((c) => c.id === hot.class_id);
      tip.replaceChildren(
        el('strong', { text: hot.name }),
        el('span', { class: 'mono', text: `${hot.usn} · ${room ? room.name : ''}` }),
        el('span', { text: `${formatPercent(hot.average)} average · ${(RISKS[hot.risk] || RISKS.none).label}` }),
        el('span', { text: hot.backlogs ? count(hot.backlogs, 'backlog') : 'No backlogs' }),
      );
      const half = tip.offsetWidth / 2;
      const x = clamp(pos.x, half + 4, size.w - half - 4);
      const above = pos.y > tip.offsetHeight + 24;
      tip.style.transform = `translate(${x - half}px, ${above ? pos.y - tip.offsetHeight - 16 : pos.y + 18}px)`;
    }
    tip.classList.toggle('is-on', Boolean(hot));
    run();
  }

  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', point);
  canvas.addEventListener('pointerleave', () => {
    if (!hot) return;
    hot = null;
    tip.classList.remove('is-on');
    run();
  });
  canvas.addEventListener('click', (event) => {
    const who = nearest(event);
    if (who && onOpen) onOpen(byId.get(who.id));
  });

  const legend = el('div', { class: 'fd__legend', role: 'group', 'aria-label': 'Highlight a risk level' }, RISK_ORDER.map((risk) => {
    const n = people.filter((s) => s.risk === risk).length;
    const button = el('button', { type: 'button', class: 'fd__key', 'aria-pressed': 'false', data: { risk } }, [
      el('i', { 'aria-hidden': 'true' }), el('span', { text: RISKS[risk].label }), el('b', { text: String(n) }),
    ]);
    button.addEventListener('click', () => {
      lit = lit === risk ? null : risk;
      for (const other of legend.children) other.setAttribute('aria-pressed', String(other.dataset.risk === lit));
      run();
    });
    return button;
  }));
  const grouping = rooms.length > 1 ? segmented({
    label: 'Group students', name: 'field-group', value: 'all',
    options: [{ value: 'all', label: 'Everyone' }, { value: 'class', label: 'By class' }],
    onChange: regroup,
  }) : null;

  const node = el('div', { class: 'fd' }, [
    el('div', { class: 'fd__bar' }, [legend, grouping && (grouping.node || grouping)]),
    stage,
    missing ? el('p', { class: 'cr-note', text: `${count(missing, 'student')} without marks ${missing === 1 ? 'is' : 'are'} not shown.` }) : null,
  ]);
  describe();

  let lastWidth = 0;
  const resize = new ResizeObserver(() => {
    if (stage.clientWidth === lastWidth) return;
    lastWidth = stage.clientWidth;
    if (!layout()) return;
    if (shown) {
      from = new Map(target);
      run();
    } else paintEmpty();
  });
  function paintEmpty() {
    const hold = people.splice(0);
    paint(performance.now());
    people.push(...hold);
  }
  whenAttached(node, () => {
    resize.observe(stage);
    onFirstView(stage, () => {
      if (shown || !size.w) return;
      shown = true;
      // Everyone starts at the average and spreads out to where they are.
      from = new Map(people.map((s) => [s.id, { x: xOf(average ?? 50), y: size.h / 2 }]));
      started = performance.now();
      run();
    }, { threshold: 0.2 });
  });

  return {
    node,
    destroy() {
      cancelAnimationFrame(frame);
      resize.disconnect();
    },
  };
}
