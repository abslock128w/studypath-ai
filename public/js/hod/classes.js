// Classes: the comparison table, one class in a drawer (who teaches it, what this semester looks
// like, its students) and one student in a drawer (why they are where they are).

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import {
  dataTable, drawer, emptyState, errorState, skeleton, when, riskChip, formatPercent, toast, describeError, stat, tag,
} from '../app/ui.js';
import { sectionHead, block, btn, bar, byNeed, areaName, count, selectControl } from '../classroom/util.js';
import { riskStrip, studentRow, reasons, flagged } from './shared.js';

const detail = (id) => call(`/api/department/classrooms/${id}`);

export function mountClasses(host, ctx) {
  const { classes } = ctx.data;
  host.append(sectionHead({
    kicker: 'Side by side', title: 'Classes',
    text: 'Compare every class, then open one to see its subjects and students, or to give it another teacher.',
  }));
  if (!classes.length) {
    host.append(emptyState({ icon: 'users', title: 'No classes yet', text: 'A teacher creates a class after signing in. Add a teacher to get started.', action: { label: 'Add a teacher', onClick: () => ctx.go('staff', { add: 'teacher' }) } }));
    return {};
  }
  const table = dataTable({
    caption: 'Classes of the department',
    columns: [
      { key: 'name', label: 'Class', sortable: true },
      { key: 'semester', label: 'Sem', sortable: true, align: 'end' },
      { key: 'teacher', label: 'Class teacher', sortable: true, value: (r) => r.class_teacher.name },
      { key: 'students', label: 'Students', sortable: true, align: 'end' },
      { key: 'average', label: 'Average', sortable: true, align: 'end', render: (r) => formatPercent(r.average, { decimals: 1 }) },
      { key: 'risk', label: 'Risk', sortable: true, value: (r) => r.risk.high, render: (r) => riskStrip(r.risk), width: '24%' },
      { key: 'backlogs', label: 'Backlogs', sortable: true, align: 'end' },
      { key: 'steps', label: 'Journey steps done', sortable: true, align: 'end', value: (r) => (r.steps_total ? r.steps_done / r.steps_total : null), render: (r) => (r.steps_total ? `${r.steps_done} of ${r.steps_total}` : '–') },
    ],
    rows: classes,
    onRowClick: (row) => ctx.openClass(row.id),
  });
  host.append(block({ title: count(classes.length, 'class', 'classes'), body: table.node, className: 'hd-table' }));
  return {};
}

function subjectList(subjects, onStudent, open) {
  if (!subjects.length) return el('p', { class: 'cr-note', text: 'Nothing to predict yet: this needs marks from earlier semesters.' });
  return el('div', { class: 'hd-subjects' }, subjects.map((s) => {
    const n = flagged(s);
    const more = el('details', { class: 'hd-subject', open: open === s.code ? '' : undefined }, [
      el('summary', {}, [
        el('span', { class: 'hd-subject__title' }, [el('b', { text: s.title }), el('span', { class: 'mono', text: s.code })]),
        el('span', { class: 'hd-subject__n', text: n ? `${n} may struggle` : 'Looks fine' }),
        el('span', { class: 'hd-subject__facts', text: `Expected ${formatPercent(s.expected)}${s.internal_average === null ? '' : ` · first internal ${formatPercent(s.internal_average)}`}` }),
        bar(n / Math.max(1, s.students), { tone: 'average' }),
      ]),
      n ? el('ul', { class: 'cr-attn' }, s.at_risk.map((p) => studentRow(p, {
        why: whyFlagged(p), onClick: () => onStudent(p),
      }))) : el('p', { class: 'cr-note', text: 'No student is flagged for this subject.' }),
    ]);
    return more;
  }));
}

/** "Expected 45%. Mathematics: 49, 47, 41 in semesters 1 to 3. First internal 8 of 25." */
export function whyFlagged(p) {
  const parts = [`Expected ${formatPercent(p.expected)}`];
  const history = (p.area && p.area.history) || [];
  if (history.length) parts.push(`${areaName(p.area.area, p.area.label)} ${history.map((h) => `${Math.round(h.average)}%`).join(' → ')}`);
  for (const test of p.internals || []) parts.push(`internal ${test.test}: ${test.score}/${test.max}`);
  return parts.join(' · ');
}

