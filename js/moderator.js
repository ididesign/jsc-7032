import { bestWindows, rankSlots, whoIsFree } from './analysis.js';
import { createApi, isConfigured, randomToken } from './api.js';
import {
  DAYS, SLOTS_PER_DAY, ZONES, currentMonday, detectZone, firstLocalShift, formatDate, formatRange,
  formatTime, slotStart, toRuns, zoneName,
} from './time.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const names = (people) => people.map((r) => r.name).join(', ');

let api, poll, responses;
const weekStart = currentMonday();
const view = { length: 2, who: 'all', zone: detectZone().id, slot: null };

const dayName = (slot) => DAYS[Math.floor(slot / SLOTS_PER_DAY)];
const range = (slot, length, zone = view.zone) => formatRange(weekStart, slot, length, zone);
const participantUrl = (params) => {
  const url = new URL('./', location.href);
  url.search = '';
  url.hash = new URLSearchParams(params);
  return url.href;
};

// ------------------------------------------------------------- small helpers

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { prompt('Copy this link:', text); }
}

function confirmDialog({ title, text, yes, check }) {
  const d = $('dialog');
  const box = $('dialog-check').firstElementChild;
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text;
  $('dialog-yes').textContent = yes;
  $('dialog-check').hidden = !check;
  $('dialog-check').lastElementChild.textContent = check ?? '';
  box.checked = false;
  d.returnValue = 'no';
  d.showModal();
  return new Promise((resolve) => d.addEventListener('close',
    () => resolve(d.returnValue === 'yes' ? { checked: box.checked } : null), { once: true }));
}

// Runs an action, refreshes, and reports the result either way.
async function run(action, done) {
  try { await action(); await load(); if (done) toast(done); }
  catch (error) { toast(error.message); }
}

// ------------------------------------------------------------- drawing the page

function drawHeader() {
  const n = responses.length, total = poll.member_count;
  $('count').textContent = n >= total ? `All ${total} members have replied` : `${n} of ${total} members have replied`;
  $('replies').replaceChildren(
    ...responses.map((r) => el('li', { textContent: r.name })),
    ...Array.from({ length: Math.max(0, total - n) }, () => el('li', { className: 'waiting', textContent: 'Waiting' })),
  );
}

function tally(people) {
  const missing = responses.filter((r) => !people.includes(r));
  if (people.length >= poll.member_count) return el('strong', { className: 'full', textContent: `All ${poll.member_count} are free` });
  const text = `${people.length} of ${poll.member_count} free`;
  if (!missing.length) return el('span', { textContent: `${text}: everyone who has replied` });
  return el('span', { textContent: `${text}. Can't make it: ${names(missing)}` });
}

function drawBest() {
  const windows = responses.length ? bestWindows(responses, view.length) : [];
  $('best-note').textContent = !responses.length ? 'Suggestions appear here as soon as someone replies.'
    : !windows.length ? 'No one has marked a long enough stretch of time yet.'
    : 'Ranked by how many people are free for the whole meeting. Ties go to weekdays first.';
  $('best').replaceChildren(...windows.map((w) => {
    const zones = el('dl', { className: 'zones' });
    ZONES.forEach((z) => zones.append(el('dt', { textContent: z.name }), el('dd', { textContent: range(w.start, view.length, z.id) })));
    return el('li', {},
      el('div', {}, el('h3', { textContent: dayName(w.start) }), el('p', {}, tally(w.free))),
      zones);
  }));
  const shift = windows.map((w) => firstLocalShift(weekStart, w.start)).find(Boolean);
  $('clock-note').textContent = !windows.length ? ''
    : shift ? `Clocks change in the week of ${formatDate(shift)}, and the local time will move in at least one zone. Check the times again then.`
    : 'These local times stay the same all year, including when daylight saving time starts and ends.';
}

