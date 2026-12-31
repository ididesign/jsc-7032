// Everything about time lives here. Availability is stored in Pacific Time as slot
// numbers 0-139 (day * 20 + half-hour). Real calendar dates and the browser's own
// time zone database do the conversion, so daylight saving time is handled for us.

export const SLOTS_PER_DAY = 20;   // 8 AM to 6 PM in half hours
export const START_HOUR = 8;
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const ZONES = [
  { id: 'America/Los_Angeles', name: 'Pacific' },
  { id: 'America/Denver', name: 'Mountain' },
  { id: 'America/Chicago', name: 'Central' },
];
const PACIFIC = ZONES[0].id;
const MIN = 60000;

export const zoneName = (id) => ZONES.find((z) => z.id === id)?.name ?? id;

// Minutes that a zone is ahead of UTC at a given moment.
function offsetAt(ms, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric',
  }).formatToParts(ms).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / MIN);
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The Monday of the current week. Weekly times need a real week to convert against.
export function currentMonday() {
  const today = new Date().toISOString().slice(0, 10);
  return addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
}

// The real moment when a slot starts, in the week beginning on weekStart.
// Slot + 1 gives its end.
export function slotStart(weekStart, slot, day = Math.floor(slot / SLOTS_PER_DAY)) {
  const minutes = START_HOUR * 60 + (slot - day * SLOTS_PER_DAY) * 30;
  const asUtc = Date.parse(`${addDays(weekStart, day)}T00:00:00Z`) + minutes * MIN;
  return asUtc - offsetAt(asUtc - offsetAt(asUtc, PACIFIC) * MIN, PACIFIC) * MIN;
}

export const formatTime = (ms, zone) => new Intl.DateTimeFormat('en-US', {
  timeZone: zone, hour: 'numeric', minute: '2-digit',
}).format(ms).replace(/\u202f/g, ' ');

// "10:00 – 11:00 AM", for a window of `length` slots.
export function formatRange(weekStart, slot, length, zone) {
  const day = Math.floor(slot / SLOTS_PER_DAY);
  const a = formatTime(slotStart(weekStart, slot, day), zone);
  const b = formatTime(slotStart(weekStart, slot + length, day), zone);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

export const formatDate = (iso, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${iso}T00:00:00Z`));

// Merges neighbouring slots into [start, length] runs that never cross a day.
export function toRuns(slots) {
  const runs = [];
  for (const s of [...slots].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && last[0] + last[1] === s && s % SLOTS_PER_DAY !== 0) last[1] += 1;
    else runs.push([s, 1]);
  }
  return runs;
}

// Finds which of our zones behaves like the visitor's own, by comparing winter and summer.
export function detectZone(device = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const year = new Date().getFullYear();
  const [winter, summer] = [Date.UTC(year, 0, 15), Date.UTC(year, 6, 15)];
  try {
    const w = offsetAt(winter, device), s = offsetAt(summer, device);
    const exact = ZONES.find((z) => offsetAt(winter, z.id) === w && offsetAt(summer, z.id) === s);
    if (exact) return { id: exact.id, match: 'exact', device };
    if (w === s && w === offsetAt(winter, 'America/Denver')) {
      return { id: 'America/Denver', match: 'no-dst', device };  // Arizona
    }
  } catch { /* unknown device zone: fall through */ }
  return { id: PACIFIC, match: 'none', device };
}

// Checks a weekly Pacific slot over the coming year. Returns the first date on which its
// local time changes in any of our zones, or null if it holds all year.
export function firstLocalShift(weekStart, slot) {
  const key = (start) => ZONES.map((z) => formatTime(slotStart(start, slot), z.id)).join();
  const first = key(weekStart);
  for (let week = 1; week <= 52; week++) {
    const start = addDays(weekStart, week * 7);
    if (key(start) !== first) return start;
  }
  return null;
}
