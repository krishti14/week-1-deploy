import { api, message } from './api.js';

const signup = location.pathname === '/signup';
const form = document.querySelector('#account');
const button = form.querySelector('button');
const status = document.querySelector('#status');
const link = document.querySelector('#switch');
const label = signup ? 'Create account' : 'Log in';
document.querySelector('#heading').textContent = label;
document.title = label + ' | Student Reset Kit';
button.textContent = label;
form.elements.password.autocomplete = signup ? 'new-password' : 'current-password';
link.href = signup ? '/login' : '/signup';
link.textContent = signup ? 'Already have an account? Log in' : 'New here? Create an account';

form.addEventListener('submit', async event => {
  event.preventDefault();
  button.disabled = true;
  message(status, signup ? 'Creating your account…' : 'Logging in…');
  try {
    await api(signup ? 'signup' : 'login', Object.fromEntries(new FormData(form)));
    location.replace('/planner');
  } catch (error) {
    message(status, error.message, true);
  } finally {
    button.disabled = false;
  }
});
