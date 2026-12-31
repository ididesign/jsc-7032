// The availability grid people fill in.
// Wide screens: the whole week, with click-and-drag. Phones: one day at a time, big tap targets.
import { DAYS, SLOTS_PER_DAY, formatRange, formatTime, slotStart } from './time.js';

// People pick whole hours. Block b covers the stored half-hour slots 2b and 2b + 1.
const PER_DAY = SLOTS_PER_DAY / 2;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const dayOf = (slot) => Math.floor(slot / PER_DAY);

export function createPicker(root, { weekStart, zone, onChange = () => {} }) {
  let selected = new Set();
  let activeDay = 0;       // phone view
  let focusSlot = 0;       // keyboard position
  let drag = null;
  let pressedByMouse = false;
  const phone = matchMedia('(max-width: 640px)');

  const daySlots = (day) => Array.from({ length: PER_DAY }, (_, i) => day * PER_DAY + i);
  const isDayFull = (day) => daySlots(day).every((s) => selected.has(s));

  function commit() { paint(); onChange(); }

  function toggleDay(day) {
    const full = isDayFull(day);
    daySlots(day).forEach((s) => (full ? selected.delete(s) : selected.add(s)));
    commit();
  }

  function copyToWeekdays(from) {
    for (let day = 0; day < 5; day++) {
      if (day === from) continue;
      daySlots(day).forEach((s) => {
        if (selected.has(from * PER_DAY + (s % PER_DAY))) selected.add(s);
        else selected.delete(s);
      });
    }
    commit();
  }

  function slotButton(slot, text) {
    const day = dayOf(slot);
    const b = el('button', { type: 'button', className: 'slot' }, text);
    b.dataset.slot = slot;
    b.setAttribute('aria-label', `${DAYS[day]}, ${formatRange(weekStart, slot * 2, 2, zone)}`);
    return b;
  }

  function renderWeek() {
    const grid = el('div', { className: 'week' });
    grid.append(el('span'));
    DAYS.forEach((name, day) => {
      const b = el('button', { type: 'button', className: 'day-head', title: `Select or clear all of ${name}` },
        el('strong', { textContent: name.slice(0, 3) }));
      b.setAttribute('aria-label', `Select or clear all of ${name}`);
      b.dataset.day = day;
      grid.append(b);
    });
    for (let i = 0; i < PER_DAY; i++) {
      grid.append(el('span', { className: 'time', textContent: formatTime(slotStart(weekStart, i * 2), zone).replace(':00', '') }));
      for (let day = 0; day < 7; day++) {
        grid.append(slotButton(day * PER_DAY + i, ''));
      }
    }
    root.replaceChildren(grid);
  }

  function renderDay() {
    const tabs = el('div', { className: 'day-tabs' });
    DAYS.forEach((name, day) => {
      const b = el('button', { type: 'button' }, el('strong', { textContent: name.slice(0, 3) }));
      b.append(el('i'));
      b.setAttribute('aria-label', name);
      b.dataset.tab = day;
      tabs.append(b);
    });
    const list = el('div', { className: 'day-slots' });
    daySlots(activeDay).forEach((s) => list.append(slotButton(s, formatRange(weekStart, s * 2, 2, zone).replaceAll(':00', ''))));
    const tools = el('div', { className: 'day-tools' },
      el('button', { type: 'button', className: 'quiet' }));
    tools.firstChild.dataset.day = activeDay;
    if (activeDay < 5) {
      const copy = el('button', { type: 'button', className: 'quiet', textContent: 'Copy to all weekdays' });
      copy.dataset.copy = activeDay;
      tools.append(copy);
    }
    root.replaceChildren(tabs, list, tools);
  }

  function paint() {
    root.querySelectorAll('[data-slot]').forEach((b) => {
      const slot = Number(b.dataset.slot);
      b.setAttribute('aria-pressed', selected.has(slot));
      b.tabIndex = phone.matches || slot === focusSlot ? 0 : -1;
    });
    root.querySelectorAll('[data-tab]').forEach((b) => {
      const day = Number(b.dataset.tab);
      b.setAttribute('aria-pressed', day === activeDay);
      b.classList.toggle('has-time', daySlots(day).some((s) => selected.has(s)));
    });
    const whole = root.querySelector('.day-tools [data-day]');
    if (whole) whole.textContent = isDayFull(activeDay) ? `Clear ${DAYS[activeDay]}` : 'Select whole day';
  }

  function render() {
    if (phone.matches) renderDay(); else renderWeek();
    paint();
  }

  // Dragging selects the rectangle between the first cell and the pointer.
  // The first cell decides whether the drag adds or removes time.
  function dragTo(slot) {
    const [d1, d2] = [dayOf(drag.from), dayOf(slot)].sort((a, b) => a - b);
    const [t1, t2] = [drag.from % PER_DAY, slot % PER_DAY].sort((a, b) => a - b);
    selected = new Set(drag.before);
    for (let day = d1; day <= d2; day++) {
      for (let t = t1; t <= t2; t++) {
        const s = day * PER_DAY + t;
        if (drag.adding) selected.add(s); else selected.delete(s);
      }
    }
    paint();
  }
  const slotAt = (e) => e.target.closest?.('[data-slot]');

  root.addEventListener('pointerdown', (e) => {
    const cell = slotAt(e);
    pressedByMouse = false;
    if (!cell || e.pointerType === 'touch' || e.button !== 0) return; // touch scrolls and taps
    pressedByMouse = true;
    const from = Number(cell.dataset.slot);
    drag = { from, adding: !selected.has(from), before: new Set(selected) };
    focusSlot = from;
    if (cell.hasPointerCapture?.(e.pointerId)) cell.releasePointerCapture(e.pointerId);
    dragTo(from);
  });
  root.addEventListener('pointerover', (e) => {
    const cell = drag && slotAt(e);
    if (cell) dragTo(Number(cell.dataset.slot));
  });
  const endDrag = () => { if (drag) { drag = null; onChange(); } };
  addEventListener('pointerup', endDrag);
  addEventListener('pointercancel', endDrag);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.slot) {
      if (pressedByMouse && e.detail !== 0) return; // the drag already handled it
      const s = Number(b.dataset.slot);
      if (selected.has(s)) selected.delete(s); else selected.add(s);
      focusSlot = s;
      commit();
    } else if (b.dataset.day) toggleDay(Number(b.dataset.day));
    else if (b.dataset.copy) copyToWeekdays(Number(b.dataset.copy));
    else if (b.dataset.tab) {
      activeDay = Number(b.dataset.tab);
      render();
      root.querySelector(`[data-tab="${activeDay}"]`).focus({ preventScroll: true });
    }
  });

  root.addEventListener('keydown', (e) => {
    const move = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -PER_DAY, ArrowRight: PER_DAY }[e.key];
    if (!move || !e.target.dataset.slot || phone.matches) return;
    e.preventDefault();
    const next = Number(e.target.dataset.slot) + move;
    if (next < 0 || next >= 7 * PER_DAY || (Math.abs(move) === 1 && dayOf(next) !== dayOf(next - move))) return;
    focusSlot = next;
    paint();
    root.querySelector(`[data-slot="${next}"]`).focus();
  });

  phone.addEventListener('change', render);
  render();

  return {
    get: () => [...selected].sort((a, b) => a - b).flatMap((b) => [b * 2, b * 2 + 1]),
    set: (slots) => { selected = new Set(slots.filter((s) => s % 2 === 0 && slots.includes(s + 1)).map((s) => s / 2)); paint(); },
    setZone: (z) => { zone = z; render(); },
  };
}
