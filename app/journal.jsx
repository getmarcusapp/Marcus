import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TextInput,
  TouchableOpacity, StyleSheet, SafeAreaView, Alert,
  Platform, InputAccessoryView, Keyboard,
  ActivityIndicator, Image,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { MEDITATIONS, useMeditationPlayer, open as openMeditation, formatMedTime } from '../lib/meditationPlayer';
import { useMiniPlayerInset } from '../components/MiniMeditationPlayer';
import { useCaretScroll } from '../lib/useCaretScroll';
import { PracticeHeader } from '../components/PracticeHeader';
import { WizardHeader } from '../components/WizardHeader';
import { HeroOverlayChip } from '../components/HeroOverlayChip';
import { colors, radius, spacing, font } from '../constants/theme';
import { GoldPrimary, GoldSecondary } from '../components/GoldButton';

import { saveJournal, getTodayJournal, getJournals, incrementStreak } from '../store/db';
import { earlierAnswers, priorEntries, keptKeys, writtenAnswers, isBlank, withStarter, STARTERS_UNTIL } from '../lib/carryForward';
import { IS_DEV_BUILD } from '../lib/devGate';
import { EarlierAnswers } from '../components/EarlierAnswers';
import { cancelJournalNotification } from '../notifications';
import * as haptics from '../lib/haptics';
import { track } from '../lib/analytics';
import * as health from '../lib/health';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMindfulSession } from '../lib/useMindfulSession';
import { useKeyboardVisible } from '../lib/useKeyboardVisible';
import { useEntitlement } from '../lib/useEntitlement';
import { journalIsShort } from '../lib/intro';

async function maybeAskHealthPermission() {
  const asked = await AsyncStorage.getItem('health_permission_asked');
  if (asked === 'true') return;
  const available = await health.isAvailable();
  if (!available) return;
  Alert.alert(
    'Sync to Apple Health?',
    'Marcus can record each practice you complete as Mindful Minutes, so your reflection time joins the rest of your wellness data. You can change this anytime in Settings.',
    [
      {
        text: 'Maybe later',
        style: 'cancel',
        onPress: async () => { await AsyncStorage.setItem('health_permission_asked', 'true'); },
      },
      {
        text: 'Connect',
        onPress: async () => {
          await health.requestPermission();
          await AsyncStorage.setItem('health_permission_asked', 'true');
        },
      },
    ],
  );
}

// Morning + Evening prompts live in constants/journalPrompts.js so the
// Past Entries view can render the same prompt copy when displaying or
// editing past entries.
import { morningPrompts, eveningPromptsInOrder, UNDONE_KEY, snapshotPrompts } from '../constants/journalPrompts';

const virtuePronunciations = {
  sophia: 'soh-FEE-ah',
  andreia: 'an-DRAY-ah',
  sophrosyne: 'soh-FROH-sih-nee',
  dikaiosyne: 'dee-KAY-oh-sih-nee',
};

