// The diagnosis: urgency hero, then two views on a gliding segmented control.
// "For you": warning lights, likely causes, a tickable to-do list and a confidence gauge.
// "Mechanic": vision boxes + zoom, spectrogram + synced playback, hypotheses, codes, checks, parts, sources, quality,
// and the work-order paper preview that shares the PDF.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInLeft, FadeInRight, ZoomIn } from 'react-native-reanimated';

import { Gauge } from '../../components/fx/Gauge';
import { GlassCard } from '../../components/fx/GlassCard';
import { IconButton } from '../../components/fx/IconButton';
import { LightIcon } from '../../components/fx/LightIcon';
import { NeonButton } from '../../components/fx/NeonButton';
import { Screen } from '../../components/fx/Screen';
import { SegmentedTabs } from '../../components/fx/SegmentedTabs';
import { Shimmer } from '../../components/fx/Shimmer';
import { TopBar } from '../../components/fx/TopBar';
import { useToast } from '../../components/fx/Toast';
import { AudioSection } from '../../components/result/AudioSection';
import { Checklist } from '../../components/result/Checklist';
import { Hypotheses } from '../../components/result/Hypotheses';
import { DtcCards, PartsLabour, QualityCard, SourcesCarousel } from '../../components/result/MechanicCards';
import { UrgencyHero } from '../../components/result/UrgencyHero';
import { VisionSection } from '../../components/result/VisionSection';
import { WorkOrderPaper } from '../../components/result/WorkOrderPaper';
import { api } from '../../lib/api';
import type { Strings } from '../../lib/i18n';
import { LIGHTS } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import type { ClientMessage, DiagnosisResult, WorkOrder } from '../../lib/types';
import { colors, confidenceColors, confidenceValue, fonts, radius, spacing, type, urgencyColors } from '../../theme';

type Tab = 'client' | 'mechanic';

function totalSeconds(t: Record<string, number> = {}) {
  return Math.round((t.intake ?? 0) + Math.max(t.vision ?? 0, t.audio ?? 0) + (t.diagnostic ?? 0) + (t.critic ?? 0) + (t.writer ?? 0));
}

// keywords per detector class, most specific first ("ABS" before "frein", "huile" before "moteur")
const KEYWORDS: [string, string[]][] = [
  ['abs', ['abs', 'antiblocage']], ['stability_control', ['esp', 'stabilit', 'traction']], ['tyre_pressure', ['pneu', 'tyre', 'tire']],
  ['airbag', ['airbag']], ['oil_pressure', ['huile', 'oil']], ['coolant_temperature', ['température', 'temperature', 'refroid', 'coolant']],
  ['charging_battery', ['batterie', 'battery', 'charge']], ['brake_system', ['frein', 'brake']],
  ['master_warning', ['alerte', 'master', 'général', 'general']], ['engine_check', ['moteur', 'engine']],
];

/** The client message names lights in words ("Témoin de charge de la batterie (rouge)"); find the detector class
 * for its icon, and the colour (from the photo when it was read there, else from the name, else the usual one). */
function findLight(name: string, wo: WorkOrder) {
  const n = name.toLowerCase();
  const bare = n.replace(/\s*\(.*\)\s*$/, '');
  const p = wo.perception.lights.find((l) => { const x = l.name.toLowerCase(); return x === bare || n.includes(x) || x.includes(bare); });
  const id = p?.light_id ?? KEYWORDS.find(([, kws]) => kws.some((k) => bare.includes(k)))?.[0];
  const known = LIGHTS.find((l) => l.id === id);
  if (!known) return null;
  const named = /\((rouge|red)\)/.test(n) ? 'red' : /\((orange|amber|ambre)\)/.test(n) ? 'amber' : /\((vert|green)\)/.test(n) ? 'green' : null;
  const read = p?.colour === 'red' || p?.colour === 'amber' || p?.colour === 'green' ? p.colour : null;
  return { id: known.id, colour: read ?? named ?? known.colour };
}

