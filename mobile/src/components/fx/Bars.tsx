// Probability / score bars: fills grow from the left in sequence, the percentage rolls up beside them.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { colors, EASE_OUT, fonts, radius, type } from '../../theme';
import { Odometer } from './Odometer';

export type BarItem = {
  label: string; value: number; color?: string; icon?: IconName; hint?: string;
  /** what the number beside the bar shows, when it is not the bar's percentage (e.g. seconds) */
  display?: { value: number; suffix: string; decimals?: number };
};

function Bar({ item, index, delay, thickness }: { item: BarItem; index: number; delay: number; thickness: number }) {
  const w = useSharedValue(0);
  useEffect(() => {
    w.set(withDelay(delay + index * 140, withTiming(Math.max(0, Math.min(1, item.value)), { duration: 950, easing: EASE_OUT })));
  }, [item.value, index, delay, w]);
  // absolutely positioned, childless fill: the one case where animating width is cheap (no sibling relayout)
  const fill = useAnimatedStyle(() => ({ width: `${w.get() * 100}%` }));
  const color = item.color ?? colors.cyan;
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        {item.icon ? <MaterialCommunityIcons name={item.icon} size={16} color={color} /> : null}
        <Text style={[type.bodyStrong, { flex: 1, fontSize: 14 }]} numberOfLines={1}>{item.label}</Text>
        <View style={{ flexShrink: 0 }}>
          <Odometer value={item.display ? item.display.value : Math.round(item.value * 100)} size={15} suffix={item.display?.suffix ?? '%'}
                    decimals={item.display?.decimals ?? 0} font={fonts.displayMedium} color={colors.text} delay={delay + index * 140} />
        </View>
      </View>
      <View style={[styles.track, { height: thickness }]}>
        <Animated.View style={[styles.fill, { backgroundColor: color, boxShadow: `0 0 12px ${color}` }, fill]} />
      </View>
      {item.hint ? <Text style={type.tiny}>{item.hint}</Text> : null}
    </View>
  );
}

export function Bars({ items, delay = 200, thickness = 8 }: { items: BarItem[]; delay?: number; thickness?: number }) {
  return (
    <View style={{ gap: 14 }}>
      {items.map((it, i) => <Bar key={`${it.label}${i}`} item={it} index={i} delay={delay} thickness={thickness} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { borderRadius: radius.full, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: radius.full },
});
