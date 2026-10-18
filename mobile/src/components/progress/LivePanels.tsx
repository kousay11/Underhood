// Live previews shown while the agents run. Each panel starts in a "working" state (scan beam, listening sweep,
// rippling class tiles, shimmering rows) and morphs into the agent's real output the moment it lands in job.partial.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image as RNImage, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInRight, LinearTransition, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { lightLabel, SOUNDS, soundIcon, soundLabel } from '../../lib/lights';
import type { Strings } from '../../lib/i18n';
import type { AudioInfo, JobPartial, VisionInfo } from '../../lib/types';
import { colors, confidenceColors, confidenceValue, fonts, radius, spacing, type, urgencyColors } from '../../theme';
import { Bars } from '../fx/Bars';
import { DetectionDetail, DetectionOverlay, type Detection } from '../fx/DetectionOverlay';
import { GlassCard } from '../fx/GlassCard';
import { LightIcon } from '../fx/LightIcon';
import { Odometer } from '../fx/Odometer';
import { Reveal } from '../fx/Reveal';
import { Ring } from '../fx/Ring';
import { Shimmer } from '../fx/Shimmer';
import { StatusPill } from '../fx/StatusPill';
import { TypingDots } from '../fx/TypingDots';
import { Waveform } from '../fx/Waveform';
import { LightStrip } from '../perception/LightStrip';
import { SoundGrid } from '../perception/SoundGrid';
import { Sweep } from '../perception/Sweep';

type Lang = 'fr' | 'en';
const LAYOUT = LinearTransition.duration(300);

