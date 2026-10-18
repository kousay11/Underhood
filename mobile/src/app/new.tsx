// New diagnosis: a five-step wizard. Steps slide in from the side they come from; the step bar fills as you go.
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type ScrollView } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, useAnimatedRef } from 'react-native-reanimated';

import { IconButton } from '../components/fx/IconButton';
import { NeonButton } from '../components/fx/NeonButton';
import { Screen } from '../components/fx/Screen';
import { Stepper } from '../components/fx/Stepper';
import { TopBar } from '../components/fx/TopBar';
import { useToast } from '../components/fx/Toast';
import { PhotoStep } from '../components/wizard/PhotoStep';
import { ReviewStep } from '../components/wizard/ReviewStep';
import { SoundStep } from '../components/wizard/SoundStep';
import { SymptomsStep } from '../components/wizard/SymptomsStep';
import type { WizardState } from '../components/wizard/types';
import { VehicleStep } from '../components/wizard/VehicleStep';
import { api } from '../lib/api';
import { setDraft } from '../lib/draft';
import { haptic } from '../lib/haptics';
import { useSettings } from '../lib/settings-context';
import type { DiagnoseRequest } from '../lib/types';
import { spacing } from '../theme';

const INITIAL: WizardState = {
  vehicle: {}, text: '', codes: [], flashing: false, photo: null, audio: null, levels: [], context: 'idle', lights: [],
  battery: { off: '', on: '' },
};

export default function NewDiagnosis() {
  const { settings, t } = useSettings();
  const toast = useToast();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [s, setS] = useState<WizardState>(INITIAL);
  const [busy, setBusy] = useState(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const set = (patch: Partial<WizardState>) => setS((prev) => ({ ...prev, ...patch }));
  const last = t.steps5.length - 1;

  const go = (n: number) => {
    if (n < 0) { router.back(); return; }
    setDir(n > i ? 1 : -1);
    setI(Math.min(last, n));
    haptic.select();
  };
  useEffect(() => { (scrollRef.current as unknown as ScrollView | null)?.scrollTo({ y: 0, animated: false }); }, [i, scrollRef]);

  const launch = async () => {
    const pro = settings.role === 'pro';
    // workshop measurements travel in the message, where the agents read them as facts reported by the mechanic
    const volts = pro && (s.battery.off || s.battery.on) ? t.batteryText(s.battery.off, s.battery.on) : '';
    const request: DiagnoseRequest = {
      text: [s.text.trim(), volts].filter(Boolean).join(' '), vehicle: s.vehicle, dtc_codes: pro ? s.codes : [],
      audio_context: s.audio ? s.context : 'unknown', lights_flashing: s.flashing, lights_selected: s.lights,
      ui_language: settings.language, allow_incomplete: false,
    };
    setBusy(true);
    try {
      const { id } = await api.createDiagnosis(settings, request, s.photo, s.audio);
      setDraft({ request, photoUri: s.photo, audioUri: s.audio, levels: s.levels });
      router.replace({ pathname: '/progress/[id]', params: { id } });
    } catch (e) {
      toast.show(`${t.unreachable} · ${String(e).slice(0, 80)}`, 'error');
      setBusy(false);
    }
  };

  const entering = useMemo(() => (dir > 0 ? FadeInRight : FadeInLeft).duration(340), [dir]);
  const step = [
    <VehicleStep key="v" s={s} set={set} />,
    <SymptomsStep key="s" s={s} set={set} />,
    <PhotoStep key="p" s={s} set={set} />,
    <SoundStep key="a" s={s} set={set} />,
    <ReviewStep key="r" s={s} onJump={go} onLaunch={launch} busy={busy} />,
  ][i];

  return (
    <Screen
      scrollRef={scrollRef}
      keyboardShouldPersistTaps="handled"
      header={
        <View style={styles.header}>
          <TopBar title={t.newDiagnosis}
                  left={<IconButton icon={i === 0 ? 'close' : 'arrow-left'} label={t.back} onPress={() => go(i - 1)} size={40} />} />
          <Stepper steps={t.steps5} index={i} />
        </View>
      }
      footer={i < last ? (
        <View style={styles.footer}>
          <NeonButton label={t.next} icon="arrow-right" onPress={() => go(i + 1)} style={{ flex: 1 }} />
        </View>
      ) : undefined}>
      <Animated.View key={i} entering={entering}>{step}</Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.s12, paddingBottom: spacing.sm },
  footer: { flexDirection: 'row', gap: spacing.sm },
});