function ClientView({ c, wo, t }: { c: ClientMessage; wo: WorkOrder; t: Strings }) {
  const cc = confidenceColors[c.confidence];
  return (
    <>
      {c.lights.length ? (
        <GlassCard title={t.lights} glowColor={urgencyColors[c.urgency].fg}>
          {c.lights.map((l, i) => {
            const k = findLight(l.light, wo);
            return (
              <Animated.View key={i} entering={FadeInDown.delay(120 + i * 80).duration(380)} style={styles.light}>
                <LightIcon id={k?.id} icon={k ? undefined : 'alert-circle-outline'} colour={k?.colour ?? 'amber'} size={42}
                           pulse={k?.colour === 'red'} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.bodyStrong}>{l.light}</Text>
                  <Text style={type.small}>{l.meaning}</Text>
                </View>
              </Animated.View>
            );
          })}
        </GlassCard>
      ) : null}
      {c.likely_causes.length ? (
        <GlassCard title={t.likelyCauses}>
          {c.likely_causes.map((x, i) => (
            <Animated.View key={i} entering={FadeInDown.delay(100 + i * 70).duration(360)} style={styles.cause}>
              <Animated.View entering={ZoomIn.delay(200 + i * 70).springify().damping(11)} style={styles.causeNum}>
                <Text style={styles.causeNumText}>{i + 1}</Text>
              </Animated.View>
              <Text style={[type.body, { flex: 1 }]}>{x}</Text>
            </Animated.View>
          ))}
        </GlassCard>
      ) : null}
      {c.what_to_do.length ? (
        <GlassCard title={t.whatToDo} right={<Text style={type.tiny}>{t.tapToCheck}</Text>}>
          <Checklist items={c.what_to_do} color={colors.cyan} allDoneLabel={t.allDone} delay={100} />
        </GlassCard>
      ) : null}
      <GlassCard title={t.uncertainty} glowColor={cc}>
        <View style={{ alignItems: 'center' }}>
          <Gauge value={confidenceValue[c.confidence]} size={200} from={cc} to={colors.violet}>
            <Text style={[styles.gaugeLabel, { color: cc }]}>{t.confidence[c.confidence]}</Text>
            <Text style={type.tiny}>{t.overall}</Text>
          </Gauge>
        </View>
        <Text style={type.body}>{c.uncertainty}</Text>
      </GlassCard>
    </>
  );
}

function MechanicView({ id, result, wo, t, onShare, sharing }: {
  id: string; result: DiagnosisResult; wo: WorkOrder; t: Strings; onShare: () => void; sharing: boolean;
}) {
  const { settings } = useSettings();
  const lang = settings.language;
  const headers = api.headers(settings);
  const v = result.vision;
  const a = result.audio;
  return (
    <>
      {v && v.status !== 'not_provided' && v.status !== 'error' ? (
        <VisionSection uri={api.photoUrl(settings, id, true)} headers={headers} vision={v} woLights={wo.perception.lights} lang={lang} t={t} />
      ) : null}
      {a && a.status && a.status !== 'not_provided' ? (
        <AudioSection audioUrl={api.audioUrl(settings, id)} spectrogramUrl={api.spectrogramUrl(settings, id)} headers={headers}
                      audio={a} lang={lang} t={t} />
      ) : null}
      <GlassCard title={t.hypotheses} glowColor={colors.cyan}>
        <Hypotheses items={wo.hypotheses} t={t} />
      </GlassCard>
      <DtcCards dtc={wo.dtc} t={t} />
      {wo.checks_first.length ? (
        <GlassCard title={t.checksFirst} right={<Text style={type.tiny}>{t.tapToCheck}</Text>}>
          <Checklist items={wo.checks_first} numbered color={colors.blue} allDoneLabel={t.allDone} />
        </GlassCard>
      ) : null}
      <PartsLabour pl={wo.parts_and_labour} t={t} />
      <SourcesCarousel sources={wo.sources} t={t} />
      <QualityCard result={result} wo={wo} t={t} />
      <GlassCard title={t.workOrder}>
        <WorkOrderPaper wo={wo} onShare={onShare} sharing={sharing} canShare={!!result.has_pdf} t={t} />
      </GlassCard>
    </>
  );
}

