// The rest of the mechanic's view: fault-code cards, parts and labour with rolling ranges, a swipeable carousel of
// manual sources and the quality check (critic verdict, model vs rules per step, time per agent).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInRight, ZoomIn } from 'react-native-reanimated';

import { AGENT, NODES } from '../../lib/agents';
import type { Strings } from '../../lib/i18n';
import type { DiagnosisResult, WorkOrder } from '../../lib/types';
import { colors, fonts, radius, spacing, type } from '../../theme';
import { Bars } from '../fx/Bars';
import { GlassCard } from '../fx/GlassCard';
import { Odometer } from '../fx/Odometer';
import { PressableScale } from '../fx/PressableScale';
import { StatusPill } from '../fx/StatusPill';

function Range({ v, suffix, decimals = 0, color }: { v: number[]; suffix: string; decimals?: number; color: string }) {
  return (
    <View style={styles.range}>
      <Odometer value={v[0]} size={24} decimals={decimals} color={color} delay={200} />
      <Text style={[styles.dash, { color }]}>–</Text>
      <Odometer value={v[1] ?? v[0]} size={24} decimals={decimals} color={color} suffix={suffix} delay={350} />
    </View>
  );
}

export function DtcCards({ dtc, t }: { dtc: WorkOrder['dtc']; t: Strings }) {
  if (!dtc.length) return null;
  return (
    <GlassCard title={t.dtcFamilies} glowColor={colors.blue}>
      {dtc.map((d, i) => {
        const fam = d.family ?? {};
        const parts = [fam.system_fr ?? fam.system, fam.subsystem_fr ?? fam.subsystem, fam.scope, fam.group].filter(Boolean) as string[];
        return (
          <Animated.View key={d.code} entering={FadeInRight.delay(i * 100).duration(380)} style={styles.dtc}>
            <View style={styles.dtcHead}>
              <View style={styles.codeBox}>
                <Text style={styles.code}>{d.code}</Text>
              </View>
              <Text style={[type.bodyStrong, { flex: 1, fontSize: 14 }]} numberOfLines={3}>{d.title ?? '—'}</Text>
              {d.found === false ? <StatusPill label="?" color={colors.amber} icon="help" /> : null}
            </View>
            {parts.length ? (
              <View style={styles.wrap}>
                {parts.map((x, k) => (
                  <Animated.View key={x} entering={ZoomIn.delay(150 + k * 60).springify().damping(13)} style={styles.fam}>
                    <Text style={styles.famText}>{x}</Text>
                  </Animated.View>
                ))}
              </View>
            ) : null}
            {d.repair?.estimated_hours || d.repair?.estimated_cost_eur ? (
              <View style={styles.repair}>
                {d.repair.estimated_hours ? <Range v={d.repair.estimated_hours} suffix="h" decimals={1} color={colors.cyan} /> : null}
                {d.repair.estimated_cost_eur ? <Range v={d.repair.estimated_cost_eur} suffix="€" color={colors.green} /> : null}
              </View>
            ) : null}
          </Animated.View>
        );
      })}
    </GlassCard>
  );
}

export function PartsLabour({ pl, t }: { pl: WorkOrder['parts_and_labour']; t: Strings }) {
  return (
    <GlassCard title={t.partsLabour}>
      {pl.parts.length ? (
        <View style={styles.wrap}>
          {pl.parts.map((x, k) => (
            <Animated.View key={x} entering={ZoomIn.delay(100 + k * 70).springify().damping(12)} style={styles.part}>
              <MaterialCommunityIcons name="cog" size={14} color={colors.cyan} />
              <Text style={styles.partText}>{x}</Text>
            </Animated.View>
          ))}
        </View>
      ) : <Text style={type.small}>{t.noParts}</Text>}
      {pl.labour_hours || pl.cost_eur ? (
        <View style={styles.repair}>
          {pl.labour_hours ? (
            <View style={{ gap: 2 }}>
              <Text style={type.tiny}>{t.labour}</Text>
              <Range v={pl.labour_hours} suffix="h" decimals={1} color={colors.cyan} />
            </View>
          ) : null}
          {pl.cost_eur ? (
            <View style={{ gap: 2 }}>
              <Text style={type.tiny}>{t.cost}</Text>
              <Range v={pl.cost_eur} suffix="€" color={colors.green} />
            </View>
          ) : null}
        </View>
      ) : null}
      {pl.basis ? <Text style={type.tiny}>{pl.basis}</Text> : null}
    </GlassCard>
  );
}

