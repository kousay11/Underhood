// Ranked hypotheses as expandable cards: a gradient rank medal, the d1 support as a mini bar that fills on entry,
// and inside, the reasoning, evidence chips coloured by source type, the checks and the likely parts.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';

import type { Strings } from '../../lib/i18n';
import type { Hypothesis } from '../../lib/types';
import { colors, confidenceColors, CSS_EASE_OUT, fonts, radius, spacing, type } from '../../theme';
import { Accordion } from '../fx/Accordion';
import { Bars } from '../fx/Bars';

// evidence ids: V = photo, L = warning-light rule, S = manual excerpt, A = audio, D = fault code, M = message
export const EVIDENCE_COLORS: Record<string, string> = {
  V: colors.amber, L: '#FF8A3D', S: colors.cyan, A: colors.green, D: colors.blue, M: colors.violet,
};

export function EvidenceChip({ id, delay = 0 }: { id: string; delay?: number }) {
  const c = EVIDENCE_COLORS[id[0]] ?? colors.textDim;
  return (
    <Animated.View entering={ZoomIn.delay(delay).springify().damping(13)} style={[styles.ev, { borderColor: `${c}88`, backgroundColor: `${c}18` }]}>
      <Text style={[styles.evText, { color: c }]}>{id}</Text>
    </Animated.View>
  );
}

function Medal({ rank }: { rank: number }) {
  const g = rank === 1 ? [colors.cyan, colors.violet] : rank === 2 ? [colors.blue, colors.violet] : ['#3A4A72', '#232E4A'];
  return (
    <View style={[styles.medal, rank === 1 && { boxShadow: '0 0 16px rgba(61,224,255,0.55)' }]}>
      <LinearGradient colors={g as [string, string]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Text style={styles.medalText}>{rank}</Text>
    </View>
  );
}

function Mini({ value, color }: { value: number; color: string }) {
  return (
    <View style={styles.miniTrack}>
      <Animated.View style={[styles.miniFill, { backgroundColor: color, transform: [{ scaleX: value }],
        animationName: { from: { transform: [{ scaleX: 0 }] }, to: { transform: [{ scaleX: value }] } },
        animationDuration: 900, animationDelay: 300, animationFillMode: 'both', animationTimingFunction: CSS_EASE_OUT }]} />
    </View>
  );
}

export function Hypotheses({ items, t }: { items: Hypothesis[]; t: Strings }) {
  return (
    <View style={{ gap: spacing.sm }}>
      {items.map((h, i) => {
        const c = confidenceColors[h.confidence];
        return (
          <Animated.View key={h.rank} entering={FadeInDown.delay(i * 90).duration(380)}>
            <Accordion initiallyOpen={i === 0} accent={c} header={
              <View style={styles.head}>
                <Medal rank={h.rank} />
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={[type.bodyStrong, { fontSize: 14.5, lineHeight: 20 }]} numberOfLines={3}>{h.cause}</Text>
                  <View style={styles.meta}>
                    <View style={[styles.conf, { borderColor: `${c}88` }]}>
                      <Text style={[styles.confText, { color: c }]}>{t.confidence[h.confidence]}</Text>
                    </View>
                    {typeof h.support === 'number' ? <Mini value={h.support} color={c} /> : null}
                    {h.system ? <Text style={type.tiny} numberOfLines={1}>{h.system}</Text> : null}
                  </View>
                </View>
              </View>
            }>
              {h.reasoning ? <Text style={[type.small, { color: colors.text }]}>{h.reasoning}</Text> : null}
              {h.evidence.length ? (
                <View style={styles.row}>
                  <Text style={type.tiny}>{t.evidence}</Text>
                  {h.evidence.map((e, k) => <EvidenceChip key={e} id={e} delay={80 + k * 50} />)}
                </View>
              ) : null}
              {typeof h.support === 'number' ? <Bars delay={150} thickness={6} items={[{ label: t.support, value: h.support, color: c, icon: 'scale-balance' }]} /> : null}
              {h.checks?.length ? (
                <View style={{ gap: 6 }}>
                  <Text style={type.label}>{t.checks}</Text>
                  {h.checks.map((x, k) => (
                    <Animated.View key={k} entering={FadeInDown.delay(120 + k * 50).duration(300)} style={styles.check}>
                      <MaterialCommunityIcons name="wrench-outline" size={14} color={colors.cyan} />
                      <Text style={[type.small, { flex: 1, color: colors.text }]}>{x}</Text>
                    </Animated.View>
                  ))}
                </View>
              ) : null}
              {h.parts?.length ? (
                <View style={styles.row}>
                  <Text style={type.tiny}>{t.parts}</Text>
                  {h.parts.map((x, k) => (
                    <Animated.View key={x} entering={ZoomIn.delay(150 + k * 60).springify().damping(13)} style={styles.part}>
                      <MaterialCommunityIcons name="cog-outline" size={12} color={colors.textDim} />
                      <Text style={styles.partText}>{x}</Text>
                    </Animated.View>
                  ))}
                </View>
              ) : null}
            </Accordion>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  medal: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  medalText: { fontFamily: fonts.display, fontSize: 16, color: colors.white },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  conf: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 1 },
  confText: { fontFamily: fonts.mono, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.4 },
  miniTrack: { width: 54, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  miniFill: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, transformOrigin: 'left', borderRadius: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  ev: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  evText: { fontFamily: fonts.display, fontSize: 11 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  part: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 3,
          backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: colors.border },
  partText: { fontFamily: fonts.bodyMedium, fontSize: 11.5, color: colors.text },
});
