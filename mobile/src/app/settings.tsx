// Settings: server address and key on glass fields, a live connection test (spinning ring, then one pulsing status
// row per service), language on a gliding segmented control, history reset and an about card.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInRight, useReducedMotion } from 'react-native-reanimated';

import { GlassCard } from '../components/fx/GlassCard';
import { GlassInput } from '../components/fx/GlassInput';
import { IconButton } from '../components/fx/IconButton';
import { NeonButton } from '../components/fx/NeonButton';
import { PulseDot } from '../components/fx/PulseDot';
import { Ring } from '../components/fx/Ring';
import { Screen } from '../components/fx/Screen';
import { SegmentedTabs } from '../components/fx/SegmentedTabs';
import { Shimmer } from '../components/fx/Shimmer';
import { TopBar } from '../components/fx/TopBar';
import { StatusPill } from '../components/fx/StatusPill';
import { useToast } from '../components/fx/Toast';
import { api } from '../lib/api';
import { haptic } from '../lib/haptics';
import type { IconName } from '../lib/lights';
import { useSettings } from '../lib/settings-context';
import { clearHistory } from '../lib/storage';
import type { Health, Role, UiLanguage } from '../lib/types';
import { colors, gradients, radius, spacing, type } from '../theme';

const ICONS: Record<string, IconName> = {
  llm: 'robot-outline', rag: 'bookshelf', decision: 'scale-balance', vision: 'eye-outline', audio: 'waveform',
};

