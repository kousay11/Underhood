// Backend status in the header: pulsing green when the server answers, red otherwise (rechecked every 20 s).
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '../../lib/api';
import { useSettings } from '../../lib/settings-context';
import { colors, fonts, radius } from '../../theme';
import { PulseDot } from '../fx/PulseDot';

export function HealthPill() {
  const { settings, t } = useSettings();
  const [ok, setOk] = useState<boolean | null>(null);
  useFocusEffect(useCallback(() => {
    let alive = true;
    const check = () => api.health(settings).then((h) => alive && setOk(!!h.ok)).catch(() => alive && setOk(false));
    check();
    const id = setInterval(check, 20000);
    return () => { alive = false; clearInterval(id); };
  }, [settings]));
  const c = ok === null ? colors.textMute : ok ? colors.green : colors.red;
  return (
    <View style={[styles.pill, { borderColor: `${c}66` }]}>
      <PulseDot color={c} size={7} active={ok !== null} />
      <Text style={[styles.text, { color: c }]}>{ok === null ? '…' : ok ? t.online : t.offline}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', paddingRight: 10, paddingLeft: 2, height: 30, borderRadius: radius.full,
          borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.04)' },
  text: { fontFamily: fonts.bodySemi, fontSize: 12 },
});
