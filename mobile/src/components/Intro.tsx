// Cold-start intro (rare tier, delight): the logo ring draws itself, the needle swings, the name rises, then the
// whole overlay fades away. Skipped under reduced motion.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeInDown, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, EASE_OUT, fonts } from '../theme';
import { Aurora } from './fx/Aurora';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 132;
const R = 58;
const C = 2 * Math.PI * R;

export function Intro({ onDone }: { onDone: () => void }) {
  const reduced = useReducedMotion();
  const draw = useSharedValue(0);
  const out = useSharedValue(1);
  useEffect(() => {
    if (reduced) { onDone(); return; }
    draw.set(withTiming(1, { duration: 1100, easing: EASE_OUT }));
    out.set(withDelay(1650, withTiming(0, { duration: 380, easing: EASE_OUT }, (f) => { if (f) scheduleOnRN(onDone); })));
    // safety net: frames can stall (backgrounded web tab); never leave the overlay up
    const fallback = setTimeout(onDone, 2600);
    return () => clearTimeout(fallback);
  }, [reduced, draw, out, onDone]);
  const ring = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - draw.get()) }));
  const wrap = useAnimatedStyle(() => ({ opacity: out.get(), transform: [{ scale: 1 + (1 - out.get()) * 0.08 }] }));
  if (reduced) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 100 }, wrap]} pointerEvents="none">
      <Aurora />
      <View style={styles.center}>
        <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={SIZE} height={SIZE} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Defs>
              <LinearGradient id="introg" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={colors.cyan} />
                <Stop offset="1" stopColor={colors.violet} />
              </LinearGradient>
            </Defs>
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke="rgba(255,255,255,0.08)" strokeWidth={6} fill="none" />
            <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke="url(#introg)" strokeWidth={6} fill="none" strokeLinecap="round"
                            strokeDasharray={`${C} ${C}`} animatedProps={ring} />
          </Svg>
          <Animated.View style={{
            animationName: { '0%': { transform: [{ rotate: '-120deg' }, { scale: 0.6 }], opacity: 0 },
                             '60%': { transform: [{ rotate: '20deg' }, { scale: 1.08 }], opacity: 1 },
                             '100%': { transform: [{ rotate: '0deg' }, { scale: 1 }], opacity: 1 } },
            animationDuration: 1000, animationDelay: 250, animationFillMode: 'both' }}>
            <MaterialCommunityIcons name="car-cog" size={54} color={colors.text} />
          </Animated.View>
        </View>
        <Animated.Text entering={FadeInDown.delay(700).duration(500)} style={styles.name}>UnderHood</Animated.Text>
        <Animated.Text entering={FadeInDown.delay(900).duration(500)} style={styles.tag}>SEE THE STORY BEHIND THE SYMPTOMS</Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  name: { fontFamily: fonts.display, fontSize: 30, color: colors.text, letterSpacing: -0.5, marginTop: 10 },
  tag: { fontFamily: fonts.mono, fontSize: 11, color: colors.cyan, letterSpacing: 1.6, textAlign: 'center', paddingHorizontal: 24 },
});
