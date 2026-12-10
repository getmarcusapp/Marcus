import AsyncStorage from '@react-native-async-storage/async-storage';
import { FOUNDATIONS_LETTERS } from '../constants/foundations';

// Unlock + read state for the Foundations letters. One letter unlocks per
// day, counted from the first time this is called (effectively first app
// open after the feature ships — existing TestFlight users start the series
// from Letter I, which is the right experience anyway). Earlier letters stay
// readable forever; the cadence only gates how fast the series opens up.

const START_KEY = 'foundations_start_date';
const READ_KEY = 'foundations_read';

// Read straight from storage (key and shape: lib/introState.js) so this file
// stays free of imports that lead back to it.
async function introRunning() {
  try {
    const raw = await AsyncStorage.getItem('intro');
    return !!raw && JSON.parse(raw).ended !== true;
  } catch { return false; }
}

export async function getFoundationsState() {
  let start = null;
  try {
    start = await AsyncStorage.getItem(START_KEY);
    // THE LETTERS WAIT FOR THE INTRODUCTION (lib/intro.js). A new person is
    // given one part of the practice a day; a letter arriving each day beside
    // it, and a nudge for each in Dispatches, would be the pile the
    // introduction exists to remove. So the series does not start counting
    // until the introduction is over (finished, or left by subscribing):
    // Letter I arrives with the full practice, and the rest one a day after.
    // Nor before onboarding is finished: this is called at launch, behind
    // the onboarding screens, and used to start the clock there, a minute
    // before the introduction existed to hold it. Every new person then got
    // a letter a day through the introduction after all.
    if (!start && ((await introRunning()) || (await AsyncStorage.getItem('has_onboarded')) !== 'true')) {
      return { daysSinceStart: 0, unlockedCount: 0, read: [], nextUnread: null, startDate: new Date().toDateString(), held: true };
    }
    if (!start) {
      start = new Date().toDateString();
      await AsyncStorage.setItem(START_KEY, start);
    }
  } catch {
    start = new Date().toDateString();
  }
  // toDateString round-trips to local midnight, so day boundaries follow the
  // user's calendar rather than 24h blocks from the install moment.
  const startMs = new Date(start).getTime();
  const daysSinceStart = Math.max(0, Math.floor((Date.now() - startMs) / 86400000));
  const unlockedCount = Math.min(daysSinceStart + 1, FOUNDATIONS_LETTERS.length);

  let read = [];
  try {
    const raw = await AsyncStorage.getItem(READ_KEY);
    read = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(read)) read = [];
  } catch {
    read = [];
  }

  // The next unlocked-but-unread letter (1-based), or null when the user is
  // caught up. Drives the Practice-screen card: present when there's
  // something new to read, absent once today's letter is done.
  let nextUnread = null;
  for (let i = 1; i <= unlockedCount; i++) {
    if (!read.includes(i)) { nextUnread = i; break; }
  }

  return { daysSinceStart, unlockedCount, read, nextUnread, startDate: start };
}

// Marks a letter read. Returns what analytics needs to tell a first reading
// from a return visit, and the moment the series is finished:
//   { first, read, finished }  first: this letter had not been read before
//                              read: how many letters are now read
//                              finished: this reading completed the series
export async function markLetterRead(n) {
  try {
    const raw = await AsyncStorage.getItem(READ_KEY);
    let read = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(read)) read = [];
    const first = !read.includes(n);
    if (first) {
      read.push(n);
      await AsyncStorage.setItem(READ_KEY, JSON.stringify(read));
    }
    return { first, read: read.length, finished: first && read.length >= FOUNDATIONS_LETTERS.length };
  } catch {
    return { first: false, read: 0, finished: false };
  }
}
