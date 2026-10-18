// Horizontal year picker: snapping wheel, the centred year is big and lit, its neighbours shrink and fade.
// A selection haptic fires when the wheel settles on a new year.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ScrollView } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue,
} from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { colors, fonts, radius } from '../../theme';

const ITEM = 64;
const NOW = new Date().getFullYear();
const YEARS = Array.from({ length: NOW + 1 - 1990 + 1 }, (_, i) => NOW + 1 - i);

function Year({ y, i, x, onPress }: { y: number; i: number; x: SharedValue<number>; onPress: () => void }) {
  const s = useAnimatedStyle(() => {
    const d = Math.abs(x.get() - i * ITEM) / ITEM;
    return {
      opacity: interpolate(d, [0, 1, 3], [1, 0.55, 0.15], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(d, [0, 1, 2], [1.25, 0.92, 0.8], Extrapolation.CLAMP) }],
    };
  });
  return (
    <Pressable onPress={onPress} style={{ width: ITEM, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={String(y)}>
      <Animated.Text style={[styles.year, s]}>{y}</Animated.Text>
    </Pressable>
  );
}

export function YearWheel({ value, onChange }: { value?: number; onChange: (y: number) => void }) {
  const ref = useAnimatedRef<Animated.ScrollView>();
  const x = useSharedValue(0);
  const [w, setW] = useState(0);
  const last = useRef<number | undefined>(value);
  const onScroll = useAnimatedScrollHandler((e) => { x.set(e.contentOffset.x); });
  const startIndex = Math.max(0, YEARS.indexOf(value ?? 2018));
  useEffect(() => {
    if (w) (ref.current as unknown as ScrollView | null)?.scrollTo({ x: startIndex * ITEM, animated: false });
  }, [w]);   // eslint-disable-line react-hooks/exhaustive-deps
  const settle = (offset: number) => {
    const i = Math.max(0, Math.min(YEARS.length - 1, Math.round(offset / ITEM)));
    if (YEARS[i] !== last.current) { last.current = YEARS[i]; haptic.select(); onChange(YEARS[i]); }
  };
  const side = Math.max(0, (w - ITEM) / 2);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={styles.wrap}>
      <View pointerEvents="none" style={[styles.window, { left: side - 4, width: ITEM + 8 }]} />
      {w ? (
        <Animated.ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16}
                             snapToInterval={ITEM} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: side }}
                             onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
                             onScrollEndDrag={(e) => settle(e.nativeEvent.contentOffset.x)}>
          {YEARS.map((y, i) => (
            <Year key={y} y={y} i={i} x={x}
                  onPress={() => { (ref.current as unknown as ScrollView | null)?.scrollTo({ x: i * ITEM, animated: true }); settle(i * ITEM); }} />
          ))}
        </Animated.ScrollView>
      ) : null}
      {value ? null : <Text style={styles.hint}>—</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: 64, justifyContent: 'center', borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1,
          borderColor: colors.border, overflow: 'hidden' },
  window: { position: 'absolute', top: 8, bottom: 8, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(61,224,255,0.6)',
            backgroundColor: 'rgba(61,224,255,0.1)', boxShadow: '0 0 18px rgba(61,224,255,0.35)' },
  year: { fontFamily: fonts.display, fontSize: 18, color: colors.text },
  hint: { position: 'absolute', right: 10, top: 4, color: colors.textMute, fontSize: 10 },
});
