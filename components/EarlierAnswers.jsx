import React, { useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, PanResponder } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { whenLead } from '../lib/carryForward';
import { colors, font } from '../constants/theme';
import * as haptics from '../lib/haptics';

// The person's own earlier answers to one morning question, one at a time,
// newest first (lib/carryForward.js). Swipe sideways, or use the arrows, to go
// back to one that is still true, then keep it.
//
// Only the answer showing is rendered, in full, so the block is always exactly
// as tall as that answer. The first version was a sideways scroll strip, which
// is as tall as its tallest page: a one-line answer sat above a block of empty
// space, and pinning the height to fix that cut longer answers off. Nothing
// here is ever truncated; a long answer simply makes a taller card.
export function EarlierAnswers({ options, index, onIndex, onKeep }) {
  const fade = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const count = options.length;
  const at = Math.max(0, Math.min(index, count - 1));
  const shown = options[at];

  // dir +1 goes back in time (the next page), -1 comes forward again.
  const go = dir => {
    const next = at + dir;
    if (next < 0 || next >= count) return;
    haptics.tap();
    fade.setValue(0);
    shift.setValue(dir * 18);
    onIndex(next);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(shift, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start();
  };
  const goRef = useRef(go);
  goRef.current = go;

  // Claims a touch only once it is clearly sideways, so the page beneath
  // still scrolls up and down from anywhere on the block.
  const sideways = (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: sideways,
    onMoveShouldSetPanResponderCapture: sideways,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (g.dx <= -30) goRef.current(1);
      else if (g.dx >= 30) goRef.current(-1);
    },
  })).current;

  if (!shown) return null;
  return (
    <View style={s.box} {...(count > 1 ? pan.panHandlers : {})}>
      <Animated.View style={{ opacity: fade, transform: [{ translateX: shift }] }}>
        <Text style={s.lead}>{whenLead(shown.date)}:</Text>
        <Text style={s.text}>{shown.text}</Text>
      </Animated.View>
      {count > 1 && (
        <View style={s.pager}>
          <TouchableOpacity
            onPress={() => go(-1)}
            disabled={at === 0}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="A more recent answer"
          >
            <Ionicons name="chevron-back" size={16} color={at === 0 ? colors.border : colors.accent} />
          </TouchableOpacity>
          <Text style={s.count}>{at + 1} of {count}</Text>
          <TouchableOpacity
            onPress={() => go(1)}
            disabled={at === count - 1}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="An earlier answer"
          >
            <Ionicons name="chevron-forward" size={16} color={at === count - 1 ? colors.border : colors.accent} />
          </TouchableOpacity>
          {at === 0 ? <Text style={s.hint}>swipe for earlier answers</Text> : null}
        </View>
      )}
      <TouchableOpacity
        style={s.keep}
        onPress={() => onKeep(shown)}
        hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
        accessibilityRole="button"
      >
        <Text style={s.keepText}>Still true today  →</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  // Reads as your own words quoted back (the Reckoning's quote treatment, a
  // size down), never as a suggestion.
  box: { marginTop: 16, paddingLeft: 14, borderLeftWidth: 1.5, borderLeftColor: colors.accentDim },
  lead: { fontSize: 13, color: colors.textSecondary, fontFamily: font.body, marginBottom: 6 },
  text: { fontSize: 17, color: colors.textPrimary, lineHeight: 26, fontFamily: font.bodyLightItalic, fontStyle: 'italic' },
  pager: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  count: { fontSize: 12, color: colors.textSecondary, fontFamily: font.body, letterSpacing: 0.2, minWidth: 44, textAlign: 'center' },
  hint: { fontSize: 12, color: colors.textSecondary, fontFamily: font.body, letterSpacing: 0.2, marginLeft: 4 },
  keep: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 4 },
  keepText: { fontSize: 14, color: colors.accent, fontFamily: font.bodyMedium, letterSpacing: 0.2 },
});
