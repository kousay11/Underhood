// "Diagnosis ready": shock rings, a spray of sparks and a check that springs in, tinted by the urgency.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { colors, CSS_EASE_OUT, fonts } from '../../theme';

const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  const r = 110 + (i % 3) * 22;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, s: 4 + (i % 3) * 2 };
});

export function ReadyBurst({ label, color, sub }: { label: string; color: string; sub?: string }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={FadeIn.duration(220)} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wrap]}>
      <View style={styles.center}>
        {!reduced ? [0, 1, 2].map((k) => (
          <Animated.View key={k} style={[styles.ring, { borderColor: color,
            animationName: { from: { transform: [{ scale: 0.4 }], opacity: 0.9 }, to: { transform: [{ scale: 3.2 }], opacity: 0 } },
            animationDuration: 1200, animationDelay: k * 170, animationFillMode: 'both', animationTimingFunction: 'ease-out' }]} />
        )) : null}
        {!reduced ? SPARKS.map((p, i) => (
          <Animated.View key={i} style={[styles.spark, { width: p.s, height: p.s, borderRadius: p.s, backgroundColor: i % 2 ? color : colors.white,
            boxShadow: `0 0 8px ${color}`,
            animationName: { from: { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1.4 }], opacity: 1 },
                             to: { transform: [{ translateX: p.x }, { translateY: p.y }, { scale: 0.2 }], opacity: 0 } },
            animationDuration: 950, animationDelay: 90, animationFillMode: 'both', animationTimingFunction: CSS_EASE_OUT }]} />
        )) : null}
        <Animated.View entering={ZoomIn.springify().damping(9).mass(0.8)} style={[styles.badge, { boxShadow: `0 0 50px ${color}` }]}>
          <LinearGradient colors={[color, `${color}aa`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <MaterialCommunityIcons name="check-bold" size={58} color={colors.bg0} />
        </Animated.View>
      </View>
      <Animated.Text entering={FadeInDown.delay(260).duration(420)} style={styles.title}>{label}</Animated.Text>
      {sub ? <Animated.Text entering={FadeInDown.delay(360).duration(420)} style={styles.sub} numberOfLines={2}>{sub}</Animated.Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: 'rgba(2,4,10,0.82)', alignItems: 'center', justifyContent: 'center', gap: 28, zIndex: 50 },
  center: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 3 },
  spark: { position: 'absolute' },
  badge: { width: 112, height: 112, borderRadius: 56, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.text, letterSpacing: -0.4 },
  sub: { fontFamily: fonts.body, fontSize: 15, color: colors.textDim, textAlign: 'center', paddingHorizontal: 40, marginTop: -16 },
});
