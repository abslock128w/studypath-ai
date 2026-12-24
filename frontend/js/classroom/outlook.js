// "Likely to struggle this semester": for each subject of the current semester, who may do badly and
// the marks that say so. Past marks in the same kind of subject, semester by semester, then the
// internals held so far, then the mark we expect.
//
// Endpoint: GET /api/classrooms/:id/outlook (a mentor gets their mentees only).

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import { svgEl } from '../app/icons.js';
import { when, skeleton, emptyState, riskChip, formatPercent } from '../app/ui.js';
import { block, bar, areaName, count, icon } from './util.js';

const flagged = (subject) => subject.high + subject.medium;

/** Marks in one area over the semesters: a small line with every value written on it. */
export function trend(history) {
  const step = Math.min(46, 196 / history.length);
  const W = step * history.length;
  const y = (v) => 52 - (Math.max(20, Math.min(90, v)) - 20) * 0.5;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} 70`, width: String(W), height: '70', class: 'ol-trend', role: 'img', 'aria-label': history.map((h) => `semester ${h.semester}: ${Math.round(h.average)}%`).join(', ') });
  const x = (i) => step * i + step / 2;
  svg.append(svgEl('path', { d: history.map((h, i) => `${i ? 'L' : 'M'}${x(i)} ${y(h.average).toFixed(1)}`).join(' '), class: 'ol-trend__line' }));
  history.forEach((h, i) => {
    const value = svgEl('text', { x: x(i), y: y(h.average) - 9, class: 'ol-trend__value' });
    value.textContent = String(Math.round(h.average));
    const name = svgEl('text', { x: x(i), y: 67, class: 'ol-trend__name' });
    name.textContent = `S${h.semester}`;
    svg.append(svgEl('circle', { cx: x(i), cy: y(h.average), r: 4, class: 'ol-trend__dot' }), value, name);
  });
  return svg;
}

function person(ctx, p) {
  const tests = (p.internals || []).map((t) => `${t.score} of ${t.max}`).join(', ');
  const history = (p.area && p.area.history) || [];
  const row = el('button', { type: 'button', class: 'ol-person' }, [
    el('span', { class: 'ol-person__who' }, [el('b', { text: p.name }), el('span', { class: 'mono', text: p.usn })]),
    el('span', { class: 'ol-person__past' }, [
      history.length ? el('span', { class: 'ol-person__label', text: areaName(p.area.area, p.area.label) }) : null,
      history.length ? trend(history) : el('span', { class: 'ol-person__label', text: 'No past marks of this kind' }),
    ]),
    el('span', { class: 'ol-person__fact' }, [el('span', { class: 'ol-person__label', text: 'Internals' }), el('b', { text: tests || 'None yet' })]),
    el('span', { class: 'ol-person__fact' }, [el('span', { class: 'ol-person__label', text: 'Expected' }), el('b', { text: formatPercent(p.expected) })]),
    riskChip(p.risk),
    icon('chevron', { className: 'cr-attn__chev' }),
  ]);
  row.addEventListener('click', () => ctx.openStudent(p.id));
  return el('li', {}, row);
}

function view(ctx, { subjects }) {
  const ordered = subjects.slice().sort((a, b) => flagged(b) - flagged(a) || a.expected - b.expected);
  const detail = el('div', { class: 'ol__detail', 'aria-live': 'polite' });
  const picks = ordered.map((s) => {
    const n = flagged(s);
    const button = el('button', { type: 'button', class: 'ol__pick', 'aria-pressed': 'false' }, [
      el('span', { class: 'ol__pick-n display', text: String(n) }),
      el('span', { class: 'ol__pick-title', text: s.title }),
      bar(n / Math.max(1, s.students), { tone: 'average' }),
    ]);
    button.addEventListener('click', () => choose(s));
    return button;
  });
  function choose(s) {
    picks.forEach((b, i) => b.setAttribute('aria-pressed', String(ordered[i] === s)));
    const list = s.at_risk;
    const LIMIT = 8;
    const rows = el('ul', { class: 'ol__people' }, list.slice(0, LIMIT).map((p) => person(ctx, p)));
    const more = list.length > LIMIT ? el('button', { type: 'button', class: 'btn btn--ghost btn--sm' }, el('span', { 'data-label': '', text: `Show all ${list.length}` })) : null;
    if (more) more.addEventListener('click', () => { rows.append(...list.slice(LIMIT).map((p) => person(ctx, p))); more.remove(); });
    detail.replaceChildren(...[
      el('header', { class: 'ol__head' }, [
        el('h3', { text: s.title }),
        el('p', { text: [`${s.high} high and ${s.medium} medium risk of ${count(s.students, 'student')}`, `expected average ${formatPercent(s.expected)}`, s.internal_average === null ? 'no internal yet' : `internals so far ${formatPercent(s.internal_average)}`].join(' · ') }),
      ]),
      list.length ? rows : el('p', { class: 'cr-note', text: 'Nobody is flagged for this subject.' }),
      more,
    ].filter(Boolean));
  }
  choose(ordered[0]);
  return el('div', { class: 'ol' }, [
    el('div', { class: 'ol__picks', role: 'group', 'aria-label': 'Subject' }, picks),
    detail,
  ]);
}

export function outlookBlock(ctx) {
  const room = ctx.classroom;
  const body = el('div');
  when(() => call(`/api/classrooms/${room.id}/outlook`), {
    into: body,
    loading: () => skeleton({ kind: 'text', lines: 6, label: 'Working out the predictions' }),
    isEmpty: (data) => !data.subjects.length,
    empty: () => emptyState({ icon: 'chart', title: 'Nothing to predict yet', text: `Upload marks of earlier semesters, or the first internal of semester ${room.semester}.` }),
    render: (data) => view(ctx, data),
  });
  return block({
    kicker: 'Prediction', title: `Likely to struggle in semester ${room.semester}`,
    text: 'If a student has been weak in maths since semester 1, this semester\'s maths will probably be hard too. Pick a subject to see who, and the marks that say so.',
    body, className: 'ol-block',
  });
}
