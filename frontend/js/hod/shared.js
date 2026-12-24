// Pieces several sections of the HOD page draw the same way.

import { el } from '../core/env.js';
import { riskChip, avatar, formatPercent, RISKS } from '../app/ui.js';
import { icon, areaName, count } from '../classroom/util.js';

export const RISK_KEYS = ['high', 'medium', 'low'];

/** "3 backlogs · weak in Mathematics, Programming" */
export function reasons(student) {
  const parts = [];
  if (student.backlogs) parts.push(count(student.backlogs, 'backlog'));
  if (student.average !== null && student.average !== undefined) parts.push(`${formatPercent(student.average)} average`);
  const weak = student.weak_areas || [];
  if (weak.length) parts.push(`weak in ${weak.slice(0, 2).map((a) => areaName(a)).join(', ')}${weak.length > 2 ? ` and ${weak.length - 2} more` : ''}`);
  return parts.join(' · ') || 'No marks yet';
}

/** The risk split of a group as one bar, with the numbers written under it. */
export function riskStrip(risk, { numbers = true } = {}) {
  const total = RISK_KEYS.reduce((sum, key) => sum + risk[key], 0);
  const text = RISK_KEYS.map((key) => `${risk[key]} ${RISKS[key].label.toLowerCase()}`).join(', ');
  return el('div', { class: 'hd-split' }, [
    el('div', { class: 'cr-strip hd-split__bar', role: 'img', 'aria-label': total ? text : 'No marks yet' }, RISK_KEYS.filter((key) => risk[key]).map((key) => el('span', {
      class: 'cr-strip__part', data: { risk: key, tone: RISKS[key].tone }, vars: { '--share': String(risk[key]) },
    }))),
    numbers ? el('ul', { class: 'hd-split__key', 'aria-hidden': 'true' }, RISK_KEYS.map((key) => el('li', { data: { risk: key } }, [
      el('i'), el('b', { text: String(risk[key]) }), RISKS[key].label.replace(' risk', ''),
    ]))) : null,
  ]);
}

/** A student as a row that opens something. */
export function studentRow(student, { note, why, onClick } = {}) {
  const item = el('button', { type: 'button', class: 'cr-attn__item' }, [
    avatar(student.name, { size: 40 }),
    el('span', { class: 'cr-attn__who' }, [
      el('span', { class: 'cr-attn__name', text: student.name }),
      el('span', { class: 'mono cr-attn__usn', text: note ? `${student.usn} · ${note}` : student.usn }),
    ]),
    el('span', { class: 'cr-attn__why', text: why || reasons(student) }),
    riskChip(student.risk),
    icon('chevron', { className: 'cr-attn__chev' }),
  ]);
  item.addEventListener('click', onClick);
  return el('li', {}, item);
}

/** "10 likely to struggle" for one subject of this semester. */
export const flagged = (subject) => subject.high + subject.medium;

