// Overview: the department in one picture. What the numbers say in a sentence, every student as a
// signal, how each class is doing, what is likely to go wrong this semester, and who needs help first.

import { el } from '../core/env.js';
import { svgEl } from '../app/icons.js';
import { stat, emptyState, formatPercent } from '../app/ui.js';
import { sectionHead, block, bar, btn, byNeed, areaName, count } from '../classroom/util.js';
import { studentField } from './field.js';
import { riskStrip, studentRow, flagged } from './shared.js';
import { openStudent } from './classes.js';

/** Two or three plain sentences written from the numbers. */
function insight({ totals, classes }) {
  if (!totals.with_marks) return 'No marks are uploaded yet. Once teachers upload them, this page fills itself in.';
  const parts = [`${totals.risk.high} of ${totals.with_marks} students with marks are at high risk.`];
  const weak = totals.weak_areas[0];
  if (weak) parts.push(`${areaName(weak.area, weak.label)} is the most common weak area, for ${count(weak.students, 'student')}.`);
  const worst = classes.flatMap((room) => room.outlook.map((s) => ({ room, s }))).sort((a, b) => flagged(b.s) - flagged(a.s))[0];
  if (worst && flagged(worst.s)) parts.push(`This semester, ${worst.s.title} in ${worst.room.name} needs watching first: ${count(flagged(worst.s), 'student')} may struggle.`);
  return parts.join(' ');
}