export default function JournalScreen() {
  const router = useRouter();
  const playerInset = useMiniPlayerInset();
  const params = useLocalSearchParams();
  const fromPath = params?.from || '/';
  const fromLabel = params?.fromLabel || 'Practice';
  const defaultType = params?.type || (new Date().getHours() < 13 ? 'morning' : 'evening');
  const [sessionType, setSessionType] = useState(defaultType);
  const isMorning = sessionType !== 'evening';
  const commitMindfulSession = useMindfulSession();
  const keyboardUp = useKeyboardVisible();
  const { hasAccess, introDay } = useEntitlement();
  // In the introduction (lib/intro.js) the journal is the one-question form
  // until the full journal opens on day four.
  const introShort = introDay != null && journalIsShort(introDay);
  function requireAccess(action) {
    if (hasAccess) { action(); return; }
    if (hasAccess === null) return; // entitlement still loading — swallow the tap rather than misroute a subscriber
    router.push('/paywall');
  }
  const journalMedPlayer = useMeditationPlayer();

  // Sync sessionType when navigating here explicitly from practice with a type param
  useEffect(() => {
    if (params?.type) {
      setSessionType(params.type);
    }
  }, [params?.type]);
  const [answers, setAnswers] = useState({});
  const [openPrompt, setOpenPrompt] = useState(-1);
  // The short form: a morning or evening with no time gets one step (the prompts marked
  // `short`) instead of five. Chosen on the landing, never the default.
  const [shortForm, setShortForm] = useState(false);
  // The person's own earlier answers, and how many earlier entries exist
  // (lib/carryForward.js). Morning prompts only; evening returns nothing.
  const [last, setLast] = useState({});
  const [prior, setPrior] = useState(0);
  // Which earlier answer is showing for each prompt (0 = the most recent).
  const [pick, setPick] = useState({});
  // onLanding is defined below, after wizardPrompts.
  const [openHint, setOpenHint] = useState(null);
  const promptInputRefs = useRef({});
  const scrollRef = useRef(null);
  // Keep the caret above the keyboard + accessory bar as an answer grows
  // line by line (iOS only auto-scrolls on focus, not on caret wrap).
  const { onScroll, onGrow } = useCaretScroll(scrollRef);

  useEffect(() => {
    if (openPrompt < 0) return;
    // Focus the input shortly after the card expands. iOS handles the
    // scroll-into-view automatically via automaticallyAdjustKeyboardInsets;
    // breathing room above the keyboard comes from paddingBottom inside the
    // TextInput rather than us fighting iOS's scroll position.
    // Skip the focus attempt entirely when locked — the input is
    // editable={false} but iOS partially registers the focus and leaves
    // the InputAccessoryView floating above the tab bar.
    if (!hasAccess) return;
    // When an earlier answer is on offer, leave the keyboard down: reading
    // your own words is the point of the step, and the keyboard would cover
    // them. Tapping the field brings it up as usual.
    if (offerRef.current) return;
    const t = setTimeout(() => promptInputRefs.current[openPrompt]?.focus(), 200);
    return () => clearTimeout(t);
  }, [openPrompt, hasAccess]);
  const offerRef = useRef(false);
  const [alreadySaved, setAlreadySaved] = useState(false);
  // Loop-closure: what the user committed to this morning (III · Name,
  // falling back to II · Meet). Seeds the Reckoning — a conditional first
  // step in the evening wizard where the nightly examination audits the
  // morning's intention — Seneca's whole point. { lead, text, question }
  // or null when there's nothing to reckon with.
  const [morningEcho, setMorningEcho] = useState(null);

  // Loads the morning commitment that seeds the evening's conditional first
  // wizard step (the Reckoning). Called on mount/session-switch AND on every
  // focus — the screen stays mounted in the tab navigator, so without the
  // focus refresh it could miss a just-written morning entry or show
  // yesterday's after midnight.
  const loadMorningEcho = useCallback(async () => {
    if (isMorning) { setMorningEcho(null); return; }
    const morning = await getTodayJournal('morning');
    const named = morning?.answers?.[2]?.trim();
    // II · Meet, the fallback, now answers what you owed someone today. That
    // is a better seed for III · Undone than the old II ever was: a debt you
    // named this morning and did not pay IS Epictetus's third question.
    const owed = morning?.answers?.[1]?.trim();
    // No `question` here — III · Undone supplies it now.
    if (named) setMorningEcho({ lead: 'You named what you were postponing:', text: named });
    else if (owed) setMorningEcho({ lead: 'You owed:', text: owed });
    else setMorningEcho(null);
  }, [isMorning]);

  // Wizard step list. Evening always runs the same five steps, rendered in
  // display order (see the storage-contract note in constants/journalPrompts).
  // When the user journaled this morning, the commitment they named is merged
  // into III · Undone as context above its question — the nightly examination
  // auditing the morning's intention, which was Seneca's whole point. It rides
  // on that prompt rather than adding a step, so the evening length is
  // constant whether or not a morning entry exists.
  // Every prompt of this session, whether or not the short form is showing
  // them. Saving, snapshotting and counting all run on the full list, so an
  // answer typed in the full journal survives a detour through the short one.
  const allPrompts = React.useMemo(() => {
    if (isMorning) return morningPrompts.map((p, i) => ({ ...p, answerKey: i }));
    return eveningPromptsInOrder.map(p =>
      p.answerKey === UNDONE_KEY && morningEcho
        ? { ...p, reckon: true, echoLead: morningEcho.lead, echoText: morningEcho.text }
        : p
    );
  }, [isMorning, morningEcho]);
  const shortPrompts = React.useMemo(() => allPrompts.filter(p => p.short), [allPrompts]);
  const inShortForm = shortForm && shortPrompts.length > 0;
  const wizardPrompts = inShortForm ? shortPrompts : allPrompts;

  const loadEarlier = useCallback(async () => {
    const journals = await getJournals();
    const type = isMorning ? 'morning' : 'evening';
    const prompts = (isMorning ? morningPrompts : []).map((p, i) => ({ ...p, answerKey: i }));
    setLast(earlierAnswers(journals, type, prompts));
    setPick({});
    setPrior(priorEntries(journals, type));
  }, [isMorning]);

  // True when the user is on the landing screen. Out-of-range openPrompt
  // values are treated as landing too — that catches the race when the
  // user switches morning <-> evening while openPrompt was set deeper
  // than the new flow's step count.
  const onLanding = openPrompt < 0 || openPrompt >= wizardPrompts.length;

  useEffect(() => {
    async function reload() {
      const existing = await getTodayJournal(isMorning ? 'morning' : 'evening');
      if (existing) { setAnswers(existing.answers || {}); setAlreadySaved(true); }
      else { setAnswers({}); setAlreadySaved(false); }
      loadMorningEcho();
      loadEarlier();
    }
    reload();
    setShortForm(false);
    // Reset wizard position when switching morning <-> evening — the two
    // prompt arrays have different lengths (morning: 5, evening: 4), so
    // an openPrompt index valid for one can be out of range for the other.
    setOpenPrompt(-1);
  }, [sessionType]);

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    (async () => {
      const existing = await getTodayJournal(isMorning ? 'morning' : 'evening');
      if (cancelled) return;
      setAlreadySaved(!!existing);
      // Hydrate from storage only when nothing is typed locally. A refocus
      // happens mid-wizard too (tab switch, paywall bounce, Past entries),
      // and the previous unconditional setAnswers({}) erased every unsaved
      // answer the user had typed. Unsaved local text always wins here; the
      // mount/sessionType effect above handles the clean-slate cases.
      if (existing) {
        setAnswers(prev =>
          Object.values(prev).some(v => v && v.trim().length > 0) ? prev : (existing.answers || {})
        );
      }
      loadMorningEcho();
      loadEarlier();
    })();
    // Reset scaffolding state on focus — info bubbles are help, not user input.
    setOpenHint(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    return () => { cancelled = true; };
  }, [sessionType, loadMorningEcho, loadEarlier]));

  // A field holding only a sentence starter is not an answer.
  const written = writtenAnswers(answers, allPrompts);
  const answeredCount = Object.keys(written).length;

  // Beta builds only: open a step directly (marcus://journal?type=morning&step=0
  // or &short=1), so a screen can be checked without tapping through.
  useEffect(() => {
    if (!IS_DEV_BUILD) return;
    if (params?.short === '1') { setShortForm(true); setOpenPrompt(0); }
    else if (params?.step != null) { setShortForm(false); setOpenPrompt(parseInt(params.step, 10) || 0); }
  }, [params?.short, params?.step]);
  // Gate completion on at least one prompt having content. An empty
  // "completion" defeats the purpose of journaling and pollutes the
  // archive with no-op entries. The caption swaps to a prompt asking
  // the user to answer at least one when the button is disabled.
  const canSave = answeredCount > 0;

  const savingJournalRef = useRef(false);
  async function handleSave() {
    // In-flight guard: double-tapping Complete ran the whole pipeline twice
    // (two Health-permission alerts on a first save, double mindful session).
    if (!canSave || savingJournalRef.current) return;
    savingJournalRef.current = true;
    const entry = {
      id: Date.now().toString(),
      type: isMorning ? 'morning' : 'evening',
      date: new Date().toISOString(),
      answers: written,
      // The questions as they were asked tonight, keyed like `answers`. The
      // archive reads from this rather than looking the prompt up live, so
      // rewording a prompt can never re-label an entry already written. See
      // the WHAT WAS ASKED note in constants/journalPrompts.
      qs: snapshotPrompts(allPrompts),
    };
    // An honest record: which answers were an earlier answer kept as it stood,
    // and whether this was the short form (only its prompts answered).
    const kept = keptKeys(written, last);
    if (Object.keys(kept).length) entry.kept = kept;
    const shortKeys = shortPrompts.map(p => String(p.answerKey));
    const isShort = inShortForm && Object.keys(written).every(k => shortKeys.includes(String(k)));
    if (isShort) entry.short = true;
    // Preserve what the reckoning was ABOUT — the answer alone ("yes,
    // finally") is meaningless in the archive without the morning's words.
    // Keyed to III · Undone, which the morning echo now rides on.
    if (answers[UNDONE_KEY]?.trim() && morningEcho) {
      entry.reckonOf = morningEcho.text;
    }
    const ok = await saveJournal(entry);
    if (ok) {
      // Counts only, as everywhere in analytics: how many answers were kept,
      // never what any of them said.
      track('journal_saved', { type: isMorning ? 'morning' : 'evening', short: isShort ? 1 : 0, kept: Object.keys(kept).length });
      haptics.success();
      commitMindfulSession();
      cancelJournalNotification(isMorning ? 'morning' : 'evening');
      // Not during the introduction: one ask at a time, and day one's is the reminder.
      if (introDay == null) maybeAskHealthPermission();
      await incrementStreak();
      setAlreadySaved(true);
      setAnswers(written);
      setShortForm(false);
      // Reset the wizard so re-entry lands on the landing ("Edit ... journal"),
      // not the last step — the screen stays mounted across navigation.
      setOpenPrompt(-1);
      // Both morning and evening saves return to Practice. On the last day-step,
      // Practice renders the sealed state automatically when everything's done.
      router.replace('/');
    }
    savingJournalRef.current = false;
  }

  return (
    <SafeAreaView style={s.safe}>
      {onLanding ? (
        <PracticeHeader current={isMorning ? 'morning' : 'evening'} />
      ) : (
        <WizardHeader
          title={inShortForm ? (isMorning ? 'Morning, short form' : 'Evening, short form') : isMorning ? 'Morning Journal' : 'Evening Journal'}
          step={openPrompt}
          total={wizardPrompts.length}
          onBack={() => {
            haptics.tap();
            if (openPrompt > 0) {
              setOpenPrompt(openPrompt - 1);
            } else {
              setOpenPrompt(-1);
              Keyboard.dismiss();
            }
          }}
          onClose={() => {
            haptics.tap();
            setOpenPrompt(-1);
            Keyboard.dismiss();
          }}
        />
      )}
      <ScrollView
        ref={scrollRef}
        scrollIndicatorInsets={{ bottom: 36 }}
        contentContainerStyle={{ paddingBottom: playerInset }}
        style={[s.scroll, { backgroundColor: colors.bgCard }]}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
          {onLanding ? (
            // Landing — pre-writing context: date hero, past entries link, the
            // optional pre-journal meditation, and
            // the Begin CTA. Tapping Begin enters the prompt wizard at index 0.
            <>
              <View style={s.header}>
                <Image
                  source={isMorning
                    ? require('../assets/heroes/journal-morning.jpg')
                    : require('../assets/heroes/journal-evening.jpg')}
                  style={s.headerImage}
                  resizeMode="cover"
                />
                <LinearGradient
                  colors={['rgba(0,0,0,0.85)', 'rgba(0,0,0,0.4)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0.55)']}
                  locations={[0, 0.25, 0.6, 1]}
                  style={StyleSheet.absoluteFillObject}
                />
                <View style={s.headerContent}>
                  <Text style={s.title}>
                    {new Date().toLocaleDateString('en-US', { weekday: 'long' })}{'\n'}
                    {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}
                  </Text>
                </View>
                <View style={s.heroChipBottom}>
                  <HeroOverlayChip
                    onPress={() => router.push(`/journal-history?type=${sessionType}&from=${encodeURIComponent(fromPath)}&fromLabel=${encodeURIComponent(fromLabel)}`)}
                  >
                    Past entries
                  </HeroOverlayChip>
                </View>
              </View>


              <View style={s.body}>
                {!introShort && (() => {
                  const journalMed = MEDITATIONS[isMorning ? 'premeditatio' : 'evening-examination'];
                  const isCurrent = journalMedPlayer.currentMedId === journalMed.id;
                  const jIsPlaying = isCurrent && journalMedPlayer.isPlaying;
                  const jIsLoading = isCurrent && journalMedPlayer.isLoading;
                  const jPosition = isCurrent ? journalMedPlayer.position : 0;
                  const jDuration = isCurrent ? journalMedPlayer.duration : 0;
                  const jProgress = jDuration > 0 ? jPosition / jDuration : 0;
                  const jLoaded = jDuration > 0;
                  return (
                    <>
                    <Text style={s.listenEyebrow}>{journalMed.duration + ' meditation'}</Text>
                    <TouchableOpacity
                      style={[s.listenCard, isCurrent && s.listenCardActive]}
                      onPress={() => { haptics.tap(); openMeditation(journalMed); }}
                      activeOpacity={0.85}
                      disabled={jIsLoading}
                    >
                      <View style={s.listenThumb}>
                        <Image source={journalMed.image} style={s.listenThumbImg} resizeMode="cover" />
                        <View style={s.listenThumbOverlay}>
                          {jIsLoading ? (
                            <ActivityIndicator color={colors.accent} size="small" />
                          ) : (
                            <Ionicons
                              name={jIsPlaying ? 'pause-circle' : 'play-circle'}
                              size={32}
                              color={colors.accent}
                            />
                          )}
                        </View>
                      </View>
                      <View style={s.listenContent}>
                        <Text style={s.listenTitle}>{journalMed.title}</Text>
                        {jLoaded ? (
                          <>
                            <View style={s.listenProgressBar}>
                              <View style={[s.listenProgressFill, { flex: jProgress }]} />
                              <View style={{ flex: Math.max(0, 1 - jProgress) }} />
                            </View>
                            <View style={s.listenTimeRow}>
                              <Text style={s.listenTimeText}>{formatMedTime(jPosition)}</Text>
                              <Text style={s.listenTimeText}>{formatMedTime(jDuration)}</Text>
                            </View>
                          </>
                        ) : (
                          <Text style={s.listenDesc}>
                            {isMorning
                              ? 'Tap if you want to listen before writing. Skip if you don\'t.'
                              : 'Tap if you want to listen before reflecting. Skip if you don\'t.'}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                    </>
                  );
                })()}

                <GoldPrimary
                  style={[s.editBtn, s.saveBtn]}
                  onPress={() => { haptics.tap(); setShortForm(introShort); setOpenPrompt(0); }}
                >
                  <Text style={[s.editBtnText, s.editBtnSaveText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {alreadySaved
                      ? `Edit ${isMorning ? 'morning' : 'evening'} journal`
                      : `Begin ${isMorning ? 'morning' : 'evening'} journal`}
                  </Text>
                </GoldPrimary>
                <Text style={[s.saveBtnSub, shortPrompts.length > 0 && !alreadySaved && { marginBottom: 18 }]}>
                  {introShort ? 'One question · about a minute' : `${allPrompts.length} steps · about 5 minutes`}
                </Text>
                {shortPrompts.length > 0 && !alreadySaved && !introShort && (
                  <TouchableOpacity
                    style={s.shortLink}
                    onPress={() => { haptics.tap(); setShortForm(true); setOpenPrompt(0); }}
                    hitSlop={{ top: 10, bottom: 10, left: 20, right: 20 }}
                    accessibilityRole="button"
                  >
                    <Text style={s.shortLinkText}>Short on time? One question, about a minute  →</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          ) : (
            // Wizard — one prompt per "page". Back/Next steps between prompts;
            // Back on the first prompt returns to the landing. On the last
            // prompt Next becomes Complete and saves the entry.
            // No inner progress bar — the prompt's roman-numeral eyebrow
            // (e.g., "I · DISCERN") already communicates position, and the
            // PracticeHeader at the top owns the practice-level progress.
            <View style={s.body}>
              {(() => {
                const prompt = wizardPrompts[openPrompt];
                const value = answers[prompt.answerKey] || '';
                const empty = isBlank(value, prompt.starters);
                // Your earlier answers, newest first. Offered only while the
                // field is empty; swipe back to one that is still true.
                const options = last[prompt.answerKey] || [];
                const at = Math.min(pick[prompt.answerKey] || 0, Math.max(0, options.length - 1));
                const earlier = options[at];
                const offer = !!earlier && empty;
                offerRef.current = offer;
                const keptAsIs = !!earlier && !empty && keptKeys({ [prompt.answerKey]: value }, { [prompt.answerKey]: options })[prompt.answerKey];
                // Starters are for someone with almost no entries and nothing
                // of their own to carry forward.
                const starters = !earlier && prior < STARTERS_UNTIL && hasAccess
                  ? (prompt.starters || []).filter(st => !value.includes(st.trim()))
                  : [];
                return (
                  <View style={[s.promptCard, s.promptCardOpen]}>
                    <View style={s.promptTopRow}>
                      <Text style={s.promptNum}>{prompt.num}</Text>
                      {(prompt.hint || prompt.info) && (
                        <TouchableOpacity
                          style={s.hintBtn}
                          onPress={() => { if (openHint !== openPrompt) Keyboard.dismiss(); setOpenHint(openHint === openPrompt ? null : openPrompt); }}
                        >
                          <Text style={s.hintBtnText}>ⓘ</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {/* The Reckoning carries the morning's own words above
                        its question — the user answers their morning self. */}
                    {prompt.reckon && (
                      <>
                        <Text style={s.echoLead}>{prompt.echoLead}</Text>
                        <Text style={s.echoQuote} numberOfLines={4}>
                          “{prompt.echoText.length > 180 ? `${prompt.echoText.slice(0, 180)}…` : prompt.echoText}”
                        </Text>
                      </>
                    )}
                    <Text style={[s.promptQ, prompt.reckon && { marginTop: 12 }]}>{prompt.q}</Text>
                    {prompt.sub ? <Text style={s.promptSub}>{prompt.sub}</Text> : null}
                    {prompt.info && prompt.hint && (
                      <Text style={s.promptSub}>{prompt.hint}</Text>
                    )}
                    {openHint === openPrompt && (prompt.info || prompt.hint) && (
                      <View style={s.hintBox}>
                        {prompt.info ? (
                          <>
                            <Text style={s.hintTitle}>{prompt.info.title}</Text>
                            <Text style={s.hintSource}>{prompt.info.source}</Text>
                            <View style={s.hintDivider} />
                            {prompt.info.body.split('\n\n').map((para, i) => (
                              <Text key={i} style={[s.hintText, i > 0 && { marginTop: 10 }]}>{para}</Text>
                            ))}
                          </>
                        ) : (
                          <Text style={s.hintText}>{prompt.hint}</Text>
                        )}
                      </View>
                    )}
                    {offer && (
                      <EarlierAnswers
                        key={prompt.answerKey}
                        options={options}
                        index={at}
                        onIndex={i => setPick(prev => ({ ...prev, [prompt.answerKey]: i }))}
                        onKeep={chosen => requireAccess(() => {
                          haptics.tap();
                          setAnswers(prev => ({ ...prev, [prompt.answerKey]: chosen.text }));
                        })}
                      />
                    )}
                    {starters.length > 0 && (
                      <View style={s.starterRow}>
                        {starters.map(st => (
                          <TouchableOpacity
                            key={st}
                            style={s.starter}
                            onPress={() => {
                              haptics.tap();
                              setAnswers(prev => ({ ...prev, [prompt.answerKey]: withStarter(prev[prompt.answerKey], st) }));
                              promptInputRefs.current[openPrompt]?.focus();
                            }}
                            accessibilityRole="button"
                          >
                            <Text style={s.starterText}>{st.trim().replace(/:$/, '')}…</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                    <TouchableOpacity
                      style={s.promptAnswer}
                      activeOpacity={hasAccess ? 1 : 0.85}
                      onPress={hasAccess ? undefined : () => router.push('/paywall')}
                    >
                      <TextInput
                        ref={el => { promptInputRefs.current[openPrompt] = el; }}
                        style={s.promptInput}
                        multiline
                        placeholder={!hasAccess ? "Start your 7-day free trial to write." : offer ? "Or write today's answer here..." : "Write here. No judgment, only honesty..."}
                        placeholderTextColor={colors.textSecondary}
                        value={value}
                        onChangeText={text => setAnswers(prev => ({ ...prev, [prompt.answerKey]: text }))}
                        onFocus={() => setOpenHint(null)}
                        onContentSizeChange={onGrow(`prompt-${openPrompt}`)}
                        editable={hasAccess}
                        pointerEvents={hasAccess ? 'auto' : 'none'}
                        scrollEnabled={false}
                        keyboardAppearance="dark"
                        inputAccessoryViewID={Platform.OS === 'ios' && hasAccess ? 'journalAccessory' : undefined}
                      />
                    </TouchableOpacity>
                    {keptAsIs ? (
                      <Text style={s.keptNote}>Kept from an earlier morning. Change it if today is different.</Text>
                    ) : null}
                  </View>
                );
              })()}

              {!keyboardUp && (
                <View style={s.wizardNavRow}>
                  <GoldSecondary
                    style={s.editBtn}
                    onPress={() => {
                      haptics.tap();
                      if (openPrompt > 0) {
                        setOpenPrompt(openPrompt - 1);
                      } else {
                        setOpenPrompt(-1);
                      }
                    }}
                  >
                    <Text style={s.editBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Back</Text>
                  </GoldSecondary>
                  {openPrompt < wizardPrompts.length - 1 ? (
                    <GoldPrimary
                      style={s.editBtn}
                      onPress={() => { haptics.tap(); setOpenPrompt(openPrompt + 1); }}
                    >
                      <Text style={[s.editBtnText, s.editBtnSaveText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Next</Text>
                    </GoldPrimary>
                  ) : (
                    <GoldPrimary
                      style={[s.editBtn, !canSave && s.saveBtnDisabled]}
                      onPress={() => requireAccess(handleSave)}
                      disabled={!canSave}
                    >
                      <Text style={[s.editBtnText, s.editBtnSaveText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                        {alreadySaved ? 'Update' : 'Complete'}
                      </Text>
                    </GoldPrimary>
                  )}
                </View>
              )}
              {inShortForm && !keyboardUp && !introShort && (
                <TouchableOpacity
                  style={s.goOn}
                  onPress={() => {
                    haptics.tap();
                    const next = allPrompts.findIndex(p => !p.short);
                    setShortForm(false);
                    setOpenPrompt(next < 0 ? 0 : next);
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 20, right: 20 }}
                  accessibilityRole="button"
                >
                  <Text style={s.shortLinkText}>Go on to the full journal  →</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
      </ScrollView>
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID="journalAccessory">
          <View style={s.accessoryBarPair}>
            <GoldSecondary
              style={s.editBtn}
              onPress={() => {
                haptics.tap();
                if (openPrompt > 0) {
                  // Go to previous prompt; keyboard stays up, previous input focuses.
                  setOpenPrompt(openPrompt - 1);
                } else {
                  // On first prompt — collapse to browsing state.
                  setOpenPrompt(-1);
                  Keyboard.dismiss();
                }
              }}
            >
              <Text style={s.editBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Back</Text>
            </GoldSecondary>
            {openPrompt < wizardPrompts.length - 1 ? (
              <GoldPrimary
                style={s.editBtn}
                onPress={() => { haptics.tap(); setOpenPrompt(openPrompt + 1); }}
              >
                <Text style={[s.editBtnText, s.editBtnSaveText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Next</Text>
              </GoldPrimary>
            ) : (
              <GoldPrimary
                style={[s.editBtn, !canSave && s.saveBtnDisabled]}
                onPress={() => { Keyboard.dismiss(); requireAccess(handleSave); }}
                disabled={!canSave}
              >
                <Text style={[s.editBtnText, s.editBtnSaveText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {alreadySaved ? 'Update' : 'Complete'}
                </Text>
              </GoldPrimary>
            )}
          </View>
        </InputAccessoryView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgDeep },
  scroll: { flex: 1 },
  header: {
    backgroundColor: colors.bgDeep,
    minHeight: 280,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-start',
  },
  headerImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  headerContent: { padding: spacing.xl, paddingTop: 52 },
  // Title row hosts the page title on the left and the Past-X chip on the
  // right, both bottom-aligned so the chip sits on the same baseline as the
  // last line of a multi-line title.
  heroTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  // Chip anchored bottom-right (asymmetric with the top-left heading) per V.
  heroChipBottom: { position: 'absolute', right: spacing.xl, bottom: spacing.xl },
  title: { fontSize: font.titleSize, fontFamily: font.display, color: colors.textPrimary, letterSpacing: -0.5, lineHeight: 36, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 },

  // The Reckoning step: the morning's own words, quoted inside the wizard
  // card above the question. 20px Light Italic per the unified quote
  // treatment (V).
  echoLead: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, marginBottom: 6 },
  echoQuote: { fontSize: 20, color: colors.textPrimary, lineHeight: 30, fontFamily: font.bodyLightItalic, fontStyle: 'italic', marginBottom: 4 },

  // Light writing surface
  body: { padding: spacing.md, backgroundColor: colors.bgCard },
  secLabel: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 12, marginTop: 8 },
  listenCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    // Neutral inactive border by default; activates to gold while this
    // meditation is the one loaded/playing in the player (see listenCardActive).
    borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md,
    padding: 12, paddingRight: 16, marginBottom: 14, backgroundColor: colors.bg,
  },
  // Active state — bright gold border while this meditation is current.
  listenCardActive: { borderColor: colors.accent },
  listenThumb: {
    width: 64, height: 64, borderRadius: radius.md,
    overflow: 'hidden', backgroundColor: '#000',
    position: 'relative',
  },
  listenThumbImg: { width: '100%', height: '100%' },
  listenThumbOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  listenContent: { flex: 1 },
  // Title + desc bumped to match the quote card above (body 17 / attribution
  // 13) per V; eyebrow stays at the app-wide label tier. Margins opened a
  // touch to breathe at the larger sizes.
  // Now a gold section label ABOVE the listen card (per V) — moved out of the
  // card and dropped the "Optional ·" prefix.
  listenEyebrow: { fontSize: 12, letterSpacing: 2, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginTop: 4, marginBottom: 12 },
  listenTitle: { fontSize: 17, fontFamily: font.bodySemiBold, color: colors.textPrimary, marginBottom: 8 },
  listenDesc: { fontSize: 13, color: colors.textSecondary, lineHeight: 20 },
  listenProgressBar: {
    height: 2, backgroundColor: colors.border, borderRadius: 1,
    flexDirection: 'row', overflow: 'hidden', marginTop: 4, marginBottom: 6,
  },
  listenProgressFill: { backgroundColor: colors.accent, borderRadius: 1 },
  listenTimeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  listenTimeText: { fontSize: 11, color: colors.textSecondary, letterSpacing: 0.3 },
  // Input field treatment per Valeriya's library: subtle elevation above
  // screen bg, with stroke shifting between non-active (#474747) and
  // active (#878787) focus states.
  promptCard: { borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, padding: 20, marginBottom: 10, backgroundColor: colors.inputBg },
  promptCardOpen: { borderColor: colors.inputBorderActive },
  promptTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  promptNum: { fontSize: 11, letterSpacing: 1.8, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase' },
  promptQ: { fontSize: 15, color: colors.textPrimary, lineHeight: 24, fontFamily: font.body },
  promptAnswer: { marginTop: 16, borderTopWidth: 0.5, borderTopColor: colors.border, paddingTop: 16 },
  promptInput: { fontSize: 16, color: colors.textPrimary, lineHeight: 26, minHeight: 56, textAlignVertical: 'top', fontFamily: font.body },
  nextPromptBtn: { marginTop: 12, alignSelf: 'flex-end', paddingVertical: 8, paddingHorizontal: 4 },
  nextPromptText: { fontSize: 12, color: colors.accent, letterSpacing: 1, fontFamily: font.bodyMedium, textTransform: 'uppercase' },
  // Library tokens for keyboard accessory bar — H56 outlined/filled pair
  // (matches Compass / Reading / Onboarding). Done left = outlined gold,
  // action right = filled gold.
  accessoryBarPair: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.bg,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  // H44 keyboard accessory per Valeriya's library converted for iPhone scale.
  // The in-body primary CTA below overrides height to 56 (H80 medium → 56).
  editBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    paddingHorizontal: 16,
  },
  editBtnSave: { backgroundColor: colors.accent },
  editBtnText: { fontSize: 14, fontFamily: font.bodyMedium, color: colors.accent, letterSpacing: 0.3 },
  editBtnSaveText: { color: '#1a1a1a' },
  promptHeader: { marginBottom: 0 },
  hintBtn: { padding: 4 },
  hintBtnText: { fontSize: 18, color: colors.accent },
  hintBox: { marginTop: 14, padding: 14, backgroundColor: colors.bg, borderRadius: radius.md, borderWidth: 0.5, borderColor: colors.border },
  hintText: { fontSize: 16, color: colors.textSecondary, lineHeight: 26 },
  // Subtitle shown beneath the question for prompts that ship a richer
  // info card (currently the discipline-of-assent prompt) — orients the
  // user before they tap the ⓘ to read the teaching.
  promptSub: { fontSize: 13, color: colors.textSecondary, fontStyle: 'italic', marginTop: 6, lineHeight: 20 },
  // Header treatment inside the hintBox when prompt.info is present:
  // small uppercase title in accent, dim source citation below, then a
  // hairline divider before the body paragraphs.
  hintTitle: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 4 },
  hintSource: { fontSize: 12, color: colors.textSecondary, fontStyle: 'italic', letterSpacing: 0.3 },
  hintDivider: { height: 0.5, backgroundColor: colors.border, marginTop: 12, marginBottom: 12 },
  // In-body primary CTA reuses the library editBtn + editBtnSave H56 filled-gold
  // pair; this override just adds bottom spacing below the button.
  // In-body primary CTA — H56 override (no-keyboard primary per library).
  saveBtn: { minHeight: 56, marginBottom: 12 },
  // Disabled state — gated on at least one prompt having content.
  saveBtnDisabled: { opacity: 0.4 },
  saveBtnSub: { fontSize: 12, color: colors.textSecondary, textAlign: 'center', marginBottom: 36 },
  // Wizard Back/Next pair shown when the keyboard is dismissed. The
  // InputAccessoryView covers the keyboard-up case; this is the parallel
  // body row so the user can always navigate without re-focusing the input.
  wizardNavRow: { flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 36 },
  // The short form's way in (landing) and way out to the full journal.
  shortLink: { alignSelf: 'center', marginBottom: 36, paddingVertical: 4 },
  goOn: { alignSelf: 'center', marginTop: -14, marginBottom: 36, paddingVertical: 4 },
  shortLinkText: { fontSize: 14, color: colors.accent, fontFamily: font.bodyMedium, letterSpacing: 0.2 },
  keptNote: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, marginTop: 10, lineHeight: 19 },
  // Sentence starters for someone facing their first blank pages.
  starterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  starter: { borderWidth: 0.5, borderColor: colors.border, borderRadius: 999, paddingVertical: 7, paddingHorizontal: 12, backgroundColor: colors.bg },
  starterText: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body },
});