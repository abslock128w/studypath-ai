// Change your own password (POST /api/auth/password). The form is a card on the student's Account
// page and a dialog behind the key button on every staff page.

import { el } from '../core/env.js';
import { call } from '../core/session.js';
import { icon } from './icons.js';
import {
  field, passwordInput, setFieldError, setFieldErrors, clearFieldErrors, formAlert, busy, describeError,
} from './forms.js';
import { shake } from './motion.js';
import { toast, modal } from './overlays.js';

/** The form. onDone() runs after the password has changed. */
export function passwordForm({ onDone } = {}) {
  const alert = formAlert();
  const current = passwordInput({ name: 'current_password', autocomplete: 'current-password', required: '' });
  const next = passwordInput({ name: 'new_password', autocomplete: 'new-password', required: '', minlength: '10' });
  const again = passwordInput({ name: 'confirm_password', autocomplete: 'new-password', required: '' });
  const submit = el('button', { type: 'submit', class: 'btn btn--primary' }, [el('span', { 'data-label': '', text: 'Change password' }), icon('key')]);
  const form = el('form', { class: 'ac-form', novalidate: '', 'aria-label': 'Change your password' }, [
    alert.node,
    field('Current password', current),
    field('New password', next, { hint: 'At least 10 characters. A short sentence is easy to remember and hard to guess.' }),
    field('New password again', again),
    el('div', { class: 'ac-form__foot' }, [submit, el('p', { class: 'ac-form__note', text: 'You stay signed in here. Other devices are signed out.' })]),
  ]);
  const inputs = form.querySelectorAll('input');
  for (const input of inputs) {
    input.addEventListener('input', () => {
      if (input.getAttribute('aria-invalid') === 'true') setFieldError(input, '');
    });
  }
  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    clearFieldErrors(form);
    alert.clear();
    const values = Object.fromEntries(new FormData(form));
    const problems = {};
    if (!values.current_password) problems.current_password = 'Enter your current password.';
    if (!values.new_password) problems.new_password = 'Choose a new password.';
    else if (values.new_password === values.current_password) problems.new_password = 'Choose a password different from the current one.';
    if (values.new_password && values.confirm_password !== values.new_password) problems.confirm_password = 'This does not match the new password.';
    if (Object.keys(problems).length) {
      setFieldErrors(form, problems);
      shake(form);
      return;
    }
    sending = true;
    const done = busy(submit, 'Changing');
    try {
      await call('/api/auth/password', { method: 'POST', json: { current_password: values.current_password, new_password: values.new_password } });
      form.reset();
      alert.show('Password changed. You stay signed in here; other devices are signed out.', { kind: 'ok' });
      toast('Your password is changed.', { kind: 'ok' });
      if (onDone) onDone();
    } catch (error) {
      if (error.status === 401 && error.code === 'invalid_credentials') {
        setFieldErrors(form, { current_password: 'That is not your current password.' });
      } else if (error.status === 401) {
        alert.show('Your session has ended. Sign in again to change your password.', { action: { label: 'Sign in', href: `/login?next=${encodeURIComponent(window.location.pathname)}` } });
      } else if (error.status === 400 && error.fields) {
        const { unmatched } = setFieldErrors(form, error.fields);
        if (Object.keys(unmatched).length) alert.show(error.message);
      } else {
        alert.show(describeError(error));
      }
      shake(form);
    } finally {
      sending = false;
      done();
    }
  });
  return form;
}

export function openPasswordDialog() {
  let dialog = null;
  dialog = modal({
    title: 'Change your password', kicker: 'Your account', size: 'sm',
    content: passwordForm({ onDone: () => dialog.close() }),
  });
}
