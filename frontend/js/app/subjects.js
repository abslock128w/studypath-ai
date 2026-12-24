// A branch's VTU subjects the way a student takes them: what everyone takes, then the choices
// ("take one of these"). Also puts two branches side by side.
//
// Data: GET /api/catalogue/subjects and /api/catalogue/branches. Every subject carries `slot` and
// `choice`; subjects with choice = true and the same slot are alternatives.

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import { tag } from './data.js';
import { field } from './forms.js';
import { errorState, skeleton } from './ui.js';

const SLOT_2022 = {
  102: 'Physics or chemistry', 103: 'Programming or drawing', 104: 'Engineering science', 105: 'Emerging technology or programming',
  106: 'English', 107: 'Kannada or Constitution', 158: 'Design thinking or health',
  306: 'Engineering science elective', 358: 'Ability enhancement course', 405: 'Engineering science elective', 456: 'Ability enhancement course',
  515: 'Professional elective', 613: 'Professional elective', 657: 'Ability enhancement course', 714: 'Professional elective',
};

/** What a choice is called in the scheme. */
export function slotName(options) {
  const first = options[0];
  const code = String(first.code);
  const slot = String(first.slot);
  if (slot.startsWith('A')) return 'Activity';
  if (/^1/.test(code)) return /L\d{3}/.test(code) ? 'Ability enhancement lab' : 'Elective';
  if (!/^B/.test(code)) return 'Elective';
  return SLOT_2022[/^2/.test(slot) ? Number(slot) - 100 : slot] || 'Elective';
}

/** { fixed: [...], choices: [{ slot, name, options }] } of one semester. */
export function groupSubjects(subjects) {
  const fixed = [];
  const slots = new Map();
  for (const s of subjects) {
    const alternative = s.choice === undefined ? s.slot : s.choice;
    if (!alternative) fixed.push(s);
    else if (slots.has(s.slot)) slots.get(s.slot).push(s);
    else slots.set(s.slot, [s]);
  }
  const choices = [];
  for (const [slot, options] of slots) {
    if (options.length === 1) fixed.push(options[0]);
    else choices.push({ slot, name: slotName(options), options });
  }
  return { fixed, choices };
}

/** "9 subjects: 5 fixed, 4 you choose" without counting every option. */
export function takenCount(subjects) {
  const { fixed, choices } = groupSubjects(subjects);
  return { total: fixed.length + choices.length, fixed: fixed.length, choices: choices.length };
}

/** VTU prints one row for open electives; the list itself changes every term. */
export const isOpenList = (s) => /x$/i.test(s.code);

// An open list is the same row in every branch, only its remark in brackets is worded differently.
const nameKey = (s) => (isOpenList(s) ? s.title.split('(')[0] : s.title).toLowerCase().replace(/&/g, 'and').replace(/laboratory/g, 'lab').replace(/[^a-z0-9]/g, '');

/** Split two lists into what both have (same code or same title) and what only one has. */
export function compareSubjects(a, b) {
  const has = (list) => {
    const keys = new Set();
    for (const s of list) {
      keys.add(s.code);
      keys.add(nameKey(s));
    }
    return (s) => keys.has(s.code) || keys.has(nameKey(s));
  };
  const inA = has(a);
  const inB = has(b);
  return { shared: a.filter(inB), onlyA: a.filter((s) => !inB(s)), onlyB: b.filter((s) => !inA(s)) };
}

function subjectItem(s) {
  return el('li', { class: 'vs-item' }, [
    el('span', { class: 'mono vs-item__code', text: isOpenList(s) ? 'Open list' : s.code }),
    el('span', { class: 'vs-item__title', text: s.title }),
    s.choice ? tag('Option') : null,
  ]);
}

