// First screen: welcome + choose a profile. An emblem with orbiting agent icons springs in, the title rises word by
// word, then two role cards cascade in. Picking one lights it (accent border, glow, check badge, its pictogram starts
// moving) and dims the other; the start button pops in. The choice shapes the diagnosis form (fault codes and
// measurements only for the workshop profile).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { NeonButton } from '../components/fx/NeonButton';
import { PressableScale } from '../components/fx/PressableScale';
import { Reveal } from '../components/fx/Reveal';
import { Screen } from '../components/fx/Screen';
import { SegmentedTabs } from '../components/fx/SegmentedTabs';
import { haptic } from '../lib/haptics';
import type { IconName } from '../lib/lights';
import { useSettings } from '../lib/settings-context';
import type { Role, UiLanguage } from '../lib/types';
import { colors, CSS_EASE_OUT, CSS_POP, EASE_OUT, fonts, gradients, radius, spacing, type } from '../theme';

const ORBIT: { icon: IconName; color: string }[] = [
  { icon: 'eye-outline', color: colors.amber }, { icon: 'waveform', color: colors.green },
  { icon: 'book-open-page-variant-outline', color: colors.cyan }, { icon: 'shield-check-outline', color: colors.violet },
];
const E = 196;   // emblem size

function Emblem() {
  const reduced = useReducedMotion();
  const spin = (ms: number, reverse = false) => (reduced ? null : {
    animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: reverse ? '-360deg' : '360deg' }] } },
    animationDuration: ms, animationIterationCount: 'infinite' as const, animationTimingFunction: 'linear' as const,
  });
  return (
    <View style={styles.emblem}>
      {/* dashed ring turning one way, satellites orbiting the other way (each counter-rotates to stay upright) */}
      <Animated.View entering={FadeIn.duration(600)} style={[StyleSheet.absoluteFill, spin(30000, true)]}>
        <Svg width={E} height={E}>
          <Circle cx={E / 2} cy={E / 2} r={E / 2 - 2} stroke="rgba(61,224,255,0.35)" strokeWidth={1.5} strokeDasharray="3 9" fill="none" />
          <Circle cx={E / 2} cy={E / 2} r={E / 2 - 30} stroke="rgba(139,92,255,0.25)" strokeWidth={1} fill="none" />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, spin(16000)]}>
        {ORBIT.map((o, i) => {
          const a = (i / ORBIT.length) * Math.PI * 2 - Math.PI / 2;
          const r = E / 2 - 2;
          return (
            <Animated.View key={o.icon} entering={ZoomIn.delay(500 + i * 120).springify().damping(12)}
                           style={[styles.sat, { left: E / 2 + r * Math.cos(a) - 17, top: E / 2 + r * Math.sin(a) - 17,
                                                  borderColor: `${o.color}88`, boxShadow: `0 0 14px ${o.color}66` }]}>
              <Animated.View style={spin(16000, true)}>
                <MaterialCommunityIcons name={o.icon} size={17} color={o.color} />
              </Animated.View>
            </Animated.View>
          );
        })}
      </Animated.View>
      {!reduced ? (
        <Animated.View style={[styles.halo, {
          animationName: { from: { transform: [{ scale: 1 }], opacity: 0.55 }, to: { transform: [{ scale: 1.7 }], opacity: 0 } },
          animationDuration: 2200, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out' }]} />
      ) : null}
      <Animated.View entering={ZoomIn.delay(150).springify().damping(9)} style={styles.core}>
        <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <MaterialCommunityIcons name="car-cog" size={50} color={colors.bg0} />
      </Animated.View>
    </View>
  );
}

/** The role's pictogram; it starts moving once the card is picked (wheel steering, wrench tightening). */
function Pictogram({ role, active, color }: { role: Role; active: boolean; color: string }) {
  const reduced = useReducedMotion();
  const moving = active && !reduced;
  return (
    <View style={[styles.picto, { borderColor: active ? color : colors.border, backgroundColor: active ? `${color}22` : 'rgba(255,255,255,0.04)' }]}>
      <Animated.View style={moving && (role === 'driver' ? {
        animationName: { '0%': { transform: [{ rotate: '0deg' }] }, '30%': { transform: [{ rotate: '-28deg' }] },
                         '70%': { transform: [{ rotate: '24deg' }] }, '100%': { transform: [{ rotate: '0deg' }] } },
        animationDuration: 2400, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
      } : {
        animationName: { '0%': { transform: [{ rotate: '0deg' }] }, '40%': { transform: [{ rotate: '-40deg' }] },
                         '55%': { transform: [{ rotate: '-40deg' }] }, '100%': { transform: [{ rotate: '0deg' }] } },
        animationDuration: 1300, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
      })}>
        <MaterialCommunityIcons name={role === 'driver' ? 'steering' : 'wrench'} size={34} color={active ? color : colors.textDim} />
      </Animated.View>
      {role === 'pro' ? (
        <View style={[styles.obd, { borderColor: active ? color : colors.border }]}>
          <Text style={[styles.obdText, { color: active ? color : colors.textMute }]}>OBD</Text>
        </View>
      ) : null}
    </View>
  );
}

function RoleCard({ role, chosen, onPick, delay }: { role: Role; chosen: Role | null; onPick: (r: Role) => void; delay: number }) {
  const { t } = useSettings();
  const r = t.roles[role];
  const color = role === 'driver' ? colors.cyan : colors.amber;
  const on = chosen === role;
  const dim = chosen !== null && !on;
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(520).easing(EASE_OUT)}>
      <PressableScale onPress={() => onPick(role)} scale={0.97} radius={radius.lg} glowColor={color} feedback="select"
                      accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={r.title}>
        <Animated.View style={[styles.card, {
          borderColor: on ? color : colors.border, boxShadow: on ? `0 0 34px ${color}55` : 'none',
          opacity: dim ? 0.55 : 1, transform: [{ scale: on ? 1.02 : dim ? 0.97 : 1 }],
          transitionProperty: ['borderColor', 'opacity', 'transform'], transitionDuration: 380, transitionTimingFunction: CSS_POP,
        }]}>
          <LinearGradient colors={[on ? `${color}26` : 'rgba(255,255,255,0.03)', 'rgba(8,16,34,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                          style={StyleSheet.absoluteFill} />
          <View style={styles.cardHead}>
            <Pictogram role={role} active={on} color={color} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={[styles.sub, { color }]}>{r.sub.toUpperCase()}</Text>
              <Text style={styles.cardTitle}>{r.title}</Text>
              <Text style={type.small}>{r.desc}</Text>
            </View>
            <View style={[styles.radio, { borderColor: on ? color : colors.borderStrong }]}>
              {on ? (
                <Animated.View entering={ZoomIn.springify().damping(10)} style={[styles.radioDot, { backgroundColor: color }]}>
                  <MaterialCommunityIcons name="check-bold" size={13} color={colors.bg0} />
                </Animated.View>
              ) : null}
            </View>
          </View>
          <View style={styles.features}>
            {r.features.map((f, i) => (
              <View key={f} style={styles.feature}>
                <Animated.View style={{ transform: [{ scale: on ? 1 : 0.85 }], transitionProperty: 'transform', transitionDuration: 300,
                                        transitionDelay: on ? i * 70 : 0, transitionTimingFunction: CSS_POP }}>
                  <MaterialCommunityIcons name={on ? 'check-circle' : 'circle-small'} size={16} color={on ? color : colors.textMute} />
                </Animated.View>
                <Animated.Text style={[styles.featureText, { color: on ? colors.text : colors.textDim,
                  transitionProperty: 'color', transitionDuration: 250, transitionTimingFunction: CSS_EASE_OUT }]}>{f}</Animated.Text>
              </View>
            ))}
          </View>
        </Animated.View>
      </PressableScale>
    </Animated.View>
  );
}

export default function Welcome() {
  const { settings, t, update } = useSettings();
  const [chosen, setChosen] = useState<Role | null>(settings.role);
  const [busy, setBusy] = useState(false);
  const pick = (r: Role) => setChosen(r);
  const start = async () => {
    if (!chosen) return;
    setBusy(true);
    haptic.success();
    await update({ role: chosen });
    if (router.canGoBack()) router.back(); else router.replace('/');
  };
  return (
    <Screen tint={chosen === 'pro' ? colors.amber : colors.cyan} accent={colors.violet}
            footer={chosen ? (
              <Animated.View entering={ZoomIn.springify().damping(13)} style={{ gap: 6 }}>
                <NeonButton label={t.start} icon="arrow-right" pulse onPress={start} loading={busy} />
              </Animated.View>
            ) : undefined}>
      <Animated.View entering={FadeIn.delay(200).duration(400)} style={styles.lang}>
        <View style={{ width: 190 }}>
          <SegmentedTabs<UiLanguage> value={settings.language} onChange={(l) => update({ language: l })}
                                     tabs={[{ key: 'fr', label: 'FR' }, { key: 'en', label: 'EN' }]} />
        </View>
      </Animated.View>
      <View style={styles.hero}>
        <Emblem />
        <Animated.Text entering={FadeInDown.delay(450).duration(420)} style={styles.kicker}>{t.appName.toUpperCase()}</Animated.Text>
        <Reveal text={t.welcome} style={[type.hero, { fontSize: 40, lineHeight: 44, textAlign: 'center' }]} delay={550} />
        <Animated.Text entering={FadeInDown.delay(750).duration(420)} style={[type.small, { textAlign: 'center', maxWidth: 320 }]}>
          {t.welcomeSub}
        </Animated.Text>
      </View>
      <Animated.Text entering={FadeInDown.delay(850).duration(400)} style={[type.label, { marginTop: spacing.sm }]}>{t.whoAreYou}</Animated.Text>
      <RoleCard role="driver" chosen={chosen} onPick={pick} delay={950} />
      <RoleCard role="pro" chosen={chosen} onPick={pick} delay={1080} />
      <Animated.Text entering={FadeIn.delay(1300).duration(400)} style={[type.tiny, { textAlign: 'center' }]}>{t.roleLater}</Animated.Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lang: { alignItems: 'flex-end' },
  hero: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm },
  emblem: { width: E, height: E, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  core: { width: 96, height: 96, borderRadius: 48, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 0 40px rgba(61,224,255,0.55)' },
  halo: { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: colors.cyan },
  sat: { position: 'absolute', width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
         backgroundColor: colors.bg1 },
  kicker: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 4, color: colors.cyan },
  card: { borderRadius: radius.lg, borderWidth: 1.5, padding: spacing.md, gap: spacing.s12, overflow: 'hidden',
          backgroundColor: 'rgba(16,25,48,0.78)' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  picto: { width: 64, height: 64, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  obd: { position: 'absolute', bottom: -7, paddingHorizontal: 5, borderRadius: 6, borderWidth: 1, backgroundColor: colors.bg1 },
  obdText: { fontFamily: fonts.mono, fontSize: 9, letterSpacing: 1 },
  sub: { fontFamily: fonts.mono, fontSize: 10.5, letterSpacing: 1.5 },
  cardTitle: { fontFamily: fonts.display, fontSize: 18, lineHeight: 22, color: colors.text },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  radioDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  features: { gap: 6, paddingLeft: 4 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  featureText: { fontFamily: fonts.bodyMedium, fontSize: 13.5 },
});
