// Account: your details, a new password (POST /api/auth/password) and sign out.

import { el } from '../core/env.js';
import { logout } from '../core/session.js';
import { icon, busy, leave, when, skeleton } from '../app/ui.js';
import { passwordForm } from '../app/password.js';
import { store } from './store.js';
import { pageHead } from './util.js';

export function renderAccount(ctx) {
  const details = el('div', { class: 'ac-details__body' });
  const root = el('section', { class: 'ac' }, [
    pageHead({ kicker: 'Account', title: ['Your', el('em', { class: 'serif', text: 'account.' })] }),
    el('div', { class: 'ac__grid', 'data-stagger': '' }, [
      el('article', { class: 'card ac-details', 'aria-labelledby': 'ac-details-title' }, [
        el('header', { class: 'card__head' }, [
          el('p', { class: 'mono card__kicker', text: 'Signed in as' }),
          el('h2', { class: 'card__title', id: 'ac-details-title', text: (ctx.user && (ctx.user.display_name || ctx.user.username)) || 'You' }),
        ]),
        details,
      ]),
      passwordCard(),
      signOutCard(),
    ]),
  ]);
  when(() => store.profile(), {
    into: details,
    loading: () => skeleton({ kind: 'text', lines: 4, label: 'Loading your details' }),
    render: (profile) => detailList(profile, ctx.user),
    error: () => detailList(null, ctx.user),
  });
  return { node: root };
}

function detailList(profile, user) {
  const s = (profile && profile.student) || {};
  const c = s.classroom || {};
  const rows = [
    ['USN', s.usn || (user && user.username) || '–'],
    ['Class', c.name ? [c.name, c.section ? `section ${c.section}` : null].filter(Boolean).join(', ') : '–'],
    ['Branch and scheme', c.branch ? `${c.branch}, VTU ${c.scheme} scheme` : '–'],
    ['Semester', c.semester ? String(c.semester) : '–'],
    ['Mentor', s.mentor && s.mentor.name ? s.mentor.name : 'Not assigned yet'],
  ];
  return el('dl', { class: 'ac-dl' }, rows.map(([k, v]) => el('div', {}, [el('dt', { class: 'mono', text: k }), el('dd', { text: v })])));
}

function passwordCard() {
  return el('article', { class: 'card ac-password', 'aria-labelledby': 'ac-pw-title' }, [
    el('header', { class: 'card__head' }, [
      el('p', { class: 'mono card__kicker', text: 'Security' }),
      el('h2', { class: 'card__title', id: 'ac-pw-title', text: 'Change your password' }),
    ]),
    passwordForm(),
  ]);
}

function signOutCard() {
  const button = el('button', { type: 'button', class: 'btn btn--ghost' }, [el('span', { 'data-label': '', text: 'Sign out' }), icon('logout')]);
  button.addEventListener('click', async () => {
    const done = busy(button, 'Signing out');
    try {
      await logout();
    } catch (error) {
      console.warn('[account] sign-out request failed:', error);
    }
    done({ keepLabel: true });
    await leave('/login', { replace: true });
  });
  return el('article', { class: 'card ac-out' }, [
    el('header', { class: 'card__head' }, [
      el('p', { class: 'mono card__kicker', text: 'Leaving' }),
      el('h2', { class: 'card__title', text: 'Sign out on this device' }),
    ]),
    el('p', { class: 'ac-out__text', text: 'On a shared computer, always sign out when you finish.' }),
    el('div', {}, button),
  ]);
}
