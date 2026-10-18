// Segmented control with a glowing pill that glides to the selected segment (measured once, transform + width
// on an absolute childless pill).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import type { IconName } from '../../lib/lights';
import { colors, CSS_EASE_OUT, EASE_IN_OUT, fonts, radius } from '../../theme';

export function SegmentedTabs<T extends string>({ tabs, value, onChange }: {
  tabs: { key: T; label: string; icon?: IconName }[]; value: T; onChange: (k: T) => void;
}) {
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  useEffect(() => {
    const l = layouts[value];
    if (!l) return;
    const first = w.get() === 0;
    x.set(first ? l.x : withTiming(l.x, { duration: 280, easing: EASE_IN_OUT }));
    w.set(first ? l.width : withTiming(l.width, { duration: 280, easing: EASE_IN_OUT }));
  }, [value, layouts, x, w]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], width: w.get() }));
  return (
    <View style={styles.wrap} accessibilityRole="tablist">
      <Animated.View style={[styles.pill, pill]} />
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onLayout={(e) => { const { x: lx, width } = e.nativeEvent.layout; setLayouts((s) => ({ ...s, [t.key]: { x: lx, width } })); }}
            onPress={() => { if (!active) { haptic.select(); onChange(t.key); } }}
            style={styles.tab}>
            {t.icon ? <MaterialCommunityIcons name={t.icon} size={17} color={active ? colors.bg0 : colors.textDim} /> : null}
            <Animated.Text style={[styles.label, { color: active ? colors.bg0 : colors.textDim,
              transitionProperty: 'color', transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT }]}>{t.label}</Animated.Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', padding: 4, borderRadius: radius.full, backgroundColor: 'rgba(255,255,255,0.05)',
          borderWidth: 1, borderColor: colors.border },
  pill: { position: 'absolute', top: 4, bottom: 4, left: 0, borderRadius: radius.full, backgroundColor: colors.cyan,
          boxShadow: '0 0 18px rgba(61,224,255,0.6)' },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  label: { fontFamily: fonts.bodySemi, fontSize: 14 },
});

// re-exported for screens that need plain text in the same style
export const SegmentText = Text;
