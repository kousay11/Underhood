// A to-do list you can tick: the box fills and pops, the check springs in, the line dims and strikes through, the
// progress bar advances; finishing the list turns the counter green with a success haptic.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { colors, CSS_EASE_OUT, CSS_POP, fonts, radius, spacing, type } from '../../theme';
import { PressableScale } from '../fx/PressableScale';

export function Checklist({ items, color = colors.cyan, numbered, allDoneLabel, delay = 0 }: {
  items: string[]; color?: string; numbered?: boolean; allDoneLabel: string; delay?: number;
}) {
  const [done, setDone] = useState<number[]>([]);
  const all = items.length > 0 && done.length === items.length;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (all) haptic.success();
  }, [all]);
  const toggle = (i: number) => setDone((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]));
  const c = all ? colors.green : color;
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.head}>
        <View style={styles.track}>
          <Animated.View style={[styles.fill, { backgroundColor: c, boxShadow: `0 0 8px ${c}`,
            transform: [{ scaleX: items.length ? Math.max(0.001, done.length / items.length) : 0 }],
            transitionProperty: ['transform', 'backgroundColor'], transitionDuration: 380, transitionTimingFunction: CSS_EASE_OUT }]} />
        </View>
        <Text style={[styles.count, { color: c }]}>{all ? `✓ ${allDoneLabel}` : `${done.length}/${items.length}`}</Text>
      </View>
      {items.map((it, i) => {
        const on = done.includes(i);
        return (
          <Animated.View key={`${i}${it}`} entering={FadeInDown.delay(delay + i * 60).duration(340)}>
            <PressableScale onPress={() => toggle(i)} feedback="select" scale={0.98} radius={radius.md}
                            accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={it}>
              <View style={[styles.item, on && { borderColor: `${color}44` }]}>
                <Animated.View style={[styles.box, {
                  borderColor: on ? color : colors.borderStrong, backgroundColor: on ? color : 'transparent',
                  boxShadow: on ? `0 0 12px ${color}` : 'none', transform: [{ scale: on ? 1 : 0.92 }],
                  transitionProperty: ['transform', 'backgroundColor', 'borderColor'], transitionDuration: 300, transitionTimingFunction: CSS_POP }]}>
                  {on ? (
                    <Animated.View entering={ZoomIn.springify().damping(10)}>
                      <MaterialCommunityIcons name="check-bold" size={14} color={colors.bg0} />
                    </Animated.View>
                  ) : numbered ? <Text style={styles.num}>{i + 1}</Text> : null}
                </Animated.View>
                <Animated.Text style={[type.body, { flex: 1, fontSize: 14.5, opacity: on ? 0.45 : 1, textDecorationLine: on ? 'line-through' : 'none',
                                                    transitionProperty: 'opacity', transitionDuration: 250 }]}>
                  {it}
                </Animated.Text>
              </View>
            </PressableScale>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, borderRadius: 2, transformOrigin: 'left' },
  count: { fontFamily: fonts.mono, fontSize: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 10, borderRadius: radius.md,
          borderWidth: 1, borderColor: colors.hairline, backgroundColor: 'rgba(255,255,255,0.025)' },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  num: { fontFamily: fonts.mono, fontSize: 11, color: colors.textDim },
});