function Working({ text, color }: { text: string; color: string }) {
  return (
    <View style={styles.working}>
      <TypingDots color={color} />
      <Text style={[type.small, { color }]}>{text}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------- vision
export function LiveVision({ localUri, serverUri, headers, vision, lang, t }: {
  localUri?: string | null; serverUri: string; headers: Record<string, string>; vision?: VisionInfo; lang: Lang; t: Strings;
}) {
  const [sel, setSel] = useState<Detection | null>(null);
  const [localSize, setLocalSize] = useState<number[] | null>(null);
  useEffect(() => {
    if (localUri) RNImage.getSize(localUri, (w, h) => setLocalSize([w, h]), () => {});
  }, [localUri]);
  const done = !!vision;
  const lights = vision?.lights ?? [];
  const red = lights.some((l) => l.colour === 'red');
  // once the detector has run, show the server's normalised photo: the boxes are in its pixel space
  const remote = done && vision.status !== 'error';
  const uri = remote ? serverUri : localUri;
  return (
    <GlassCard title={t.visionSection} delay={60} glowColor={done ? (red ? colors.red : lights.length ? colors.amber : undefined) : colors.amber}
               right={!done ? <StatusPill label="YOLO11" color={colors.amber} live />
                 : vision.status === 'error' ? <StatusPill label={t.error} color={colors.red} icon="alert" />
                 : <StatusPill label={`${lights.length} ${t.statLights}`} color={red ? colors.red : colors.amber} icon="check" />}>
      <Animated.View layout={LAYOUT} style={{ gap: spacing.s12 }}>
        {uri ? (
          <DetectionOverlay uri={uri} headers={remote ? headers : undefined} imageSize={vision?.image_size ?? localSize}
                            detections={lights} scanning={!done} lang={lang} onSelect={setSel} />
        ) : null}
        {sel ? <DetectionDetail key={`${sel.light_id}${sel.box?.join()}`} d={sel} lang={lang} /> : null}
        <LightStrip scanning={!done} found={lights} lang={lang} />
        {!done ? <Working text={t.scanningYolo} color={colors.amber} />
          : !lights.length ? (
            <Animated.View entering={FadeIn.duration(300)} style={styles.working}>
              <MaterialCommunityIcons name="eye-off-outline" size={16} color={colors.textDim} />
              <Text style={type.small}>{vision.status === 'error' ? t.error : t.noLights}</Text>
            </Animated.View>
          ) : null}
      </Animated.View>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------------------------- audio
function audioColor(a?: AudioInfo) {
  if (!a || a.status === 'unavailable' || a.status === 'error') return colors.green;
  return SOUNDS.find((s) => s.id === a.label)?.normal ? colors.green : colors.amber;
}

export function AudioVerdict({ audio, lang, t, delay = 0 }: { audio: AudioInfo; lang: Lang; t: Strings; delay?: number }) {
  const c = audioColor(audio);
  const meaning = lang === 'fr' ? audio.meaning_fr : audio.meaning_en;
  if (audio.status === 'unavailable' || audio.status === 'error') {
    return (
      <Animated.View entering={FadeInDown.delay(delay).duration(320)} style={styles.note}>
        <MaterialCommunityIcons name="robot-off-outline" size={18} color={colors.textDim} />
        <Text style={[type.small, { flex: 1 }]}>{t.soundStatus[audio.status] ?? audio.status}</Text>
      </Animated.View>
    );
  }
  return (
    <View style={{ gap: spacing.s12 }}>
      {audio.top?.length ? (
        <Bars delay={delay} items={audio.top.map((x, i) => ({
          label: soundLabel(x.label, lang), value: x.p, icon: soundIcon(x.label),
          color: i === 0 ? c : 'rgba(165,178,209,0.55)',
        }))} />
      ) : null}
      {meaning ? (
        <Animated.View entering={FadeInDown.delay(delay + 450).duration(360)} style={[styles.quote, { borderLeftColor: c }]}>
          <Reveal text={meaning} style={[type.body, { fontSize: 14 }]} delay={delay + 500} />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function LiveAudio({ levels, audio, lang, t }: { levels: number[]; audio?: AudioInfo; lang: Lang; t: Strings }) {
  const done = !!audio;
  const c = audioColor(audio);
  const env = audio?.envelope?.length ? audio.envelope : levels;
  const ranking = audio?.top?.map((x) => x.label) ?? [];
  const status = audio?.status ?? '';
  return (
    <GlassCard title={t.audioSection} delay={120} glowColor={done ? (c === colors.amber ? colors.amber : colors.green) : colors.green}
               right={!done ? <StatusPill label="AST" color={colors.green} live />
                 : <StatusPill label={t.soundStatus[status] ?? status} icon={status === 'confident' ? 'check' : 'help'}
                               color={status === 'confident' ? colors.green : status === 'uncertain' ? colors.amber : colors.textDim} />}>
      <Animated.View layout={LAYOUT} style={{ gap: spacing.md }}>
        <View style={styles.wave}>
          <Waveform key={done ? 'server' : 'local'} data={env.length ? env : FLAT} bars={56} height={60} color={c} stretch={!!audio?.envelope?.length} />
          {!done ? <Sweep color={colors.green} /> : null}
        </View>
        <SoundGrid listening={!done} ranking={ranking} lang={lang} />
        {!done ? <Working text={t.listeningAst} color={colors.green} /> : <AudioVerdict audio={audio} lang={lang} t={t} delay={250} />}
      </Animated.View>
    </GlassCard>
  );
}

const FLAT = Array.from({ length: 56 }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i / 3)));

// ---------------------------------------------------------------------------------------------- manuals (RAG)
function SearchOrbit() {
  const reduced = useReducedMotion();
  return (
    <View style={styles.orbit}>
      <MaterialCommunityIcons name="bookshelf" size={30} color={colors.cyan} />
      <Animated.View style={[{ position: 'absolute' }, !reduced && {
        animationName: {
          '0%': { transform: [{ translateX: 14 }, { translateY: -12 }] }, '25%': { transform: [{ translateX: 16 }, { translateY: 12 }] },
          '50%': { transform: [{ translateX: -14 }, { translateY: 14 }] }, '75%': { transform: [{ translateX: -16 }, { translateY: -10 }] },
          '100%': { transform: [{ translateX: 14 }, { translateY: -12 }] } },
        animationDuration: 2200, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' }]}>
        <MaterialCommunityIcons name="magnify" size={24} color={colors.white} style={{ textShadowColor: colors.cyan, textShadowRadius: 8 }} />
      </Animated.View>
    </View>
  );
}

export function LiveManuals({ retrieval, lang, t }: { retrieval?: JobPartial['retrieval']; lang: Lang; t: Strings }) {
  return (
    <GlassCard title={t.agents.rag[0]} delay={0} glowColor={colors.cyan}
               right={retrieval ? <StatusPill label={t.filters[retrieval.filter_used ?? 'none'] ?? retrieval.filter_used ?? ''} color={colors.cyan} icon="filter-variant" />
                 : <StatusPill label="bge-m3 + BM25" color={colors.cyan} live />}>
      {!retrieval ? (
        <View style={styles.searchRow}>
          <SearchOrbit />
          <View style={{ flex: 1, gap: 8 }}>
            <Working text={t.waitingRag} color={colors.cyan} />
            <Shimmer height={10} width="92%" />
            <Shimmer height={10} width="70%" />
            <Shimmer height={10} width="80%" />
          </View>
        </View>
      ) : (
        <View style={{ gap: spacing.s12 }}>
          <View style={styles.bigNumber}>
            <Odometer value={retrieval.n_sources} size={40} color={colors.cyan} />
            <Text style={[type.small, { flex: 1 }]}>{t.sourcesFound}</Text>
          </View>
          {retrieval.sources.map((h, i) => (
            <Animated.View key={`${h}${i}`} entering={FadeInRight.delay(200 + i * 110).duration(380)} style={styles.source}>
              <MaterialCommunityIcons name="book-open-variant" size={15} color={colors.cyan} />
              <Text style={[type.small, { flex: 1, color: colors.text }]} numberOfLines={2}>{h}</Text>
            </Animated.View>
          ))}
          {retrieval.dtc.length || retrieval.lights.length ? (
            <View style={styles.wrap}>
              {retrieval.dtc.map((d, i) => (
                <Animated.View key={d} entering={ZoomIn.delay(500 + i * 90).springify().damping(13)} style={styles.dtc}>
                  <Text style={styles.dtcText}>{d}</Text>
                </Animated.View>
              ))}
              {retrieval.lights.map((l, i) => (
                <Animated.View key={l.light_id} entering={ZoomIn.delay(600 + i * 90).springify().damping(13)}
                               style={[styles.dtc, { borderColor: urgencyColors[l.urgency]?.fg ?? colors.border }]}>
                  <LightIcon id={l.light_id} colour={l.urgency === 'stop' ? 'red' : 'amber'} size={18} />
                  <Text style={[styles.dtcText, { fontFamily: fonts.bodyMedium }]}>{lightLabel(l.light_id, lang)}</Text>
                </Animated.View>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------------------------- safety (critic)
export function LiveSafety({ critic, diagnosis, t }: { critic?: JobPartial['critic']; diagnosis?: JobPartial['diagnosis']; t: Strings }) {
  const reduced = useReducedMotion();
  const u = critic?.urgency ?? diagnosis?.urgency;
  const uc = u ? urgencyColors[u] : null;
  const conf = critic?.overall_confidence;
  return (
    <GlassCard title={t.agents.critic[0]} delay={0} glowColor={critic && uc ? uc.fg : colors.violet}
               right={critic ? <StatusPill label="d1" color={colors.violet} icon="check" /> : <StatusPill label="d1" color={colors.violet} live />}>
      <View style={styles.safety}>
        <Ring progress={critic && conf ? confidenceValue[conf] : undefined} size={78} stroke={6}
              colorsFrom={critic && conf ? [confidenceColors[conf], colors.violet] : [colors.violet, 'rgba(0,0,0,0)']}>
          <MaterialCommunityIcons name={critic ? 'shield-check' : 'shield-search'} size={28} color={critic ? colors.white : colors.violet} />
        </Ring>
        <View style={{ flex: 1, gap: 6 }}>
          {diagnosis ? (
            <View style={styles.bigNumber}>
              <Odometer value={diagnosis.n_hypotheses} size={26} color={colors.text} />
              <Text style={type.small}>{t.hypothesesFound}</Text>
            </View>
          ) : null}
          {critic && u && uc ? (
            <Animated.View entering={ZoomIn.springify().damping(12)}
                           style={[styles.urgency, { backgroundColor: uc.bg, borderColor: uc.fg, boxShadow: `0 0 18px ${uc.glow}` },
                                   u === 'stop' && !reduced && {
                                     animationName: { from: { opacity: 1 }, to: { opacity: 0.6 } }, animationDuration: 650,
                                     animationIterationCount: 'infinite', animationDirection: 'alternate' }]}>
              <MaterialCommunityIcons name={u === 'stop' ? 'octagon' : u === 'soon' ? 'alert' : 'eye-check-outline'} size={16} color={uc.fg} />
              <Text style={[styles.urgencyText, { color: uc.fg }]}>{t.urgencyNames[u]}</Text>
            </Animated.View>
          ) : <Working text={t.waitingSafety} color={colors.violet} />}
          {critic && conf ? <Text style={type.tiny}>{t.overall} · {t.confidence[conf]}</Text> : null}
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  working: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wave: { borderRadius: radius.md, overflow: 'hidden', paddingVertical: 6 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md,
          backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: colors.border },
  quote: { borderLeftWidth: 3, paddingLeft: 12, paddingVertical: 2 },
  orbit: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
           backgroundColor: 'rgba(61,224,255,0.08)', borderWidth: 1, borderColor: 'rgba(61,224,255,0.3)' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bigNumber: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  source: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.sm,
            backgroundColor: 'rgba(61,224,255,0.05)', borderLeftWidth: 2, borderLeftColor: colors.cyan },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dtc: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm,
         paddingHorizontal: 8, paddingVertical: 4, backgroundColor: 'rgba(255,255,255,0.04)' },
  dtcText: { fontFamily: fonts.display, fontSize: 12, color: colors.text },
  safety: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  urgency: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6,
             borderRadius: radius.full, borderWidth: 1 },
  urgencyText: { fontFamily: fonts.bodySemi, fontSize: 13 },
});
