// THE TRIAL WEEK HAS A SHAPE. By the end of November 2026 thirteen trials had
// finished. The ones that paid were still opening the app a week in; most of
// the ones that cancelled had stopped within a few days, and some never opened
// it again after the day they signed up. Nobody was deciding against the
// practice. They were not coming back to it.
//
// So a trial gets three quiet notices of its own, on days two, three and four,
// each pointing at one specific thing to do. Day five already has the honest
// "your trial ends in two days" notice (notifications.js).
//
// The rules, which scripts/check.js holds:
//   - A notice only fires on a morning the person has not already opened the
//     app: every open re-plans the week and drops today's.
//   - Someone who has turned renewal off gets none. They made a decision and
//     this is not a plea to stay.
//   - Nothing here mentions price, or asks anyone to subscribe or stay.
//   - Every notice says something true: a Foundations letter is named only if
//     it really unlocks that morning and has not been read.
//
// Pure, no imports, so the check can run it.

export const TRIAL_DAYS = 7;
export const TRIAL_WEEK_IDS = ['trial-day-2', 'trial-day-3', 'trial-day-4'];
const HOUR = 9;

const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// `expirationDate`: when the trial ends. `letters`: optional
// { daysSinceStart, read: [n], list: [{ num, title }] } from lib/foundations.
// Returns the notices still to come, as [{ id, date, title, body }].
export function trialWeekPlan({ expirationDate, startDate, willRenew, now, letters }) {
  const end = new Date(expirationDate);
  if (!expirationDate || Number.isNaN(end.getTime())) return [];
  if (willRenew === false) return [];
  const today = now || new Date();
  if (end <= today) return [];
  // A guest pass is a free MONTH (lib/guestPass.js). These notices are written
  // for a week ("Day two", "Halfway through the week") and count back from the
  // end, so on a month they would arrive in its last week saying day two. A
  // free period longer than the week gets none of them.
  const WEEK = (TRIAL_DAYS + 1) * 864e5;
  if (end - today > WEEK) return [];
  const began = startDate ? new Date(startDate) : null;
  if (began && !Number.isNaN(began.getTime()) && end - began > WEEK) return [];
  const start = midnight(new Date(end.getTime() - TRIAL_DAYS * 864e5));
  const out = [];
  for (const [i, id] of TRIAL_WEEK_IDS.entries()) {
    const day = i + 2;
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (day - 1), HOUR, 0, 0, 0);
    // Not today's: if this is running, the person is in the app today.
    if (midnight(date) <= midnight(today) || date >= end) continue;
    out.push({ id, date, ...copyFor(day, date, today, letters) });
  }
  return out;
}

function copyFor(day, date, today, letters) {
  if (day === 2) {
    const letter = letterOn(date, today, letters);
    return {
      title: 'Day two',
      body: letter
        ? `Letter ${letter.num}, ${letter.title}, is ready. Then today's reading.`
        : "Today's reading is ready. Begin there.",
    };
  }
  if (day === 3) {
    return {
      title: 'Three days in',
      body: 'No time today? The journal has a one-question form. A minute keeps the thread.',
    };
  }
  return {
    title: 'Halfway through the week',
    body: 'Try a guided meditation tonight. Eight to ten minutes, with real pauses.',
  };
}

// The Foundations letter that first unlocks on `date`, if it will still be
// unread. One letter unlocks per day from the series start.
function letterOn(date, today, letters) {
  if (!letters || !Array.isArray(letters.list)) return null;
  const ahead = Math.round((midnight(date) - midnight(today)) / 864e5);
  const n = (letters.daysSinceStart || 0) + ahead + 1;
  if ((letters.read || []).includes(n)) return null;
  return letters.list[n - 1] || null;
}
