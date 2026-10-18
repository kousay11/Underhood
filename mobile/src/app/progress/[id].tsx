// Live run: the agent graph lights up node by node while preview panels morph from "working" into each agent's real
// output (detected boxes, sound ranking, manual excerpts, urgency). Done → burst → result. Needs info → inline form.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOutUp, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { GlassCard } from '../../components/fx/GlassCard';
import { IconButton } from '../../components/fx/IconButton';
import { NeonButton } from '../../components/fx/NeonButton';
import { Odometer } from '../../components/fx/Odometer';
import { Screen } from '../../components/fx/Screen';
import { StatusPill } from '../../components/fx/StatusPill';
import { useToast } from '../../components/fx/Toast';
import { TopBar } from '../../components/fx/TopBar';
import { TypingDots } from '../../components/fx/TypingDots';
import { LiveAudio, LiveManuals, LiveSafety, LiveVision } from '../../components/progress/LivePanels';
import { NeedsInfoForm } from '../../components/progress/NeedsInfoForm';
import { PipelineGraph } from '../../components/progress/PipelineGraph';
import { ReadyBurst } from '../../components/progress/ReadyBurst';
import { AGENT, NODES, nodeStates, type NodeId } from '../../lib/agents';
import { api } from '../../lib/api';
import { getDraft, setDraft } from '../../lib/draft';
import { haptic } from '../../lib/haptics';
import { useSettings } from '../../lib/settings-context';
import { addHistory } from '../../lib/storage';
import type { Job } from '../../lib/types';
import { colors, CSS_EASE_OUT, fonts, radius, spacing, type, urgencyColors } from '../../theme';

const LAYOUT = LinearTransition.duration(300);

