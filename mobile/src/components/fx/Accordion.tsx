// Expandable card: the chevron turns, the body fades in and the list below glides to make room.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { colors, CSS_EASE_OUT, radius, spacing } from '../../theme';
import { PressableScale } from './PressableScale';

const LAYOUT = LinearTransition.duration(260);

export function Accordion({ header, children, initiallyOpen, accent = colors.cyan }: {
  header: ReactNode; children: ReactNode; initiallyOpen?: boolean; accent?: string;
}) {
  const [open, setOpen] = useState(!!initiallyOpen);
  return (
    <Animated.View layout={LAYOUT} style={[styles.box, { borderColor: open ? `${accent}66` : colors.border }]}>
      <PressableScale onPress={() => setOpen((o) => !o)} scale={0.985} feedback="select" radius={radius.md}
                      accessibilityState={{ expanded: open }}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>{header}</View>
          <Animated.View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }], transitionProperty: 'transform',
                                  transitionDuration: 260, transitionTimingFunction: CSS_EASE_OUT }}>
            <MaterialCommunityIcons name="chevron-down" size={22} color={open ? accent : colors.textDim} />
          </Animated.View>
        </View>
      </PressableScale>
      {open ? (
        <Animated.View entering={FadeIn.duration(240).delay(60)} exiting={FadeOut.duration(150)} style={styles.body}>
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.md, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.035)', overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.s12 },
  body: { paddingHorizontal: spacing.s12, paddingBottom: spacing.s12, gap: spacing.sm },
});
