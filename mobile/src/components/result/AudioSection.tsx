// Audio, for the mechanic: the recording's spectrogram with a glowing playhead synced to playback (tap anywhere on it
// to seek), the envelope waveform lighting up as it plays, the 9-class grid with the ranking and the AST verdict.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import type { Strings } from '../../lib/i18n';
import { SOUNDS } from '../../lib/lights';
import type { AudioInfo } from '../../lib/types';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { GlassCard } from '../fx/GlassCard';
import { PressableScale } from '../fx/PressableScale';
import { StatusPill } from '../fx/StatusPill';
import { Waveform } from '../fx/Waveform';
import { AudioVerdict } from '../progress/LivePanels';
import { SoundGrid } from '../perception/SoundGrid';

function fmt(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `0:${String(s).padStart(2, '0')}`;
}

export function AudioSection({ audioUrl, spectrogramUrl, headers, audio, lang, t }: {
  audioUrl: string; spectrogramUrl: string; headers: Record<string, string>; audio: AudioInfo; lang: 'fr' | 'en'; t: Strings;
}) {
  const hasHeaders = Object.keys(headers).length > 0;
  const player = useAudioPlayer(hasHeaders ? { uri: audioUrl, headers } : audioUrl);
  const spectrogramSource = useMemo(() => (hasHeaders ? { uri: spectrogramUrl, headers } : { uri: spectrogramUrl }), [spectrogramUrl, headers, hasHeaders]);
  const status = useAudioPlayerStatus(player);
  const duration = status.duration || audio.duration || 10;
  const p = useSharedValue(0);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (status.playing) p.set(withTiming(1, { duration: Math.max(0, (duration - status.currentTime) * 1000), easing: Easing.linear }));
    else p.set(duration ? status.currentTime / duration : 0);
    if (status.didJustFinish) { p.set(0); player.seekTo(0); }
  }, [status.playing, status.didJustFinish]);   // eslint-disable-line react-hooks/exhaustive-deps
  const head = useAnimatedStyle(() => ({ transform: [{ translateX: p.get() * w }] }));
  const veil = useAnimatedStyle(() => ({ transform: [{ translateX: p.get() * w }] }));
  const toggle = () => { haptic.tap(); if (status.playing) player.pause(); else player.play(); };
  const seek = (x: number) => {
    if (!w) return;
    const f = Math.max(0, Math.min(1, x / w));
    haptic.select();
    player.seekTo(f * duration);
    p.set(f);
  };
  const normal = SOUNDS.find((s) => s.id === audio.label)?.normal;
  const c = audio.status === 'unavailable' || audio.status === 'error' || normal ? colors.green : colors.amber;
  const st = audio.status ?? '';
  return (
    <GlassCard title={t.audioSection} glowColor={c}
               right={<StatusPill label={t.soundStatus[st] ?? st} color={st === 'confident' ? colors.green : st === 'uncertain' ? colors.amber : colors.textDim}
                                  icon={st === 'confident' ? 'check' : 'help'} />}>
      {audio.has_spectrogram ? (
        <View style={{ gap: 4 }}>
          <Text style={type.label}>{t.spectrogram}</Text>
          <Pressable onPress={(e) => seek(e.nativeEvent.locationX)} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={styles.spec}
                     accessibilityRole="adjustable" accessibilityLabel={t.spectrogram}>
            <Image source={spectrogramSource} style={StyleSheet.absoluteFill} contentFit="fill" transition={500} />
            {/* the part not yet played sits under a veil that slides away with the playhead */}
            <Animated.View pointerEvents="none" style={[styles.veil, { width: w }, veil]} />
            <Animated.View pointerEvents="none" style={[styles.head, head]}>
              <View style={styles.knob} />
              <View style={styles.line} />
            </Animated.View>
            <Text style={[styles.axis, { top: 4 }]}>8 kHz</Text>
            <Text style={[styles.axis, { bottom: 4 }]}>60 Hz</Text>
          </Pressable>
          <View style={styles.time}>
            <Text style={type.tiny}>0 s</Text>
            <Text style={type.tiny}>{Math.round(audio.duration ?? duration)} s</Text>
          </View>
        </View>
      ) : null}
      <View style={styles.player}>
        <PressableScale onPress={toggle} radius={26} glowColor={c} scale={0.9} accessibilityLabel={status.playing ? t.pause : t.play}>
          <View style={[styles.playBtn, { backgroundColor: c }]}>
            <Animated.View key={status.playing ? 'p' : 'l'} entering={ZoomIn.duration(180)}>
              <MaterialCommunityIcons name={status.playing ? 'pause' : 'play'} size={26} color={colors.bg0} />
            </Animated.View>
          </View>
        </PressableScale>
        <View style={{ flex: 1, gap: 6 }}>
          <Waveform data={audio.envelope ?? []} progress={p} height={42} bars={48} color={c} stretch />
          <Text style={type.tiny}>{fmt(status.currentTime)} / {fmt(duration)}</Text>
        </View>
      </View>
      <Text style={type.label}>{t.topSounds}</Text>
      <SoundGrid listening={false} ranking={audio.top?.map((x) => x.label) ?? []} lang={lang} />
      <AudioVerdict audio={audio} lang={lang} t={t} delay={200} />
      {audio.flags?.length ? (
        <View style={styles.flags}>
          {audio.flags.map((f) => (
            <View key={f} style={styles.flag}>
              <MaterialCommunityIcons name="flag-outline" size={12} color={colors.amber} />
              <Text style={styles.flagText}>{f.replace(/_/g, ' ')}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  spec: { height: 150, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: colors.border },
  veil: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: 'rgba(4,6,12,0.45)' },
  head: { position: 'absolute', top: 0, bottom: 0, left: -6, width: 12, alignItems: 'center' },
  knob: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.white, boxShadow: `0 0 10px ${colors.cyan}` },
  line: { flex: 1, width: 2, backgroundColor: colors.white, boxShadow: `0 0 10px 2px ${colors.cyan}` },
  axis: { position: 'absolute', left: 6, fontFamily: fonts.mono, fontSize: 10, color: 'rgba(255,255,255,0.75)' },
  time: { flexDirection: 'row', justifyContent: 'space-between' },
  player: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  playBtn: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  flags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm,
          borderWidth: 1, borderColor: 'rgba(255,181,71,0.4)', backgroundColor: 'rgba(255,181,71,0.08)' },
  flagText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.amber },
});