export default function SettingsScreen() {
  const { settings, t, update } = useSettings();
  const toast = useToast();
  const reduced = useReducedMotion();
  const [apiUrl, setApiUrl] = useState(settings.apiUrl);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [showKey, setShowKey] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [testing, setTesting] = useState(true);
  const [testError, setTestError] = useState<string | null>(null);
  const [synced, setSynced] = useState({ apiUrl: settings.apiUrl, apiKey: settings.apiKey });
  if (synced.apiUrl !== settings.apiUrl || synced.apiKey !== settings.apiKey) {   // saved settings changed (loaded / saved)
    setSynced({ apiUrl: settings.apiUrl, apiKey: settings.apiKey });
    setApiUrl(settings.apiUrl);
    setApiKey(settings.apiKey);
  }

  const probe = useCallback((url: string, key: string) => api.health({ ...settings, apiUrl: url, apiKey: key })
    .then((h) => { setHealth(h); haptic.success(); },
          (e) => { setTestError(`${t.unreachable} · ${String(e).slice(0, 120)}`); haptic.error(); })
    .finally(() => setTesting(false)), [settings, t]);
  const test = (url = apiUrl, key = apiKey) => {
    setTesting(true);
    setHealth(null);
    setTestError(null);
    probe(url, key);
  };

  // check the saved server once on open (the screen starts in the "testing" state)
  useEffect(() => { probe(settings.apiUrl, settings.apiKey); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    await update({ apiUrl: apiUrl.trim(), apiKey: apiKey.trim() });
    toast.show(t.saved, 'success');
    test(apiUrl.trim(), apiKey.trim());
  };

  const rows: [string, boolean, string?][] = health ? [
    ['llm', health.llm.ok, health.llm.model],
    ['rag', health.rag.ok, health.rag.collection ?? health.rag.error],
    ['decision', health.decision.ok, [health.decision.backend, health.decision.model].filter(Boolean).join(' · ')],
    ['vision', health.vision.yolo_weights || health.vision.vlm, health.vision.backend],
    ['audio', health.audio.available, health.audio.available ? 'AST' : undefined],
  ] : [];

  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <Screen
      keyboardShouldPersistTaps="handled"
      header={
        <TopBar title={t.settings}
                left={<IconButton icon="arrow-left" label={t.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} size={40} />} />
      }>
      <GlassCard title={t.serverUrl} delay={0} glowColor={health ? colors.green : testError ? colors.red : undefined}>
        <GlassInput icon="server-network" value={apiUrl} onChangeText={setApiUrl} autoCapitalize="none" autoCorrect={false}
                    keyboardType="url" hint={t.serverUrlHint} placeholder="http://192.168.1.20:8000" />
        <GlassInput label={t.apiKey} icon="key-variant" value={apiKey} onChangeText={setApiKey} autoCapitalize="none" autoCorrect={false}
                    secureTextEntry={!showKey} placeholder="••••••"
                    right={(
                      <Pressable onPress={() => { haptic.select(); setShowKey((s) => !s); }} hitSlop={10} accessibilityRole="button"
                                 accessibilityLabel={showKey ? 'hide' : 'show'}>
                        <Animated.View key={showKey ? 'h' : 's'} entering={FadeIn.duration(160)}>
                          <MaterialCommunityIcons name={showKey ? 'eye-off-outline' : 'eye-outline'} size={19} color={colors.textDim} />
                        </Animated.View>
                      </Pressable>
                    )} />
        <View style={styles.buttons}>
          <NeonButton label={t.save} icon="content-save-outline" size="md" onPress={save} style={{ flex: 1 }} />
          <NeonButton label={t.testConnection.split(' ')[0]} icon="lan-connect" size="md" variant="ghost" loading={testing}
                      onPress={() => test()} style={{ flex: 1 }} />
        </View>
      </GlassCard>

      <GlassCard title={t.services} delay={80}
                 right={health ? <StatusPill label={`${t.connected} · v${health.version}`} color={colors.green} icon="check" />
                   : testError ? <StatusPill label={t.offline} color={colors.red} icon="close" /> : null}>
        {testing ? (
          <View style={styles.testing}>
            <Ring size={56} stroke={5} />
            <View style={{ flex: 1, gap: 8 }}>
              <Shimmer height={12} width="80%" />
              <Shimmer height={12} width="60%" />
              <Shimmer height={12} width="70%" />
            </View>
          </View>
        ) : testError ? (
          <Animated.View entering={FadeIn.duration(250)} style={styles.err}>
            <MaterialCommunityIcons name="lan-disconnect" size={22} color={colors.red} />
            <Text style={[type.small, { flex: 1, color: colors.text }]}>{testError}</Text>
          </Animated.View>
        ) : health ? (
          <View style={{ gap: 8 }}>
            {rows.map(([k, ok, detail], i) => (
              <Animated.View key={k} entering={FadeInRight.delay(i * 90).duration(360)}
                             style={[styles.row, { borderColor: ok ? 'rgba(43,227,160,0.3)' : 'rgba(255,59,92,0.35)' }]}>
                <View style={[styles.icon, { backgroundColor: ok ? 'rgba(43,227,160,0.12)' : 'rgba(255,59,92,0.12)' }]}>
                  <MaterialCommunityIcons name={ICONS[k]} size={18} color={ok ? colors.green : colors.red} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={type.bodyStrong}>{t.components[k]}</Text>
                  {detail ? <Text style={type.tiny} numberOfLines={1}>{detail}</Text> : null}
                </View>
                <PulseDot color={ok ? colors.green : colors.red} size={8} active={ok} />
              </Animated.View>
            ))}
          </View>
        ) : (
          <Text style={type.small}>{t.notTested}</Text>
        )}
      </GlassCard>

      <GlassCard title={t.profile} delay={130}>
        <SegmentedTabs<Role> value={settings.role ?? 'driver'} onChange={(r) => update({ role: r })}
                             tabs={[{ key: 'driver', label: t.roleNames.driver, icon: 'steering' }, { key: 'pro', label: t.roleNames.pro, icon: 'wrench' }]} />
        <Text style={type.small}>{t.roles[settings.role ?? 'driver'].desc}</Text>
        <NeonButton label={t.changeRole} icon="account-switch-outline" size="md" variant="ghost" onPress={() => router.push('/welcome')} />
      </GlassCard>

      <GlassCard title={t.language} delay={160}>
        <SegmentedTabs<UiLanguage> value={settings.language} onChange={(l) => update({ language: l })}
                                   tabs={[{ key: 'fr', label: 'Français', icon: 'alpha-f-box-outline' }, { key: 'en', label: 'English', icon: 'alpha-e-box-outline' }]} />
      </GlassCard>

      <GlassCard title={t.history} delay={240}>
        <NeonButton label={t.clearHistory} icon="delete-sweep-outline" variant="danger" size="md"
                    onPress={() => clearHistory().then(() => { haptic.warning(); toast.show(t.historyCleared, 'success'); })} />
      </GlassCard>

      <GlassCard title={t.about} delay={320}>
        <View style={styles.about}>
          <View style={styles.logo}>
            <LinearGradient colors={[...gradients.brand]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Animated.View style={!reduced && {
              animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: '360deg' }] } },
              animationDuration: 12000, animationIterationCount: 'infinite', animationTimingFunction: 'linear' }}>
              <MaterialCommunityIcons name="cog-outline" size={44} color="rgba(4,6,12,0.25)" />
            </Animated.View>
            <MaterialCommunityIcons name="car-wrench" size={26} color={colors.bg0} style={{ position: 'absolute' }} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.heading}>{t.appName}</Text>
            <Text style={type.tiny}>{t.version} {version}</Text>
          </View>
        </View>
        <Text style={type.small}>{t.aboutText}</Text>
        <Text style={type.tiny}>{t.motionNote}</Text>
      </GlassCard>
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: spacing.sm },
  testing: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  err: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: 'rgba(255,59,92,0.08)',
         borderWidth: 1, borderColor: 'rgba(255,59,92,0.35)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.md, borderWidth: 1,
         backgroundColor: 'rgba(255,255,255,0.03)' },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  about: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 60, height: 60, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
