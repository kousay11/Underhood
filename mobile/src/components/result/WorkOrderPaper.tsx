// A paper preview of the PDF work order: it drops in slightly tilted and settles, the urgency stamp slams onto it,
// a light sheen sweeps across now and then. Tapping it (or the button) shares the real PDF.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import type { Strings } from '../../lib/i18n';
import type { WorkOrder } from '../../lib/types';
import { colors, CSS_POP, fonts, radius, spacing, urgencyColors } from '../../theme';
import { NeonButton } from '../fx/NeonButton';
import { PressableScale } from '../fx/PressableScale';

const INK = '#1B2236';
const PAPER = '#F3F0E8';

function Sheen() {
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  if (reduced) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w ? (
        <Animated.View style={[styles.sheen, {
          animationName: { '0%': { transform: [{ translateX: -120 }, { skewX: '-20deg' }] }, '35%': { transform: [{ translateX: w + 40 }, { skewX: '-20deg' }] },
                           '100%': { transform: [{ translateX: w + 40 }, { skewX: '-20deg' }] } },
          animationDuration: 4200, animationDelay: 1200, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' }]}>
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                          style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function WorkOrderPaper({ wo, onShare, sharing, canShare, t }: {
  wo: WorkOrder; onShare: () => void; sharing: boolean; canShare: boolean; t: Strings;
}) {
  const reduced = useReducedMotion();
  const u = wo.urgency.level;
  const uc = urgencyColors[u];
  const v = wo.vehicle;
  return (
    <View style={{ gap: spacing.md }}>
      <PressableScale onPress={canShare ? onShare : undefined} disabled={!canShare} scale={0.98} radius={radius.md} glowColor={colors.cyan}
                      accessibilityLabel={t.sharePdf}>
        <Animated.View style={[styles.paper, !reduced && {
          animationName: { from: { transform: [{ translateY: 40 }, { rotate: '-5deg' }], opacity: 0 },
                           to: { transform: [{ translateY: 0 }, { rotate: '-1.2deg' }], opacity: 1 } },
          animationDuration: 700, animationFillMode: 'both', animationTimingFunction: CSS_POP }]}>
          <View style={styles.bar}>
            <MaterialCommunityIcons name="car-wrench" size={16} color={PAPER} />
            <Text style={styles.barTitle}>{t.workOrder.toUpperCase()}</Text>
            <Text style={styles.barId}>#{wo.id.slice(0, 8)}</Text>
          </View>
          <View style={styles.body}>
            <Text style={styles.veh}>{[v.make, v.model, v.year].filter(Boolean).join(' ') || '—'}</Text>
            <Text style={styles.small}>{[v.mileage ? `${v.mileage.toLocaleString('fr-FR')} km` : null, v.fuel].filter(Boolean).join(' · ')}</Text>
            <View style={styles.rule} />
            {wo.hypotheses.slice(0, 3).map((h) => (
              <View key={h.rank} style={styles.line}>
                <Text style={styles.rank}>{h.rank}.</Text>
                <Text style={styles.text} numberOfLines={2}>{h.cause}</Text>
              </View>
            ))}
            <View style={styles.rule} />
            {wo.checks_first.slice(0, 3).map((c, i) => (
              <View key={i} style={styles.line}>
                <MaterialCommunityIcons name="checkbox-blank-outline" size={12} color={INK} />
                <Text style={styles.text} numberOfLines={1}>{c}</Text>
              </View>
            ))}
            {/* faux lines: there is more in the PDF */}
            {[0.92, 0.76, 0.84].map((f, i) => <View key={i} style={[styles.faux, { width: `${f * 100}%` }]} />)}
            <Text style={styles.foot}>{t.preparedBy} · PDF</Text>
          </View>
          {/* the stamp */}
          <Animated.View style={[styles.stamp, { borderColor: uc.fg }, !reduced && {
            animationName: { '0%': { transform: [{ scale: 2.4 }, { rotate: '-4deg' }], opacity: 0 }, '60%': { transform: [{ scale: 0.92 }, { rotate: '-13deg' }], opacity: 1 },
                             '100%': { transform: [{ scale: 1 }, { rotate: '-12deg' }], opacity: 1 } },
            animationDuration: 520, animationDelay: 650, animationFillMode: 'both', animationTimingFunction: 'ease-out' }]}>
            <Text style={[styles.stampText, { color: uc.fg }]} numberOfLines={2}>{wo.urgency.label}</Text>
          </Animated.View>
          <Sheen />
        </Animated.View>
      </PressableScale>
      {canShare ? <NeonButton label={t.sharePdf} icon="share-variant" onPress={onShare} loading={sharing} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  paper: { backgroundColor: PAPER, borderRadius: 6, overflow: 'hidden', marginHorizontal: 6, transform: [{ rotate: '-1.2deg' }],
           boxShadow: '0 20px 40px rgba(0,0,0,0.55)' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: INK, paddingHorizontal: 14, paddingVertical: 10 },
  barTitle: { flex: 1, fontFamily: fonts.display, fontSize: 13, letterSpacing: 1.5, color: PAPER },
  barId: { fontFamily: fonts.mono, fontSize: 11, color: 'rgba(243,240,232,0.6)' },
  body: { padding: 16, gap: 6 },
  veh: { fontFamily: fonts.display, fontSize: 18, color: INK },
  small: { fontFamily: fonts.body, fontSize: 12, color: '#55607A' },
  rule: { height: 1, backgroundColor: 'rgba(27,34,54,0.15)', marginVertical: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rank: { fontFamily: fonts.display, fontSize: 13, color: INK, width: 16 },
  text: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 12.5, color: INK },
  faux: { height: 6, borderRadius: 3, backgroundColor: 'rgba(27,34,54,0.1)', marginTop: 6 },
  foot: { marginTop: 10, fontFamily: fonts.mono, fontSize: 10, color: '#7A839A' },
  stamp: { position: 'absolute', right: 14, bottom: 44, maxWidth: 150, borderWidth: 3, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
           transform: [{ rotate: '-12deg' }], backgroundColor: 'rgba(243,240,232,0.75)' },
  stampText: { fontFamily: fonts.display, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, textAlign: 'center' },
  sheen: { position: 'absolute', top: -20, bottom: -20, width: 90 },
});
