// "Your problem sets": four weeks of practice per weak domain. Every dot is one problem, coloured by
// the subject it comes from; pointing at a subject lights up its dots.

import { gsap, el } from '../core/env.js';
import { motionOK, onFirstView, plural } from '../app/ui.js';
import { blockHead } from './util.js';
import { linkRow, problemsIn } from './flight.js';

const HUES = ['a', 'b', 'c', 'd'];

export function renderPractice(plan) {
  if (!plan.practice.length) return null;
  return el('section', { class: 'pr', 'aria-labelledby': 'pr-title' }, [
    blockHead('Your problem sets', `${problemsIn(plan)} to solve. Every dot is one.`, { id: 'pr-title' }),
    el('p', { class: 'pr__text', text: 'Week by week the work moves from the subjects you need to repair to the ones you are studying now. In week 4 everything is mixed, the way an exam is.' }),
    ...plan.practice.map(domain),
  ]);
}

function domain(item) {
  const codes = [...new Set([...item.past, ...item.now].map((s) => s.code))];
  const hue = (code) => HUES[codes.indexOf(code) % HUES.length];
  const board = el('div', { class: 'pr-board' });
  const light = (code) => {
    if (code) board.dataset.only = hue(code);
    else delete board.dataset.only;
  };
  const source = (s, role) => {
    const row = el('li', { class: 'pr-source', data: { hue: hue(s.code) } }, [
      el('i', { 'aria-hidden': 'true' }),
      el('div', {}, [el('h4', { text: s.title }), el('p', { class: 'mono', text: role }), linkRow(s.links, s.title)]),
    ]);
    row.addEventListener('pointerenter', () => light(s.code));
    row.addEventListener('pointerleave', () => light(null));
    row.addEventListener('focusin', () => light(s.code));
    row.addEventListener('focusout', () => light(null));
    return row;
  };
  board.append(...item.weeks.map((week) => {
    let dots = week.sets.flatMap((set) => Array.from({ length: set.count }, () => el('i', { data: { hue: hue(set.code) } })));
    // Mixed week: the order is shuffled the same way every time.
    if (week.mixed) dots = dots.map((dot, i) => [(i * 7919) % 104729 % 97, dot]).sort((a, b) => a[0] - b[0]).map(([, dot]) => dot);
    return el('article', { class: 'pr-week' }, [
      el('h4', { class: 'display' }, [`Week ${week.week}`, week.mixed ? el('em', { class: 'serif', text: ' mixed' }) : null]),
      el('div', { class: 'pr-dots', 'aria-hidden': 'true' }, dots),
      el('ul', { class: 'pr-sets' }, week.sets.map((set) => {
        const named = set.topics.filter((t) => t.name);
        return el('li', { data: { hue: hue(set.code) } }, [
          el('p', {}, [el('b', { text: String(set.count) }), ` ${set.title}`]),
          el('p', { class: 'pr-topics', text: week.mixed ? 'All modules so far, shuffled.' : named.length
            ? named.map((t) => `M${t.module}: ${t.name}`).join('. ') + '.'
            : `Module ${set.topics.map((t) => t.module).join(', ')}.` }),
        ]);
      })),
    ]);
  }));
  if (motionOK) {
    board.querySelectorAll('.pr-dots').forEach((box) => {
      gsap.set(box.children, { scale: 0 });
      onFirstView(box, () => gsap.to(box.children, { scale: 1, duration: 0.5, ease: 'back.out(2.4)', stagger: { amount: 0.9, from: 'random' }, clearProps: 'transform' }), { threshold: 0.2 });
    });
  }
  return el('article', { class: 'pr-domain' }, [
    el('header', { class: 'pr-head' }, [
      el('h3', { class: 'display', text: item.label }),
      el('p', { class: 'pr-dose' }, [el('b', { class: 'display', text: String(item.daily) }), ` ${plural(item.daily, item.unit).replace(/^\d+ /, '')} a day, six days a week. About ${item.minutes} minutes.`]),
      el('ul', { class: 'pr-sources' }, [
        ...item.past.map((s) => source(s, `Repair · ${Math.round(s.total)}% in semester ${s.semester}${s.cleared ? '' : ' · not cleared'}`)),
        ...item.now.map((s) => source(s, 'This semester')),
      ]),
    ]),
    board,
  ]);
}
