import { createApi, isConfigured, randomToken } from './api.js';
import { createPicker } from './picker.js';
import { ZONES, currentMonday, detectZone, zoneName } from './time.js';

const $ = (id) => document.getElementById(id);
const link = new URLSearchParams(location.hash.slice(1));
const invite = link.get('invite') ?? '';
const STORE = `jsc-edit-${invite}`;   // remembers this browser's edit key, never the answers

let api, weekly;
let token = null;
let unsaved = false;

const remember = {
  get() { try { return localStorage.getItem(STORE); } catch { return null; } },
  set(v) { try { localStorage.setItem(STORE, v); } catch { /* private mode: the edit link still works */ } },
  clear() { try { localStorage.removeItem(STORE); } catch { /* nothing to clear */ } },
};

function showMessage(text, retry = false) {
  const p = document.createElement('p');
  p.textContent = text;
  $('message').replaceChildren(p);
  if (retry) {
    const b = Object.assign(document.createElement('button'), { className: 'secondary', textContent: 'Try again' });
    b.onclick = () => location.reload();
    $('message').append(b);
  }
  $('message').hidden = false;
  $('form').hidden = true;
}

const hours = (n) => `${n / 2} ${n === 2 ? 'hour' : 'hours'}`;  // n is half-hour slots
function updateTotals() {
  const n = weekly.get().length;
  $('weekly-total').textContent = n ? `${hours(n)} selected` : 'Nothing selected yet';
  if (n) $('weekly-error').hidden = true;
}
const changed = () => { unsaved = true; updateTotals(); };

function describeZone(found) {
  const notes = {
    exact: `We picked ${zoneName(found.id)} from your device. Change it if that's not right.`,
    'no-dst': 'Your device looks set to Arizona time, which matches Mountain until clocks change in March. After that our meeting will be an hour earlier for you, so please mention it in your notes.',
    none: `Your device is set to ${found.device ?? 'another time zone'}, so we're showing Pacific. Pick the one you'd like to use.`,
  };
  $('zone-note').textContent = notes[found.match];
}

function fill(saved) {
  $('editing').hidden = false;
  $('name').value = saved.name;
  $('zone').value = saved.time_zone;
  $('notes').value = saved.notes;
  $('zone-note').textContent = '';
  weekly.set(saved.weekly_slots);
  $('submit').textContent = 'Save my changes';
}

async function submit(event) {
  event.preventDefault();
  const name = $('name').value.trim();
  const weeklySlots = weekly.get();
  $('name-error').hidden = Boolean(name);
  $('name').setAttribute('aria-invalid', !name);
  $('weekly-error').hidden = weeklySlots.length > 0;
  $('submit-error').hidden = true;
  if (!name) return $('name').focus();
  if (!weeklySlots.length) return $('weekly-error').scrollIntoView({ block: 'center' });

  const button = $('submit');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Saving…';
  // The edit key is kept before sending. If the reply gets lost, trying again
  // updates the same response instead of creating a second one.
  token ??= randomToken();
  remember.set(token);
  try {
    const saved = await api.saveResponse(invite, token, {
      name, time_zone: $('zone').value, weekly_slots: weeklySlots,
      notes: $('notes').value.trim(),
    });
    if (!saved?.updated_at) throw new Error('We could not confirm that your answers were saved. Please try again.');
    unsaved = false;
    showDone(name, weeklySlots.length);
  } catch (error) {
    $('submit-error').textContent = `Not saved yet. ${error.message}`;
    $('submit-error').hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function showDone(name, count) {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ invite, edit: token });
  $('done-title').textContent = `Thank you, ${name}. Your answers are saved.`;
  $('done-summary').textContent = `You marked ${hours(count)} in a usual week. `
    + 'Your moderator will share the meeting time once everyone has replied.';
  $('edit-link').value = url.href;
  $('copy-link').textContent = 'Copy link';
  $('form').hidden = true;
  $('done').hidden = false;
  $('done').focus();
  $('submit').textContent = 'Save my changes';
  scrollTo(0, 0);
}

async function start() {
  if (!isConfigured) return showMessage('This poll is not connected to its database yet. The README explains how to finish setting it up.');
  if (!invite) return showMessage('You need an invite link to answer this poll. Please use the full link your moderator sent you.');
  let poll;
  try {
    api = await createApi();
    poll = await api.getPoll(invite);
  } catch (error) { return showMessage(error.message, true); }
  if (!poll) return showMessage('This invite link is no longer valid. Please ask your moderator for the current one.');

  const found = detectZone();
  $('zone').append(...ZONES.map((z) => new Option(`${z.name} Time`, z.id)));
  $('zone').value = found.id;
  describeZone(found);

  weekly = createPicker($('weekly'), { weekStart: currentMonday(), zone: found.id, onChange: changed });

  const linkToken = link.get('edit');
  const known = linkToken ?? remember.get();
  if (known) {
    let saved;
    try { saved = await api.getMyResponse(invite, known); }
    catch (error) { return showMessage(error.message, true); }
    if (saved) {
      token = known;
      remember.set(token);
      fill(saved);
      weekly.setZone(saved.time_zone);
    } else if (linkToken) {
      return showMessage('This edit link no longer works. Please ask your moderator for a new one.');
    }
    // An unknown remembered key is dropped: the poll was reset, or the answer was removed.
  }
  updateTotals();

  $('zone').onchange = () => {
    weekly.setZone($('zone').value);
    $('zone-note').textContent = `Times below are now in ${zoneName($('zone').value)} Time. Your selections moved with them.`;
    unsaved = true;
  };
  $('weekly-clear').onclick = () => { weekly.set([]); changed(); };
  $('name').oninput = () => { unsaved = true; $('name-error').hidden = true; };
  $('notes').oninput = () => { unsaved = true; };
  $('form').onsubmit = submit;
  $('start-over').onclick = () => {
    remember.clear();
    unsaved = false;
    history.replaceState(null, '', `#${new URLSearchParams({ invite })}`);
    location.reload();
  };
  $('edit-again').onclick = () => { $('done').hidden = true; $('form').hidden = false; $('editing').hidden = false; scrollTo(0, 0); };
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText($('edit-link').value); $('copy-link').textContent = 'Copied'; }
    catch { $('edit-link').select(); $('copy-link').textContent = 'Press copy'; }
  };
  addEventListener('beforeunload', (e) => { if (unsaved) e.preventDefault(); });

  $('message').hidden = true;
  $('form').hidden = false;
}

// Opening a different invite or edit link in the same tab only changes the part after #.
addEventListener('hashchange', () => location.reload());
start();
