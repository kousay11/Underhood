// Step 2 · symptoms: glowing text area, quick-symptom chips, flashing-light switch (with a live blinking demo).
// Workshop profile only: OBD fault codes that pop in as chips (an invalid code shakes the field) and battery voltage
// measurements read live on a meter. Drivers get plain-language chips and no codes (they have no scanner).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withSequence, withTiming, ZoomIn,
} from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { useSettings } from '../../lib/settings-context';
import { colors, CSS_EASE_OUT, fonts, radius, spacing, type } from '../../theme';
import { Chip } from '../fx/Chip';
import { GlassCard } from '../fx/GlassCard';
import { LightIcon } from '../fx/LightIcon';
import { NeonButton } from '../fx/NeonButton';
import { Toggle } from '../fx/Toggle';
import type { StepProps } from './types';

const DTC = /^[PBCU][0-3][0-9A-F]{3}$/;
const LAYOUT = LinearTransition.duration(220);

export function SymptomsStep({ s, set }: StepProps) {
  const { settings, t } = useSettings();
  const pro = settings.role === 'pro';
  const quick = pro ? t.quickPro : t.quick;
  const [focused, setFocused] = useState(false);
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  const toggleQuick = (q: string) => {
    const has = s.text.includes(q);
    set({ text: has ? s.text.replace(q, '').replace(/\s*[,.]\s*$/, '').replace(/^\s*[,.]\s*/, '').replace(/,\s*,/g, ',').trim()
                    : (s.text ? `${s.text.replace(/\s+$/, '')}, ${q.toLowerCase()}` : q) });
  };
  const addCode = () => {
    const c = code.trim().toUpperCase();
    if (!c) return;
    if (!DTC.test(c)) {
      setBad(true);
      haptic.error();
      shake.set(withSequence(...[10, -10, 8, -8, 4, 0].map((v) => withTiming(v, { duration: 50 }))));
      return;
    }
    setBad(false);
    haptic.tap();
    if (!s.codes.includes(c)) set({ codes: [...s.codes, c] });
    setCode('');
  };

  return (
    <View style={{ gap: spacing.md }}>
      <GlassCard title={t.symptoms} delay={0} right={<Text style={type.tiny}>{s.text.length}/500</Text>}>
        <Animated.View style={[styles.area, {
          borderColor: focused ? colors.cyan : colors.border,
          boxShadow: focused ? '0 0 22px rgba(61,224,255,0.35)' : 'none',
          transitionProperty: ['borderColor'], transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT,
        }]}>
          <TextInput value={s.text} onChangeText={(x) => set({ text: x.slice(0, 500) })} multiline placeholder={pro ? t.symptomsHintPro : t.symptomsHint}
                     placeholderTextColor={colors.textMute} style={styles.textarea} onFocus={() => setFocused(true)}
                     onBlur={() => setFocused(false)} />
        </Animated.View>
        <Text style={type.label}>{t.quickSymptoms}</Text>
        <View style={styles.wrap}>
          {quick.map((q) => (
            <Chip key={q} label={q} size="sm" selected={s.text.toLowerCase().includes(q.toLowerCase())} onPress={() => toggleQuick(q)} />
          ))}
        </View>
      </GlassCard>

      <GlassCard delay={70} glowColor={s.flashing ? colors.amber : undefined}>
        <View style={styles.flashRow}>
          <LightIcon id="engine_check" colour="amber" size={46} lit={s.flashing} blink={s.flashing} />
          <View style={{ flex: 1 }}>
            <Text style={type.bodyStrong}>{t.flashing}</Text>
            <Text style={type.small}>{t.flashingHint}</Text>
          </View>
          <Toggle value={s.flashing} onChange={(f) => set({ flashing: f })} label={t.flashing} />
        </View>
      </GlassCard>

      {pro ? (
      <GlassCard title={t.dtcPro} delay={140} right={<MaterialCommunityIcons name="usb-port" size={18} color={colors.amber} />}>
        <Animated.View style={[styles.codeRow, shakeStyle]}>
          <TextInput value={code} onChangeText={(x) => { setCode(x.toUpperCase()); setBad(false); }} onSubmitEditing={addCode}
                     autoCapitalize="characters" autoCorrect={false} placeholder="P0301" placeholderTextColor={colors.textMute}
                     style={[styles.codeInput, bad && { borderColor: colors.red }]} maxLength={5} returnKeyType="done" />
          <NeonButton label={t.add} icon="plus" size="md" onPress={addCode} />
        </Animated.View>
        <Text style={[type.small, bad && { color: colors.red }]}>{bad ? t.dtcInvalid : t.dtcHintPro}</Text>
        {s.codes.length ? (
          <View style={styles.wrap}>
            {s.codes.map((c) => (
              <Animated.View key={c} entering={ZoomIn.springify().damping(12)} exiting={FadeOut.duration(150)} layout={LAYOUT}
                             style={styles.code}>
                <MaterialCommunityIcons name="engine-outline" size={14} color={colors.amber} />
                <Text style={styles.codeText}>{c}</Text>
                <Pressable onPress={() => { haptic.select(); set({ codes: s.codes.filter((x) => x !== c) }); }} hitSlop={10}
                           accessibilityRole="button" accessibilityLabel={`${t.remove} ${c}`}>
                  <MaterialCommunityIcons name="close-circle" size={16} color={colors.textDim} />
                </Pressable>
              </Animated.View>
            ))}
          </View>
        ) : null}
      </GlassCard>
      ) : null}

      {pro ? (
        <GlassCard title={t.measures} delay={210} right={<MaterialCommunityIcons name="flash-triangle-outline" size={18} color={colors.cyan} />}>
          <Text style={type.small}>{t.measuresHint}</Text>
          <Volt label={t.batteryOff} value={s.battery.off} mode="off" onChange={(off) => set({ battery: { ...s.battery, off } })} />
          <Volt label={t.batteryOn} value={s.battery.on} mode="on" onChange={(on) => set({ battery: { ...s.battery, on } })} />
        </GlassCard>
      ) : null}
    </View>
  );
}

