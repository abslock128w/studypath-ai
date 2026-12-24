// Plan: the student's own path. A flight through their record and their steps (flight.js), the
// problem sets behind it (practice.js), the rules it follows and what it was made from.
// Data: GET /api/me/plan (steps, backlogs, practice, history, prediction, check-in), PUT and DELETE /api/me/checkin.

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import {
  icon, tag, when, skeleton, emptyState, motionOK, plural, modal, toast, formAlert, setFieldErrors, busy,
  describeError, confirmDialog,
} from '../app/ui.js';
import { store } from './store.js';
import { renderFlight } from './flight.js';
import { renderPractice } from './practice.js';
import { pageHead, blockHead, announce } from './util.js';

const BAND_TONE = { Low: 'low', Average: 'average', Good: 'good', Excellent: 'excellent' };
const STYLES = [['visual', 'Pictures and video'], ['reading', 'Reading and notes'], ['practice', 'Solving problems'], ['mixed', 'A mix']];

export function renderPlan(ctx) {
  const body = el('div', { class: 'pl__body' });
  const root = el('section', { class: 'pl' }, body);
  let clean = null;
  const tidy = () => {
    if (clean) clean();
    clean = null;
  };
  let gone = false;

  function load() {
    return when(() => store.plan(), {
      into: body,
      loading: () => el('div', {}, [skeleton({ kind: 'stats', count: 3, label: 'Working out your plan' }), skeleton({ kind: 'cards', count: 2 })]),
      isEmpty: (plan) => !plan || !plan.steps.length,
      empty: () => el('div', {}, [
        pageHead({ kicker: 'Your personal path', title: ['Your marks,', el('em', { class: 'serif', text: 'one way up.' })] }),
        emptyState({
          icon: 'calendar',
          title: 'Your path needs your marks',
          text: 'Once your teacher uploads your marks, your path is worked out from them. Nothing here is made up in the meantime.',
        }),
      ]),
      render: (plan) => {
        tidy();
        const built = build(plan, ctx, refresh);
        if (gone) built.destroy();
        else clean = built.destroy;
        return built.node;
      },
    });
  }

  async function refresh(message) {
    await store.plan({ fresh: true });
    if (gone) return;
    window.scrollTo({ top: 0, behavior: motionOK ? 'smooth' : 'auto' });
    await load();
    announce(message);
  }

  load();
  return {
    node: root,
    destroy() {
      gone = true;
      tidy();
    },
  };
}

function build(plan, ctx, refresh) {
  const flight = renderFlight(plan, ctx, { ask: (label, kind) => checkinButton(plan, refresh, label, kind) });
  const node = el('div', { class: 'pl__layout' }, [flight.node, renderPractice(plan), rules(plan), sources(plan, refresh)]);
  return { node, destroy: flight.destroy };
}

function checkinButton(plan, refresh, label, kind) {
  const button = el('button', { type: 'button', class: `btn ${kind}` }, [el('span', { text: label }), icon('arrow')]);
  button.addEventListener('click', () => openCheckin(plan, refresh));
  return button;
}

// ----- the rules and the research behind them, so anyone can check a step

const REGULATIONS = 'https://vtu.ac.in/wp-content/uploads/2023/05/Regulations-Clr-BE-BTECH-2022-611-02052023.pdf';
const RULES = [
  ['Passing a subject', 'At least 40% in internals, 35% in the exam and 40% together.', 'VTU 22OB 6.3', REGULATIONS],
  ['Backlogs', 'With enough internals, that mark is carried forward and only the exam is written again. Below 40% in internals, the course is taken again.', 'VTU 22OB 4.2 and 4.3', REGULATIONS],
  ['Attendance', '85% in each course. VTU can condone up to 10 points, on special grounds only.', 'VTU 22OB 3.7', REGULATIONS],
  ['Solve, do not reread', 'Testing yourself and spreading practice out work best of ten study methods reviewed.', 'Dunlosky, 2013', 'https://www.aft.org/ae/fall2013/dunlosky'],
  ['Why week 4 is mixed', 'In a school maths trial, mixed practice gave clearly higher scores on a test 30 days later than practising one type at a time.', 'Rohrer and others, 2015', 'https://ies.ed.gov/ncee/wwc/Study/89950'],
  ['How many problems', 'A bigger gap or a backlog means more, within the study time you have. This amount is our own rule of thumb.', 'StudyPath rule', null],
];

function rules(plan) {
  return el('section', { class: 'pl-rules', 'aria-labelledby': 'pl-rules-title' }, [
    blockHead('Check it yourself', 'The rules behind your path', { id: 'pl-rules-title' }),
    plan.scheme === '2022' ? null : el('p', { class: 'pl-sources__text', text: `The clauses are quoted from VTU’s 2022 regulations. Your marks are checked against the pass marks of your own ${plan.scheme} scheme.` }),
    el('dl', { class: 'pl-rules__list' }, RULES.map(([name, text, from, href]) => el('div', {}, [
      el('dt', { text: name }), el('dd', { text }),
      el('dd', { class: 'mono' }, href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: from }) : from),
    ]))),
  ]);
}

// ----- where it comes from

