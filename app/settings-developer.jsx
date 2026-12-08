import React, { useRef, useCallback, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, SafeAreaView, Alert,
} from 'react-native';
import { useRouter, useFocusEffect, Redirect } from 'expo-router';
import { devSetFreeDay } from '../lib/dayTwo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEV_MEMBER_KEY } from '../lib/useEntitlement';
import { devSetIntroDay } from '../lib/introState';
import { colors, radius, spacing, font } from '../constants/theme';
import { cancelAllNotifications } from '../notifications';
import { clearTodayPractice, sealTodayPractice, seedWeekOfPracticeData, seedYearOfPracticeData, lapseStreak } from '../store/db';
import { setPracticeTimeMs } from '../lib/practiceTime';
import { seedSavedLines, clearSavedLines } from '../lib/saved';

// Estimated Time-in-Practice totals for the scenario seeds (dev-only).
const WEEK_PRACTICE_MS = 150 * 60 * 1000;        // ~2h 30m for a seeded week
const YEAR_PRACTICE_MS = 90 * 60 * 60 * 1000;    // ~90h for a seeded year
import { useMiniPlayerInset } from '../components/MiniMeditationPlayer';
import { ScreenHeader } from '../components/ScreenHeader';
import { devToolsUnlocked } from '../lib/devGate';

const NOTIF_SETTINGS_KEY = 'notification_settings';

export default function DeveloperSettingsScreen() {
  // Route-level enforcement: the expo-router route exists in every build, so
  // a deep link (marcus://settings-developer) reaches this screen directly,
  // skipping the Settings PIN gate. Bounce anyone who hasn't unlocked.
  // Stable for the lifetime of a mount, so the early return is hook-safe.
  if (!devToolsUnlocked()) {
    return <Redirect href="/settings" />;
  }
  return <DeveloperSettingsInner />;
}

