import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, SafeAreaView, Image, Switch,
  KeyboardAvoidingView, Platform, Alert,
  useWindowDimensions, AccessibilityInfo,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Video, ResizeMode } from 'expo-av';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, font } from '../constants/theme';
import { saveCompass, setHasOnboarded, setHasSeenCompassIntro } from '../store/db';
import { DEFAULT_COMPASS } from '../constants/compassFields';
import { GoldPrimary } from '../components/GoldButton';
import { startIntro } from '../lib/introState';

import { pickAndImportBackup } from '../lib/backup';
import { track } from '../lib/analytics';




export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);

  // Onboarding ends by persisting the default compass + has_onboarded, then
  // starting the introduction (no paywall; see handleFinish). The Compass walkthrough has moved to the live
  // /compass screen — users see it the first time they open Compass, gated
  // by has_seen_compass_intro. Keeps onboarding shorter and lets the
  // walkthrough land in context.
  const finishingRef = useRef(false);
  async function handleFinish() {
    // Both terminal buttons (Set reminders / Maybe later) stay tappable
    // through a long await chain; guard so the finish path runs once.
    if (finishingRef.current) return;
    finishingRef.current = true;
    await saveCompass(DEFAULT_COMPASS);
    // Explicitly mark the intro as not-yet-seen so the in-app /compass
    // walkthrough fires on first visit. Without this, the OnboardingGate
    // migration would mark it true for newly onboarded users too.
    await setHasSeenCompassIntro(false);
    await setHasOnboarded();
    track('onboarding_completed');
    // THE FIRST SESSION ASKS FOR ALMOST NOTHING. Until 1.5.4 onboarding ended
    // on the paywall, and every trial started there was cancelled unpaid.
    // From 1.5.4 it began a free day of the whole practice, which was a lot
    // to meet at once: three in four never came back. Now it begins the
    // introduction (lib/intro.js): today is one passage and one question, and
    // a part opens each day after. The offer comes when the full practice
    // has been met. Anyone who wants everything today can say so on Practice.
    if (await startIntro()) track('intro_started');
    router.replace('/');
  }

  const steps = [
    <WelcomeStep onNext={() => setStep(1)} />,
    <BeginStep onNext={handleFinish} />,
  ];

  return (
    <View style={{ flex: 1 }}>
      {step > 0 && (
        <View style={[s.onboardingHeader, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <TouchableOpacity
            onPress={() => setStep(step - 1)}
            style={s.onboardingBackBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={18} color={colors.accent} />
            <Text style={s.onboardingBackText}>Back</Text>
          </TouchableOpacity>
        </View>
      )}
      {steps[step]}
    </View>
  );
}

function WelcomeStep({ onNext }) {
  const router = useRouter();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  // iPhone SE (667), 8 (667), Mini (812) — below this, the full hero
  // stack is too tall and the input slips below the absolute footer.
  // Compact mode shrinks the skull/title and drops the decorative quote
  // so the input lands above the fold on every screen size.
  const isSmall = screenHeight < 750;
  // Fall back to the static gradient (the same bg /welcome and /ready use)
  // when video decode fails or the user has Reduce Motion on — a failed
  // video left a flat unbranded #050505 behind the wordmark.
  const [videoFallback, setVideoFallback] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (reduce) setVideoFallback(true);
    }).catch(() => {});
  }, []);

  function handleNext() {
    onNext();
  }

  function handleRestore() {
    Alert.alert(
      'Restore from backup?',
      'Pick a backup file you exported from another device. Your practice will be restored: journals, emotion logs, weekly reviews, compass, streak. You\'ll skip the rest of onboarding.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Choose file…',
          onPress: async () => {
            try {
              const result = await pickAndImportBackup();
              if (result.canceled) return;
              const exportedDate = result.exportedAt
                ? new Date(result.exportedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : 'an earlier date';
              // pickAndImportBackup already sets has_onboarded=true.
              // Send to paywall so RevenueCat re-validates entitlement on
              // the new device (subscription is tied to Apple ID, not local).
              Alert.alert(
                'Welcome back',
                `Restored ${result.journalCount} journal entries, ${result.triggerCount} emotion logs, and ${result.reviewCount} weekly reviews from a backup made on ${exportedDate}. Your practice continues.`,
                [{ text: 'Continue', onPress: () => router.replace('/paywall') }],
              );
            } catch (e) {
              Alert.alert('', e?.message || 'Could not import that file.');
            }
          },
        },
      ],
    );
  }

  return (
    <View style={s.welcomeRoot}>
      {/* Looping muted video background + dark overlay (replaces the static
          bg-svg4 image). The overlay darkens the full-color video to match the
          pre-darkened background and keep the wordmark/quote legible — raise
          the alpha to go darker. */}
      <View
        style={{ position: 'absolute', top: 0, left: 0, width: screenWidth, height: screenHeight }}
        pointerEvents="none"
      >
        {videoFallback ? (
          <Image
            source={require('../assets/bg-svg4.png')}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
          />
        ) : (
          <Video
            source={require('../assets/welcome-bg.mp4')}
            style={{ width: '100%', height: '100%' }}
            resizeMode={ResizeMode.COVER}
            shouldPlay
            isLooping
            isMuted
            onError={() => setVideoFallback(true)}
          />
        )}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,5,5,0.5)' }]} />
      </View>
      <SafeAreaView style={s.safeTransparent}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[s.welcomeBody, isSmall && s.welcomeBodySmall]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          bounces={false}
        >
          <Image
            source={require('../assets/skull-gold.png')}
            style={[s.welcomeSkull, isSmall && s.welcomeSkullSmall]}
            resizeMode="contain"
          />
          <Image
            source={require('../assets/marcus-wordmark.png')}
            style={[s.welcomeWordmark, isSmall && s.welcomeWordmarkSmall]}
            resizeMode="contain"
          />
          <Text style={[s.welcomeSub, isSmall && s.welcomeSubSmall]}>A Stoic practice app</Text>
          {!isSmall && (
            <>
              <Text style={s.welcomeTagline}>
                {'“No more talk about what a good person should be.\nBe one.”'}
              </Text>
              <Text style={s.welcomeAttr}>— Marcus Aurelius, Meditations X.16</Text>
            </>
          )}

        </ScrollView>
        {/* Subtle bottom scrim so the CTA + restore link stay legible over the
            wave, while the wave runs full-bleed to the bottom (no black bar). */}
        <LinearGradient
          colors={['transparent', 'rgba(5,5,5,0.9)']}
          style={s.welcomeFooterScrim}
          pointerEvents="none"
        />
        <View style={[s.footer, s.welcomeFooter]}>
          {/* Restore link ABOVE the CTA so "Continue" stays anchored at the
              bottom in the same position as every other onboarding step. */}
          <TouchableOpacity onPress={handleRestore} activeOpacity={0.7} style={s.welcomeRestore}>
            <Text style={s.welcomeRestoreText}>I have a backup from another device</Text>
          </TouchableOpacity>
          <GoldPrimary style={s.primaryBtn} onPress={handleNext}>
            <Text style={[s.primaryBtnText, s.primaryBtnFilledText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Continue</Text>
            <Ionicons name="arrow-forward" size={18} color="#1a1a1a" style={{ marginTop: 2 }} />
          </GoldPrimary>
        </View>
      </SafeAreaView>
    </View>
  );
}