function drawHeatmap() {
  const person = responses.find((r) => r.id === view.who);
  const people = person ? [person] : responses;
  const table = whoIsFree(people);
  const freeForHour = (slot) => table[slot].filter((r) => table[slot + 1].includes(r));
  const full = person ? 1 : poll.member_count;

  $('heat-note').textContent = person ? `Filled blocks are when ${person.name} is free.`
    : 'Each number is how many people are free. The darkest blocks are when everyone is.';

  const cells = [el('span')];
  DAYS.forEach((name) => cells.push(el('span', { className: 'head', textContent: name.slice(0, 3) })));
  for (let i = 0; i < SLOTS_PER_DAY; i += 2) {
    cells.push(el('span', { className: 'time', textContent: formatTime(slotStart(weekStart, i), view.zone).replace(':00', '') }));
    for (let day = 0; day < 7; day++) {
      const slot = day * SLOTS_PER_DAY + i;
      const b = el('button', { type: 'button' });
      const n = freeForHour(slot).length;
      b.textContent = person ? '' : n;
      b.style.setProperty('--fill', `${n / full > 0.7 ? 88 : Math.round((n / full) * 75)}%`);
      b.className = n >= full ? 'all strong' : n === 0 ? 'zero' : n / full > 0.7 ? 'strong' : '';
      b.dataset.slot = slot;
      b.setAttribute('aria-pressed', slot === view.slot);
      b.setAttribute('aria-label', `${dayName(slot)} ${range(slot, 2)}: ${n} free`);
      cells.push(b);
    }
  }
  $('heat').replaceChildren(...cells);

  if (view.slot === null) $('detail').textContent = 'Select a block to see who is free.';
  else {
    const free = freeForHour(view.slot);
    const busy = people.filter((r) => !free.includes(r));
    $('detail').textContent = `${dayName(view.slot)}, ${range(view.slot, 2)} ${zoneName(view.zone)}. `
      + `${free.length ? `Free: ${names(free)}.` : 'No one is free.'}${free.length && busy.length ? ` Not free: ${names(busy)}.` : ''}`;
  }

  const ranked = rankSlots(table);
  $('ranked').replaceChildren(...(ranked.length ? ranked.flatMap(([count, runs]) => [
    el('dt', { textContent: `${count} ${count === 1 ? 'person' : 'people'} free` }),
    ...DAYS.flatMap((name, day) => {
      const today = runs.filter(([s]) => Math.floor(s / SLOTS_PER_DAY) === day);
      return today.length ? [el('dd', { textContent: `${name}: ${today.map(([s, l]) => range(s, l)).join(', ')}` })] : [];
    }),
  ]) : [el('dd', { textContent: 'No times yet.' })]));
}

function drawMembers() {
  if (!responses.length) {
    $('members').replaceChildren(el('li', { textContent: 'No replies yet. Copy the invite link above and send it to the group, and remember to answer it yourself.' }));
    return;
  }
  $('members').replaceChildren(...responses.map((r) => {
    const when = new Date(r.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const item = el('li', {}, el('h3', { textContent: r.name }),
      el('p', { className: 'muted', textContent: `${zoneName(r.time_zone)} Time · ${r.weekly_slots.length / 2} hours in a usual week · updated ${when}` }));
    if (r.notes) item.append(el('p', { textContent: `“${r.notes}”` }));

    const see = el('button', { className: 'quiet', textContent: 'See availability' });
    see.onclick = () => { view.who = r.id; draw(); $('who').scrollIntoView({ block: 'center' }); };
    const link = el('button', { className: 'quiet', textContent: 'New edit link' });
    link.onclick = async () => {
      if (!await confirmDialog({ title: `Make a new edit link for ${r.name}?`, text: 'Use this if they lost their link. Their old one stops working. Send the new one only to them.', yes: 'Make link' })) return;
      const token = randomToken();
      try {
        await api.replaceEditToken(r.id, token);
        await copy(participantUrl({ invite: poll.invite_code, edit: token }), `Edit link for ${r.name} copied`);
      } catch (error) { toast(error.message); }
    };
    const remove = el('button', { className: 'quiet warn', textContent: 'Remove' });
    remove.onclick = async () => {
      if (await confirmDialog({ title: `Remove ${r.name}'s response?`, text: 'This deletes their answers for good. They can answer again with the invite link.', yes: 'Remove' })) {
        run(() => api.removeResponse(r.id), 'Response removed');
      }
    };
    item.append(el('div', { className: 'actions' }, see, link, remove));
    return item;
  }));
}

function draw() {
  if (view.who !== 'all' && !responses.some((r) => r.id === view.who)) view.who = 'all';
  $('who').replaceChildren(new Option('Everyone', 'all'), ...responses.map((r) => new Option(r.name, r.id)));
  $('who').value = view.who;
  $('zone').value = view.zone;
  $('length').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === String(view.length)));
  drawHeader();
  drawBest();
  drawHeatmap();
  drawMembers();
}

