// The verdict, first: an urgency beacon (red flashes fast, amber breathes, green glows calmly), moving hazard stripes
// when the car must stop, the headline rising word by word, and three rolling stats.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import type { IconName } from '../../lib/lights';
import type { ClientMessage, Urgency } from '../../lib/types';
import { colors, EASE_OUT, fonts, radius, spacing, type, urgencyColors, urgencyGradient } from '../../theme';
import { Odometer } from '../fx/Odometer';
import { Reveal } from '../fx/Reveal';

const ICON: Record<Urgency, IconName> = { stop: 'car-brake-alert', soon: 'alert', monitor: 'eye-check-outline' };
const BEAT: Record<Urgency, number> = { stop: 700, soon: 1400, monitor: 2400 };

function Hazard({ color }: { color: string }) {
  const reduced = useReducedMotion();
  return (
    <View style={styles.hazard} pointerEvents="none">
      <Animated.View style={[styles.hazardRow, !reduced && {
        animationName: { from: { transform: [{ translateX: 0 }] }, to: { transform: [{ translateX: -28 }] } },
        animationDuration: 700, animationIterationCount: 'infinite', animationTimingFunction: 'linear' }]}>
        {Array.from({ length: 30 }, (_, i) => (
          <View key={i} style={[styles.stripe, { backgroundColor: i % 2 ? 'transparent' : color }]} />
        ))}
      </Animated.View>
    </View>
  );
}

function Beacon({ u }: { u: Urgency }) {
  const reduced = useReducedMotion();
  const c = urgencyColors[u];
  return (
    <View style={styles.beacon}>
      {!reduced ? [0, 1, 2].map((k) => (
        <Animated.View key={k} style={[styles.halo, { borderColor: c.fg,
          animationName: { from: { transform: [{ scale: 1 }], opacity: 0.7 }, to: { transform: [{ scale: 2.2 }], opacity: 0 } },
          animationDuration: BEAT[u] * 2, animationDelay: (k * BEAT[u] * 2) / 3, animationIterationCount: 'infinite',
          animationTimingFunction: 'ease-out' }]} />
      )) : null}
      {/* entry spring on the wrapper, heartbeat on the core: two transforms, two views */}
      <Animated.View entering={ZoomIn.springify().damping(9)}>
        <Animated.View style={[styles.core, { boxShadow: `0 0 34px ${c.glow}` }, !reduced && {
          animationName: { from: { opacity: 1, transform: [{ scale: 1 }] }, to: { opacity: u === 'stop' ? 0.6 : 0.85, transform: [{ scale: 0.94 }] } },
          animationDuration: BEAT[u] / 2, animationIterationCount: 'infinite', animationDirection: 'alternate' }]}>
          <LinearGradient colors={[...urgencyGradient(u)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <MaterialCommunityIcons name={ICON[u]} size={32} color={colors.white} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export function UrgencyHero({ client, seconds, nLights, nSources, labels }: {
  client: ClientMessage; seconds: number; nLights: number; nSources: number;
  labels: { analysedIn: string; lights: string; sources: string };
}) {
  const u = client.urgency;
  const c = urgencyColors[u];
  useEffect(() => { if (u === 'stop') haptic.warning(); }, [u]);
  const stats: [number, string, string, number?][] = [[seconds, labels.analysedIn, 's'], [nLights, labels.lights, ''], [nSources, labels.sources, '']];
  return (
    <Animated.View entering={FadeInDown.duration(480).easing(EASE_OUT)}
                   style={[styles.card, { borderColor: `${c.fg}88`, boxShadow: `0 18px 40px rgba(0,0,0,0.45), 0 0 40px ${c.glow}` }]}>
      <LinearGradient colors={[c.bg, 'rgba(8,16,34,0.9)']} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }} style={StyleSheet.absoluteFill} />
      {u === 'stop' ? <Hazard color={c.fg} /> : null}
      <View style={styles.inner}>
        <View style={styles.row}>
          <Beacon u={u} />
          <View style={{ flex: 1, gap: 6 }}>
            <Animated.Text entering={FadeInDown.delay(200).duration(380)} style={[styles.label, { color: c.fg }]}>{client.urgency_label}</Animated.Text>
            <Reveal text={client.headline} style={[type.heading, { fontFamily: fonts.display, fontSize: 19, lineHeight: 24 }]} delay={300} />
          </View>
        </View>
        {client.urgency_text || client.safety_message ? (
          <Animated.Text entering={FadeInDown.delay(650).duration(420)} style={[type.body, { color: colors.textDim }]}>
            {client.urgency_text || client.safety_message}
          </Animated.Text>
        ) : null}
        <View style={styles.stats}>
          {stats.map(([v, l, suffix], i) => (
            <Animated.View key={l} entering={FadeInDown.delay(750 + i * 90).duration(380)} style={styles.stat}>
              <Odometer value={v} size={22} suffix={suffix || undefined} delay={850 + i * 120} />
              <Text style={type.tiny} numberOfLines={1}>{l}</Text>
            </Animated.View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1, overflow: 'hidden', borderCurve: 'continuous' },
  inner: { padding: spacing.md, gap: spacing.md, paddingTop: spacing.md + 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  beacon: { width: 74, height: 74, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 70, height: 70, borderRadius: 35, borderWidth: 2 },
  core: { width: 70, height: 70, borderRadius: 35, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.display, fontSize: 13, letterSpacing: 1, textTransform: 'uppercase' },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.05)',
          borderWidth: 1, borderColor: colors.hairline },
  hazard: { position: 'absolute', top: 0, left: 0, right: 0, height: 6, overflow: 'hidden', opacity: 0.9 },
  hazardRow: { flexDirection: 'row', width: 900, height: 6, transform: [{ skewX: '-30deg' }] },
  stripe: { width: 14, height: 6 },
});