function semesterChart(semesters) {
  const W = 560;
  const H = 230;
  const pad = { l: 26, r: 34, t: 34, b: 42 };
  const values = semesters.map((s) => s.average);
  const lo = Math.floor((Math.min(...values) - 6) / 10) * 10;
  const hi = Math.ceil((Math.max(...values) + 4) / 10) * 10;
  const x = (i) => pad.l + (semesters.length === 1 ? 0.5 : i / (semesters.length - 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'hd-trend', role: 'img', 'aria-label': `Average by semester: ${semesters.map((s) => `semester ${s.semester}, ${formatPercent(s.average)}`).join('; ')}` });
  for (let v = lo; v <= hi; v += 10) {
    svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'hd-trend__grid' }));
  }
  svg.append(svgEl('path', { d: semesters.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(s.average).toFixed(1)}`).join(' '), class: 'hd-trend__line' }));
  semesters.forEach((s, i) => {
    svg.append(svgEl('circle', { cx: x(i), cy: y(s.average), r: 5, class: 'hd-trend__dot' }));
    const value = svgEl('text', { x: x(i), y: y(s.average) - 14, class: 'hd-trend__value' });
    value.textContent = formatPercent(s.average);
    const name = svgEl('text', { x: x(i), y: H - 20, class: 'hd-trend__name' });
    name.textContent = `Sem ${s.semester}`;
    const people = svgEl('text', { x: x(i), y: H - 5, class: 'hd-trend__people' });
    people.textContent = `${s.students}`;
    svg.append(value, name, people);
  });
  return svg;
}

function classCard(ctx, room, index) {
  const top = room.outlook.find((s) => flagged(s));
  const card = el('button', { type: 'button', class: 'hd-class' }, [
    el('span', { class: 'hd-class__top' }, [
      el('span', { class: 'hd-class__name display', text: room.name }),
      el('span', { class: 'hd-class__avg' }, [el('b', { text: formatPercent(room.average) }), el('small', { text: 'average' })]),
    ]),
    el('span', { class: 'mono hd-class__meta', text: `Sem ${room.semester} · ${count(room.students, 'student')} · ${room.class_teacher.name || 'No teacher'}` }),
    riskStrip(room.risk),
    el('span', { class: 'hd-class__note', text: top ? `Watch: ${top.title} (${count(flagged(top), 'student')})` : 'No subject stands out this semester.' }),
  ]);
  card.addEventListener('click', () => ctx.openClass(room.id));
  return el('li', { vars: { '--i': String(index) } }, card);
}

export function mountOverview(host, ctx) {
  const { data } = ctx;
  const { totals } = data;
  const field = totals.with_marks ? studentField({
    students: data.students, classes: data.classes, average: totals.average,
    onOpen: (student) => openStudent(ctx, student),
  }) : null;

  host.append(sectionHead({
    kicker: `Head of department · ${count(totals.classes, 'class', 'classes')}`,
    title: 'The department',
    text: insight(data),
    actions: [btn('Add a mentor', { icon: 'userPlus', onClick: () => ctx.go('staff', { add: 'mentor' }) }), btn('Add a teacher', { icon: 'userPlus', kind: 'primary', onClick: () => ctx.go('staff', { add: 'teacher' }) })],
  }));

  host.append(el('div', { class: 'cr-stats' }, [
    stat({ label: 'Average', value: totals.average, suffix: '%', decimals: 1, hint: `${totals.with_marks} students with marks` }),
    stat({ label: 'High risk', value: totals.risk.high, tone: totals.risk.high ? 'low' : undefined, hint: `${totals.risk.medium} more at medium risk` }),
    stat({ label: 'No backlogs', value: totals.no_backlogs, tone: 'good', hint: `${count(totals.backlogs, 'open backlog')} in all` }),
    stat({ label: 'Students', value: totals.students, hint: `${totals.joined} have signed up` }),
    stat({ label: 'Staff', value: totals.teachers + totals.mentors, hint: `${count(totals.teachers, 'teacher')}, ${count(totals.mentors, 'mentor')}` }),
  ]));

  if (!field) {
    host.append(emptyState({ icon: 'chart', title: 'No marks yet', text: 'Add teachers first. When they create classes and upload marks, every student shows here.' }));
    return {};
  }

  host.append(block({
    kicker: 'Every student is a signal', title: 'Where everyone stands',
    text: 'Each mark is one student, placed by average. Point at one to see who it is, or click to open them. High risk means a backlog, an average under 50%, or two or more weak areas.',
    body: field.node, className: 'hd-field',
  }));

  host.append(block({
    kicker: 'Side by side', title: 'How each class is doing',
    body: el('ul', { class: 'hd-classes' }, data.classes.map((room, i) => classCard(ctx, room, i))),
  }));

  const subjects = data.classes.flatMap((room) => room.outlook.map((s) => ({ ...s, room })))
    .filter(flagged).sort((a, b) => flagged(b) - flagged(a) || b.high - a.high).slice(0, 6);
  const most = Math.max(1, ...totals.weak_areas.map((a) => a.students));
  host.append(el('div', { class: 'cr-overview__grid' }, [
    block({
      kicker: 'Prediction', title: 'Likely to struggle this semester',
      text: 'Estimated from past marks in the same kind of subject, and the first internal where it is in.',
      body: subjects.length ? el('ol', { class: 'hd-watch' }, subjects.map((s) => {
        const item = el('button', { type: 'button', class: 'hd-watch__item' }, [
          el('span', { class: 'hd-watch__n display', text: String(flagged(s)) }),
          el('span', { class: 'hd-watch__what' }, [
            el('b', { text: s.title }),
            el('span', { text: `${s.room.name} · ${s.high} high, ${s.medium} medium of ${s.students}` }),
          ]),
          bar(flagged(s) / s.students, { tone: 'average' }),
        ]);
        item.addEventListener('click', () => ctx.openClass(s.room.id, { subject: s.code }));
        return el('li', {}, item);
      })) : emptyState({ icon: 'check', title: 'Nothing stands out', text: 'No subject of this semester looks risky from past marks.' }),
    }),
    el('div', { class: 'hd-stack' }, [
      data.semesters.length > 1 ? block({
        kicker: 'By semester', title: 'Average marks',
        text: 'Every class with marks for that semester. The small number is how many students.',
        body: semesterChart(data.semesters),
      }) : null,
      block({
        kicker: 'Weak areas', title: 'Where students lose marks',
        body: el('ol', { class: 'cr-rank' }, totals.weak_areas.slice(0, 6).map((a, i) => el('li', { class: 'cr-rank__row' }, [
          el('span', { class: 'mono cr-rank__no', text: String(i + 1).padStart(2, '0') }),
          el('span', { class: 'cr-rank__label', text: areaName(a.area, a.label) }),
          bar(a.students / most, { tone: 'average', delay: i * 0.05 }),
          el('span', { class: 'cr-rank__n' }, [el('b', { text: String(a.students) }), a.students === 1 ? 'student' : 'students']),
        ]))),
      }),
    ]),
  ]));

  const first = data.students.filter((s) => s.risk === 'high').sort(byNeed);
  host.append(block({
    kicker: 'Priority', title: 'Students who need help first',
    actions: first.length > 6 ? [btn(`See all ${first.length}`, { onClick: () => ctx.go('students', { risk: 'high' }) })] : [],
    body: first.length ? el('ul', { class: 'cr-attn' }, first.slice(0, 6).map((s) => studentRow(s, {
      note: ctx.className(s.class_id), onClick: () => openStudent(ctx, s),
    }))) : emptyState({ icon: 'check', title: 'Nobody is at high risk', text: 'That can change when new marks are uploaded.' }),
  }));

  return { destroy: () => field.destroy() };
}
