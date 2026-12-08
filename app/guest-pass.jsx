import React, { useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, SafeAreaView, Share } from 'react-native';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { colors, spacing, font } from '../constants/theme';
import { ScreenHeader } from '../components/ScreenHeader';
import { GoldPrimary } from '../components/GoldButton';
import { GuestPassCard } from '../components/GuestPassCard';
import { useMiniPlayerInset } from '../components/MiniMeditationPlayer';
import { GUEST_PASS, guestPassMessage, canShareGuestPass } from '../lib/guestPass';
import { useEntitlement } from '../lib/useEntitlement';
import { track } from '../lib/analytics';
import * as haptics from '../lib/haptics';

// Share Marcus: the guest pass, and one button. See lib/guestPass.js for how
// the pass works and what its copy has to say.
export default function GuestPassScreen() {
  const params = useLocalSearchParams();
  const fromPath = params?.from || '/more';
  const fromLabel = params?.fromLabel || 'More';
  const playerInset = useMiniPlayerInset();
  const { hasAccess, isFreeDay, isLifetime, subscriptionPeriod } = useEntitlement();
  const canShare = canShareGuestPass({ hasAccess, isFreeDay, isLifetime, subscriptionPeriod });

  useFocusEffect(useCallback(() => { track('guest_pass_viewed'); }, []));

  async function share() {
    haptics.tap();
    try {
      const res = await Share.share({ message: guestPassMessage() });
      // Counted only when a share actually went somewhere. A count, nothing
      // about where it went or to whom.
      if (res?.action === Share.sharedAction) track('guest_pass_shared');
    } catch {}
  }

  return (
    <SafeAreaView style={s.safe}>
      <ScreenHeader fromPath={fromPath} fromLabel={fromLabel} />
      <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: 48 + playerInset }} showsVerticalScrollIndicator={false}>
        <View style={s.hero}>
          <Text style={s.title}>{GUEST_PASS.heading}</Text>
          <Text style={s.sub}>{GUEST_PASS.sub}</Text>
        </View>
        <View style={s.body}>
          <GuestPassCard />
          {/* Nothing until the entitlement is known, so a member never sees
              the not-yet line flash before the button. */}
          {hasAccess === null ? null : canShare ? (
            <>
              <GoldPrimary style={s.button} onPress={share}>
                <Text style={s.buttonText}>{GUEST_PASS.button}</Text>
              </GoldPrimary>
              <Text style={s.terms}>{GUEST_PASS.terms}</Text>
            </>
          ) : (
            <Text style={s.terms}>{GUEST_PASS.notYet}</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bgDeep },
  scroll: { flex: 1, backgroundColor: colors.bgCard },
  hero: { paddingHorizontal: spacing.xl, paddingTop: 44, paddingBottom: 28, alignItems: 'center' },
  title: { fontSize: font.titleSize, fontFamily: font.display, color: colors.textPrimary, letterSpacing: -0.5, marginBottom: 10, textAlign: 'center' },
  sub: { fontSize: font.subSize, color: colors.textSecondary, lineHeight: 22, textAlign: 'center', fontFamily: font.body },
  body: { paddingHorizontal: spacing.lg },
  button: { marginTop: 22, minHeight: 56 },
  buttonText: { fontSize: 15, fontFamily: font.bodyBold, color: '#000', letterSpacing: 0.3 },
  terms: { fontSize: 13, lineHeight: 20, color: colors.textSecondary, fontFamily: font.body, textAlign: 'center', marginTop: 18, paddingHorizontal: 6 },
});
