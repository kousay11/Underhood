// Wizard progress: one segment per step; the current one fills, finished ones glow.
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useEffect } from 'react';

import { colors, CSS_EASE_OUT, EASE_OUT, fonts } from '../../theme';

function Segment({ state }: { state: 'done' | 'active' | 'todo' }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withTiming(state === 'todo' ? 0 : state === 'active' ? 0.5 : 1, { duration: 420, easing: EASE_OUT }));
  }, [state, p]);
  const fill = useAnimatedStyle(() => ({ width: `${p.get() * 100}%` }));
  return (
    <View style={styles.seg}>
      <Animated.View style={[styles.fill, fill, state !== 'todo' && { boxShadow: `0 0 10px ${colors.cyan}` }]} />
    </View>
  );
}

export function Stepper({ steps, index }: { steps: string[]; index: number }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {steps.map((_, i) => <Segment key={i} state={i < index ? 'done' : i === index ? 'active' : 'todo'} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={styles.count}>{String(index + 1).padStart(2, '0')}<Text style={{ color: colors.textMute }}> / {String(steps.length).padStart(2, '0')}</Text></Text>
        <Animated.Text key={index} style={[styles.name, {
          animationName: { from: { opacity: 0, transform: [{ translateY: 6 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } },
          animationDuration: 320, animationTimingFunction: CSS_EASE_OUT }]}>{steps[index]}</Animated.Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: colors.cyan },
  count: { fontFamily: fonts.mono, fontSize: 12, color: colors.cyan, letterSpacing: 1 },
  name: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textDim, letterSpacing: 0.8, textTransform: 'uppercase' },
});
