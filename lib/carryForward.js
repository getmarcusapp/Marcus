// YOUR OWN WORDS, CARRIED FORWARD. The morning questions are about standing
// things: what is yours to control, who you owe, what you keep putting off.
// For someone who practices daily the honest answer is often yesterday's, and
// typing it out again each morning is friction that teaches nothing. So the
// morning journal shows what you wrote last time and lets you keep it with one
// tap, then edit it if today is different.
//
// What this must never become is the app answering for you. Three rules hold
// that line, and scripts/check.js enforces them:
//   1. Only the person's own earlier answer is ever offered. Nothing here
//      writes an answer.
//   2. A sentence starter ("I keep postponing") is scaffolding, not an answer.
//      A field holding only a starter counts as empty and is never saved.
//   3. An answer kept unchanged is marked as kept on the entry, so the archive
//      stays an honest record of what was written that day and what was held.
//
// Evening prompts are never carried: they examine one particular day, and
// yesterday's answer to "where did I fall short today?" would be false.
//
// Pure functions only, no imports, so the check can run them.

const squash = t => String(t || '').replace(/\s+/g, ' ').trim();

// True when a field holds nothing the person wrote: empty, or only starters.
export function isBlank(text, starters) {
  let t = squash(text);
  if (!t) return true;
  // Longest first, so "I owe" cannot eat part of "I owe them".
  const stems = (starters || []).map(squash).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const stem of stems) t = squash(t.split(stem).join(' '));
  return t.length === 0;
}

// The answers worth saving: everything the person wrote, with starter-only
// fields dropped. `prompts` carry { answerKey, starters }.
export function writtenAnswers(answers, prompts) {
  const startersFor = {};
  for (const p of prompts || []) startersFor[p.answerKey] = p.starters;
  const out = {};
  for (const [key, text] of Object.entries(answers || {})) {
    if (!isBlank(text, startersFor[key])) out[key] = text;
  }
  return out;
}

// For each prompt that allows it, the person's earlier answers of the same
// journal type, newest first: { [answerKey]: [{ text, date }, ...] }. Something
// written three weeks ago can still be true, so the screen lets a person swipe
// back through these and keep any one of them.
//
// Each distinct answer appears once, at the most recent day it was written or
// kept: an answer held for a week is one thing to choose, not seven. Today's
// own entry is never a source, so editing this morning's entry still compares
// against the past. Capped, because this is a way to find a recent answer, not
// a second archive (Past entries is that).
export const EARLIER_MAX = 12;
export function earlierAnswers(journals, type, prompts, now) {
  const today = (now || new Date()).toDateString();
  const earlier = (journals || [])
    .filter(j => j && j.type === type && j.answers && new Date(j.date).toDateString() !== today)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  const out = {};
  for (const p of prompts || []) {
    if (!p.carry) continue;
    const seen = new Set();
    const list = [];
    for (const j of earlier) {
      const text = j.answers[p.answerKey];
      if (isBlank(text, p.starters)) continue;
      const id = squash(text).toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      list.push({ text: String(text).trim(), date: j.date });
      if (list.length >= EARLIER_MAX) break;
    }
    if (list.length) out[p.answerKey] = list;
  }
  return out;
}

// The most recent one for each prompt: { [answerKey]: { text, date } }.
export function lastAnswers(journals, type, prompts, now) {
  const all = earlierAnswers(journals, type, prompts, now);
  const out = {};
  for (const key of Object.keys(all)) out[key] = all[key][0];
  return out;
}

// How many earlier entries of this type exist. Starters are for people who
// have barely begun; after a few entries they are noise.
export function priorEntries(journals, type, now) {
  const today = (now || new Date()).toDateString();
  return (journals || []).filter(j => j && j.type === type && new Date(j.date).toDateString() !== today).length;
}
export const STARTERS_UNTIL = 3;

// Which answers are an earlier answer kept word for word: { [answerKey]: true }.
// `earlier` is what earlierAnswers returns (a single { text } per key works too).
export function keptKeys(answers, earlier) {
  const out = {};
  for (const [key, prev] of Object.entries(earlier || {})) {
    const now = squash(answers && answers[key]);
    if (now && [].concat(prev).some(e => e && squash(e.text) === now)) out[key] = true;
  }
  return out;
}

// After an entry is edited in the archive: an answer that changed is no longer
// a kept one.
export function stillKept(kept, before, after) {
  const out = {};
  for (const key of Object.keys(kept || {})) {
    if (squash(before && before[key]) === squash(after && after[key]) && squash(after && after[key])) out[key] = true;
  }
  return out;
}

// "Yesterday you wrote", "On Tuesday you wrote", "On November 3 you wrote".
export function whenLead(date, now) {
  const then = new Date(date);
  const ref = now || new Date();
  const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(ref) - midnight(then)) / 864e5);
  if (days <= 1) return 'Yesterday you wrote';
  if (days < 7) return `On ${then.toLocaleDateString('en-US', { weekday: 'long' })} you wrote`;
  return `On ${then.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} you wrote`;
}

// Adds a starter to a field: on its own line if something is already there.
export function withStarter(text, starter) {
  const t = String(text || '');
  if (!t.trim()) return starter;
  return `${t.replace(/\s+$/, '')}\n${starter}`;
}

// THE WEEK, WITHOUT THE ECHO. The weekly review shows the week's entries so a
// person can look for patterns. An answer kept for five mornings would appear
// there five times and read as noise. So each distinct answer to a question is
// shown where it first appears in the week, and later entries only say how
// many answers they held over. Takes the week's entries in any order; returns
// { [entry id or date]: { repeated: { [answerKey]: true }, count } }.
export function weekRepeats(entries) {
  const seen = new Set();
  const out = {};
  const ordered = [...(entries || [])].sort((a, b) =>
    new Date(a.date) - new Date(b.date) || (a.type === 'morning' ? -1 : 1));
  for (const e of ordered) {
    const repeated = {};
    for (const [key, text] of Object.entries(e.answers || {})) {
      const t = squash(text).toLowerCase();
      if (!t) continue;
      const id = `${e.type}:${key}:${t}`;
      if (seen.has(id)) repeated[key] = true; else seen.add(id);
    }
    out[e.id || e.date] = { repeated, count: Object.keys(repeated).length };
  }
  return out;
}