function Skeleton() {
  return (
    <View style={{ gap: spacing.md }}>
      <Shimmer height={210} radius={radius.xl} />
      <Shimmer height={46} radius={radius.full} />
      <Shimmer height={140} radius={radius.lg} />
      <Shimmer height={180} radius={radius.lg} />
    </View>
  );
}

export default function Result() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { settings, t } = useSettings();
  const toast = useToast();
  const [result, setResult] = useState<DiagnosisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (settings.role === 'pro' ? 'mechanic' : 'client');   // workshop profile: mechanic view first
  const [dir, setDir] = useState(1);
  const [sharing, setSharing] = useState(false);

  const load = useCallback(() => api.job(settings, id)
    .then((j) => (j.result?.client ? setResult(j.result) : setError(j.error ?? j.status)))
    .catch((e) => setError(String(e))), [id, settings]);
  useEffect(() => { load(); }, [load]);
  const retry = () => { setError(null); load(); };

  const share = async () => {
    setSharing(true);
    try {
      await api.sharePdf(settings, id);
    } catch (e) {
      toast.show(`${t.error} · ${String(e).slice(0, 80)}`, 'error');
    } finally {
      setSharing(false);
    }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const switchTab = (k: Tab) => { setDir(k === 'mechanic' ? 1 : -1); setPicked(k); };

  const c = result?.client;
  const wo = result?.work_order;
  const v = wo?.vehicle;
  const title = [v?.make, v?.model, v?.year].filter(Boolean).join(' ') || t.appName;

  return (
    <Screen
      tint={c ? urgencyColors[c.urgency].fg : colors.cyan}
      accent={colors.violet}
      header={
        <TopBar title={title} subtitle={`#${id}`}
                left={<IconButton icon="arrow-left" label={t.back} onPress={back} size={40} />}
                right={result?.has_pdf ? <IconButton icon="share-variant" label={t.sharePdf} onPress={share} size={40} /> : null} />
      }>
      {error ? (
        <GlassCard glowColor={colors.red} title={t.error}>
          <Text style={type.small}>{error}</Text>
          <NeonButton label={t.retry} icon="refresh" variant="danger" size="md" onPress={retry} />
        </GlassCard>
      ) : !result || !c || !wo ? (
        <Skeleton />
      ) : (
        <>
          <UrgencyHero client={c} seconds={totalSeconds(result.timings)} nLights={c.lights.length} nSources={wo.sources.length}
                       labels={{ analysedIn: t.analysedIn, lights: t.statLights, sources: t.statSources }} />
          <Animated.View entering={FadeInDown.delay(300).duration(380)}>
            <SegmentedTabs<Tab> value={tab} onChange={switchTab}
                                tabs={[{ key: 'client', label: t.forYou, icon: 'account-outline' }, { key: 'mechanic', label: t.forMechanic, icon: 'wrench-outline' }]} />
          </Animated.View>
          <Animated.View key={tab} entering={(dir > 0 ? FadeInRight : FadeInLeft).duration(340)} style={{ gap: spacing.md }}>
            {tab === 'client' ? <ClientView c={c} wo={wo} t={t} />
              : <MechanicView id={id} result={result} wo={wo} t={t} onShare={share} sharing={sharing} />}
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(500).duration(400)} style={styles.disclaimer}>
            <MaterialCommunityIcons name="shield-alert-outline" size={20} color={colors.amber} />
            <Text style={[type.small, { flex: 1, color: colors.text }]}>{c.disclaimer}</Text>
          </Animated.View>
          <NeonButton label={t.newDiagnosis} icon="plus" variant="ghost" size="md" onPress={() => router.replace('/new')} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  light: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  cause: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s12 },
  causeNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(61,224,255,0.14)',
              borderWidth: 1, borderColor: 'rgba(61,224,255,0.5)' },
  causeNumText: { fontFamily: fonts.display, fontSize: 13, color: colors.cyan },
  gaugeLabel: { fontFamily: fonts.display, fontSize: 22, textTransform: 'capitalize' },
  disclaimer: { flexDirection: 'row', gap: spacing.s12, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1,
                borderColor: 'rgba(255,181,71,0.45)', backgroundColor: 'rgba(255,181,71,0.08)' },
});
