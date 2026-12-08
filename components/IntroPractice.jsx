import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, Image, StyleSheet, SafeAreaView, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, font, radius } from '../constants/theme';
import { INTRO_DAYS, planFor, rowsOn, introDayDone, doneCopy } from '../lib/intro';

// Practice, during the introduction (lib/intro.js). The same screen a member
// sees, with only the parts that are open: a short list, the row that names
// what opens tomorrow, and nothing else to tap. No meditations shelf, no
// banner, no locked sections. The one way out early is the plain link at the
// foot.
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

const ROWS = {
  compass: { title: 'Stoic Compass', sub: 'Your three lines · read them first' },
  reading: { title: 'Daily Reading', sub: 'A passage from the Stoics, in plain English' },
  morning: { title: 'Morning Journal', sub: 'One question about the day ahead' },
  evening: { title: 'Evening Review', sub: 'One question about the day you had' },
  meditation: { title: 'A guided meditation', sub: 'Eight to ten minutes. Offered, never owed' },
};

export function IntroPractice({ day, done, dateStr, heroWord, medTitle, onOpen, remindersOn, onRemind, onSkip, playerInset = 0 }) {
  const plan = planFor(day);
  const rows = rowsOn(day);
  const fullJournal = day >= INTRO_DAYS;
  const next = rows.find(p => p !== 'meditation' && !done[p]) || null;
  const finished = introDayDone(day, done);
  const end = doneCopy(day);
  return (
    <View style={s.root}>
      <Image source={require('../assets/bg-svg4.png')} style={s.bg} resizeMode="cover" />
      <SafeAreaView style={s.safe}>
        <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: 40 + playerInset }} showsVerticalScrollIndicator={false}>
          {/* The header is the full Practice screen's header, part for part and
              style for style: skull, date, the gold word. Where a member sees
              the day's quote, a new person sees the one sentence about today.
              No type appears here that Practice does not already use. */}
          <View style={s.hero}>
            <Image source={require('../assets/skull-gold.png')} style={s.skull} resizeMode="contain" />
            <Text style={s.date}>{dateStr}</Text>
            <Text style={s.word}>{heroWord}</Text>
            <Text style={s.sub}>{plan.sub}</Text>
          </View>

          {finished && (
            <View style={s.doneCard}>
              <Text style={s.doneTitle}>{end.title}</Text>
              <Text style={s.doneBody}>{end.body}</Text>
              {/* The one ask of the introduction, made when there is a reason
                  for it: tomorrow has something new in it. */}
              {remindersOn === false && (
                <TouchableOpacity onPress={onRemind} activeOpacity={0.8} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={s.doneCta}>Remind me tomorrow morning  →</Text>
                </TouchableOpacity>
              )}
              {remindersOn === true && <Text style={s.doneNote}>Your morning reminder is set.</Text>}
            </View>
          )}

          <View style={s.section}>
            <View style={s.rule} />
            <View style={s.sectionHead}>
              <Text style={s.sectionLabel}>Introduction</Text>
              <Text style={s.sectionCount}>Day {day} of {INTRO_DAYS}</Text>
            </View>
          </View>

          <View style={s.card}>
            {rows.map((part, i) => {
              const isDone = part === 'meditation' ? false : !!done[part];
              const row = ROWS[part];
              const sub = part === 'meditation' && medTitle ? `${medTitle} · offered, never owed`
                : fullJournal && part === 'morning' ? 'One question, or the full five'
                : fullJournal && part === 'evening' ? 'One question, or the full five'
                : row.sub;
              return (
                <TouchableOpacity
                  key={part}
                  style={[s.row, i < rows.length - 1 && s.rowBorder, next === part && s.rowNext]}
                  onPress={() => onOpen(part)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  {part === 'meditation'
                    ? <Ionicons name="play-circle-outline" size={22} color={colors.accent} />
                    : <View style={[s.dot, isDone && s.dotDone]}>{isDone && <Ionicons name="checkmark" size={13} color={colors.bg} />}</View>}
                  <View style={s.rowContent}>
                    <Text style={[s.rowTitle, isDone && s.rowTitleDone]}>{row.title}</Text>
                    <Text style={s.rowSub}>{sub}</Text>
                  </View>
                  {plan.opens.includes(part) && !isDone && next !== part && <Text style={s.tagNew}>NEW</Text>}
                  {next === part && <Text style={s.tagNext}>NEXT</Text>}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={s.tomorrow} accessible accessibilityLabel={`Opens tomorrow: ${plan.tomorrow}`}>
            <Ionicons name="lock-closed-outline" size={15} color={colors.textSecondary} />
            <View style={s.rowContent}>
              <Text style={s.tomorrowLabel}>Opens tomorrow</Text>
              <Text style={s.tomorrowTitle}>{plan.tomorrow}</Text>
            </View>
          </View>

          <TouchableOpacity style={s.skip} onPress={onSkip} activeOpacity={0.7} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 20, right: 20 }}>
            <Text style={s.skipText}>Rather have everything now? Start the full practice  →</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050505', overflow: 'hidden' },
  bg: { position: 'absolute', top: 0, left: 0, width: SCREEN_W, height: SCREEN_H },
  safe: { flex: 1, backgroundColor: 'transparent' },
  scroll: { flex: 1, backgroundColor: 'transparent' },
  // These five mirror app/index.jsx (hero, skullIcon, heroDate, heroStreak)
  // so the two headers are one design.
  hero: { paddingTop: 48, paddingBottom: 28, paddingHorizontal: spacing.xl, alignItems: 'center' },
  skull: { width: 150, height: 150, marginBottom: 24, opacity: 0.9 },
  date: { fontSize: font.titleSize, fontFamily: font.display, color: colors.textPrimary, letterSpacing: -0.5, marginBottom: 8, textAlign: 'center' },
  word: { fontSize: 48, fontFamily: font.display, color: colors.accent, letterSpacing: -0.5, textAlign: 'center' },
  sub: { fontSize: font.subSize, lineHeight: 23, color: colors.textSecondary, fontFamily: font.body, textAlign: 'center', marginTop: 22 },
  // The list header: Practice's "Today's practice · 0 of 4" row and keyline.
  section: { marginHorizontal: spacing.md },
  rule: { height: 1, backgroundColor: colors.accentDim, marginTop: 4, marginBottom: 8 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  sectionLabel: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase' },
  sectionCount: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accentDim, fontFamily: font.bodyMedium, textTransform: 'uppercase' },
  card: { marginHorizontal: spacing.md, borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.bgCard, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderLeftWidth: 2, borderLeftColor: 'transparent' },
  rowBorder: { borderBottomWidth: 0.5, borderBottomColor: colors.border },
  rowNext: { borderLeftColor: colors.accent },
  rowContent: { flex: 1 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.textSecondary },
  dotDone: { backgroundColor: colors.accent, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontFamily: font.body, color: colors.textPrimary, marginBottom: 3 },
  rowTitleDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  rowSub: { fontSize: 12, color: colors.textSecondary, fontFamily: font.body },
  tagNext: { fontSize: font.labelSize, letterSpacing: 1.2, color: colors.accent, fontFamily: font.bodyMedium },
  tagNew: { fontSize: font.labelSize, letterSpacing: 1.2, color: colors.accentDim, fontFamily: font.bodyMedium },
  tomorrow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: spacing.md, marginTop: spacing.md, paddingVertical: 16, paddingHorizontal: 20, borderWidth: 0.5, borderColor: colors.border, borderRadius: radius.md, borderStyle: 'dashed', opacity: 0.85 },
  tomorrowLabel: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.textSecondary, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 4 },
  tomorrowTitle: { fontSize: 15, fontFamily: font.body, color: colors.textPrimary },
  doneCard: { marginHorizontal: spacing.md, marginBottom: spacing.md, padding: 18, borderWidth: 0.5, borderColor: colors.accentDim, borderRadius: radius.md, backgroundColor: colors.bgCard },
  doneTitle: { fontSize: 15, color: colors.textPrimary, fontFamily: font.bodyMedium, marginBottom: 6 },
  doneBody: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, lineHeight: 20 },
  doneCta: { fontSize: 14, color: colors.accent, fontFamily: font.bodyMedium, marginTop: 12 },
  doneNote: { fontSize: 12, color: colors.textSecondary, fontFamily: font.body, marginTop: 10 },
  skip: { alignSelf: 'center', marginTop: 36, paddingVertical: 6 },
  skipText: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, textDecorationLine: 'underline' },
});
