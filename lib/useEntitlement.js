import { useEffect, useState, useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSubscriptionStatus } from '../store/purchases';
import { scheduleTrialEndingNotice, scheduleTrialWeek, scheduleAllNotifications } from '../notifications';
import { advanceIntro, endIntro, publishIntroDay, syncIntroReminders } from './introState';
import { INTRO_DAYS } from './intro';

// Single source of truth for paywall gating. Returns `hasAccess` (true when
// user is paying or in active free trial — RevenueCat treats both as an
// active entitlement) plus a `loading` flag for the initial check.
//
// `has_premium` / `dev_trial_days_left` / `dev_member_as` AsyncStorage overrides are honored
// ONLY when this build is dev or beta — checked here at read time, not just
// at write time. AsyncStorage survives the TestFlight-beta → App Store
// update, so a persisted flag must never grant access in production.
const DEV_OVERRIDES_ENABLED = __DEV__ || process.env.EXPO_PUBLIC_IS_BETA === 'true';

// THE FREE FIRST DAY. Until 1.4.0 a new user met the paywall straight out of
// onboarding, before doing a single practice, and 94% left without starting
// a trial (5 of 81 by November 2026). Now they can take today's practice in
// full first: morning, reading, evening, sealed. The day is a calendar day,
// granted once ever, and it is the only free access there is.
// Dev/beta only: 'subscriber' | 'lifetime' (see the member simulation below).
export const DEV_MEMBER_KEY = 'dev_member_as';
const FREE_DAY_KEY = 'free_day';
const today = () => new Date().toDateString();

// Grants today as the free day, if no free day has ever been granted.
// Returns true when it did.
//
// Never while the introduction (lib/intro.js) is running: the free day is what
// the introduction ends in, and the paywall's "not yet" used to spend it on
// day one, behind an introduction screen that showed no sign of it. Four days
// later the promised full day was already gone. Read straight from storage
// (key and shape: lib/introState.js).
export async function startFreeDay() {
  try {
    if (await AsyncStorage.getItem(FREE_DAY_KEY)) return false;
    const intro = await AsyncStorage.getItem('intro');
    if (intro && JSON.parse(intro).ended !== true) return false;
    await AsyncStorage.setItem(FREE_DAY_KEY, today());
    return true;
  } catch { return false; }
}

// The free day's date (Date.toDateString()), or null if never taken.
export async function freeDayDate() {
  try { return await AsyncStorage.getItem(FREE_DAY_KEY); } catch { return null; }
}

// 'available' (never used), 'today' (in progress), or 'used'.
export async function freeDayState() {
  try {
    const d = await AsyncStorage.getItem(FREE_DAY_KEY);
    return !d ? 'available' : d === today() ? 'today' : 'used';
  } catch { return 'used'; }
}

