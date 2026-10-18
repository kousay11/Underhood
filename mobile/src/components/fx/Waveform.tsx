// Audio waveform: bars grow in one after another; during playback the played part lights up.
// Live mode (recording): bars follow the microphone level with a short transition.
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { colors, CSS_EASE_OUT } from '../../theme';

function resample(data: number[], n: number, stretch: boolean) {
  if (!data.length) return Array.from({ length: n }, () => 0.08);
  const out = Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * data.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * data.length) / n));
    const slice = data.slice(a, b);
    return slice.reduce((s, x) => s + x, 0) / slice.length;
  });
  if (stretch) {
    // a steady engine gives a nearly flat envelope: spread its range so the texture shows
    const lo = Math.min(...out);
    const hi = Math.max(...out);
    if (hi - lo > 1e-3) return out.map((v) => 0.12 + (0.88 * (v - lo)) / (hi - lo));
  }
  return out.map((v) => Math.max(0.06, Math.min(1, v)));
}

function BarsRow({ values, h, color, gap, animateIn, live }: { values: number[]; h: number; color: string; gap: number; animateIn: boolean; live?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: h, gap }}>
      {values.map((v, i) => (
        <Animated.View
          key={i}
          style={[
            { flex: 1, height: h, borderRadius: 3, backgroundColor: color, transform: [{ scaleY: v }] },
            live && { transitionProperty: 'transform', transitionDuration: 110, transitionTimingFunction: CSS_EASE_OUT },
            animateIn && !live && {
              animationName: { from: { transform: [{ scaleY: 0.02 }], opacity: 0 }, to: { transform: [{ scaleY: v }], opacity: 1 } },
              animationDuration: 520, animationDelay: i * 14, animationFillMode: 'both', animationTimingFunction: CSS_EASE_OUT,
            },
          ]}
        />
      ))}
    </View>
  );
}

export function Waveform({ data, bars = 48, height = 64, color = colors.cyan, dim = 'rgba(255,255,255,0.14)', progress, live, animateIn = true, stretch }: {
  data: number[]; bars?: number; height?: number; color?: string; dim?: string;
  progress?: SharedValue<number>; live?: boolean; animateIn?: boolean; stretch?: boolean;
}) {
  const values = useMemo(() => resample(data, bars, !!stretch), [data, bars, stretch]);
  const [w, setW] = useState(0);
  const clip = useAnimatedStyle(() => ({ width: progress ? Math.max(0, Math.min(1, progress.get())) * w : w }));
  const gap = 3;
  if (!progress) return <BarsRow values={values} h={height} color={color} gap={gap} animateIn={animateIn} live={live} />;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }}>
      <BarsRow values={values} h={height} color={dim} gap={gap} animateIn={animateIn} />
      {/* played part: the same bars in colour, clipped to the playback position */}
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' }, clip]}>
        <View style={{ width: w }}>
          <BarsRow values={values} h={height} color={color} gap={gap} animateIn={false} />
        </View>
      </Animated.View>
    </View>
  );
}