function DeveloperSettingsInner() {
  const router = useRouter();
  const playerInset = useMiniPlayerInset();
  const scrollRef = useRef(null);
  const [premiumFlag, setPremiumFlag] = useState(null);
  const [trialSim, setTrialSim] = useState(null);
  const [memberSim, setMemberSim] = useState(null);

  useFocusEffect(useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    AsyncStorage.getItem('has_premium').then(v => setPremiumFlag(v === 'true'));
    AsyncStorage.getItem('dev_trial_days_left').then(v => setTrialSim(v === null ? null : parseInt(v, 10)));
    AsyncStorage.getItem(DEV_MEMBER_KEY).then(setMemberSim);
  }, []));

  // Put this device on a day of the new-user introduction (lib/intro.js).
  // Like the free-day tools, it turns the Premium flag off for this session.
  async function runIntroDay(n) {
    await AsyncStorage.multiRemove([DEV_MEMBER_KEY, 'dev_trial_days_left']);
    await devSetIntroDay(n);
    // Keep the walk across relaunches; clearing it hands the app back.
    if (n === null) await AsyncStorage.removeItem('dev_new_user'); else await AsyncStorage.setItem('dev_new_user', '1');
    setMemberSim(null); setTrialSim(null);
    if (n === null) { setPremiumFlag(false); Alert.alert('', 'Introduction cleared. Full access returns the next time the app starts.'); return; }
    setPremiumFlag(false);
    router.replace('/');
  }

  // Act as a paying subscriber or a lifetime member (lib/useEntitlement.js).
  // These are the states that can give a guest pass. Clears the trial
  // simulation, which would otherwise be a second answer to the same question.
  async function setMemberSimAs(kind) {
    if (kind === null) {
      await AsyncStorage.removeItem(DEV_MEMBER_KEY);
      setMemberSim(null);
      Alert.alert('', 'Member simulation cleared. Re-open Practice or More to see the change.');
      return;
    }
    await AsyncStorage.removeItem('dev_trial_days_left');
    await AsyncStorage.setItem(DEV_MEMBER_KEY, kind);
    setTrialSim(null);
    setMemberSim(kind);
    Alert.alert('', `Now acting as a ${kind === 'lifetime' ? 'lifetime member' : 'paying subscriber'}. Share Marcus appears under More, and at the foot of Practice, under the meditations.`);
  }

  async function setTrialSimDays(days) {
    if (days === null) {
      await AsyncStorage.removeItem('dev_trial_days_left');
      setTrialSim(null);
      Alert.alert('', 'Trial simulation cleared. Re-open Practice to see the change.');
    } else {
      await AsyncStorage.setItem('dev_trial_days_left', String(days));
      // One simulation at a time: a member is not on a trial.
      await AsyncStorage.removeItem(DEV_MEMBER_KEY);
      setMemberSim(null);
      setTrialSim(days);
      Alert.alert(
        '',
        `Trial simulation set to ${days} day${days === 1 ? '' : 's'} left. The trial banner will show on Practice with this value. Re-open Practice to see the change.`,
      );
    }
  }

  async function togglePremiumFlag() {
    const next = !premiumFlag;
    await AsyncStorage.setItem('has_premium', next ? 'true' : 'false');
    // Turning full access back on ends any new-user walk.
    if (next) await AsyncStorage.removeItem('dev_new_user');
    setPremiumFlag(next);
    Alert.alert(
      '',
      next
        ? 'Premium flag ON. Gates are bypassed — you have full access.'
        : 'Premium flag OFF. Gates engage — locked actions push to paywall. The app re-applies the dev override on next launch, so this is a per-session test.',
    );
  }

  async function runFreeDay(which) {
    await devSetFreeDay(which);
    if (which === 'none') { Alert.alert('', 'Free day cleared.'); return; }
    setPremiumFlag(false);
    router.replace('/');
  }

  async function handleResetOnboarding() {
    // Also the introduction and the free day, which onboarding starts once and never again.
    await AsyncStorage.multiRemove(['has_onboarded', 'intro', 'free_day', 'day_two_paywall_shown', DEV_MEMBER_KEY, 'dev_trial_days_left']);
    // Stay a new user across the relaunch: without this the beta override
    // turns full access back on at launch and the introduction never shows.
    await AsyncStorage.multiSet([['dev_new_user', '1'], ['has_premium', 'false']]);
    setPremiumFlag(false); setMemberSim(null); setTrialSim(null);
    Alert.alert('', 'Onboarding reset. Close and reopen the app to walk it as a new user. Full access stays off until you turn the Premium flag back on here.');
  }

  function handleWipeAllData() {
    Alert.alert(
      'Wipe ALL data?',
      'Erases every journal entry, emotion log, weekly review, daily reading, compass, streak, and saved preference. Onboarding will run again. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Wipe everything',
          style: 'destructive',
          onPress: async () => {
            await cancelAllNotifications().catch(() => {});
            await AsyncStorage.clear();
            Alert.alert(
              '',
              'All data wiped. Force-close the app (swipe up in app switcher) and reopen to start as a Day 1 user.'
            );
          },
        },
      ]
    );
  }

  async function handleDisableAll() {
    await cancelAllNotifications();
    const raw = await AsyncStorage.getItem(NOTIF_SETTINGS_KEY);
    const settings = raw ? JSON.parse(raw) : {};
    // Disable every reminder type — otherwise the still-enabled ones are
    // re-scheduled by the next foreground re-sync, undoing the cancel.
    const updated = { ...settings, morningEnabled: false, eveningEnabled: false, reviewEnabled: false, compassEnabled: false, middayEnabled: false };
    await AsyncStorage.setItem(NOTIF_SETTINGS_KEY, JSON.stringify(updated));
    Alert.alert('', 'All notifications cancelled.');
  }

  function handleResetTodayPractice() {
    Alert.alert(
      "Reset today's practice?",
      'Clears compass, reading, and any morning/evening journal entries saved today. History from previous days is kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            await clearTodayPractice();
            Alert.alert('', "Today's practice cleared.");
          },
        },
      ]
    );
  }

  function handleSeedSaved() {
    Alert.alert(
      'Seed saved lines?',
      'Adds seven passages to Saved with backdated timestamps. That is past the five-line threshold, so the Practice screen will start drawing from your collection roughly one day in three. Existing saved lines are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Seed',
          onPress: async () => {
            const r = await seedSavedLines();
            Alert.alert('', `Added ${r.added} lines (${r.total} total). Check More \u2192 Saved, then watch the Practice quote: on resurfacing days it arrives with the heart already filled.`);
          },
        },
      ],
    );
  }

  function handleClearSaved() {
    Alert.alert('Clear all saved lines?', 'Empties the collection so the empty state can be checked.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          const n = await clearSavedLines();
          Alert.alert('', `Removed ${n} saved ${n === 1 ? 'line' : 'lines'}.`);
        },
      },
    ]);
  }

  function handleSeedWeek() {
    Alert.alert(
      'Seed a week of practice data?',
      'Replaces existing journals and emotion logs with seven days of synthetic morning + evening entries and twelve emotion logs trending from high to low intensity. Useful for previewing the weekly review with realiztic spread. Today is left untouched.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Seed',
          onPress: async () => {
            const r = await seedWeekOfPracticeData();
            await setPracticeTimeMs(WEEK_PRACTICE_MS);
            Alert.alert('', `Seeded ${r.journals} journal entries and ${r.triggers} emotion logs across the past 7 days, and set Time in Practice to ~2h 30m. Open the Weekly Review, or More for the total.`);
          },
        },
      ]
    );
  }

  function handleSeedYear() {
    Alert.alert(
      'Seed a year of practice?',
      'Sets a year-scale streak (≈330 active days, 214-day longest) and Time in Practice to ≈90h, for comparing the numbers at a large horizon. Counters only — clears detailed journals and emotion logs (no bulk entries).',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Seed',
          onPress: async () => {
            const r = await seedYearOfPracticeData();
            await setPracticeTimeMs(YEAR_PRACTICE_MS);
            Alert.alert('', `Seeded a year-scale streak (${r.activeDays} active days) and set Time in Practice to ~90h. Check More.`);
          },
        },
      ]
    );
  }

  function handleLapseStreak() {
    Alert.alert(
      'Lapse the streak?',
      'Backdates the last practice past the grace window, keeping your history. The Practice hero should then read "Begin" with "The flame went out. Take it up again." Practicing once restores it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Lapse',
          onPress: async () => {
            await lapseStreak();
            Alert.alert('', 'Streak lapsed. Reopen Practice to see it.');
          },
        },
      ]
    );
  }

  function handleSealTodayPractice() {
    Alert.alert(
      "Seal today's practice?",
      'Marks compass, reading, morning journal, and evening journal as complete with seeded test data. Useful for previewing the sealed state.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Seal',
          onPress: async () => {
            await sealTodayPractice();
            Alert.alert('', "Today's practice sealed.");
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <ScreenHeader fromPath="/settings" fromLabel="Settings" />
      <ScrollView ref={scrollRef} style={[s.scroll, { backgroundColor: colors.bgCard }]} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: playerInset }}>
        <View style={s.hero}>
          <Text style={s.eyebrow}>Developer</Text>
          <Text style={s.title}>Developer Tools</Text>
          <Text style={s.sub}>Diagnostics and test seeds for development builds</Text>
        </View>

        <View style={s.body}>
          <Text style={s.secLabel}>Paywall gate</Text>
          <TouchableOpacity style={s.resetBtn} onPress={togglePremiumFlag} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>
              Premium flag: {premiumFlag === null ? '…' : premiumFlag ? 'ON · gates bypassed' : 'OFF · gates engage'}
            </Text>
          </TouchableOpacity>
          <Text style={s.helperText}>
            Dev/beta builds auto-set this flag to ON on app launch so testers aren't blocked. Toggle OFF to verify the read-only / paywall behavior in this session. The launch override reapplies next time the app starts.
          </Text>

          <Text style={s.secLabel}>Free day</Text>
          <Text style={[s.helperText, { marginTop: 0, marginBottom: 12 }]}>
            Walk through the free day and the day-two paywall. Each turns the Premium flag off for this session, then opens Practice.
          </Text>
          <TouchableOpacity style={s.resetBtn} onPress={() => runFreeDay('today')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Free day · today (seal it to see the card)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => runFreeDay('yesterday')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Free day · yesterday (day-two paywall)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => runFreeDay('none')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Clear free day</Text>
          </TouchableOpacity>
          <Text style={s.secLabel}>Cancel survey</Text>
          <Text style={[s.helperText, { marginTop: 0, marginBottom: 12 }]}>
            The one question shown after renewal is turned off. The preview records nothing.
          </Text>
          <TouchableOpacity style={s.resetBtn} onPress={() => router.push('/cancel-survey?preview=1&stage=trial&active=1&until=' + encodeURIComponent(new Date(Date.now() + 3 * 864e5).toISOString()))} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Preview the cancel survey</Text>
          </TouchableOpacity>
          <Text style={s.secLabel}>Trial simulation</Text>
          <Text style={[s.helperText, { marginTop: 0, marginBottom: 12 }]}>
            Simulate being mid-trial so you can preview the trial-state UX (banner on Practice). Active simulation overrides the Premium flag — clear it when done. Currently: {trialSim === null ? 'off' : `${trialSim} day${trialSim === 1 ? '' : 's'} left`}.
          </Text>
          <TouchableOpacity style={s.resetBtn} onPress={() => setTrialSimDays(7)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Simulate trial · 7 days left</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setTrialSimDays(3)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Simulate trial · 3 days left</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setTrialSimDays(1)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Simulate trial · 1 day left</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setTrialSimDays(0)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Simulate trial · ends today</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setTrialSimDays(null)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Clear trial simulation</Text>
          </TouchableOpacity>

          <Text style={s.secLabel}>Introduction</Text>
          <Text style={[s.helperText, { marginTop: 0, marginBottom: 12 }]}>
            Walk the new-user introduction: one part of the practice opens each day for four days, then the full practice begins as the free day. Each button turns the Premium flag off for this session and opens Practice. To see onboarding itself, use Reset onboarding below.
          </Text>
          {[1, 2, 3, 4].map(n => (
            <TouchableOpacity key={n} style={s.resetBtn} onPress={() => runIntroDay(n)} activeOpacity={0.8}>
              <Text style={s.resetBtnText}>Introduction · day {n}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={s.resetBtn} onPress={() => runIntroDay(5)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Introduction · the morning after (full practice, free)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => runIntroDay(null)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Clear introduction</Text>
          </TouchableOpacity>

          <Text style={s.secLabel}>Member simulation</Text>
          <Text style={[s.helperText, { marginTop: 0, marginBottom: 12 }]}>
            Act as someone with a paid plan, to review what only members see: the guest pass under More and at the foot of Practice. Overrides the Premium flag and clears the trial simulation. Nothing is purchased. Currently: {memberSim === 'lifetime' ? 'lifetime member' : memberSim === 'subscriber' ? 'paying subscriber' : 'off'}.
          </Text>
          <TouchableOpacity style={s.resetBtn} onPress={() => setMemberSimAs('subscriber')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Act as a paying subscriber</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setMemberSimAs('lifetime')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Act as a lifetime member</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => router.push('/guest-pass?from=/settings-developer&fromLabel=Developer')} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Open the guest pass screen</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={() => setMemberSimAs(null)} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Clear member simulation</Text>
          </TouchableOpacity>

          <Text style={s.secLabel}>Notifications</Text>
          <TouchableOpacity style={s.dangerBtn} onPress={handleDisableAll} activeOpacity={0.8}>
            <Text style={s.dangerBtnText}>Cancel all notifications</Text>
          </TouchableOpacity>

          <Text style={s.secLabel}>Practice state</Text>
          <TouchableOpacity style={s.resetBtn} onPress={handleResetTodayPractice} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Reset today's practice</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={handleSealTodayPractice} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Seal today's practice</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={handleLapseStreak} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Lapse the streak</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.resetBtn} onPress={handleSeedWeek} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Seed week of practice data</Text>
          </TouchableOpacity>
          <Text style={s.helperText}>
            Fills the past 7 days with morning + evening journals and 12 emotion logs trending down from high to low intensity. Sets streak to 7 and Time in Practice to ~2h 30m. Use this to preview the Weekly Review and trend visualizations.
          </Text>
          <TouchableOpacity style={s.resetBtn} onPress={handleSeedYear} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Seed year of practice data</Text>
          </TouchableOpacity>
          <Text style={s.helperText}>
            Counters only, for comparison at a large horizon: a year-scale streak (≈330 active days, 214-day longest) and Time in Practice ≈90h. Clears detailed journals and emotion logs — no bulk entries.
          </Text>

          <Text style={s.secLabel}>Onboarding</Text>
          <TouchableOpacity style={s.resetBtn} onPress={handleResetOnboarding} activeOpacity={0.8}>
            <Text style={s.resetBtnText}>Reset onboarding</Text>
          </TouchableOpacity>

          <Text style={s.secLabel}>Day 1 reset</Text>
          <TouchableOpacity style={s.dangerBtn} onPress={handleWipeAllData} activeOpacity={0.8}>
            <Text style={s.dangerBtnText}>Wipe all data</Text>
          </TouchableOpacity>
          <Text style={s.helperText}>
            Clears every journal, emotion log, review, reading, compass, and streak. Onboarding runs again. Use to test the first-run experience.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgDeep },
  scroll: { flex: 1 },
  hero: {
    backgroundColor: colors.bgDeep,
    padding: spacing.xl,
    paddingTop: 52,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  eyebrow: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 8 },
  title: { fontSize: font.titleSize, fontFamily: font.display, color: colors.textPrimary, letterSpacing: -0.5, marginBottom: 6 },
  sub: { fontSize: font.subSize, color: colors.textSecondary },
  body: { padding: spacing.md, paddingBottom: 36 },
  secLabel: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginTop: 20, marginBottom: 10 },
  dangerBtn: { borderWidth: 0.5, borderColor: '#5a2a2a', borderRadius: radius.md, padding: 16, alignItems: 'center', backgroundColor: '#1a0a0a', marginBottom: 8 },
  dangerBtnText: { fontSize: 14, color: '#cc6666', letterSpacing: 0.5 },
  resetBtn: { borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, padding: 16, alignItems: 'center', backgroundColor: colors.bgCard, marginBottom: 8 },
  resetBtnText: { fontSize: 14, color: colors.textSecondary, letterSpacing: 0.5 },
  helperText: { fontSize: 12, color: colors.textSecondary, lineHeight: 18, marginTop: 6, marginHorizontal: 4 },
});
