// Frosted glass card with a light-catching top edge and an optional coloured glow; enters with a staggered fade-up.
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { colors, EASE_OUT, glow, motion, radius, shadows, spacing, type } from '../../theme';

export function GlassCard({ children, style, glowColor, delay = 0, title, right, padded = true, strong }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; glowColor?: string; delay?: number;
  title?: string; right?: ReactNode; padded?: boolean; strong?: boolean;
}) {
  const entering = useMemo(() => FadeInDown.duration(motion.slow).delay(delay).easing(EASE_OUT), [delay]);
  return (
    <Animated.View
      entering={entering}
      style={[{ borderRadius: radius.lg, boxShadow: glowColor ? `${shadows.card}, ${glow(glowColor, 30)}` : shadows.card }, style]}>
      <View style={[styles.clip, { backgroundColor: strong ? colors.surfaceStrong : colors.surface,
                                   borderColor: glowColor ? `${glowColor}55` : colors.border }]}>
        {Platform.OS !== 'android' ? (
          <BlurView intensity={28} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <LinearGradient
          colors={['rgba(255,255,255,0)', glowColor ? `${glowColor}aa` : 'rgba(160,200,255,0.45)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={styles.edge}
        />
        <View style={padded ? styles.pad : undefined}>
          {title ? (
            <View style={styles.titleRow}>
              <Text style={type.label}>{title}</Text>
              {right}
            </View>
          ) : null}
          {children}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden', borderWidth: 1 },
  edge: { position: 'absolute', top: 0, left: 24, right: 24, height: 1 },
  pad: { padding: spacing.md, gap: spacing.s12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