export function openClass(ctx, id, { subject } = {}) {
  const room = ctx.data.classes.find((r) => r.id === id);
  if (!room) return;
  const students = ctx.data.students.filter((s) => s.class_id === id).sort(byNeed);
  const outlook = el('div');
  const teacher = el('div');
  const panel = drawer({
    title: room.name,
    kicker: `VTU ${room.scheme} · ${room.branch} · Semester ${room.semester}`,
    content: el('div', { class: 'hd-drawer' }, [
      el('div', { class: 'cr-stats' }, [
        stat({ label: 'Average', value: room.average, suffix: '%', decimals: 1 }),
        stat({ label: 'High risk', value: room.risk.high, tone: room.risk.high ? 'low' : undefined }),
        stat({ label: 'Backlogs', value: room.backlogs }),
      ]),
      riskStrip(room.risk),
      block({ kicker: 'Prediction', title: `Semester ${room.semester}, subject by subject`, text: 'Open a subject to see who may struggle, and why.', body: outlook }),
      block({ kicker: 'Class teacher', title: room.class_teacher.name || 'Nobody', text: `${count(room.mentors, 'mentor')} in this class.`, body: teacher }),
      block({
        kicker: 'Roster', title: count(students.length, 'student'),
        body: el('ul', { class: 'cr-attn hd-roster' }, students.map((s) => studentRow(s, { onClick: () => swapTo(s) }))),
      }),
    ]),
  });
  function swapTo(student) {
    const full = ctx.data.students.find((s) => s.id === student.id) || student;
    panel.close();
    openStudent(ctx, full, { back: () => openClass(ctx, id) });
  }
  when(() => detail(id), {
    into: outlook, loading: () => skeleton({ kind: 'text', lines: 5, label: 'Working out the predictions' }),
    render: (answer) => subjectList(answer.outlook.subjects, swapTo, subject),
  });
  when(() => call('/api/department/staff'), {
    into: teacher, loading: () => skeleton({ kind: 'text', lines: 1, label: 'Loading teachers' }),
    render: ({ staff }) => {
      const options = staff.filter((p) => p.role === 'teacher').map((p) => ({ value: p.id, label: `${p.name} (${p.username})` }));
      if (!options.some((o) => o.value === room.class_teacher.id)) options.unshift({ value: room.class_teacher.id, label: room.class_teacher.name || 'Current teacher' });
      const save = btn('Give the class', {
        onClick: async () => {
          save.disabled = true;
          try {
            await call(`/api/department/classrooms/${id}`, { method: 'PATCH', json: { class_teacher_id: Number(pick.select.value) } });
            toast(`${room.name} now has another class teacher.`, { kind: 'ok' });
            panel.close();
            await ctx.reload();
          } catch (error) {
            toast(`The class was not changed. ${describeError(error)}`, { kind: 'error' });
            save.disabled = false;
          }
        },
      });
      save.disabled = true;
      const pick = selectControl({
        label: 'Give this class to', options, value: room.class_teacher.id,
        onChange: (value) => { save.disabled = Number(value) === room.class_teacher.id; },
      });
      return el('div', { class: 'hd-handover' }, [pick.node, save]);
    },
    error: (error) => errorState(error),
  });
}

export function openStudent(ctx, student, { back } = {}) {
  const room = ctx.data.classes.find((r) => r.id === student.class_id);
  const outlook = el('div');
  let panel = null;
  const actions = back ? [{ label: `Back to ${room.name}`, onClick: (close) => { close(); back(); } }] : [];
  panel = drawer({
    title: student.name,
    kicker: `${student.usn} · ${room ? room.name : ''}`,
    actions,
    content: el('div', { class: 'hd-drawer' }, [
      el('div', { class: 'hd-person' }, [riskChip(student.risk), el('span', { text: reasons(student) })]),
      el('div', { class: 'cr-stats' }, [
        stat({ label: 'Average', value: student.average, suffix: '%', decimals: 1 }),
        stat({ label: 'Backlogs', value: student.backlogs, tone: student.backlogs ? 'low' : undefined }),
        stat({ label: 'Steps done', value: student.steps_done, hint: student.steps_total ? `of ${student.steps_total}` : 'No journey yet' }),
      ]),
      student.weak_areas.length ? block({ kicker: 'Weak areas', title: 'Where the marks go', body: el('p', { class: 'hd-tags' }, student.weak_areas.map((a) => tag(areaName(a), { tone: 'low' }))) }) : null,
      block({ kicker: 'Prediction', title: `What may go wrong in semester ${room.semester}`, body: outlook }),
      el('p', { class: 'cr-note', text: `Class teacher: ${room.class_teacher.name || 'nobody yet'}. Marks and journeys are changed by the teacher, not here.` }),
    ]),
  });
  when(() => detail(room.id), {
    into: outlook, loading: () => skeleton({ kind: 'text', lines: 3, label: 'Working out the predictions' }),
    render: (answer) => {
      const list = answer.outlook.subjects.flatMap((s) => s.at_risk.filter((p) => p.id === student.id).map((p) => ({ s, p })))
        .sort((a, b) => a.p.expected - b.p.expected);
      if (!list.length) return el('p', { class: 'cr-note', text: 'No subject of this semester is flagged for this student.' });
      return el('ul', { class: 'hd-risks' }, list.map(({ s, p }) => el('li', {}, [
        el('div', {}, [el('b', { text: s.title }), riskChip(p.risk)]),
        el('p', { text: whyFlagged(p) }),
      ])));
    },
  });
  return panel;
}
