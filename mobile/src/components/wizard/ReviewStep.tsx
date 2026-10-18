// Step 5 · review: one tile per input (tap to jump back and edit), then slide to launch.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { LIGHTS, type IconName } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import { colors, EASE_OUT, fonts, radius, spacing, type } from '../../theme';
import { BrandBadge } from '../fx/BrandBadge';
import { LightIcon } from '../fx/LightIcon';
import { PressableScale } from '../fx/PressableScale';
import { SlideToStart } from '../fx/SlideToStart';
import { Waveform } from '../fx/Waveform';
import type { WizardState } from './types';

function Tile({ icon, title, children, onPress, delay, ok }: {
  icon: IconName; title: string; children: ReactNode; onPress: () => void; delay: number; ok: boolean;
}) {
  return (
    <Animated.View entering={FadeInDown.duration(380).delay(delay).easing(EASE_OUT)}>
      <PressableScale onPress={onPress} scale={0.98} radius={radius.md} glowColor={ok ? colors.cyan : undefined} feedback="select" accessibilityLabel={title}>
        <View style={[styles.tile, { borderColor: ok ? 'rgba(61,224,255,0.35)' : colors.border }]}>
          <View style={[styles.icon, { backgroundColor: ok ? 'rgba(61,224,255,0.12)' : 'rgba(255,255,255,0.04)' }]}>
            <MaterialCommunityIcons name={icon} size={22} color={ok ? colors.cyan : colors.textMute} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={type.label}>{title}</Text>
            {children}
          </View>
          <MaterialCommunityIcons name={ok ? 'check-circle' : 'pencil-circle-outline'} size={20} color={ok ? colors.green : colors.textMute} />
        </View>
      </PressableScale>
    </Animated.View>
  );
}

export function ReviewStep({ s, onJump, onLaunch, busy }: { s: WizardState; onJump: (i: number) => void; onLaunch: () => void; busy: boolean }) {
  const { settings, t } = useSettings();
  const pro = settings.role === 'pro';
  const v = s.vehicle;
  const vehicle = [v.make, v.model, v.year].filter(Boolean).join(' ');
  const codes = pro ? s.codes : [];
  const volts = pro && (s.battery.off || s.battery.on) ? t.batteryText(s.battery.off, s.battery.on) : '';
  const hasInput = !!(s.text.trim() || s.photo || s.audio || codes.length || s.lights.length);
  return (
    <View style={{ gap: spacing.s12 }}>
      <Tile icon="car-side" title={t.vehicle} onPress={() => onJump(0)} delay={0} ok={!!v.make}>
        <View style={styles.vehicleRow}>
          {v.make ? <BrandBadge make={v.make} size={38} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={type.bodyStrong} numberOfLines={1}>{vehicle || t.noVehicle}</Text>
            {v.mileage ? <Text style={type.small}>{v.mileage.toLocaleString('fr-FR')} km</Text> : null}
          </View>
        </View>
      </Tile>
      <Tile icon="message-text-outline" title={t.symptoms} onPress={() => onJump(1)} delay={70} ok={!!(s.text || codes.length)}>
        <Text style={type.small} numberOfLines={3}>{s.text || t.noText}</Text>
        {volts ? <Text style={[type.small, { color: colors.cyan }]}>{volts}</Text> : null}
        {codes.length || s.flashing ? (
          <View style={styles.wrap}>
            {codes.map((c) => <Text key={c} style={styles.code}>{c}</Text>)}
            {s.flashing ? <Text style={[styles.code, { color: colors.amber, borderColor: colors.amber }]}>⚡ {t.flashing}</Text> : null}
          </View>
        ) : null}
      </Tile>
      <Tile icon="car-light-alert" title={t.steps5[2]} onPress={() => onJump(2)} delay={140} ok={!!(s.photo || s.lights.length)}>
        {s.photo ? <Image source={{ uri: s.photo }} style={styles.thumb} contentFit="cover" transition={250} /> : null}
        {s.lights.length ? (
          <View style={styles.wrap}>
            {LIGHTS.filter((l) => s.lights.includes(l.id)).map((l) => <LightIcon key={l.id} id={l.id} colour={l.colour} size={30} />)}
          </View>
        ) : null}
        {!s.photo && !s.lights.length ? <Text style={type.small}>{t.noPhoto}</Text> : null}
      </Tile>
      <Tile icon="waveform" title={`${t.sound} · ${t.contexts[s.context as 'idle'] ?? ''}`} onPress={() => onJump(3)} delay={210} ok={!!s.audio}>
        {s.audio ? <Waveform data={s.levels} bars={36} height={30} color={colors.green} /> : <Text style={type.small}>{t.noSound}</Text>}
      </Tile>
      <Animated.View entering={FadeInDown.duration(420).delay(320).easing(EASE_OUT)} style={{ marginTop: spacing.sm, gap: spacing.sm }}>
        <SlideToStart label={busy ? t.sending : t.slideToStart} onComplete={onLaunch} disabled={!hasInput || busy} />
        {!hasInput ? <Text style={[type.small, { textAlign: 'center', color: colors.amber }]}>{t.needSomething}</Text> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12, padding: spacing.s12, borderRadius: radius.md, borderWidth: 1,
          backgroundColor: 'rgba(16,25,48,0.8)' },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  code: { fontFamily: fonts.display, fontSize: 12, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
          paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  vehicleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb: { width: '100%', height: 90, borderRadius: 10 },
});
