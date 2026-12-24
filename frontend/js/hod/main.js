// The head of department's page (/hod): every class in one picture, and the staff accounts.
//
// One answer (GET /api/department) feeds Overview, Classes and Students; Teachers loads
// GET /api/department/staff on first use. The HOD changes no marks: the only writes are staff
// accounts and who teaches a class.

import { el } from '../core/env.js';
import { call, requireRole } from '../core/session.js';
import { mountShell, bootPage, errorState, toast } from '../app/ui.js';
import { openPasswordDialog } from '../app/password.js';
import { learnAreaLabels } from '../classroom/util.js';
import { mountOverview } from './overview.js';
import { mountClasses, openClass } from './classes.js';
import { mountStudents } from './students.js';
import { mountStaff } from './staff.js';
import { mountSubjects } from './subjects.js';

const NAV = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'classes', label: 'Classes', icon: 'path' },
  { id: 'students', label: 'Students', icon: 'users' },
  { id: 'subjects', label: 'Subjects', icon: 'book' },
  { id: 'staff', label: 'Staff', icon: 'key' },
];

const SECTIONS = { overview: mountOverview, classes: mountClasses, students: mountStudents, subjects: mountSubjects, staff: mountStaff };

bootPage(async () => {
  const user = await requireRole(['admin']);
  const shellOptions = { user, onAccount: openPasswordDialog, backdrop: { formation: 'nebula', intensity: 0.16 } };

  let data;
  try {
    data = await call('/api/department');
  } catch (error) {
    const shell = mountShell({ ...shellOptions, nav: [] });
    shell.show(el('div', { class: 'cr-solo' }, errorState(error, () => window.location.reload())));
    return;
  }
  learnAreaLabels(data.totals.weak_areas);

  let shell = null;
  let active = null;
  let params = {};

  const ctx = {
    user,
    get data() {
      return data;
    },
    className: (id) => (data.classes.find((room) => room.id === id) || {}).name || '',
    openClass: (id, options) => openClass(ctx, id, options),
    go(id, next = {}) {
      params = next;
      shell.navigate(id);
    },
    /** Read the numbers again after a change, then draw the open section again. */
    async reload() {
      data = await call('/api/department');
      if (shell && shell.current) shell.show(mount(shell.current), { focus: false });
    },
  };

  function mount(id) {
    if (active && active.destroy) active.destroy();
    const host = el('section', { class: `cr-section hod-${id}`, 'data-section': id });
    const given = params;
    params = {};
    active = SECTIONS[id](host, ctx, given) || null;
    return host;
  }

  shell = mountShell({ ...shellOptions, nav: NAV, onNavigate: (id) => mount(id) });

  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason && event.reason.status === 401) {
      toast('Your session has ended. Sign in again to carry on.', { kind: 'error' });
      event.preventDefault();
    }
  });
});
