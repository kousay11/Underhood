// Primary action: gradient body, a sheen sweeping across it, optional pulse ring, loading dots.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { colors, fonts, gradients, radius, spacing } from '../../theme';
import { PressableScale } from './PressableScale';

type Variant = 'primary' | 'danger' | 'ghost' | 'success';

const FILL: Record<Exclude<Variant, 'ghost'>, readonly [string, string, ...string[]]> = {
  primary: gradients.brand, danger: gradients.danger, success: gradients.ok,
};

function Dots() {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {[0, 1, 2].map((i) => (
        <Animated.View
          key={i}
          style={{
            width: 7, height: 7, borderRadius: 4, backgroundColor: colors.white,
            animationName: { '0%': { transform: [{ translateY: 0 }], opacity: 0.5 },
                             '50%': { transform: [{ translateY: -6 }], opacity: 1 },
                             '100%': { transform: [{ translateY: 0 }], opacity: 0.5 } },
            animationDuration: 800, animationDelay: i * 140, animationIterationCount: 'infinite',
          }}
        />
      ))}
    </View>
  );
}

export function NeonButton({ label, icon, onPress, variant = 'primary', loading, disabled, pulse, style, size = 'lg' }: {
  label: string; icon?: IconName; onPress?: () => void; variant?: Variant; loading?: boolean; disabled?: boolean;
  pulse?: boolean; style?: StyleProp<ViewStyle>; size?: 'md' | 'lg';
}) {
  const reduced = useReducedMotion();
  const h = size === 'lg' ? 58 : 46;
  const ghost = variant === 'ghost';
  const glowC = variant === 'danger' ? colors.red : variant === 'success' ? colors.green : colors.cyan;
  return (
    <PressableScale onPress={onPress} disabled={disabled || loading} glowColor={glowC} radius={radius.lg}
                    feedback={variant === 'danger' ? 'thud' : 'tap'} accessibilityLabel={label}
                    accessibilityState={{ busy: !!loading }} style={style}>
      {pulse && !reduced && !disabled ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, {
            borderRadius: radius.lg, borderWidth: 2, borderColor: glowC,
            animationName: { from: { transform: [{ scale: 1 }], opacity: 0.7 }, to: { transform: [{ scale: 1.14 }], opacity: 0 } },
            animationDuration: 1800, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out',
          }]}
        />
      ) : null}
      <View style={[styles.body, { height: h }, ghost && styles.ghost]}>
        {!ghost ? (
          <LinearGradient colors={[...FILL[variant as Exclude<Variant, 'ghost'>]]} start={{ x: 0, y: 0.2 }} end={{ x: 1, y: 0.8 }}
                          style={StyleSheet.absoluteFill} />
        ) : null}
        {!ghost && !reduced && !disabled ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.sheen, {
              animationName: { from: { transform: [{ translateX: -140 }, { rotate: '20deg' }] },
                               to: { transform: [{ translateX: 520 }, { rotate: '20deg' }] } },
              animationDuration: 2600, animationDelay: 600, animationIterationCount: 'infinite',
              animationTimingFunction: 'ease-in-out',
            }]}>
            <LinearGradient colors={[...gradients.sheen]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        ) : null}
        {loading ? <Dots /> : (
          <View style={styles.row}>
            {icon ? <MaterialCommunityIcons name={icon} size={size === 'lg' ? 22 : 18} color={ghost ? colors.cyan : colors.white} /> : null}
            <Text style={[styles.label, size === 'md' && { fontSize: 15 }, ghost && { color: colors.cyan }]}>{label}</Text>
          </View>
        )}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  body: { borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  ghost: { borderWidth: 1.5, borderColor: 'rgba(61,224,255,0.55)', backgroundColor: 'rgba(61,224,255,0.07)' },
  sheen: { position: 'absolute', top: -20, bottom: -20, left: 0, width: 70 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { fontFamily: fonts.displayMedium, fontSize: 17, color: colors.white, letterSpacing: 0.2 },
});
