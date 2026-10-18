// "Slide to launch": a drag with momentum projection — a quick flick commits, a slow short drag springs home.
// The label fades as the knob travels; a success haptic fires the moment it commits. Tapping the knob also works
// (accessibility / mouse users).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '../../lib/haptics';
import { colors, fonts, gradients, radius, springs } from '../../theme';

const KNOB = 54;

function project(velocity: number, rate = 0.998) {
  'worklet';
  return ((velocity / 1000) * rate) / (1 - rate);
}

export function SlideToStart({ label, onComplete, disabled }: { label: string; onComplete: () => void; disabled?: boolean }) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const max = Math.max(0, width - KNOB - 8);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const done = useSharedValue(false);

  const finish = () => { haptic.success(); onComplete(); };
  const pan = useMemo(() => Gesture.Pan()
    .enabled(!disabled)
    .activeOffsetX([-6, 6])
    .onStart(() => { start.set(x.get()); })
    .onUpdate((e) => { if (!done.get()) x.set(Math.max(0, Math.min(max, start.get() + e.translationX))); })
    .onEnd((e) => {
      if (done.get()) return;
      if (x.get() + project(e.velocityX) > max * 0.85) {
        done.set(true);
        x.set(withSpring(max, { ...springs.sheet, velocity: e.velocityX, overshootClamping: true }));
        scheduleOnRN(finish);
      } else {
        x.set(withSpring(0, { ...springs.snap, velocity: e.velocityX }));
      }
    }), [max, disabled]);   // eslint-disable-line react-hooks/exhaustive-deps

  const tap = useMemo(() => Gesture.Tap().enabled(!disabled).onEnd(() => {
    if (done.get()) return;
    done.set(true);
    x.set(withSpring(max, springs.sheet));
    scheduleOnRN(finish);
  }), [max, disabled]);   // eslint-disable-line react-hooks/exhaustive-deps

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const trail = useAnimatedStyle(() => ({ width: x.get() + KNOB }));
  const text = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [0, max * 0.6 || 1], [1, 0], Extrapolation.CLAMP) }));

  return (
    <View style={[styles.track, disabled && { opacity: 0.5 }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible accessibilityRole="button" accessibilityLabel={label}
          accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => !disabled && finish()}>
      <Animated.View style={[styles.trail, trail]}>
        <LinearGradient colors={[...gradients.brandSoft]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View style={[styles.labelWrap, text]} pointerEvents="none">
        <Text style={styles.label}>{label}</Text>
        {!reduced ? (
          <Animated.View style={{ flexDirection: 'row',
            animationName: { from: { transform: [{ translateX: -4 }], opacity: 0.3 }, to: { transform: [{ translateX: 6 }], opacity: 1 } },
            animationDuration: 900, animationIterationCount: 'infinite', animationDirection: 'alternate' }}>
            <MaterialCommunityIcons name="chevron-double-right" size={20} color={colors.cyan} />
          </Animated.View>
        ) : null}
      </Animated.View>
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <Animated.View style={[styles.knob, knob]}>
          <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <MaterialCommunityIcons name="engine" size={26} color={colors.white} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: KNOB + 8, borderRadius: radius.full, padding: 4, justifyContent: 'center', overflow: 'hidden',
           backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(61,224,255,0.4)',
           boxShadow: '0 0 24px rgba(61,224,255,0.25)' },
  trail: { position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: radius.full, overflow: 'hidden' },
  labelWrap: { position: 'absolute', left: KNOB + 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  label: { fontFamily: fonts.displayMedium, fontSize: 16, color: colors.text, letterSpacing: 0.3 },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 0 22px rgba(61,224,255,0.7)' },
});
