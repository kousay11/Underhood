// Step 4 · engine sound (audio preview): situation tiles, a big record button with a 10 s countdown ring and
// expanding pulses, a live waveform driven by the microphone level, playback with a lit-up playhead, and the 9
// sounds the model knows.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import {
  AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing, FadeIn, FadeInDown, useReducedMotion, useSharedValue, withTiming, ZoomIn,
} from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { SOUNDS, type IconName } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import type { AudioContext } from '../../lib/types';
import { colors, CSS_EASE_OUT, fonts, gradients, radius, spacing, type } from '../../theme';
import { Chip } from '../fx/Chip';
import { GlassCard } from '../fx/GlassCard';
import { NeonButton } from '../fx/NeonButton';
import { PressableScale } from '../fx/PressableScale';
import { Ring } from '../fx/Ring';
import { useToast } from '../fx/Toast';
import { Waveform } from '../fx/Waveform';
import type { StepProps } from './types';

const SECONDS = 10;
const CONTEXTS: { key: AudioContext; icon: IconName }[] = [
  { key: 'idle', icon: 'engine-outline' }, { key: 'startup', icon: 'key-variant' }, { key: 'braking', icon: 'car-brake-hold' },
];

function level(db: number | undefined, t: number) {
  if (typeof db === 'number' && Number.isFinite(db)) return Math.max(0.04, Math.min(1, (db + 55) / 55));
  // no metering on this platform (web): a believable engine-like flutter so the UI still breathes
  return 0.35 + 0.35 * Math.abs(Math.sin(t / 90)) * (0.6 + 0.4 * Math.random());
}

function fmt(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `0:${String(s).padStart(2, '0')}`;
}

function Player({ uri, levels }: { uri: string; levels: number[] }) {
  const { t } = useSettings();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const p = useSharedValue(0);
  useEffect(() => {
    const d = status.duration || SECONDS;
    if (status.playing) p.set(withTiming(1, { duration: Math.max(0, (d - status.currentTime) * 1000), easing: Easing.linear }));
    else p.set(d ? status.currentTime / d : 0);
    if (status.didJustFinish) { p.set(0); player.seekTo(0); }
  }, [status.playing, status.didJustFinish]);   // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { haptic.tap(); if (status.playing) player.pause(); else player.play(); };
  return (
    <Animated.View entering={FadeInDown.duration(320)} style={styles.player}>
      <PressableScale onPress={toggle} radius={26} glowColor={colors.green} scale={0.9} accessibilityLabel={status.playing ? t.pause : t.play}>
        <View style={styles.playBtn}>
          <Animated.View key={status.playing ? 'p' : 'l'} entering={ZoomIn.duration(180)}>
            <MaterialCommunityIcons name={status.playing ? 'pause' : 'play'} size={26} color={colors.bg0} />
          </Animated.View>
        </View>
      </PressableScale>
      <View style={{ flex: 1, gap: 6 }}>
        <Waveform data={levels} progress={p} height={44} bars={40} color={colors.green} />
        <Text style={type.tiny}>{fmt(status.currentTime)} / {fmt(status.duration || SECONDS)}</Text>
      </View>
    </Animated.View>
  );
}

