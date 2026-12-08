import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { introDayFor, introFinishesOn, withDay, remindersForDay } from './intro';

// Where the introduction (lib/intro.js) is kept. One key, written at the end
// of onboarding and each day the person shows up.
export const INTRO_KEY = 'intro';
const todayStr = () => new Date().toDateString();

async function read() {
  try { const raw = await AsyncStorage.getItem(INTRO_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

// Reminder times a new person starts with. They used to be set on an
// onboarding screen; now reminders are offered at the end of day one, and
// each one switches on the day its part opens (remindersForDay).
export const DEFAULT_NOTIF_SETTINGS = {
  compassEnabled: false, compassHour: 7, compassMinute: 0,
  morningEnabled: true, morningHour: 7, morningMinute: 30,
  middayEnabled: false, middayHour: 12, middayMinute: 0,
  eveningEnabled: false, eveningHour: 20, eveningMinute: 0,
  reviewEnabled: false, reviewHour: 9, reviewMinute: 0, reviewDay: 0,
};

// Brings the stored reminder settings up to `day`. True when they changed.
export async function syncIntroReminders(day) {
  try {
    const raw = await AsyncStorage.getItem('notification_settings');
    const next = remindersForDay(day, raw ? JSON.parse(raw) : null, DEFAULT_NOTIF_SETTINGS);
    if (!next) return false;
    await AsyncStorage.setItem('notification_settings', JSON.stringify(next));
    return true;
  } catch { return false; }
}

// Called once, when onboarding ends. Never restarts an introduction.
export async function startIntro() {
  if (await read()) return false;
  await AsyncStorage.setItem(INTRO_KEY, JSON.stringify({ days: [todayStr()], ended: false }));
  return true;
}

// Called on every entitlement refresh for someone without a plan. Records
// today, and returns { day } while the introduction runs, { finished: true }
// on the first open after its last day (once), or null when there is none.
export async function advanceIntro() {
  const state = await read();
  if (!state || state.ended) return null;
  const today = todayStr();
  if (introFinishesOn(state, today)) {
    await AsyncStorage.setItem(INTRO_KEY, JSON.stringify({ ...state, ended: true }));
    return { finished: true };
  }
  const next = withDay(state, today);
  if (next.days.length !== state.days.length) await AsyncStorage.setItem(INTRO_KEY, JSON.stringify(next));
  const day = introDayFor(next, today);
  return day ? { day } : null;
}

// Someone who subscribes mid-introduction has the whole app; the introduction
// is over for them, and what waits on it (the Foundations letters) can start.
export async function endIntro() {
  const state = await read();
  if (!state || state.ended) return false;
  await AsyncStorage.setItem(INTRO_KEY, JSON.stringify({ ...state, ended: true }));
  return true;
}

// Whether this person came through the introduction at all (for copy that
// would otherwise call their fifth day "day one").
export async function hadIntro() {
  return !!(await read());
}

// Developer Tools: put this device on day n of the introduction (1-4), on the
// morning after it (5), or clear it (null).
export async function devSetIntroDay(n) {
  await AsyncStorage.multiRemove([INTRO_KEY, 'free_day', 'day_two_paywall_shown']);
  if (n == null) return;
  const days = [];
  for (let i = Math.min(n, 5) - 1; i >= (n >= 5 ? 1 : 0); i--) {
    const d = new Date(); d.setDate(d.getDate() - i); days.push(d.toDateString());
  }
  await AsyncStorage.multiSet([[INTRO_KEY, JSON.stringify({ days, ended: false })], ['has_premium', 'false']]);
}

// The tab bar needs to know the introduction day too (it shows only the tabs
// that are open), and it lives outside any screen. useEntitlement publishes
// the day it worked out, null for anyone with a plan, and the tab bar listens.
let current = null;
const listeners = new Set();
export function publishIntroDay(day) {
  if (day === current) return;
  current = day;
  for (const l of listeners) l(day);
}
export function useIntroDay() {
  const [day, setDay] = useState(current);
  useEffect(() => { listeners.add(setDay); setDay(current); return () => { listeners.delete(setDay); }; }, []);
  return day;
}
