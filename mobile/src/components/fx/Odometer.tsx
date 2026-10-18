// Rolling digits, like a car odometer: each digit column slides to its value (rolls up from 0 on mount).
import { useEffect } from 'react';
import { Text, View, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { colors, fonts } from '../../theme';

const DIGITS = '0123456789'.split('');

function Column({ digit, h, style, delay }: { digit: number; h: number; style: TextStyle; delay: number }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(reduced ? -digit * h : 0);
  useEffect(() => {
    y.set(withDelay(delay, withSpring(-digit * h, { duration: 900, dampingRatio: 0.85 })));
  }, [digit, h, delay, y]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <View style={{ height: h, overflow: 'hidden' }}>
      <Animated.View style={s}>
        {DIGITS.map((d) => (
          <Text key={d} style={[style, { height: h, lineHeight: h }]}>{d}</Text>
        ))}
      </Animated.View>
    </View>
  );
}

export function Odometer({ value, size = 28, color = colors.text, suffix, prefix, delay = 0, separator = ' ', decimals = 0, font = fonts.display }: {
  value: number; size?: number; color?: string; suffix?: string; prefix?: string; delay?: number;
  separator?: string; decimals?: number; font?: string;
}) {
  const h = Math.round(size * 1.18);
  const style: TextStyle = { fontFamily: font, fontSize: size, color, fontVariant: ['tabular-nums'] };
  const [int, dec] = Math.abs(value).toFixed(decimals).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  const chars = (value < 0 ? '-' : '') + grouped + (dec ? `,${dec}` : '');
  const n = chars.length;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end' }} accessibilityLabel={`${prefix ?? ''}${chars}${suffix ?? ''}`}>
      {prefix ? <Text style={[style, { height: h, lineHeight: h }]}>{prefix}</Text> : null}
      {chars.split('').map((c, i) =>
        /\d/.test(c)
          ? <Column key={n - i} digit={Number(c)} h={h} style={style} delay={delay + (n - i) * 60} />
          : <Text key={`s${n - i}`} style={[style, { height: h, lineHeight: h }]}>{c}</Text>)}
      {suffix ? <Text style={[style, { height: h, lineHeight: h, fontSize: size * 0.55, color: colors.textDim, marginLeft: 3 }]}>{suffix}</Text> : null}
    </View>
  );
}