function sources(plan, refresh) {
  const p = plan.prediction;
  const cards = [];
  if (p) {
    cards.push(el('article', { class: 'card pl-model', data: { tone: BAND_TONE[p.band] } }, [
      el('p', { class: 'mono card__kicker', text: 'The model’s estimate' }),
      el('p', { class: 'display pl-model__band', text: p.band }),
      el('p', { class: 'pl-model__sure', text: `${Math.round(p.confidence)}% sure, from four numbers in your marks and your four answers.` }),
      el('ul', { class: 'pl-model__why' }, p.reasons.map((r) => el('li', {}, [
        tag(r.impact === 'positive' ? 'Helps' : 'Holds back', { tone: r.impact === 'positive' ? 'good' : 'low' }),
        el('p', { text: r.reason }),
      ]))),
      el('p', { class: 'mono pl-fine', text: 'The model learned from simulated students. It is an estimate, not a verdict.' }),
    ]));
  }
  const a = plan.checkin;
  const facts = a ? [
    ['Attendance', `${a.attendance}%`], ['Study a day', `${a.study_hours} h`], ['Assignments', `${a.assignment_score}%`],
    ['Learns by', (STYLES.find(([value]) => value === a.learning_style) || ['', a.learning_style])[1]],
  ] : [];
  let forget = null;
  if (a) {
    forget = el('button', { type: 'button', class: 'text-link' }, el('span', { text: 'Delete my answers' }));
    forget.addEventListener('click', async () => {
      const sure = await confirmDialog({ title: 'Delete your four answers?', text: 'Your plan goes back to using your marks only. You can answer again any time.', confirmLabel: 'Delete', danger: true });
      if (!sure) return;
      try {
        await call('/api/me/checkin', { method: 'DELETE' });
        await refresh('Your answers are deleted.');
      } catch (error) {
        toast(describeError(error), { kind: 'error' });
      }
    });
  }
  cards.push(el('article', { class: 'card pl-answers' }, [
    el('p', { class: 'mono card__kicker', text: a ? 'What you told us' : 'What we do not know yet' }),
    a ? el('dl', { class: 'pl-answers__list' }, facts.map(([k, v]) => el('div', {}, [el('dt', { class: 'mono', text: k }), el('dd', { text: v })])))
      : el('p', { class: 'pl-answers__text', text: 'Four quick answers add attendance and study hours to your plan, and let the prediction model estimate your result.' }),
    el('div', { class: 'pl-answers__foot' }, [checkinButton(plan, refresh, a ? 'Update my answers' : 'Answer 4 questions', a ? 'btn--ghost' : 'btn--primary'), forget]),
    el('p', { class: 'mono pl-fine', text: 'Your teachers do not see these answers.' }),
  ]));
  return el('section', { class: 'pl-sources', 'aria-labelledby': 'pl-src' }, [
    blockHead('Where it comes from', 'Nothing here is random', { id: 'pl-src' }),
    el('p', { class: 'pl-sources__text', text: 'Fixed rules read your marks, your class’s pass rules, this semester’s subjects, your journeys and your assignments. Change any of them and the plan changes with it.' }),
    el('div', { class: 'pl-sources__grid' }, cards),
  ]);
}

// ----- the four questions

function slider({ name, label, min, max, step, value, unit }) {
  const id = `ci-${name}`;
  const out = el('output', { class: 'display pl-range__out', for: id });
  const input = el('input', { type: 'range', id, name, min, max, step, value, class: 'pl-range__in', 'aria-describedby': `${id}-error` });
  const paint = () => {
    out.textContent = `${input.value}${unit}`;
    input.setAttribute('aria-valuetext', `${input.value}${unit}`);
    input.style.setProperty('--at', `${((input.value - min) / (max - min)) * 100}%`);
  };
  input.addEventListener('input', paint);
  paint();
  return el('div', { class: 'fld pl-range' }, [
    el('div', { class: 'pl-range__top' }, [el('label', { for: id, text: label }), out]), input,
    el('p', { class: 'fld__error', id: `${id}-error`, 'aria-live': 'polite' }),
  ]);
}

function openCheckin(plan, refresh) {
  const a = plan.checkin || { attendance: 75, study_hours: 2, assignment_score: 60, learning_style: 'mixed' };
  const alert = formAlert();
  const submit = el('button', { type: 'submit', class: 'btn btn--primary' }, [el('span', { 'data-label': '', text: 'Rebuild my plan' }), icon('arrow')]);
  const form = el('form', { class: 'pl-form', novalidate: '' }, [
    alert.node,
    slider({ name: 'attendance', label: 'Your attendance this semester', min: 0, max: 100, step: 1, value: a.attendance, unit: '%' }),
    slider({ name: 'study_hours', label: 'Hours you study on a normal day', min: 0, max: 12, step: 0.5, value: a.study_hours, unit: ' h' }),
    slider({ name: 'assignment_score', label: 'Your usual assignment score', min: 0, max: 100, step: 1, value: a.assignment_score, unit: '%' }),
    el('fieldset', { class: 'pl-style' }, [
      el('legend', { text: 'How you like to study' }),
      el('div', { class: 'pl-style__grid' }, STYLES.map(([value, label]) => {
        const radio = el('input', { type: 'radio', name: 'learning_style', value });
        radio.checked = value === a.learning_style;
        return el('label', {}, [radio, el('span', { text: label })]);
      })),
    ]),
    submit,
  ]);
  const dialog = modal({ kicker: 'Only you see this', title: 'Four quick answers', content: form });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    alert.clear();
    const data = Object.fromEntries(new FormData(form));
    const done = busy(submit, 'Rebuilding');
    try {
      await call('/api/me/checkin', {
        method: 'PUT',
        json: { ...data, attendance: Number(data.attendance), study_hours: Number(data.study_hours), assignment_score: Number(data.assignment_score) },
      });
      await dialog.close();
      await refresh(`Your plan is rebuilt with your answers.`);
      const count = (store.peek('plan') || { steps: [] }).steps.length;
      toast(`Plan rebuilt: ${plural(count, 'step')} for you.`, { kind: 'ok' });
    } catch (error) {
      if (error.fields) setFieldErrors(form, error.fields);
      alert.show(describeError(error));
    } finally {
      done();
    }
  });
}
