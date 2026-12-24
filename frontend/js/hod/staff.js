// Teachers: every staff account. Add a teacher or mentor (the one-time password is shown once),
// reset a password, or remove an account.

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import {
  dataTable, when, skeleton, modal, confirmDialog, field, input, segmented, formAlert, setFieldErrors, describeError,
  toast, tag, emptyState,
} from '../app/ui.js';
import { icon, btn, sectionHead, block, copyText, announce, count, selectControl } from '../classroom/util.js';

export function mountStaff(host, ctx, params = {}) {
  const body = el('div');
  host.append(
    sectionHead({
      kicker: 'Staff accounts', title: 'Teachers and mentors',
      text: 'Teachers run classes and upload marks. Mentors look after the students a teacher gives them.',
      actions: [
        btn('Add a mentor', { icon: 'userPlus', onClick: () => addDialog('mentor') }),
        btn('Add a teacher', { icon: 'userPlus', kind: 'primary', onClick: () => addDialog('teacher') }),
      ],
    }),
    body,
  );

  const load = () => when(() => call('/api/department/staff'), {
    into: body,
    loading: () => skeleton({ kind: 'table', rows: 5, label: 'Loading staff accounts' }),
    render: ({ staff }) => {
      if (!staff.length) return emptyState({ icon: 'users', title: 'No staff yet', text: 'Add the first one. They sign in with the username and one-time password you give them.' });
      const teachers = staff.filter((p) => p.role === 'teacher').length;
      const table = dataTable({
        caption: 'Staff accounts',
        columns: [
          { key: 'name', label: 'Name', sortable: true },
          { key: 'username', label: 'Username', sortable: true, mono: true },
          { key: 'role', label: 'Role', sortable: true, render: (p) => tag(p.role === 'teacher' ? 'Teacher' : 'Mentor', { tone: p.role === 'teacher' ? 'accent' : 'neutral' }) },
          { key: 'work', label: 'Works with', render: work },
          { key: 'actions', label: 'Actions', align: 'end', render: actions },
        ],
        rows: staff,
        filter: { placeholder: 'Name or username', keys: ['name', 'username'] },
      });
      return block({ title: `${count(teachers, 'teacher')}, ${count(staff.length - teachers, 'mentor')}`, body: table.node, className: 'hd-table' });
    },
  });

  function work(p) {
    const parts = [];
    if (p.classes.length) parts.push(`Teaches ${p.classes.map((c) => c.name).join(', ')}`);
    if (p.mentoring.length) parts.push(`${count(p.mentees, 'mentee')} in ${p.mentoring.map((c) => c.name).join(', ')}`);
    return parts.join(' · ') || 'No class yet';
  }

  function actions(p) {
    return el('span', { class: 'hd-actions' }, [
      btn('New password', { icon: 'key', attrs: { 'aria-label': `New password for ${p.name}` }, onClick: () => reset(p) }),
      btn('Remove', { icon: 'trash', attrs: { 'aria-label': `Remove ${p.name}` }, onClick: () => remove(p) }),
    ]);
  }

  async function reset(p) {
    const ok = await confirmDialog({
      title: `New password for ${p.name}?`, confirmLabel: 'Make a new password',
      text: 'Their current password stops working and they are signed out everywhere. You get a one-time password to pass on.',
    });
    if (!ok) return;
    try {
      const data = await call(`/api/department/staff/${p.id}/reset-password`, { method: 'POST' });
      passwordDialog({ title: 'New password ready', person: p, password: data.temporary_password });
    } catch (error) {
      toast(`The password was not changed. ${describeError(error)}`, { kind: 'error' });
    }
  }

  async function remove(p) {
    if (p.classes.length) {
      modal({
        title: 'This teacher still has a class', kicker: p.name, size: 'sm',
        content: `${p.name} teaches ${p.classes.map((c) => c.name).join(', ')}. Give the class to another teacher first, then remove the account.`,
        actions: [{ label: 'Cancel' }, { label: `Open ${p.classes[0].name}`, kind: 'primary', onClick: (close) => { close(); ctx.openClass(p.classes[0].id); } }],
      });
      return;
    }
    const ok = await confirmDialog({
      title: `Remove ${p.name}?`, confirmLabel: 'Remove account', danger: true,
      text: p.mentees ? `${count(p.mentees, 'student')} will be left without a mentor. This cannot be undone.` : 'They can no longer sign in. This cannot be undone.',
    });
    if (!ok) return;
    try {
      await call(`/api/department/staff/${p.id}`, { method: 'DELETE' });
      toast(`${p.name} was removed.`, { kind: 'ok' });
      ctx.reload();
    } catch (error) {
      toast(`${p.name} was not removed. ${describeError(error)}`, { kind: 'error' });
    }
  }

  function addDialog(kind = 'teacher') {
    const alert = formAlert();
    const name = input({ name: 'name', maxlength: 120, autocomplete: 'off', placeholder: 'Prof. Meera Nair' });
    const username = input({ name: 'username', maxlength: 40, autocomplete: 'off', autocapitalize: 'none', placeholder: 'meera.nair' });
    let typed = false;
    username.addEventListener('input', () => { typed = Boolean(username.value); });
    // Suggest a username from the name until one is typed: "Prof. Meera Nair" -> meera.nair
    name.addEventListener('input', () => {
      if (typed) return;
      username.value = name.value.toLowerCase().replace(/\b(prof|dr|mr|mrs|ms)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '.').replace(/^[.0-9]+|\.+$/g, '').slice(0, 40);
    });
    const { classes } = ctx.data;
    const pick = selectControl({
      label: 'Class', value: '',
      options: [{ value: '', label: 'No class yet' }, ...classes.map((c) => ({ value: c.id, label: `${c.name} (${c.class_teacher.name || 'no teacher'})` }))],
    });
    const place = el('div', { hidden: kind === 'mentor' && classes.length ? undefined : '' }, [
      pick.node, el('p', { class: 'cr-note', text: 'The class teacher then gives them their students.' }),
    ]);
    const role = segmented({
      label: 'Role', name: 'staff-role', value: kind,
      options: [{ value: 'teacher', label: 'Teacher' }, { value: 'mentor', label: 'Mentor' }],
      onChange: (value) => { place.hidden = value !== 'mentor' || !classes.length; },
    });
    const form = el('form', { class: 'cr-form', novalidate: '' }, [
      alert.node,
      role.node,
      field('Name', name, { hint: 'Shown to students and other staff.' }),
      field('Username', username, { hint: 'What they sign in with. Lowercase letters, digits, dots, underscores or hyphens.' }),
      place,
      el('button', { type: 'submit', hidden: '' }),
    ]);
    const save = async (close) => {
      alert.clear();
      const missing = {};
      if (!name.value.trim()) missing.name = 'Enter their name.';
      if (!username.value.trim()) missing.username = 'Enter a username.';
      if (Object.keys(missing).length) {
        setFieldErrors(form, missing);
        return;
      }
      try {
        const data = await call('/api/department/staff', { method: 'POST', json: {
          name: name.value.trim(), username: username.value.trim(), role: role.value,
          ...(role.value === 'mentor' && pick.select.value ? { classroom_id: Number(pick.select.value) } : {}),
        } });
        close();
        ctx.reload();
        passwordDialog({ title: `${data.person.name} is added`, person: data.person, password: data.temporary_password, again: true });
      } catch (error) {
        const { unmatched } = error.fields ? setFieldErrors(form, error.fields) : { unmatched: { all: describeError(error) } };
        if (Object.keys(unmatched).length) alert.show(Object.values(unmatched).join(' '));
      }
    };
    const dialog = modal({
      title: 'Add a teacher or mentor', kicker: 'New staff account', size: 'sm', content: form,
      actions: [{ label: 'Cancel' }, { label: 'Create account', kind: 'primary', onClick: save }],
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save(dialog.close);
    });
  }

  function passwordDialog({ title, person, password, again }) {
    const copy = btn('Copy password', {
      icon: 'copy',
      onClick: async () => {
        const ok = await copyText(password);
        copy.querySelector('[data-label]').textContent = ok ? 'Copied' : 'Copy failed: select it by hand';
        announce(ok ? 'Password copied.' : 'Could not copy. Select the password and copy it yourself.');
      },
    });
    modal({
      title, kicker: 'Shown once', size: 'sm',
      content: [
        el('p', { class: 'dlg__text', text: `${person.name} can sign in with this username and password.` }),
        el('dl', { class: 'cr-secret' }, [
          el('div', {}, [el('dt', { class: 'mono', text: 'Username' }), el('dd', { class: 'cr-secret__user', text: person.username })]),
          el('div', {}, [el('dt', { class: 'mono', text: 'One-time password' }), el('dd', {}, el('p', { class: 'cr-secret__value', text: password }))]),
        ]),
        copy,
        el('div', { class: 'cr-callout cr-callout--warn' }, [icon('alert'), el('p', { text: 'This password is shown only now. Ask them to change it with the key button after signing in.' })]),
      ],
      actions: [
        again ? { label: 'Add another', onClick: (close) => { close(); addDialog(person.role); } } : null,
        { label: 'Done', kind: 'primary' },
      ].filter(Boolean),
    });
  }

  load();
  if (params.add) setTimeout(() => addDialog(params.add), 350);
  return {};
}