// battery voltage: a field plus a meter whose needle glides to the value and whose colour says what it means
const VMIN = 10.5;
const VMAX = 15.5;
function verdict(v: number, mode: 'off' | 'on'): [string, string] {
  if (mode === 'off') return v >= 12.4 ? [colors.green, 'offok'] : v >= 12.0 ? [colors.amber, 'offlow'] : [colors.red, 'offbad'];
  return v >= 13.5 && v <= 14.8 ? [colors.green, 'onok'] : v > 14.8 ? [colors.amber, 'onhigh'] : [colors.red, 'onbad'];
}

function Volt({ label, value, mode, onChange }: { label: string; value: string; mode: 'off' | 'on'; onChange: (v: string) => void }) {
  const { t } = useSettings();
  const [w, setW] = useState(0);
  const v = Number(value.replace(',', '.'));
  const has = value !== '' && Number.isFinite(v) && v > 0;
  const f = has ? Math.max(0, Math.min(1, (v - VMIN) / (VMAX - VMIN))) : 0;
  const [c, key] = has ? verdict(v, mode) : [colors.textMute, ''];
  const okFrom = ((mode === 'off' ? 12.4 : 13.5) - VMIN) / (VMAX - VMIN);
  const okTo = ((mode === 'off' ? 13.2 : 14.8) - VMIN) / (VMAX - VMIN);
  return (
    <View style={styles.volt}>
      <View style={styles.voltRow}>
        <Text style={[type.bodyStrong, { flex: 1 }]}>{label}</Text>
        <TextInput value={value} onChangeText={(x) => onChange(x.replace(/[^0-9.,]/g, '').slice(0, 5))} keyboardType="decimal-pad"
                   placeholder={mode === 'off' ? '12.6' : '14.1'} placeholderTextColor={colors.textMute}
                   style={[styles.voltInput, { borderColor: has ? c : colors.border }]} />
        <Text style={styles.voltUnit}>V</Text>
      </View>
      <View style={styles.meter} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <View style={[styles.okZone, { left: `${okFrom * 100}%`, width: `${(okTo - okFrom) * 100}%` }]} />
        <Animated.View style={[styles.needle, { backgroundColor: c, boxShadow: `0 0 10px ${c}`, opacity: has ? 1 : 0.3,
          transform: [{ translateX: f * Math.max(0, w - 4) }],
          transitionProperty: ['transform', 'backgroundColor', 'opacity'], transitionDuration: 420, transitionTimingFunction: CSS_EASE_OUT }]} />
      </View>
      {key ? <Animated.Text key={key} entering={FadeIn.duration(220)} style={[styles.verdict, { color: c }]}>{t.voltVerdict[key]}</Animated.Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { borderRadius: radius.md, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.25)' },
  textarea: { minHeight: 110, padding: 12, fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.text, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flashRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  codeInput: { flex: 1, minWidth: 0, height: 46, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
               backgroundColor: 'rgba(255,255,255,0.05)', fontFamily: fonts.display, fontSize: 18, letterSpacing: 3, color: colors.text },
  code: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.full,
          backgroundColor: 'rgba(255,181,71,0.12)', borderWidth: 1, borderColor: 'rgba(255,181,71,0.5)' },
  volt: { gap: 8, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, backgroundColor: 'rgba(0,0,0,0.2)' },
  voltRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  voltInput: { width: 74, height: 40, paddingHorizontal: 10, borderRadius: radius.sm, borderWidth: 1, textAlign: 'right',
               backgroundColor: 'rgba(255,255,255,0.05)', fontFamily: fonts.display, fontSize: 16, color: colors.text },
  voltUnit: { fontFamily: fonts.display, fontSize: 14, color: colors.textDim },
  meter: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  verdict: { fontFamily: fonts.bodySemi, fontSize: 12 },
  okZone: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(43,227,160,0.25)' },
  needle: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 4, borderRadius: 2 },
  codeText: { fontFamily: fonts.display, fontSize: 14, letterSpacing: 1.5, color: colors.text },
});
