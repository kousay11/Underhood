// History entry (brand logo, vehicle, headline, date, urgency stripe): tap to open; swipe left (or flick) past the threshold to delete, otherwise it springs back.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation, FadeInDown, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { brandOf } from '../../lib/brands';
import { haptic } from '../../lib/haptics';
import type { HistoryItem } from '../../lib/types';
import { colors, EASE_OUT, fonts, radius, springs, urgencyColors } from '../../theme';
import { BrandBadge } from '../fx/BrandBadge';
import { PressableScale } from '../fx/PressableScale';

const THRESHOLD = 110;

function project(v: number, rate = 0.998) {
  'worklet';
  return ((v / 1000) * rate) / (1 - rate);
}

export function HistoryRow({ item, index, onOpen, onDelete, locale }: {
  item: HistoryItem; index: number; onOpen: () => void; onDelete: () => void; locale: string;
}) {
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const armed = useSharedValue(false);
  const entering = useMemo(() => FadeInDown.duration(380).delay(120 + index * 60).easing(EASE_OUT), [index]);
  const u = item.urgency ? urgencyColors[item.urgency] : { fg: colors.textMute, bg: 'transparent', glow: 'transparent' };

  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetX([-12, 12])
    .onStart(() => { start.set(x.get()); })
    .onUpdate((e) => {
      x.set(Math.min(0, start.get() + e.translationX));
      const isArmed = x.get() < -THRESHOLD;
      if (isArmed !== armed.get()) { armed.set(isArmed); scheduleOnRN(haptic.select); }
    })
    .onEnd((e) => {
      if (x.get() + project(e.velocityX) < -THRESHOLD) {
        x.set(withTiming(-520, { duration: 220, easing: EASE_OUT }, (f) => { if (f) scheduleOnRN(onDelete); }));
      } else {
        x.set(withSpring(0, { ...springs.settle, velocity: e.velocityX }));
      }
    }), [onDelete]);   // eslint-disable-line react-hooks/exhaustive-deps

  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const bin = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-20, -THRESHOLD], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(x.get(), [-THRESHOLD * 0.6, -THRESHOLD], [0.7, 1.15], Extrapolation.CLAMP) }],
  }));

  return (
    <Animated.View entering={entering} style={styles.wrap}>
      <View style={styles.under}>
        <Animated.View style={bin}>
          <MaterialCommunityIcons name="trash-can-outline" size={24} color={colors.red} />
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={row}>
          <PressableScale onPress={onOpen} scale={0.98} radius={radius.md} feedback="tap" accessibilityLabel={item.vehicle}>
            <View style={styles.row}>
              <View style={[styles.stripe, { backgroundColor: u.fg, boxShadow: `0 0 12px ${u.glow}` }]} />
              <BrandBadge make={item.make ?? brandOf(item.vehicle)} size={46} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={styles.vehicle} numberOfLines={1}>{item.vehicle || '—'}</Text>
                {item.headline ? <Text style={styles.headline} numberOfLines={2}>{item.headline}</Text> : null}
                <Text style={styles.date}>{new Date(item.date).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMute} />
            </View>
          </PressableScale>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.md, overflow: 'hidden' },
  under: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,59,92,0.14)', alignItems: 'flex-end', justifyContent: 'center',
           paddingRight: 24, borderRadius: radius.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md,
         backgroundColor: 'rgba(16,25,48,0.92)', borderWidth: 1, borderColor: colors.border },
  stripe: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  vehicle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  headline: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textDim },
  date: { fontFamily: fonts.body, fontSize: 11, color: colors.textMute },
});