export function SoundStep({ s, set }: StepProps) {
  const { t, settings } = useSettings();
  const toast = useToast();
  const reduced = useReducedMotion();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 100);
  const [live, setLive] = useState<number[]>([]);
  const all = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!state.isRecording) return;
    const iv = setInterval(() => {
      const st = recorder.getStatus();
      const l = level(st.metering, st.durationMillis);
      all.current.push(l);
      setLive((xs) => [...xs.slice(-47), l]);
    }, 100);
    return () => clearInterval(iv);
  }, [state.isRecording, recorder]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const stop = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await recorder.stop();
    haptic.success();
    set({ audio: recorder.uri ?? null, levels: [...all.current] });
  };
  // pick an existing recording from the file library (web: the file dialog gives a blob: URI, which the
  // upload path in api.ts already handles)
  const upload = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*' });
    if (r.canceled || !r.assets.length) return;
    haptic.success();
    set({ audio: r.assets[0].uri, levels: [] });
  };
  const start = async () => {
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) { toast.show(t.micDenied, 'error'); return; }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    all.current = [];
    setLive([]);
    set({ audio: null, levels: [] });
    haptic.thud();
    await recorder.prepareToRecordAsync();
    recorder.record();
    timer.current = setTimeout(stop, SECONDS * 1000);
  };

  const rec = state.isRecording;
  const progress = Math.min(1, (state.durationMillis ?? 0) / (SECONDS * 1000));
  const left = Math.ceil(SECONDS - (state.durationMillis ?? 0) / 1000);

  return (
    <View style={{ gap: spacing.md }}>
      <GlassCard title={t.sound} delay={0} glowColor={rec ? colors.red : s.audio ? colors.green : undefined}>
        <Text style={type.small}>{t.soundHint}</Text>
        <View style={styles.contexts}>
          {CONTEXTS.map((c, i) => {
            const on = s.context === c.key;
            return (
              <Animated.View key={c.key} entering={FadeInDown.delay(80 + i * 60).duration(320)} style={{ flex: 1 }}>
                <PressableScale onPress={() => set({ context: c.key })} feedback="select" glowColor={colors.green} radius={radius.md}
                                accessibilityState={{ selected: on }} accessibilityLabel={t.contexts[c.key as 'idle']}>
                  <Animated.View style={[styles.ctx, {
                    borderColor: on ? colors.green : colors.border, backgroundColor: on ? 'rgba(43,227,160,0.12)' : 'rgba(255,255,255,0.03)',
                    transitionProperty: ['borderColor', 'backgroundColor'], transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT }]}>
                    <MaterialCommunityIcons name={c.icon} size={24} color={on ? colors.green : colors.textDim} />
                    <Text style={[styles.ctxText, on && { color: colors.text }]}>{t.contexts[c.key as 'idle']}</Text>
                  </Animated.View>
                </PressableScale>
              </Animated.View>
            );
          })}
        </View>

        <View style={styles.recArea}>
          {rec && !reduced ? [0, 1].map((k) => (
            <Animated.View key={k} pointerEvents="none" style={[styles.pulse, {
              animationName: { from: { transform: [{ scale: 1 }], opacity: 0.55 }, to: { transform: [{ scale: 1.9 }], opacity: 0 } },
              animationDuration: 1500, animationDelay: k * 750, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out' }]} />
          )) : null}
          <Ring progress={rec ? progress : s.audio ? 1 : 0} size={150} stroke={6} duration={rec ? 140 : 600} linear={rec}
                colorsFrom={rec ? [colors.red, colors.amber] : [colors.green, colors.cyan]}>
            <Pressable onPress={rec ? stop : start} accessibilityRole="button" accessibilityLabel={rec ? t.stop : t.record}
                       style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
              <View style={[styles.recBtn, { boxShadow: `0 0 34px ${rec ? colors.red : colors.green}99` }]}>
                <LinearGradient colors={rec ? [...gradients.danger] : [...gradients.ok]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                                style={StyleSheet.absoluteFill} />
                <Animated.View key={rec ? 'stop' : 'mic'} entering={ZoomIn.duration(200)} style={{ alignItems: 'center' }}>
                  <MaterialCommunityIcons name={rec ? 'stop' : s.audio ? 'microphone-outline' : 'microphone'} size={40} color={colors.white} />
                  <Text style={styles.recLabel}>{rec ? `${left}s` : s.audio ? t.reRecord : t.record}</Text>
                </Animated.View>
              </View>
            </Pressable>
          </Ring>
        </View>

        {rec ? (
          <Animated.View entering={FadeIn.duration(200)}>
            <Waveform data={live.length ? live : [0.05]} bars={48} height={56} color={colors.red} live />
            <Text style={[type.label, { color: colors.red, textAlign: 'center', marginTop: 6 }]}>● {t.recording}</Text>
          </Animated.View>
        ) : s.audio ? (
          <Player key={s.audio} uri={s.audio} levels={s.levels.length ? s.levels : live} />
        ) : null}
        {!rec ? (
          <View style={styles.actionsRow}>
            <NeonButton label={t.uploadAudio} icon="file-upload-outline" size="md" variant="ghost" onPress={upload} />
            {s.audio ? (
              <NeonButton label={t.remove} icon="trash-can-outline" size="md" variant="ghost" onPress={() => set({ audio: null, levels: [] })} />
            ) : null}
          </View>
        ) : null}
      </GlassCard>

      <GlassCard title={t.soundKnows} delay={90}>
        <View style={styles.wrap}>
          {SOUNDS.map((x, i) => (
            <Animated.View key={x.id} entering={ZoomIn.delay(150 + i * 50).springify().damping(14)}>
              <Chip label={settings.language === 'fr' ? x.fr : x.en} icon={x.icon} size="sm" selected
                    color={x.normal ? colors.green : colors.amber} />
            </Animated.View>
          ))}
        </View>
      </GlassCard>
    </View>
  );
}

const styles = StyleSheet.create({
  contexts: { flexDirection: 'row', gap: spacing.sm },
  ctx: { alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1 },
  ctxText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textDim },
  recArea: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  pulse: { position: 'absolute', width: 132, height: 132, borderRadius: 66, borderWidth: 2, borderColor: colors.red },
  recBtn: { width: 122, height: 122, borderRadius: 61, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  recLabel: { fontFamily: fonts.displayMedium, fontSize: 13, color: colors.white, marginTop: 2 },
  player: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12, padding: 10, borderRadius: radius.md,
            backgroundColor: 'rgba(43,227,160,0.07)', borderWidth: 1, borderColor: 'rgba(43,227,160,0.35)' },
  playBtn: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.green },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionsRow: { flexDirection: 'row', gap: spacing.s12 },
});
