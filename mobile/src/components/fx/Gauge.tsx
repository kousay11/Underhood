// Dashboard gauge: a 180° arc with ticks that fills to `value`, and a needle that swings there with a spring.
import { useEffect, useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { colors, EASE_OUT } from '../../theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export function Gauge({ value, size = 220, stroke = 12, from = colors.cyan, to = colors.violet, children, delay = 200, idle }: {
  value: number; size?: number; stroke?: number; from?: string; to?: string; children?: ReactNode; delay?: number;
  idle?: boolean;   // keep the needle breathing slightly around its value (hero illustration)
}) {
  const id = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const r = (size - stroke) / 2 - 6;
  const cx = size / 2;
  const cy = size / 2;
  const L = Math.PI * r;
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const v = useSharedValue(0);
  const needle = useSharedValue(-90);
  useEffect(() => {
    v.set(withDelay(delay, withTiming(value, { duration: 1200, easing: EASE_OUT })));
    const target = -90 + 180 * value;
    if (idle && !reduced) {
      needle.set(withDelay(delay, withSequence(
        withSpring(target, { duration: 1100, dampingRatio: 0.45 }),
        withRepeat(withSequence(withTiming(target + 4, { duration: 900 }), withTiming(target - 3, { duration: 1100 })), -1, true),
      )));
    } else {
      needle.set(withDelay(delay, withSpring(target, { duration: 1100, dampingRatio: 0.5 })));
    }
  }, [value, delay, idle, reduced, v, needle]);
  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: L * (1 - v.get()) }));
  const needleStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${needle.get()}deg` }] }));
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / 20;
    const long = i % 5 === 0;
    const r1 = r - stroke / 2 - 6;
    const r2 = r1 - (long ? 12 : 6);
    return { x1: cx + r1 * Math.cos(a), y1: cy - r1 * Math.sin(a), x2: cx + r2 * Math.cos(a), y2: cy - r2 * Math.sin(a), long };
  });
  const needleLen = r - stroke - 14;
  return (
    <View style={{ width: size, alignItems: 'center' }}>
      <View style={{ width: size, height: size / 2 + 12 }}>
        <Svg width={size} height={size / 2 + 8}>
          <Defs>
            <LinearGradient id={`gg${id}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={from} />
              <Stop offset="1" stopColor={to} />
            </LinearGradient>
          </Defs>
          <Path d={arc} stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} fill="none" strokeLinecap="round" />
          <AnimatedPath d={arc} stroke={`url(#gg${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round"
                        strokeDasharray={`${L} ${L}`} animatedProps={arcProps} />
          {ticks.map((t, i) => (
            <Line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.long ? colors.textDim : colors.textMute}
                  strokeWidth={t.long ? 2 : 1} strokeLinecap="round" />
          ))}
        </Svg>
        {/* needle: pivots on its bottom end, at the arc's centre */}
        <Animated.View
          style={[{ position: 'absolute', left: cx - 2, top: cy - needleLen, width: 4, height: needleLen, borderRadius: 2,
                    backgroundColor: colors.white, boxShadow: `0 0 12px ${to}`, transformOrigin: 'bottom' }, needleStyle]}
        />
        <View style={{ position: 'absolute', left: cx - 9, top: cy - 9, width: 18, height: 18, borderRadius: 9,
                       backgroundColor: colors.bg2, borderWidth: 3, borderColor: colors.white, boxShadow: `0 0 14px ${from}` }} />
      </View>
      {children ? <View style={{ alignItems: 'center', width: size, marginTop: 4 }}>{children}</View> : null}
    </View>
  );
}