export function SourcesCarousel({ sources, t }: { sources: WorkOrder['sources']; t: Strings }) {
  if (!sources.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.label, { paddingHorizontal: 4 }]}>{t.sources} · {sources.length}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={252} decelerationRate="fast"
                  contentContainerStyle={{ gap: 12, paddingRight: 24, paddingVertical: 6 }}>
        {sources.map((s, i) => (
          <Animated.View key={s.ref} entering={FadeInRight.delay(i * 80).duration(420)}>
            <PressableScale onPress={() => s.url && Linking.openURL(s.url)} disabled={!s.url} radius={radius.lg}
                            glowColor={s.cited ? colors.cyan : colors.blue} scale={0.97} accessibilityLabel={`${s.ref} ${s.title}`}>
              <View style={[styles.src, s.cited && { borderColor: 'rgba(61,224,255,0.5)' }]}>
                <View style={styles.srcHead}>
                  <View style={[styles.ref, s.cited && { backgroundColor: colors.cyan }]}>
                    <Text style={[styles.refText, s.cited && { color: colors.bg0 }]}>{s.ref}</Text>
                  </View>
                  {s.cited ? (
                    <View style={styles.cited}>
                      <MaterialCommunityIcons name="star-four-points" size={12} color={colors.cyan} />
                      <Text style={[styles.citedText]}>{t.cited}</Text>
                    </View>
                  ) : null}
                  <View style={{ flex: 1 }} />
                  {s.page ? <Text style={styles.page}>{t.page} {s.page}</Text> : null}
                </View>
                <Text style={[type.bodyStrong, { fontSize: 13.5, lineHeight: 18 }]} numberOfLines={4}>{s.title}</Text>
                <View style={{ flex: 1 }} />
                <View style={styles.srcFoot}>
                  <Text style={type.tiny} numberOfLines={1}>{t.filters[s.filter_level ?? ''] ?? s.filter_level}</Text>
                  {s.url ? <MaterialCommunityIcons name="open-in-new" size={15} color={colors.textDim} /> : null}
                </View>
              </View>
            </PressableScale>
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  );
}

export function QualityCard({ result, wo, t }: { result: DiagnosisResult; wo: WorkOrder; t: Strings }) {
  const timings = result.timings ?? {};
  const max = Math.max(0.1, ...Object.values(timings));
  const verified = wo.critic.status === 'verified';
  const llm = Object.entries(result.llm_used ?? {});
  return (
    <GlassCard title={t.qualityCheck} glowColor={colors.violet}
               right={<StatusPill label={t.criticStatus[wo.critic.status] ?? wo.critic.status} color={verified ? colors.green : colors.amber} icon={verified ? 'shield-check' : 'shield-edit'} />}>
      <View style={styles.wrap}>
        <StatusPill label={`d1 · ${wo.critic.decision_backend ?? '—'}`} color={colors.violet} icon="scale-balance" />
        {llm.map(([k, used], i) => (
          <Animated.View key={k} entering={ZoomIn.delay(100 + i * 50).springify().damping(13)}
                         style={[styles.llm, { borderColor: used ? 'rgba(139,92,255,0.5)' : colors.border }]}>
            <MaterialCommunityIcons name={used ? 'robot-outline' : 'gavel'} size={12} color={used ? colors.violet : colors.textDim} />
            <Text style={styles.llmText}>{k} · {used ? t.llm : t.rules}</Text>
          </Animated.View>
        ))}
      </View>
      {wo.critic.flags.length ? (
        <View style={{ gap: 6 }}>
          <Text style={type.label}>{t.flags}</Text>
          <View style={styles.wrap}>
            {wo.critic.flags.map((f) => (
              <View key={f} style={styles.flag}><Text style={styles.flagText}>{f.replace(/_/g, ' ')}</Text></View>
            ))}
          </View>
        </View>
      ) : null}
      {wo.critic.edits.length ? (
        <View style={{ gap: 4 }}>
          <Text style={type.label}>{t.edits}</Text>
          {wo.critic.edits.map((e, i) => <Text key={i} style={type.small}>• {e}</Text>)}
        </View>
      ) : null}
      {Object.keys(timings).length ? (
        <View style={{ gap: 8 }}>
          <Text style={type.label}>{t.agentTimings}</Text>
          <Bars delay={250} thickness={6} items={NODES.filter((n) => typeof timings[n] === 'number').map((n) => ({
            label: t.steps[n], value: timings[n] / max, color: AGENT[n].color, icon: AGENT[n].icon,
            display: { value: timings[n], suffix: 's', decimals: 1 },
          }))} />
        </View>
      ) : null}
      {wo.uncertainty ? (
        <Animated.View entering={FadeInDown.delay(300)} style={styles.note}>
          <MaterialCommunityIcons name="information-outline" size={16} color={colors.textDim} />
          <Text style={[type.small, { flex: 1 }]}>{wo.uncertainty}</Text>
        </Animated.View>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  range: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  dash: { fontFamily: fonts.display, fontSize: 20, marginBottom: 3 },
  dtc: { gap: 8, padding: 12, borderRadius: radius.md, backgroundColor: 'rgba(76,125,255,0.06)', borderWidth: 1, borderColor: 'rgba(76,125,255,0.3)' },
  dtcHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  codeBox: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.bg0, borderWidth: 1, borderColor: colors.blue,
             boxShadow: '0 0 14px rgba(76,125,255,0.6)' },
  code: { fontFamily: fonts.display, fontSize: 17, color: colors.text, letterSpacing: 1 },
  fam: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: 'rgba(255,255,255,0.06)' },
  famText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textDim },
  repair: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-end' },
  part: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 6,
          backgroundColor: 'rgba(61,224,255,0.07)', borderWidth: 1, borderColor: 'rgba(61,224,255,0.3)' },
  partText: { fontFamily: fonts.bodyMedium, fontSize: 12.5, color: colors.text },
  src: { width: 240, height: 168, padding: 14, gap: 8, borderRadius: radius.lg, backgroundColor: colors.surfaceStrong, borderWidth: 1,
         borderColor: colors.border },
  srcHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ref: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.08)' },
  refText: { fontFamily: fonts.display, fontSize: 11, color: colors.text },
  cited: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  citedText: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.cyan, textTransform: 'uppercase' },
  page: { fontFamily: fonts.mono, fontSize: 11, color: colors.textDim },
  srcFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  llm: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 3 },
  llmText: { fontFamily: fonts.mono, fontSize: 10.5, color: colors.textDim },
  flag: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(255,181,71,0.1)', borderWidth: 1, borderColor: 'rgba(255,181,71,0.35)' },
  flagText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.amber },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
});