// ------------------------------------------------------------- CSV

function exportCsv() {
  const describe = (slots, day) => toRuns(slots.filter((s) => Math.floor(s / SLOTS_PER_DAY) === day))
    .map(([s, l]) => range(s, l, 'America/Los_Angeles')).join('; ');
  const header = ['Name', 'Time zone', 'First sent (UTC)', 'Last updated (UTC)',
    ...DAYS.map((d) => `${d} (Pacific)`),
    'Notes'];
  const rows = responses.map((r) => [r.name, zoneName(r.time_zone), r.created_at, r.updated_at,
    ...DAYS.map((_, i) => describe(r.weekly_slots, i)),
    r.notes]);
  // A leading apostrophe stops spreadsheets from running typed text as a formula.
  const cell = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
  const text = `\ufeff${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`;
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: 'jsc-7032-availability.csv' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------- loading and events

function show(id) {
  for (const x of ['message', 'login', 'dashboard']) $(x).hidden = x !== id;
}
function showLogin(error) {
  $('login-error').textContent = error ?? '';
  $('login-error').hidden = !error;
  show('login');
}

async function load() {
  const data = await api.loadAll();
  if (!data.poll) {
    await api.signOut();
    showLogin('This account is not set up as a moderator. See step 2 in the README.');
    return;
  }
  ({ poll, responses } = data);
  $('size').value = poll.member_count;
  $('settings-error').hidden = true;
  draw();
  show('dashboard');
}

async function start() {
  if (!isConfigured) {
    $('message').firstElementChild.textContent = 'This poll is not connected to its database yet. The README explains how to finish setting it up.';
    return;
  }
  $('zone').append(...ZONES.map((z) => new Option(`${z.name} Time`, z.id)));
  api = await createApi({ moderator: true });
  if (!await api.isSignedIn()) return showLogin();
  try { await load(); } catch (error) { showLogin(error.message); }
}

$('login-form').onsubmit = async (event) => {
  event.preventDefault();
  const button = event.target.querySelector('button');
  button.disabled = true;
  try {
    await api.signIn($('email').value.trim(), $('password').value);
    $('password').value = '';
    await load();
  } catch (error) { showLogin(error.message); }
  button.disabled = false;
};
$('sign-out').onclick = async () => { await api.signOut(); poll = responses = null; showLogin(); };
$('refresh').onclick = () => run(async () => {}, 'Up to date');
$('copy-invite').onclick = () => copy(participantUrl({ invite: poll.invite_code }), 'Invite link copied');
$('export').onclick = exportCsv;
$('length').onclick = (e) => { if (e.target.dataset.value) { view.length = Number(e.target.dataset.value); draw(); } };
$('who').onchange = () => { view.who = $('who').value; drawHeatmap(); };
$('zone').onchange = () => { view.zone = $('zone').value; drawHeatmap(); };
$('heat').onclick = (e) => {
  if (!e.target.dataset.slot) return;
  view.slot = Number(e.target.dataset.slot);
  drawHeatmap();
  $('heat').querySelector(`[data-slot="${view.slot}"]`).focus({ preventScroll: true });
};
$('save-settings').onclick = () => {
  const member_count = Number($('size').value);
  const fail = (text) => { $('settings-error').textContent = text; $('settings-error').hidden = false; };
  if (!Number.isInteger(member_count) || member_count < 2 || member_count > 20) return fail('Group size must be between 2 and 20.');
  if (member_count < responses.length) return fail(`${responses.length} people have already replied. Remove a response first.`);
  run(() => api.updatePoll({ member_count }), 'Settings saved');
};
$('reset').onclick = async () => {
  const answer = await confirmDialog({
    title: 'Reset the poll?', text: `This permanently deletes ${responses.length === 1 ? '1 response' : `all ${responses.length} responses`}.`,
    yes: 'Delete everything', check: 'Also make a new invite link, so the old one stops working',
  });
  if (answer) { view.slot = null; run(() => api.resetPoll(answer.checked), 'Poll reset'); }
};
start();
