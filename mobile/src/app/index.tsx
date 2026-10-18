import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { GlassCard } from '../components/fx/GlassCard';
import { Gauge } from '../components/fx/Gauge';
import { IconButton } from '../components/fx/IconButton';
import { NeonButton } from '../components/fx/NeonButton';
import { PressableScale } from '../components/fx/PressableScale';
import { Odometer } from '../components/fx/Odometer';
import { Reveal } from '../components/fx/Reveal';
import { Screen } from '../components/fx/Screen';
import { useToast } from '../components/fx/Toast';
import { AgentCarousel } from '../components/home/AgentCarousel';
import { HealthPill } from '../components/home/HealthPill';
import { HistoryRow } from '../components/home/HistoryRow';
import type { IconName } from '../lib/lights';
import { useSettings } from '../lib/settings-context';
import { loadHistory, removeHistory } from '../lib/storage';
import type { HistoryItem } from '../lib/types';
import { colors, EASE_OUT, fonts, radius, spacing, type } from '../theme';

const ROW_LAYOUT = LinearTransition.duration(240);

function Stat({ icon, value, label, color, delay }: { icon: IconName; value: number; label: string; color: string; delay: number }) {
  return (
    <Animated.View entering={FadeInDown.duration(420).delay(delay).easing(EASE_OUT)} style={styles.stat}>
      <MaterialCommunityIcons name={icon} size={18} color={color} />
      <Odometer value={value} size={22} delay={delay + 200} />
      <Text style={type.tiny}>{label}</Text>
    </Animated.View>
  );
}

function Empty({ title, hint }: { title: string; hint: string }) {
  const reduced = useReducedMotion();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.lg, gap: 8 }}>
      <Animated.View style={!reduced && {
        animationName: { from: { transform: [{ translateY: -4 }, { rotate: '-3deg' }] }, to: { transform: [{ translateY: 6 }, { rotate: '3deg' }] } },
        animationDuration: 2200, animationIterationCount: 'infinite', animationDirection: 'alternate', animationTimingFunction: 'ease-in-out' }}>
        <MaterialCommunityIcons name="car-search-outline" size={54} color={colors.cyan} style={{ opacity: 0.85 }} />
      </Animated.View>
      <Text style={type.heading}>{title}</Text>
      <Text style={[type.small, { textAlign: 'center' }]}>{hint}</Text>
    </View>
  );
}

function RoleChip({ pro, label, onPress }: { pro: boolean; label: string; onPress: () => void }) {
  const c = pro ? colors.amber : colors.cyan;
  return (
    <Animated.View entering={FadeInDown.duration(420).delay(450).easing(EASE_OUT)} style={{ alignSelf: 'flex-start' }}>
      <PressableScale onPress={onPress} radius={radius.full} glowColor={c} scale={0.95} feedback="select" accessibilityLabel={label}>
        <View style={[styles.roleChip, { borderColor: `${c}77`, backgroundColor: `${c}14` }]}>
          <MaterialCommunityIcons name={pro ? 'wrench' : 'steering'} size={14} color={c} />
          <Text style={[styles.roleText, { color: c }]} numberOfLines={1}>{label}</Text>
          <MaterialCommunityIcons name="swap-horizontal" size={14} color={colors.textMute} />
        </View>
      </PressableScale>
    </Animated.View>
  );
}

export default function Home() {
  const { settings, t, ready } = useSettings();
  const toast = useToast();
  const [history, setHistory] = useState<HistoryItem[]>([]);

  useFocusEffect(useCallback(() => { loadHistory().then(setHistory); }, []));
  if (ready && !settings.role) return <Redirect href="/welcome" />;
  const pro = settings.role === 'pro';

  const del = (id: string) => {
    setHistory((h) => h.filter((x) => x.id !== id));
    removeHistory(id);
    toast.show(t.deleted, 'success');
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Image source={require('../../assets/underhood_emblem.png')} style={{ width: 30, height: 30 }} contentFit="contain" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.brandName} numberOfLines={1}>{t.appName}</Text>
              <Text style={[type.tiny, styles.tagline]} numberOfLines={2}>{t.tagline}</Text>
            </View>
          </View>
          <View style={styles.actions}>
            <HealthPill />
            <IconButton icon="cog-outline" label={t.settings} spin onPress={() => router.push('/settings')} size={40} />
          </View>
        </View>
      }>
      <GlassCard glowColor={colors.cyan} delay={60}>
        <RoleChip pro={pro} label={t.roleNames[pro ? 'pro' : 'driver']} onPress={() => router.push('/welcome')} />
        <Reveal text={t.heroTitle} style={type.hero} delay={250} />
        <Animated.Text entering={FadeInDown.duration(500).delay(650)} style={[type.small, { marginTop: -4 }]}>
          {pro ? t.heroSubPro : t.heroSub}
        </Animated.Text>
        <View style={{ alignItems: 'center', marginTop: spacing.sm }}>
          <Gauge value={0.74} size={250} idle delay={500}>
            <Odometer value={2019} size={30} delay={700} />
            <Text style={type.tiny}>{t.manualsLabel.toUpperCase()}</Text>
          </Gauge>
        </View>
        <View style={styles.stats}>
          <Stat icon="car-multiple" value={26} label={t.statMakes} color={colors.blue} delay={500} />
          <Stat icon="car-brake-alert" value={10} label={t.statLights} color={colors.amber} delay={600} />
          <Stat icon="waveform" value={9} label={t.statSounds} color={colors.green} delay={700} />
        </View>
      </GlassCard>

      <Animated.View entering={FadeInDown.duration(450).delay(380).easing(EASE_OUT)}>
        <NeonButton label={t.newDiagnosis} icon="stethoscope" pulse onPress={() => router.push('/new')} />
      </Animated.View>

      <Animated.View entering={FadeInDown.duration(450).delay(480).easing(EASE_OUT)} style={{ gap: spacing.s12 }}>
        <Text style={type.label}>{t.howItWorks}</Text>
        <AgentCarousel />
      </Animated.View>

      <GlassCard title={t.history} delay={560} right={history.length ? <Text style={type.tiny}>{history.length}</Text> : undefined}>
        {history.length === 0 ? <Empty title={t.noHistory} hint={t.noHistoryHint} /> : (
          <View style={{ gap: spacing.sm }}>
            {history.map((h, i) => (
              <Animated.View key={h.id} layout={ROW_LAYOUT}>
                <HistoryRow item={h} index={i} locale={settings.language === 'fr' ? 'fr-FR' : 'en-GB'}
                            onOpen={() => router.push({ pathname: '/result/[id]', params: { id: h.id } })}
                            onDelete={() => del(h.id)} />
              </Animated.View>
            ))}
          </View>
        )}
      </GlassCard>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  brand: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full,
              borderWidth: 1 },
  roleText: { fontFamily: fonts.bodySemi, fontSize: 12 },
  logo: { flexShrink: 0, width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
          borderColor: 'rgba(61,224,255,0.45)', backgroundColor: 'rgba(61,224,255,0.1)', boxShadow: '0 0 18px rgba(61,224,255,0.35)' },
  brandName: { fontFamily: fonts.display, fontSize: 17, color: colors.text },
  tagline: { fontSize: 10.5, lineHeight: 13, letterSpacing: 0.2 },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.04)',
          borderWidth: 1, borderColor: colors.hairline },
});