export function useEntitlement() {
  const [hasAccess, setHasAccess] = useState(null); // null = loading
  const [loading, setLoading] = useState(true);
  // Trial state — used by the Practice screen to show a countdown so
  // users on a 7-day trial know when the clock runs out.
  const [trialDaysLeft, setTrialDaysLeft] = useState(null);
  // RevenueCat periodType (TRIAL / NORMAL / INTRO) for the active
  // entitlement — null for dev overrides / no subscription. Lets surfaces
  // like the paywall distinguish a real subscriber from a dev-flagged
  // tester (who should still see the purchase flow).
  const [subscriptionPeriod, setSubscriptionPeriod] = useState(null);
  // True while a non-subscriber is on their one free day.
  const [isFreeDay, setIsFreeDay] = useState(false);
  // A lifetime purchase is an active entitlement with no expiry. It has no
  // subscription to manage, so surfaces that offer "Manage subscription"
  // must not offer it here.
  const [isLifetime, setIsLifetime] = useState(false);
  // 1 to 4 while a new user is in the introduction (lib/intro.js), else null.
  // The introduction is access to the parts open that day, without a plan.
  const [introDay, setIntroDay] = useState(null);

  const refresh = useCallback(async () => {
    try {
      if (DEV_OVERRIDES_ENABLED) {
        // Dev trial simulation: lets the developer preview the in-trial UX
        // (banner on Practice, etc.) without actually starting a sandbox
        // subscription. Set via settings-developer; takes priority over the
        // has_premium override so it can drive the banner during testing.
        // Member simulation: act as a paying subscriber or a lifetime member,
        // the two states that can give a guest pass (lib/guestPass.js) and
        // that no sandbox reaches quickly. Set in settings-developer; takes
        // priority over everything below.
        const devMember = await AsyncStorage.getItem(DEV_MEMBER_KEY);
        if (devMember === 'subscriber' || devMember === 'lifetime') {
          setHasAccess(true);
          setIsFreeDay(false);
          setTrialDaysLeft(null);
          setIsLifetime(devMember === 'lifetime');
          setSubscriptionPeriod(devMember === 'lifetime' ? null : 'NORMAL');
          setIntroDay(null); publishIntroDay(null);
          setLoading(false);
          return;
        }
        const devTrialDays = await AsyncStorage.getItem('dev_trial_days_left');
        if (devTrialDays !== null) {
          setHasAccess(true);
          setIsLifetime(false);
          setTrialDaysLeft(parseInt(devTrialDays, 10));
          setSubscriptionPeriod('TRIAL');
          setIntroDay(null); publishIntroDay(null);
          setLoading(false);
          return;
        }
        // Dev / beta override: bypass RevenueCat in unsigned builds. Note:
        // subscriptionPeriod stays null so the paywall still shows the
        // purchase flow for testers (they have access via override, not a
        // real subscription).
        const devFlag = await AsyncStorage.getItem('has_premium');
        if (devFlag === 'true') {
          setHasAccess(true);
          setIsLifetime(false);
          setTrialDaysLeft(null);
          setSubscriptionPeriod(null);
          setIntroDay(null); publishIntroDay(null);
          setLoading(false);
          return;
        }
      }
      const status = await getSubscriptionStatus();
      // The introduction: each day the person shows up, one more part opens.
      // On the first open after its last day the full practice begins as the
      // free day (below), and the offer follows the day after, as before.
      if (status.isActive) await endIntro();
      const intro = status.isActive ? null : await advanceIntro();
      if (intro?.finished) await startFreeDay();
      const day = intro?.day || null;
      // A reminder switches on the day its part opens, and all of them when
      // the full practice begins.
      if (intro && (await syncIntroReminders(intro.finished ? INTRO_DAYS + 1 : day))) scheduleAllNotifications();
      setIntroDay(day);
      publishIntroDay(day);
      const freeToday = !status.isActive && (await freeDayState()) === 'today';
      setHasAccess(!!status.isActive || freeToday || !!day);
      setIsFreeDay(freeToday);
      setIsLifetime(!!status.isActive && !status.expirationDate);
      setSubscriptionPeriod(status.periodType || null);
      // Compute days remaining in trial when applicable. Round up so a
      // partial day still reads as "1 day left" rather than "0."
      if (status.periodType === 'TRIAL' && status.expirationDate) {
        const ms = new Date(status.expirationDate).getTime() - Date.now();
        const days = Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
        setTrialDaysLeft(days);
        // Honest trial-end heads-up (idempotent — stable identifier).
        // Real trials only; the dev simulator path above never reaches here.
        scheduleTrialEndingNotice(days, status.willRenew);
        // The trial's own week of notices (lib/trialWeek.js). Re-planned on
        // every open, so none fires on a day the person has already returned.
        scheduleTrialWeek({ expirationDate: status.expirationDate, startDate: status.startDate, willRenew: status.willRenew });
      } else {
        setTrialDaysLeft(null);
        // No trial (never started, converted, or ended): nothing of its to send.
        scheduleTrialWeek(null);
      }
    } catch (e) {
      setIsFreeDay(false);
      setIsLifetime(false);
      setIntroDay(null);
      setHasAccess(false);
      setTrialDaysLeft(null);
      setSubscriptionPeriod(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Re-check on screen focus + when app comes to foreground (a purchase
  // may have completed in another flow / tab / push interaction).
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  return { hasAccess, loading, refresh, trialDaysLeft, subscriptionPeriod, isFreeDay, isLifetime, introDay };
}
