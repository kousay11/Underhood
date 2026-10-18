// "How it works": the six agents as cards in a snapping carousel; the card at the start is full size and lit, its
// neighbours shrink and dim, icons drift with a parallax offset. Page dots stretch to show the position and can be
// tapped; on pointer devices (desktop web) arrows step through it, since a mouse cannot swipe.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type ScrollView } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle,
  useSharedValue, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '../../lib/haptics';
import type { IconName } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import { colors, fonts, radius, spacing } from '../../theme';
import { IconButton } from '../fx/IconButton';

const CARD = 210;
const GAP = 12;
const SNAP = CARD + GAP;
const AGENTS: { key: string; icon: IconName; color: string; n: string }[] = [
  { key: 'intake', icon: 'clipboard-text-search-outline', color: colors.cyan, n: '01' },
  { key: 'vision', icon: 'eye-outline', color: colors.amber, n: '02' },
  { key: 'audio', icon: 'waveform', color: colors.green, n: '03' },
  { key: 'rag', icon: 'book-search-outline', color: colors.blue, n: '04' },
  { key: 'critic', icon: 'shield-check-outline', color: colors.red, n: '05' },
  { key: 'writer', icon: 'file-document-edit-outline', color: colors.violet, n: '06' },
];

function Card({ i, x, agent }: { i: number; x: SharedValue<number>; agent: (typeof AGENTS)[number] }) {
  const { t } = useSettings();
  const [title, desc] = t.agents[agent.key];
  const range = [(i - 1) * SNAP, i * SNAP, (i + 1) * SNAP];
  const card = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), range, [0.55, 1, 0.55], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(x.get(), range, [0.9, 1, 0.9], Extrapolation.CLAMP) }],
  }));
  const icon = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(x.get(), range, [30, 0, -30], Extrapolation.CLAMP) }],
  }));
  return (
    <Animated.View style={[styles.card, { borderColor: `${agent.color}55` }, card]}>
      <View style={[styles.glow, { backgroundColor: agent.color, boxShadow: `0 0 80px 40px ${agent.color}` }]} />
      <Text style={[styles.n, { color: agent.color }]}>{agent.n}</Text>
      <Animated.View style={[styles.icon, { backgroundColor: `${agent.color}22`, borderColor: `${agent.color}66` }, icon]}>
        <MaterialCommunityIcons name={agent.icon} size={28} color={agent.color} />
      </Animated.View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.desc}>{desc}</Text>
    </Animated.View>
  );
}

function Dot({ i, x, color, onPress }: { i: number; x: SharedValue<number>; color: string; onPress: () => void }) {
  const range = [(i - 1) * SNAP, i * SNAP, (i + 1) * SNAP];
  // a fixed-size track with a scaled fill: the stretch animates transform only
  const fill = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), range, [0.35, 1, 0.35], Extrapolation.CLAMP),
    transform: [{ scaleX: interpolate(x.get(), range, [0.3, 1, 0.3], Extrapolation.CLAMP) }],
  }));
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${i + 1}`} style={styles.dotHit}>
      <Animated.View style={[styles.dot, { backgroundColor: color, boxShadow: `0 0 8px ${color}` }, fill]} />
    </Pressable>
  );
}

export function AgentCarousel() {
  const ref = useAnimatedRef<Animated.ScrollView>();
  const x = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const onScroll = useAnimatedScrollHandler((e) => { x.set(e.contentOffset.x); });
  useAnimatedReaction(() => Math.round(x.get() / SNAP), (cur, prev) => { if (cur !== prev) scheduleOnRN(setIndex, cur); });
  const go = (i: number) => {
    const target = Math.max(0, Math.min(AGENTS.length - 1, i));
    haptic.select();
    (ref.current as unknown as ScrollView | null)?.scrollTo({ x: target * SNAP, animated: true });
  };
  // enough room after the last card for it to snap to the start, whatever the screen width
  const tail = Math.max(spacing.md, width - CARD - spacing.md);
  const pointer = Platform.OS === 'web';
  return (
    <View style={{ gap: spacing.s12 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width + spacing.md * 2)}>
      <Animated.ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16}
                           snapToInterval={SNAP} decelerationRate="fast"
                           contentContainerStyle={{ gap: GAP, paddingRight: tail }} style={{ marginHorizontal: -spacing.md }}>
        <View style={{ width: spacing.md - GAP }} />
        {AGENTS.map((a, i) => <Card key={a.key} i={i} x={x} agent={a} />)}
      </Animated.ScrollView>
      <View style={styles.controls}>
        {pointer ? <IconButton icon="chevron-left" label="‹" size={34} onPress={() => go(index - 1)} /> : null}
        <View style={styles.dots}>
          {AGENTS.map((a, i) => <Dot key={a.key} i={i} x={x} color={a.color} onPress={() => go(i)} />)}
        </View>
        {pointer ? <IconButton icon="chevron-right" label="›" size={34} onPress={() => go(index + 1)} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: CARD, height: 170, borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: 6, overflow: 'hidden',
          backgroundColor: 'rgba(16,25,48,0.75)' },
  glow: { position: 'absolute', right: -30, top: -30, width: 40, height: 40, borderRadius: 20, opacity: 0.35 },
  n: { position: 'absolute', right: 14, top: 12, fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1 },
  icon: { width: 52, height: 52, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  title: { fontFamily: fonts.displayMedium, fontSize: 17, color: colors.text },
  desc: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textDim },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dotHit: { width: 26, height: 14, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 22, height: 6, borderRadius: 3 },
});
