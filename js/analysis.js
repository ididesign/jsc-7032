// Turns responses into counts and meeting suggestions. No page code here.
import { SLOTS_PER_DAY, toRuns } from './time.js';

const TOTAL = 7 * SLOTS_PER_DAY;

// For each of the 140 slots, the list of people who are free.
export function whoIsFree(responses) {
  const table = Array.from({ length: TOTAL }, () => []);
  for (const r of responses) for (const s of r.weekly_slots) table[s].push(r);
  return table;
}

// Best windows first, counting only people free for the whole meeting.
// Suggestions never overlap each other.
export function bestWindows(responses, length, limit = 5) {
  const table = whoIsFree(responses);
  const windows = [];
  for (let start = 0; start < TOTAL; start++) {
    if (start % SLOTS_PER_DAY + length > SLOTS_PER_DAY) continue;
    const slots = table.slice(start, start + length);
    const free = table[start].filter((r) => slots.every((people) => people.includes(r)));
    if (free.length) windows.push({ start, free });
  }
  // Slots run Monday to Sunday, so sorting by start puts weekdays first in a tie.
  windows.sort((x, y) => y.free.length - x.free.length || x.start - y.start);

  const picked = [];
  for (const w of windows) {
    if (picked.length === limit) break;
    if (picked.every((p) => Math.abs(p.start - w.start) >= length)) picked.push(w);
  }
  return picked;
}

// [[6, runs], [5, runs], ...] for every slot with at least one person.
export function rankSlots(table) {
  const byCount = new Map();
  table.forEach((free, slot) => {
    if (free.length) byCount.set(free.length, [...(byCount.get(free.length) ?? []), slot]);
  });
  return [...byCount].sort((a, b) => b[0] - a[0]).map(([count, slots]) => [count, toRuns(slots)]);
}
