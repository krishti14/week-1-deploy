import { api, message } from './api.js';

const byId = id => document.getElementById(id);
const examList = byId('exams');
const blockList = byId('blocks');
const form = byId('study-form');
const generate = byId('generate');
const upgrade = byId('upgrade');
const accountStatus = byId('account-status');
const planStatus = byId('plan-status');

function addRow(list, kind, values = {}) {
  const limit = kind === 'exam' ? 8 : 14;
  if (list.children.length >= limit) {
    message(planStatus, 'You can add up to ' + limit + (kind === 'exam' ? ' exams.' : ' study blocks.'), true);
    return;
  }
  const row = byId(kind + '-template').content.firstElementChild.cloneNode(true);
  for (const input of row.querySelectorAll('input, textarea')) {
    if (values[input.name] !== undefined) input.value = values[input.name];
  }
  row.querySelector('.remove').addEventListener('click', () => {
    if (list.children.length === 1) {
      row.querySelectorAll('input, textarea').forEach(input => { input.value = ''; });
    } else {
      row.remove();
    }
  });
  list.append(row);
}

function fillInputs({ exams = [{}], blocks = [{}] } = {}) {
  examList.replaceChildren();
  blockList.replaceChildren();
  exams.forEach(exam => addRow(examList, 'exam', exam));
  blocks.forEach(block => addRow(blockList, 'block', block));
}

function readRows(list) {
  return [...list.children].map(row =>
    Object.fromEntries([...row.querySelectorAll('input, textarea')].map(input => [input.name, input.value]))
  );
}

function dateIn(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function showPlan(result) {
  byId('summary').textContent = result.summary;
  const list = byId('sessions');
  list.replaceChildren();
  for (const session of result.sessions) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    const task = document.createElement('p');
    const date = new Date(session.date + 'T' + session.start);
    const when = date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    title.textContent = when + ' · ' + session.minutes + ' min · ' + session.course;
    task.textContent = session.task;
    item.append(title, task);
    list.append(item);
  }
  byId('result').hidden = false;
  generate.textContent = 'Revise my plan';
}

function showAccount(user) {
  byId('account-label').textContent = user.email + (user.paid ? ' · Plus' : ' · Free');
  upgrade.hidden = user.paid;
  byId('account-actions').hidden = false;
}

byId('example').addEventListener('click', () => {
  fillInputs({
    exams: [
      { course: 'Statistics', date: dateIn(4), topics: 'Bayes’ rule, Poisson distribution, binomial practice' },
      { course: 'Biology', date: dateIn(6), topics: 'Cellular respiration, photosynthesis' }
    ],
    blocks: [
      { date: dateIn(1), start: '18:00', minutes: 45 },
      { date: dateIn(2), start: '15:00', minutes: 75 },
      { date: dateIn(3), start: '19:00', minutes: 40 }
    ]
  });
});
byId('add-exam').addEventListener('click', () => addRow(examList, 'exam'));
byId('add-block').addEventListener('click', () => addRow(blockList, 'block'));

form.addEventListener('submit', async event => {
  event.preventDefault();
  generate.disabled = true;
  message(planStatus, 'Putting your study blocks together…');
  try {
    const { result } = await api('plan', { exams: readRows(examList), blocks: readRows(blockList) });
    showPlan(result);
    message(planStatus, 'Your plan is ready.');
  } catch (error) {
    message(planStatus, error.message, true);
  } finally {
    generate.disabled = false;
  }
});

upgrade.addEventListener('click', async () => {
  upgrade.disabled = true;
  try {
    const { url } = await api('checkout', {});
    location.assign(url);
  } catch (error) {
    message(accountStatus, error.message, true);
    upgrade.disabled = false;
  }
});
byId('logout').addEventListener('click', async () => {
  try {
    await api('logout', {});
    location.replace('/login');
  } catch (error) {
    message(accountStatus, error.message, true);
  }
});

async function init() {
  try {
    let { user } = await api('me');
    if (!user) return location.replace('/login');
    showAccount(user);
    const { saved } = await api('plan');
    fillInputs(saved?.inputs);
    if (saved) showPlan(saved.result);
    form.hidden = false;
    message(accountStatus, '');
    const payment = new URLSearchParams(location.search).get('payment');
    if (payment === 'cancelled') message(accountStatus, 'Checkout was cancelled.');
    if (payment === 'success') {
      upgrade.disabled = true;
      message(accountStatus, 'Waiting for Stripe to confirm your payment…');
      for (let i = 0; i < 10 && !user?.paid; i++) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        ({ user } = await api('me'));
      }
      if (user?.paid) showAccount(user);
      message(accountStatus, user?.paid ? 'Plus is active.' : 'Payment confirmation is pending. Refresh in a moment.');
    }
  } catch (error) {
    message(accountStatus, error.message, true);
  }
}
init();
