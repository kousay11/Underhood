// "The vision model is looking": corner brackets lock on, a light beam sweeps up and down, the grid breathes.
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { colors, fonts } from '../../theme';

function Corner({ pos, color }: { pos: 'tl' | 'tr' | 'bl' | 'br'; color: string }) {
  const s = 26;
  const base = { position: 'absolute' as const, width: s, height: s, borderColor: color };
  const p = {
    tl: { top: 10, left: 10, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 8 },
    tr: { top: 10, right: 10, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 8 },
    bl: { bottom: 10, left: 10, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 8 },
    br: { bottom: 10, right: 10, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 8 },
  }[pos];
  return (
    <Animated.View
      style={[base, p, {
        animationName: { '0%': { transform: [{ scale: 1.6 }], opacity: 0 }, '60%': { transform: [{ scale: 0.92 }], opacity: 1 },
                         '100%': { transform: [{ scale: 1 }], opacity: 1 } },
        animationDuration: 700, animationFillMode: 'both',
      }]}
    />
  );
}

export function ScanOverlay({ label, color = colors.cyan, active = true }: { label?: string; color?: string; active?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Corner pos="tl" color={color} />
      <Corner pos="tr" color={color} />
      <Corner pos="bl" color={color} />
      <Corner pos="br" color={color} />
      {active && !reduced ? (
        <>
          <Animated.View
            style={{
              position: 'absolute', left: 0, right: 0, height: 70,
              animationName: { from: { top: '-12%' }, to: { top: '92%' } },
              animationDuration: 2200, animationIterationCount: 'infinite', animationDirection: 'alternate',
              animationTimingFunction: 'ease-in-out',
            }}>
            <LinearGradient colors={['rgba(61,224,255,0)', 'rgba(61,224,255,0.28)', 'rgba(61,224,255,0)']} style={StyleSheet.absoluteFill} />
            <View style={{ position: 'absolute', top: 34, left: 0, right: 0, height: 2, backgroundColor: color, boxShadow: `0 0 16px 2px ${color}` }} />
          </Animated.View>
          <Animated.View
            style={[StyleSheet.absoluteFill, {
              backgroundColor: 'rgba(61,224,255,0.05)',
              animationName: { from: { opacity: 0.2 }, to: { opacity: 1 } },
              animationDuration: 1300, animationIterationCount: 'infinite', animationDirection: 'alternate',
            }]}
          />
        </>
      ) : null}
      {label ? (
        <View style={styles.badge}>
          <Animated.View style={[styles.dot, { backgroundColor: color },
            !reduced && { animationName: { from: { opacity: 1 }, to: { opacity: 0.2 } }, animationDuration: 600,
                          animationIterationCount: 'infinite', animationDirection: 'alternate' }]} />
          <Text style={styles.badgeText}>{label}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', top: 14, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
           paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(4,6,12,0.7)',
           borderWidth: 1, borderColor: 'rgba(61,224,255,0.4)' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  badgeText: { fontFamily: fonts.mono, fontSize: 11, color: colors.text, letterSpacing: 1 },
});
