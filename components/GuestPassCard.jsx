import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GUEST_PASS } from '../lib/guestPass';
import { colors, font, radius } from '../constants/theme';

// The pass itself: a card that looks like a thing you can hand to someone.
// Bronze into black, the skull, and the two facts that matter (what it is,
// how long). Drawn with the app's own gold and type, so it reads as Marcus.
export function GuestPassCard({ style }) {
  return (
    <View style={[s.wrap, style]} accessible accessibilityLabel={`${GUEST_PASS.eyebrow} ${GUEST_PASS.title}. ${GUEST_PASS.length}.`}>
      <LinearGradient
        colors={['#7A5A2E', '#3A2A16', '#0a0a0a']}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Image source={require('../assets/skull-gold.png')} style={s.skull} resizeMode="contain" />
      <View style={s.text}>
        <Text style={s.eyebrow}>{GUEST_PASS.eyebrow}</Text>
        <Text style={s.title}>{GUEST_PASS.title}</Text>
        <Text style={s.length}>{GUEST_PASS.length}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    aspectRatio: 1.75,
    borderRadius: radius.md,
    borderWidth: 0.5,
    borderColor: colors.accentDim,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  skull: { position: 'absolute', right: 18, top: 18, width: 84, height: 84, opacity: 0.92 },
  text: { padding: 20 },
  eyebrow: { fontSize: font.labelSize, letterSpacing: font.sectionTracking, color: colors.accent, fontFamily: font.bodyMedium, textTransform: 'uppercase', marginBottom: 6 },
  title: { fontSize: 26, fontFamily: font.display, color: colors.textPrimary, letterSpacing: 0.5 },
  length: { fontSize: 14, fontFamily: font.bodyMedium, color: colors.textSecondary, marginTop: 4, letterSpacing: 0.2 },
});
