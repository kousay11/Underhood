// Selectable chip: colour cross-fades on selection and the chip pops (spring with a little overshoot).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { colors, CSS_EASE_OUT, EASE_OUT, fonts, motion, radius, springs } from '../../theme';
import { PressableScale } from './PressableScale';

export function Chip({ label, selected, onPress, icon, color = colors.cyan, size = 'md' }: {
  label: string; selected?: boolean; onPress?: () => void; icon?: IconName; color?: string; size?: 'sm' | 'md';
}) {
  const pop = useSharedValue(1);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (selected) pop.set(withSequence(withTiming(1.1, { duration: 110, easing: EASE_OUT }), withSpring(1, springs.pop)));
  }, [selected, pop]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  return (
    <PressableScale onPress={onPress} feedback="select" radius={radius.full} glowColor={color} scale={0.94}
                    accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={label}>
      <Animated.View style={popStyle}>
        <Animated.View style={[styles.chip, size === 'sm' && styles.sm, {
          backgroundColor: selected ? `${color}2e` : 'rgba(255,255,255,0.04)',
          borderColor: selected ? color : colors.border,
          transitionProperty: ['backgroundColor', 'borderColor'], transitionDuration: motion.fast,
          transitionTimingFunction: CSS_EASE_OUT,
        }]}>
          {icon ? <MaterialCommunityIcons name={icon} size={size === 'sm' ? 14 : 16} color={selected ? color : colors.textDim} /> : null}
          <Text style={[styles.text, size === 'sm' && { fontSize: 12 }, { color: selected ? colors.text : colors.textDim }]}>{label}</Text>
        </Animated.View>
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1 },
  sm: { paddingVertical: 5, paddingHorizontal: 10 },
  text: { fontFamily: fonts.bodyMedium, fontSize: 14 },
});
