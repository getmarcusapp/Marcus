// THE INTRODUCTION. A new user used to be shown the whole app in one sitting:
// five onboarding screens naming fifteen features, a Practice screen with
// sixteen things to tap, two journals of five prompts each, and a day that
// could only be "sealed" by coming back in the evening. Three in four never
// opened it a second time (November 2026), and the people who said why said
// it was a lot.
//
// So the app now opens a part at a time. Each day the person shows up, one
// more part of the practice is there; what is coming next is named, not
// hidden. After four such days the introduction is over and the full practice
// begins as the free day always did (lib/useEntitlement.js), with the trial
// offered the day after. Anyone who finds this slow can start the trial, and
// with it the whole app, from any day.
//
// The rules, which scripts/check.js holds:
//   - Days are days the person SHOWED UP, not calendar days. Missing a day
//     costs nothing; the next part is waiting.
//   - A part, once open, stays open.
//   - Every day says what tomorrow opens, and it is true.
//   - The journals are the one-question form until day four.
//   - Nothing here sells. The only way out early is a plain link.
//
// Pure, no imports, so the check can run it.

export const INTRO_DAYS = 4;

// `opens`: the parts that are new that day. `title`/`sub`: what the day is.
// `tomorrow`: the row that names what opens next.
export const INTRO_PLAN = [
  { day: 1, opens: ['reading', 'morning'],
    title: 'One passage, one question',
    sub: 'Today is only this: one passage from the Stoics, and one question about your day. About two minutes.',
    tomorrow: 'The evening review' },
  { day: 2, opens: ['evening'],
    title: 'Close the day',
    sub: 'New today: the evening review. One question tonight, about the day you actually had.',
    tomorrow: 'Your Compass' },
  { day: 3, opens: ['compass'],
    title: 'Your Compass',
    sub: 'New today: the Compass. Three lines on who you mean to be, read each morning before anything else.',
    tomorrow: 'Guided meditations, and the full journal' },
  { day: 4, opens: ['meditation', 'fullJournal'],
    title: 'Go deeper',
    sub: 'New today: a guided meditation, and the full journal for when one question is not enough.',
    tomorrow: 'The full practice' },
];

// The order parts appear on the screen, which is the order of a day.
export const INTRO_PARTS = ['compass', 'reading', 'morning', 'evening', 'meditation'];
// The parts a day is counted done by. The meditation is offered, never owed.
const DAILY = ['compass', 'reading', 'morning', 'evening'];

// `state`: { days: [dateString], ended: bool } or null. `today`: a Date's
// toDateString(). Which day of the introduction today is: 1 to INTRO_DAYS,
// or null when there is no introduction (never started, ended, or finished).
export function introDayFor(state, today) {
  if (!state || state.ended || !Array.isArray(state.days)) return null;
  const seen = state.days.includes(today) ? state.days.indexOf(today) + 1 : state.days.length + 1;
  return seen <= INTRO_DAYS ? seen : null;
}

// True on the first open after the introduction's last day: the moment the
// full practice begins.
export function introFinishesOn(state, today) {
  if (!state || state.ended || !Array.isArray(state.days)) return false;
  return !state.days.includes(today) && state.days.length >= INTRO_DAYS;
}

// The state after the person shows up today.
export function withDay(state, today) {
  const days = Array.isArray(state?.days) ? state.days : [];
  return days.includes(today) ? { ...state, days } : { ...state, days: [...days, today] };
}

// Everything open on a given day: that day's parts and every earlier day's.
export function openOn(day) {
  const out = [];
  for (const d of INTRO_PLAN) if (d.day <= day) out.push(...d.opens);
  return out;
}

// The parts shown as rows that day, in the order of a day.
export function rowsOn(day) {
  const open = openOn(day);
  return INTRO_PARTS.filter(p => open.includes(p));
}

// Whether the journals are still the one-question form.
export function journalIsShort(day) {
  return !openOn(day).includes('fullJournal');
}

// `done`: { compass, reading, morning, evening } booleans. A day is done when
// every daily part open that day is done.
export function introDayDone(day, done) {
  const open = openOn(day);
  return DAILY.filter(p => open.includes(p)).every(p => !!done[p]);
}

export function planFor(day) {
  return INTRO_PLAN.find(d => d.day === day) || null;
}

const ORDINAL = ['one', 'two', 'three', 'four'];
// What the screen says when the day's parts are done.
export function doneCopy(day) {
  const p = planFor(day);
  if (!p) return null;
  return {
    title: `Day ${ORDINAL[day - 1]}, done`,
    body: day < INTRO_DAYS
      ? `That is all today asks. Tomorrow opens ${lowerFirst(p.tomorrow)}.`
      : 'That is the last of the introduction. Tomorrow the full practice is yours for a day, free.',
  };
}
function lowerFirst(s) { return /^(Your|The|Guided)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

// Which reminders are on for a given day (INTRO_DAYS + 1 means the full
// practice). A reminder is only ever on for a part that is open: a notice
// about the Compass on a day it cannot be opened would be a small lie.
export function introReminders(day) {
  const full = day > INTRO_DAYS;
  const open = openOn(Math.min(day, INTRO_DAYS));
  return {
    morningEnabled: true,
    eveningEnabled: full || open.includes('evening'),
    compassEnabled: full || open.includes('compass'),
    reviewEnabled: full,
  };
}

// The settings to store when the person reaches `day`, given what is stored
// now (or null). Turns a reminder ON the day its part opens and otherwise
// leaves every choice the person has made in Settings alone. Returns null
// when there is nothing to change.
export function remindersForDay(day, existing, defaults) {
  const want = introReminders(day);
  if (!existing) return { ...defaults, ...want, introDay: day };
  const had = typeof existing.introDay === 'number' ? existing.introDay : null;
  if (had !== null && had >= day) return null;
  const before = had === null ? {} : introReminders(had);
  const next = { ...defaults, ...existing, introDay: day };
  for (const k of Object.keys(want)) if (want[k] && !before[k]) next[k] = true;
  return next;
}
