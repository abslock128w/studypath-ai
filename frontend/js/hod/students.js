// Students: everyone in the department as one sortable table (the chart's numbers, in words).

import { el } from '../core/env.js';
import { dataTable, segmented, riskChip, formatPercent, emptyState } from '../app/ui.js';
import { sectionHead, block, areaName, riskRank, selectControl, count } from '../classroom/util.js';
import { openStudent } from './classes.js';

export function mountStudents(host, ctx, params = {}) {
  const { students, classes } = ctx.data;
  host.append(sectionHead({ kicker: 'Everyone', title: 'Students', text: 'Search, sort or filter, then open a student to see why they are where they are.' }));
  if (!students.length) {
    host.append(emptyState({ icon: 'users', title: 'No students yet', text: 'Students appear when a teacher adds them to a class.' }));
    return {};
  }
  let risk = params.risk || 'all';
  let room = 'all';
  const rows = students.map((s) => ({ ...s, class_name: ctx.className(s.class_id), weak: s.weak_areas.map((a) => areaName(a)).join(', ') }));
  const table = dataTable({
    caption: 'Students of the department',
    columns: [
      { key: 'name', label: 'Name', sortable: true },
      { key: 'usn', label: 'USN', sortable: true, mono: true },
      { key: 'class_name', label: 'Class', sortable: true },
      { key: 'average', label: 'Average', sortable: true, align: 'end', render: (r) => formatPercent(r.average, { decimals: 1 }) },
      { key: 'backlogs', label: 'Backlogs', sortable: true, align: 'end' },
      { key: 'weak', label: 'Weak in', render: (r) => r.weak || '–' },
      { key: 'risk', label: 'Risk', sortable: true, value: (r) => riskRank(r.risk), render: (r) => riskChip(r.risk) },
    ],
    rows: [],
    filter: { placeholder: 'Name, USN or weak area', keys: ['name', 'usn', 'weak', 'class_name'] },
    sort: { key: 'risk', dir: 'asc' },
    maxHeight: '70vh',
    onRowClick: (row) => openStudent(ctx, students.find((s) => s.id === row.id)),
    empty: { title: 'Nobody matches', text: 'Try another filter.' },
  });
  const apply = () => table.setRows(rows.filter((s) => (risk === 'all' || s.risk === risk) && (room === 'all' || s.class_id === Number(room))));
  const levels = segmented({
    label: 'Risk level', name: 'hod-risk', value: risk,
    options: [{ value: 'all', label: 'Everyone' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }],
    onChange: (value) => { risk = value; apply(); },
  });
  const pick = selectControl({
    label: 'Class', hideLabel: true, value: 'all',
    options: [{ value: 'all', label: 'All classes' }, ...classes.map((c) => ({ value: c.id, label: c.name }))],
    onChange: (value) => { room = value; apply(); },
  });
  apply();
  host.append(block({ title: count(students.length, 'student'), actions: [levels.node, pick.node], body: table.node, className: 'hd-table' }));
  return {};
}
