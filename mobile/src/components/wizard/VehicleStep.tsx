// Step 1 · vehicle: brand picker (every catalog brand with its logo, live search), model chips cascading in,
// year wheel, mileage odometer, fuel chips.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { api } from '../../lib/api';
import type { IconName } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { Chip } from '../fx/Chip';
import { GlassCard } from '../fx/GlassCard';
import { Odometer } from '../fx/Odometer';
import { BrandPicker } from './BrandPicker';
import type { StepProps } from './types';
import { YearWheel } from './YearWheel';

const FUEL_ICONS: Record<string, IconName> = { petrol: 'gas-station', diesel: 'barrel', hybrid: 'leaf', electric: 'lightning-bolt', lpg: 'propane-tank' };
const CHIP_LAYOUT = LinearTransition.duration(220);

export function VehicleStep({ s, set }: StepProps) {
  const { settings, t } = useSettings();
  const v = s.vehicle;
  const [makes, setMakes] = useState<{ key: string; name: string }[]>([]);
  const [modelsOf, setModelsOf] = useState<{ make: string; list: { key: string; name: string; years: number[] }[] }>({ make: '', list: [] });
  const [customModel, setCustomModel] = useState(false);

  useEffect(() => { api.makes(settings).then(setMakes).catch(() => setMakes([])); }, [settings]);
  useEffect(() => {
    const make = v.make;
    if (!make) return;
    api.models(settings, make).then((list) => setModelsOf({ make, list })).catch(() => setModelsOf({ make, list: [] }));
  }, [settings, v.make]);
  const models = v.make && modelsOf.make === v.make ? modelsOf.list : [];

  const setV = (patch: Partial<typeof v>) => set({ vehicle: { ...v, ...patch } });
  const km = v.mileage ?? 0;

  return (
    <View style={{ gap: spacing.md }}>
      <GlassCard title={t.brand} delay={0} glowColor={v.make ? colors.cyan : undefined}>
        <BrandPicker value={v.make} catalog={makes.map((m) => m.name)}
                     onChange={(make) => { setV({ make, model: undefined }); setCustomModel(false); }} />
      </GlassCard>

      {v.make ? (
        <GlassCard title={`${t.model} · ${v.make}`} delay={60}>
          <View style={styles.wrap}>
            {models.slice(0, 24).map((m, i) => (
              <Animated.View key={m.key} entering={FadeInDown.duration(260).delay(i * 25)} layout={CHIP_LAYOUT}>
                <Chip label={m.name} size="sm" selected={!customModel && v.model === m.name}
                      onPress={() => { setCustomModel(false); setV({ model: m.name }); }} />
              </Animated.View>
            ))}
            <Chip label={t.otherModel} size="sm" icon="pencil-outline" selected={customModel} onPress={() => setCustomModel(true)} />
          </View>
          {customModel ? (
            <Animated.View entering={FadeInDown.duration(220)}>
              <TextInput value={v.model ?? ''} onChangeText={(m) => setV({ model: m })} placeholder="208, Picanto, Clio…"
                         placeholderTextColor={colors.textMute} style={styles.input} autoFocus />
            </Animated.View>
          ) : null}
        </GlassCard>
      ) : null}

      <GlassCard title={t.year} delay={120}>
        <YearWheel value={v.year} onChange={(y) => setV({ year: y })} />
      </GlassCard>

      <GlassCard title={t.mileage} delay={180}>
        <View style={styles.kmRow}>
          <View style={styles.odo}>
            <Odometer value={km} size={26} suffix="km" font={fonts.display} />
          </View>
          <TextInput value={v.mileage ? String(v.mileage) : ''} keyboardType="number-pad" placeholder="85000" maxLength={7}
                     placeholderTextColor={colors.textMute} style={[styles.input, { flex: 1 }]}
                     onChangeText={(x) => setV({ mileage: x.replace(/\D/g, '') ? Number(x.replace(/\D/g, '')) : undefined })} />
        </View>
        <Text style={type.label}>{t.fuel}</Text>
        <View style={styles.wrap}>
          {(Object.keys(t.fuels) as (keyof typeof t.fuels)[]).map((k) => (
            <Chip key={k} label={t.fuels[k]} icon={FUEL_ICONS[k]} size="sm" selected={v.fuel === k}
                  onPress={() => setV({ fuel: v.fuel === k ? undefined : k })} />
          ))}
        </View>
      </GlassCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { paddingHorizontal: 12, paddingVertical: 11, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.05)',
           borderWidth: 1, borderColor: colors.border, fontFamily: fonts.body, fontSize: 15, color: colors.text },
  kmRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  odo: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1,
         borderColor: 'rgba(61,224,255,0.35)', boxShadow: 'inset 0 0 12px rgba(61,224,255,0.2)' },
});