const subjectItems = (list) => el('ul', { class: 'vs-list' }, list.map(subjectItem));
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Two branches of one scheme side by side, semester by semester. The pickers stay on top. */
export function branchCompare({ scheme = '2022', a = 'AIDS', b = 'CSDS', schemes = null } = {}) {
  const state = { scheme, a, b };
  const cache = new Map();
  const out = el('div', { class: 'vs__out', 'aria-live': 'polite' });
  const bar = el('div', { class: 'vs__bar' });
  const node = el('div', { class: 'vs' }, [bar, out]);

  const once = (key, path) => {
    if (!cache.has(key)) cache.set(key, call(path).catch((error) => { cache.delete(key); throw error; }));
    return cache.get(key);
  };
  const branchesOf = (s) => once(`b${s}`, `/api/catalogue/branches?scheme=${encodeURIComponent(s)}`).then((d) => d.branches);
  const subjectsOf = (s, code) => once(`s${s}${code}`, `/api/catalogue/subjects?scheme=${encodeURIComponent(s)}&branch=${encodeURIComponent(code)}`).then((d) => d.subjects);

  function picker(label, options, value, onChange) {
    const select = el('select', {}, options.map((o) => el('option', { value: o.value, selected: o.value === value ? '' : undefined, text: o.label })));
    select.addEventListener('change', () => onChange(select.value));
    return field(label, select);
  }

  async function draw() {
    out.replaceChildren(skeleton({ kind: 'text', lines: 5, label: 'Loading subjects' }));
    const asked = { ...state };
    try {
      const branches = await branchesOf(asked.scheme);
      const known = (code, fallback) => (branches.some((x) => x.code === code) ? code : fallback);
      state.a = known(asked.a, branches[0].code);
      state.b = known(asked.b, (branches.find((x) => x.code !== state.a) || branches[0]).code);
      const options = branches.map((x) => ({ value: x.code, label: `${x.name} (${x.code})` })).sort((x, y) => x.label.localeCompare(y.label));
      bar.replaceChildren(...[
        schemes ? picker('Scheme', schemes.map((s) => ({ value: s, label: `${s} scheme` })), state.scheme, (v) => { state.scheme = v; draw(); }) : null,
        picker('Branch', options, state.a, (v) => { state.a = v; draw(); }),
        picker('Compare with', options, state.b, (v) => { state.b = v; draw(); }),
      ].filter(Boolean));
      const [left, right] = await Promise.all([subjectsOf(state.scheme, state.a), subjectsOf(state.scheme, state.b)]);
      if (asked.scheme !== state.scheme) return;
      const name = (code) => branches.find((x) => x.code === code).name;
      out.replaceChildren(...result(left, right, name(state.a), name(state.b)));
    } catch (error) {
      out.replaceChildren(errorState(error, draw));
    }
  }

  function result(left, right, nameA, nameB) {
    const whole = compareSubjects(left, right);
    const semesters = [...new Set([...left, ...right].map((s) => s.semester))].sort((x, y) => x - y);
    const different = [];
    const same = [];
    const missing = [];
    for (const sem of semesters) {
      const l = left.filter((s) => s.semester === sem);
      const r = right.filter((s) => s.semester === sem);
      const parts = compareSubjects(l, r);
      if (!l.length || !r.length) missing.push([sem, l.length ? nameB : nameA]);
      else if (parts.onlyA.length || parts.onlyB.length) different.push([sem, parts]);
      else same.push(sem);
    }
    if (nameA === nameB) return [el('p', { class: 'cr-note', text: 'Pick two different branches to compare them.' })];
    return [
      el('p', { class: 'vs__sum' }, [
        el('b', { text: many(whole.shared.length, 'subject') }), ' in common. ',
        el('b', { text: String(whole.onlyA.length) }), ` only in ${nameA}, `,
        el('b', { text: String(whole.onlyB.length) }), ` only in ${nameB}. Options count too.`,
      ]),
      ...different.map(([sem, p]) => {
        const col = (title, list) => el('div', { class: 'vs-sem__col' }, [
          el('h4', { class: 'vs-sem__name', text: `Only in ${title}` }),
          list.length ? subjectItems(list) : el('p', { class: 'cr-note', text: 'Nothing extra this semester.' }),
        ]);
        return el('section', { class: 'vs-sem' }, [
          el('h3', { class: 'vs-sem__title', text: `Semester ${sem}` }),
          el('div', { class: 'vs-sem__cols' }, [col(nameA, p.onlyA), col(nameB, p.onlyB)]),
          p.shared.length ? el('details', { class: 'vs-sem__shared' }, [el('summary', { text: `${many(p.shared.length, 'subject')} in both` }), subjectItems(p.shared)]) : null,
        ]);
      }),
      same.length ? el('p', { class: 'cr-note', text: `Semester${same.length > 1 ? 's' : ''} ${same.join(', ')}: the same subjects in both branches.` }) : null,
      ...missing.map(([sem, who]) => el('p', { class: 'cr-note', text: `Semester ${sem}: VTU has not published a list we could read for ${who}.` })),
    ].filter(Boolean);
  }

  draw();
  return node;
}