export default function Progress() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { settings, t } = useSettings();
  const toast = useToast();
  const reduced = useReducedMotion();
  const lang = settings.language;
  const draft = getDraft();
  const [job, setJob] = useState<Job | null>(null);
  const [failures, setFailures] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const started = useRef(0);

  // poll (chained, so a slow answer never overlaps the next request)
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const j = await api.job(settings, id);
        if (!alive) return;
        setJob(j);
        setFailures(0);
        if (j.status === 'done' && j.result) {
          const v = j.result.work_order?.vehicle;
          await addHistory({ id, date: new Date().toISOString(), vehicle: [v?.make, v?.model, v?.year].filter(Boolean).join(' '), make: v?.make,
                             urgency: j.result.client?.urgency, headline: j.result.client?.headline });
          if (j.result.client?.urgency === 'stop') haptic.warning(); else haptic.success();
          setReady(true);
          timer = setTimeout(() => router.replace({ pathname: '/result/[id]', params: { id } }), reduced ? 500 : 1700);
          return;
        }
        if (j.status === 'needs_info') { haptic.warning(); return; }
        if (j.status === 'error') { haptic.error(); return; }
      } catch {
        if (alive) setFailures((f) => f + 1);
      }
      if (alive) timer = setTimeout(poll, 900);
    };
    poll();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [id, settings, reduced]);

  const finished = ready || job?.status === 'needs_info' || job?.status === 'error';
  useEffect(() => {
    if (!started.current) started.current = Date.now();
    if (finished) return;
    const tick = setInterval(() => setElapsed(Math.round((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [finished]);

  const p = useMemo(() => job?.partial ?? {}, [job]);
  const states = useMemo(() => nodeStates(job), [job]);
  const doneCount = NODES.filter((n) => ['done', 'skipped', 'error'].includes(states[n])).length;
  const active = NODES.filter((n) => states[n] === 'active');
  const hints = useMemo(() => {
    const h: Partial<Record<NodeId, string>> = {};
    if (p.vehicle?.make) h.intake = [p.vehicle.make, p.vehicle.model].filter(Boolean).join(' ');
    if (p.vision) h.vision = p.vision.status === 'not_provided' ? t.skipped : `${p.vision.lights?.length ?? 0} ●`;
    if (p.audio) h.audio = p.audio.status === 'not_provided' ? t.skipped : typeof p.audio.p === 'number' ? `${Math.round(p.audio.p * 100)}%` : '—';
    if (p.retrieval) h.diagnostic = `${p.retrieval.n_sources} src`;
    if (p.critic?.urgency) h.critic = t.urgencyNames[p.critic.urgency];
    if (states.writer === 'done') h.writer = 'PDF';
    return h;
  }, [p, states.writer, t]);

  const resend = async (request = draft?.request) => {
    if (!draft || !request) { router.replace('/new'); return; }
    setBusy(true);
    try {
      const { id: next } = await api.createDiagnosis(settings, request, draft.photoUri, draft.audioUri);
      setDraft({ ...draft, request });
      router.replace({ pathname: '/progress/[id]', params: { id: next } });
    } catch (e) {
      toast.show(`${t.unreachable} · ${String(e).slice(0, 80)}`, 'error');
      setBusy(false);
    }
  };

  const answer = (answers: Record<string, string>, allowIncomplete: boolean) => {
    if (!draft) { router.replace('/new'); return; }
    const v = { ...draft.request.vehicle };
    if (answers.make) v.make = answers.make.trim();
    if (answers.model) v.model = answers.model.trim();
    if (answers.year) v.year = Number(answers.year.replace(/\D/g, '')) || undefined;
    if (answers.mileage) v.mileage = Number(answers.mileage.replace(/\D/g, '')) || undefined;
    const text = answers.input ? `${draft.request.text} ${answers.input}`.trim() : draft.request.text;
    resend({ ...draft.request, vehicle: v, text, allow_incomplete: allowIncomplete });
  };

  const hasPhoto = !!draft?.photoUri || (!!p.vision && p.vision.status !== 'not_provided');
  const hasAudio = !!draft?.audioUri || (!!p.audio && p.audio.status !== 'not_provided');
  const urgency = job?.result?.client?.urgency ?? p.critic?.urgency;
  const tint = job?.status === 'error' ? colors.red : urgency ? urgencyColors[urgency].fg : colors.cyan;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        tint={tint}
        accent={colors.violet}
        keyboardShouldPersistTaps="handled"
        header={
          <TopBar title={job?.status === 'needs_info' ? t.needsInfo : t.progressTitle}
                  left={<IconButton icon="close" label={t.home} onPress={() => router.replace('/')} size={40} />}
                  subtitle={(
                    <View style={styles.timer}>
                      <MaterialCommunityIcons name="timer-outline" size={13} color={colors.textDim} />
                      <Odometer value={elapsed} size={13} font={fonts.mono} color={colors.textDim} />
                      <Text style={type.tiny} numberOfLines={1}>{t.elapsed}</Text>
                    </View>
                  )} />
        }>
        <GlassCard title={t.pipeline} strong glowColor={active.length ? AGENT[active[0]].color : undefined}
                   right={<Text style={styles.pct}>{Math.round((doneCount / NODES.length) * 100)}%</Text>}>
          <View style={styles.track}>
            <Animated.View style={[styles.fill, { transform: [{ scaleX: Math.max(0.02, doneCount / NODES.length) }],
              transitionProperty: 'transform', transitionDuration: 600, transitionTimingFunction: CSS_EASE_OUT }]} />
          </View>
          <PipelineGraph states={states} labels={t.steps} hints={hints} />
          <Animated.View layout={LAYOUT} style={{ gap: 6, minHeight: 26 }}>
            {active.map((n) => (
              <Animated.View key={n} layout={LAYOUT} entering={FadeInDown.duration(300)} exiting={FadeOutUp.duration(200)} style={styles.now}>
                <MaterialCommunityIcons name={AGENT[n].icon} size={16} color={AGENT[n].color} />
                <Text style={[type.small, { color: colors.text, flex: 1 }]} numberOfLines={1}>{t.stepsLong[n]}</Text>
                <TypingDots color={AGENT[n].color} size={4} />
              </Animated.View>
            ))}
            {failures > 2 ? (
              <Animated.View entering={FadeIn} style={styles.now}>
                <MaterialCommunityIcons name="wifi-off" size={16} color={colors.red} />
                <Text style={[type.small, { color: colors.red }]}>{t.reconnecting}</Text>
              </Animated.View>
            ) : null}
          </Animated.View>
          {p.vehicle?.make ? (
            <Animated.View entering={FadeInDown.duration(380)} style={styles.vehicle}>
              <MaterialCommunityIcons name="car-side" size={18} color={colors.blue} />
              <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {[p.vehicle.make, p.vehicle.model, p.vehicle.year].filter(Boolean).join(' · ')}
              </Text>
              <StatusPill label={t.stateDone} color={colors.blue} icon="check" />
            </Animated.View>
          ) : null}
        </GlassCard>

        {job?.status === 'needs_info' && job.result ? (
          <NeedsInfoForm questions={job.result.questions} busy={busy} onSend={answer} t={t} />
        ) : null}

        {job?.status === 'error' ? (
          <GlassCard glowColor={colors.red} strong>
            <View style={styles.errorHead}>
              <Animated.View style={!reduced && {
                animationName: { '0%': { transform: [{ rotate: '0deg' }] }, '20%': { transform: [{ rotate: '-12deg' }] },
                                 '40%': { transform: [{ rotate: '10deg' }] }, '60%': { transform: [{ rotate: '-6deg' }] }, '80%': { transform: [{ rotate: '0deg' }] },
                                 '100%': { transform: [{ rotate: '0deg' }] } },
                animationDuration: 1600, animationIterationCount: 'infinite' }}>
                <MaterialCommunityIcons name="alert-octagon" size={34} color={colors.red} />
              </Animated.View>
              <Text style={[type.heading, { flex: 1 }]}>{t.error}</Text>
            </View>
            <Text style={type.small}>{job.error}</Text>
            <NeonButton label={t.retry} icon="refresh" variant="danger" loading={busy} onPress={() => resend()} />
            <NeonButton label={t.newDiagnosis} icon="plus" variant="ghost" size="md" onPress={() => router.replace('/new')} />
          </GlassCard>
        ) : null}

        {job?.status !== 'needs_info' && hasPhoto ? (
          <LiveVision localUri={draft?.photoUri} serverUri={api.photoUrl(settings, id, true)} headers={api.headers(settings)}
                      vision={p.vision} lang={lang} t={t} />
        ) : null}
        {job?.status !== 'needs_info' && hasAudio ? (
          <LiveAudio levels={draft?.levels ?? []} audio={p.audio} lang={lang} t={t} />
        ) : null}
        {states.diagnostic !== 'pending' ? <LiveManuals retrieval={p.retrieval} lang={lang} t={t} /> : null}
        {states.critic !== 'pending' ? <LiveSafety critic={p.critic} diagnosis={p.diagnosis} t={t} /> : null}
        {states.writer === 'active' ? (
          <Animated.View entering={FadeInDown.duration(380)} style={[styles.now, styles.writer]}>
            <MaterialCommunityIcons name="file-document-edit-outline" size={20} color={AGENT.writer.color} />
            <Text style={[type.small, { color: colors.text, flex: 1 }]}>{t.waitingWriter}</Text>
            <TypingDots color={AGENT.writer.color} />
          </Animated.View>
        ) : null}
      </Screen>
      {ready && job?.result ? (
        <ReadyBurst label={t.ready} sub={job.result.client?.headline}
                    color={job.result.client ? urgencyColors[job.result.client.urgency].fg : colors.green} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  timer: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  pct: { fontFamily: fonts.display, fontSize: 14, color: colors.cyan },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, borderRadius: 2, backgroundColor: colors.cyan,
          transformOrigin: 'left', boxShadow: '0 0 10px rgba(61,224,255,0.8)' },
  now: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  vehicle: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md,
             backgroundColor: 'rgba(76,125,255,0.08)', borderWidth: 1, borderColor: 'rgba(76,125,255,0.35)' },
  errorHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  writer: { padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(255,111,216,0.4)',
            backgroundColor: 'rgba(255,111,216,0.07)' },
});