// The second and last screen. It used to be four: seven features described,
// the shape of a day, the meditation library, a reminder schedule. All of it
// true and none of it needed before the first minute of practice. Now it says
// the one thing a new person needs: what happens today, and that the rest
// arrives a part at a time (lib/intro.js).
function BeginStep({ onNext }) {
  return (
    <SafeAreaView style={s.safe}>
      <ScrollView
        style={s.scroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        <View style={s.stepHero}>
          <Image source={require('../assets/heroes/compass.jpg')} style={s.stepHeroImg} resizeMode="cover" />
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0.75)', 'rgba(0,0,0,0.95)']}
            locations={[0, 0.4, 0.75, 1]}
            style={StyleSheet.absoluteFillObject}
          />
          <View style={s.stepHeroText}>
            <Text style={s.stepEyebrow}>How this begins</Text>
            <Text style={s.stepTitle}>One part{'\n'}at a time</Text>
          </View>
        </View>

        <View style={s.stepBody}>
          <Text style={s.philosophyText}>
            Marcus is a daily Stoic practice: a few minutes each day to read, reflect and examine how you lived.
          </Text>
          <Text style={s.philosophyText}>
            Today asks for two minutes. Read one passage from the Stoics, then answer one question.
          </Text>
          <Text style={s.philosophyText}>
            Each day you come back, one more part of the practice opens. There is nothing to set up and nothing to decide yet.
          </Text>
        </View>
      </ScrollView>
      <View style={s.footer}>
        <GoldPrimary style={s.primaryBtn} onPress={onNext}>
          <Text style={[s.primaryBtnText, s.primaryBtnFilledText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Begin day one</Text>
          <Ionicons name="arrow-forward" size={18} color="#1a1a1a" style={{ marginTop: 2 }} />
        </GoldPrimary>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  // Onboarding welcome uses the static bg-svg4 wave (matching Practice/More).
  // Window-sized Image is set inline.
  welcomeRoot: { flex: 1, backgroundColor: '#050505', overflow: 'hidden' },
  safeTransparent: { flex: 1, backgroundColor: 'transparent' },
  scroll: { flex: 1 },

  // Welcome — used as contentContainerStyle on a ScrollView so small
  // screens can scroll past the absolute footer instead of being
  // obstructed by it. flexGrow: 1 + justifyContent: 'center' keeps the
  // content centered when it fits; on shorter phones, the input scrolls
  // into view above the footer thanks to the generous paddingBottom.
  welcomeBody: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingTop: 32,
    paddingBottom: 200,
  },
  welcomeBodySmall: {
    paddingTop: 16,
    paddingBottom: 180,
  },
  welcomeSkull: { width: 130, height: 130, marginBottom: 36, opacity: 0.95 },
  welcomeSkullSmall: { width: 96, height: 96, marginBottom: 16 },
  // Marcus wordmark image (replaces the Cormorant text). 1144×203 source
  // (aspect ≈ 5.64); explicit width+height so it never crops to "ARC".
  // Enlarged per V's reference; extra marginBottom opens space to the eyebrow.
  welcomeWordmark: { width: 232, height: 41, marginBottom: 22 },
  welcomeWordmarkSmall: { width: 190, height: 34, marginBottom: 16 },
  // Gold eyebrow — matches the More hero sub.
  welcomeSub: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  welcomeSubSmall: { marginBottom: 20 },
  // Quote: Inter Light italic per V's reference (true italic variant, not a
  // synthesized slant). fontStyle italic kept as a belt-and-suspenders cue.
  welcomeTagline: {
    fontSize: 22,
    color: colors.textPrimary,
    fontFamily: font.bodyLightItalic,
    fontStyle: 'italic',
    textAlign: 'center',
    lineHeight: 32,
    marginTop: 28,
  },
  // Attribution: same font + color as the "A STOIC PRACTICE APP" eyebrow —
  // gold, Inter Medium, uppercase, tracked.
  welcomeAttr: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium,
    textTransform: 'uppercase',
    marginTop: 20,
    textAlign: 'center',
  },
  // Welcome-only: transparent footer (no black bar / seam) so the wave runs
  // to the bottom. The scrim below provides CTA legibility instead.
  welcomeFooter: { backgroundColor: 'transparent', borderTopWidth: 0 },
  welcomeFooterScrim: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 220 },
  welcomeRestore: { paddingVertical: 14, alignItems: 'center' },
  welcomeRestoreText: { fontSize: 13, color: colors.textSecondary, letterSpacing: 0.4 },
  welcomeNameWrap: {
    marginTop: 36,
    width: '100%',
    alignItems: 'center',
  },
  welcomeNameWrapSmall: { marginTop: 12 },
  welcomeNameLabel: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium, textTransform: 'uppercase',
    marginBottom: 10,
  },
  // Library-spec input states: non-active = darker stroke + grey text;
  // active (focused) = brighter stroke + white text. Filled bg dropped
  // along with the rest of the unified-near-black surfaces.
  welcomeNameInput: {
    width: '100%',
    borderWidth: 0.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  welcomeNameInputFocused: {
    borderColor: colors.border,
    color: colors.textPrimary,
  },

  // Ready
  // Practice Preview
  previewHero: {
    backgroundColor: colors.bgDeep,
    padding: 36,
    paddingTop: 80,
    paddingBottom: 32,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
    alignItems: 'center',
  },
  // Meditations onboarding hero — same recipe as the in-app screens
  // (image + dark gradient + bottom-pinned text).
  medOnbHero: {
    backgroundColor: colors.bgDeep,
    minHeight: 320,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  medOnbHeroImg: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  medOnbHeroText: { padding: 28, paddingTop: 48, paddingBottom: 32 },
  previewEyebrow: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 12, textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  previewTitle: { fontSize: 36, fontFamily: font.display, color: '#FFFFFF', letterSpacing: -1, lineHeight: 42, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 },
  previewBody: { padding: 20 },
  previewCard: { borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.bgCard, overflow: 'hidden', marginBottom: 16 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, paddingHorizontal: 20 },
  previewRowBorder: { borderBottomWidth: 0.5, borderBottomColor: colors.border },
  // Roman-numeral row marker. Replaces the open-circle previewDot so
  // each row reads as ordered (sequence) instead of as a checkbox to
  // complete.
  previewNum: { width: 28, fontSize: 12, color: colors.accent, letterSpacing: 1.5, fontFamily: font.bodySemiBold, textAlign: 'center' },
  previewHint: { fontSize: 12, color: colors.textSecondary, fontStyle: 'italic', marginBottom: 12, paddingHorizontal: 4, letterSpacing: 0.3 },
  // Meditation card pattern — mirrors the in-app /meditate list so the
  // onboarding preview shows the actual product design (painting thumbnail
  // + title + meta) instead of a generic numbered list.
  medOnbMore: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, marginTop: 14, lineHeight: 19 },
  medOnbCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  medOnbCardBorder: { borderBottomWidth: 0.5, borderBottomColor: colors.border },
  medOnbLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  medOnbThumb: { width: 64, height: 64, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000', position: 'relative' },
  medOnbThumbImg: { width: '100%', height: '100%' },
  medOnbThumbOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  medOnbText: { flex: 1 },
  medOnbTitle: { fontSize: 15, fontFamily: font.bodyMedium, color: colors.textSecondary, marginBottom: 3 },
  medOnbMeta: { fontSize: 12, color: colors.textSecondary },
  previewContent: { flex: 1 },
  previewItemTitle: { fontSize: 16, fontFamily: font.bodyMedium, color: colors.textSecondary, marginBottom: 2 },
  previewItemSub: { fontSize: 13, color: colors.textSecondary },
  previewTag: { borderWidth: 0.5, borderColor: colors.border, borderRadius: 5, paddingHorizontal: 10, paddingVertical: 4 },
  previewTagNext: { borderColor: colors.accentDim, backgroundColor: colors.bg },
  previewTagText: { fontSize: 11, color: colors.textSecondary, letterSpacing: 1, fontFamily: font.bodyMedium, textTransform: 'uppercase' },
  previewTagTextNext: { color: colors.accent, fontFamily: font.bodyMedium },
  previewNote: { borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, padding: 18, backgroundColor: colors.bgDeep },
  previewNoteText: { fontSize: 14, color: colors.textSecondary, lineHeight: 22, textAlign: 'left' },
  extrasHeading: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginTop: 28, marginBottom: 12, paddingHorizontal: 4 },

  readySkull: { width: 180, height: 180, marginBottom: 28, opacity: 1 },
  readyEyebrow: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium, textTransform: 'uppercase',
    marginBottom: 14,
    textAlign: 'center',
  },
  readyTitle: {
    fontSize: 44,
    fontFamily: font.display,
    color: '#FFFFFF',
    letterSpacing: -1.5,
    marginBottom: 16,
    textAlign: 'center',
    lineHeight: 52,
  },
  readyDate: {
    fontSize: 18,
    color: colors.textSecondary,
    marginBottom: 20,
    textAlign: 'center',
  },
  readyStreak: {
    fontSize: 56,
    fontFamily: font.bodyBold,
    color: colors.accent,
    letterSpacing: -1,
    textAlign: 'center',
  },

  // Sticky header bar at the top of every onboarding step (except step 0).
  // Matches the ScreenHeader/PracticeHeader chrome elsewhere in the app —
  // bgDeep band, gold back text-link, paddingHorizontal 18 — so the back
  // affordance reads as one design system everywhere.
  onboardingHeader: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    zIndex: 10,
    backgroundColor: colors.bgDeep,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  onboardingBackBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingRight: 12, alignSelf: 'flex-start' },
  onboardingBackText: {
    fontSize: 13,
    color: colors.accent,
    letterSpacing: 0.8,
    fontFamily: font.bodyMedium,
    textTransform: 'uppercase',
  },
  // Step screens — image-hero pattern: full-bleed painting underneath,
  // text aligned to bottom-left, dark gradient overlay for legibility.
  // Mirrors the meditations step and in-app /meditate header. Padding is
  // on the inner `stepHeroText` wrapper, not the container — otherwise
  // iOS clips the absolutely-positioned painting to the content box and
  // a black gutter appears on the right.
  stepHero: {
    backgroundColor: colors.bgDeep,
    minHeight: 320,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  stepHeroImg: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  stepHeroText: { paddingHorizontal: 28, paddingTop: 48, paddingBottom: 32 },
  stepEyebrow: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium, textTransform: 'uppercase',
    marginBottom: 12,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  stepTitle: {
    // 36 (was 44) per V — the Cinzel all-caps read much larger than the point
    // size suggested, so the onboarding headings are toned down.
    fontSize: 36,
    fontFamily: font.display,
    color: '#FFFFFF',
    letterSpacing: -1,
    lineHeight: 42,
    marginBottom: 14,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  stepBody: {
    paddingHorizontal: 24,
    paddingTop: 28,
  },

  // Philosophy
  philosophyText: {
    fontSize: 19,
    color: colors.textSecondary,
    lineHeight: 32,
    marginBottom: 36,
  },
  practiceHeading: {
    fontSize: font.labelSize,
    letterSpacing: font.sectionTracking,
    color: colors.accent,
    fontFamily: font.bodyMedium, textTransform: 'uppercase',
    marginBottom: 20,
  },
  reminderList: {
    borderWidth: 0.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bgCard,
    overflow: 'hidden',
    marginBottom: 16,
  },
  reminderRow: {
    paddingVertical: 16,
    paddingHorizontal: 18,
  },
  reminderRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  reminderRowBorder: {
    borderBottomWidth: 0.5,
    borderBottomColor: colors.border,
  },
  reminderTime: {
    fontSize: 13,
    color: colors.accent,
    letterSpacing: 0.5,
    minWidth: 96,
  },
  reminderTimeOff: { color: colors.textSecondary },
  // Shrunk so the switch sits inside the row's rhythm rather than dominating
  // it; iOS switches render large relative to 15pt row text.
  reminderSwitch: { transform: [{ scale: 0.8 }], marginVertical: -6, marginRight: -4 },
  reminderRowNote: {
    fontSize: 12,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginTop: 8,
    lineHeight: 18,
  },
  reminderName: {
    fontSize: 15,
    color: colors.textSecondary,
    fontFamily: font.bodyMedium,
    flex: 1,
  },
  reminderAdjuster: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 14,
  },
  reminderAdjusterCol: {
    alignItems: 'center',
    gap: 4,
  },
  reminderAdjusterBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  reminderAdjusterArrow: {
    fontSize: 12,
    color: colors.accent,
  },
  reminderAdjusterVal: {
    fontSize: 22,
    fontFamily: font.bodyLight,
    color: colors.textPrimary,
    minWidth: 32,
    textAlign: 'center',
  },
  reminderAdjusterColon: {
    fontSize: 22,
    color: colors.textSecondary,
    fontFamily: font.bodyLight,
  },
  reminderAdjusterAmpm: {
    fontSize: 12,
    color: colors.textSecondary,
    letterSpacing: 1,
    marginLeft: 8,
  },
  reminderNote: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 20,
    marginTop: 4,
  },
  practiceItem: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 24,
  },
  practiceItemDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    marginTop: 8,
    flexShrink: 0,
  },
  practiceItemContent: { flex: 1 },
  practiceItemTitle: {
    fontSize: 18,
    fontFamily: font.bodySemiBold,
    color: colors.textPrimary,
    marginBottom: 5,
  },
  practiceItemDesc: {
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 23,
  },

  // Compass
  // Input field treatment per Valeriya's library: subtle elevation above
  // screen bg, stroke shifts non-active (#474747) → active (#878787).
  compassField: {
    borderWidth: 0.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 20,
    marginBottom: 16,
    backgroundColor: colors.inputBg,
  },
  compassFieldFocused: {
    borderColor: colors.inputBorderActive,
  },
  compassFieldLabel: {
    fontSize: 17,
    fontFamily: font.bodySemiBold,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  compassFieldSub: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: 16,
  },
  compassFooterNote: {
    borderWidth: 0.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bgDeep,
    padding: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  compassFooterText: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  compassInput: {
    fontSize: 16,
    color: colors.textPrimary,
    lineHeight: 26,
    minHeight: 140,
    textAlignVertical: 'top',
  },
  compassInputFocused: {
    color: colors.textPrimary,
  },
  // Summary mode preview cards — show each default in a compact form
  // with a clear ✎ Edit affordance so users see the customization path
  // without having to wade through three full inputs.
  compassPreview: {
    borderWidth: 0.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 12,
    backgroundColor: colors.bgCard,
  },
  compassPreviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  compassPreviewLabel: {
    fontSize: 14,
    fontFamily: font.bodySemiBold,
    color: colors.textPrimary,
    letterSpacing: 0.2,
  },
  // "EDIT ✎" chip per Valeriya's library — gold-outlined rounded
  // rectangle (more square than pill) with the pencil-with-underline
  // glyph (create-outline) rendered as an Ionicon for true baseline
  // alignment with the text.
  compassPreviewEdit: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    // Pin width so Edit ↔ Done states render at the same chip size
    // (D + o glyphs in "Done" are wider than E + i in "Edit", which
    // would otherwise grow the chip when entering edit mode).
    minWidth: 64,
  },
  // Matches the canonical archive EDIT chip — icon left, "Edit" right in
  // title case (per Valeriya: the archive form is the one to align to).
  compassPreviewEditText: {
    fontSize: 12,
    color: colors.accent,
    letterSpacing: 0.3,
  },
  compassPreviewText: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  // Keyboard accessory bar — H44 outlined + filled-gold pair per Valeriya's
  // library converted for iPhone scale (her Figma H56 / 1.5 ≈ 37 → 44 minimum).
  accessoryBarPair: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.bg,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  editBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    paddingHorizontal: 16,
  },
  editBtnSave: { backgroundColor: colors.accent },
  editBtnText: { fontSize: 14, fontFamily: font.bodyMedium, color: colors.accent, letterSpacing: 0.3 },
  editBtnSaveText: { color: '#1a1a1a' },
  skipLink: { paddingVertical: 20, alignItems: 'center' },
  skipLinkText: { fontSize: 15, color: colors.textSecondary },

  // Footer
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 24,
    paddingBottom: 40,
    paddingTop: 16,
    backgroundColor: colors.bg,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
  },
  // Side-by-side button pair variant — used on the Reminders step to put
  // "Maybe later" (outlined) and "Set reminders" (filled) next to each other.
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  // H80 outlined-gold secondary CTA per Valeriya's onboarding library —
  // gold stroke + gold text on near-black bg. Used for the Continue
  // progressions through onboarding; terminal actions (Enable reminders)
  // get the filled variant below.
  // H56 per library — Valeriya's Figma is at 1.5x scale (591pt artboard vs
  // 393pt iPhone), so her "H80 medium" maps to ~53pt iOS, rounded to 56.
  // Matches the keyboard accessory editBtn so the whole app converges on
  // one primary-button size on iPhone width.
  primaryBtn: {
    borderRadius: radius.md,
    minHeight: 56,
    paddingHorizontal: 24,
    gap: 8,
    marginBottom: 36,
  },
  // Half-width variant for side-by-side button pairs (Reminders step).
  primaryBtnHalf: {
    flex: 1,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    fontSize: 15,
    fontFamily: font.bodyMedium,
    color: colors.accent,
    letterSpacing: 0.3,
  },
  // Filled variant for terminal/commit actions in onboarding (e.g., Enable
  // reminders). Filled accent bg + dark text — carries the most weight.
  primaryBtnFilled: {
    backgroundColor: colors.accent,
    borderWidth: 0,
  },
  primaryBtnFilledText: {
    color: '#1a1a1a',
  },
  // Keyboard-accessory "Next" button on the Welcome step. Filled-gold H56
  // pill that docks above the keyboard while the name input has focus,
  // so the user can advance without dismissing to reach the bottom CTA.
  welcomeAccessoryBar: {
    backgroundColor: colors.bg,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  welcomeAccessoryBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeAccessoryBtnText: {
    fontSize: 16,
    fontFamily: font.bodyMedium,
    color: '#1a1a1a',
    letterSpacing: 0.3,
  },
});