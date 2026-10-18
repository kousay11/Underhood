// Living background: slow drifting light blobs over a deep gradient, plus a faint HUD grid.
// Purpose: atmosphere (delight). UI thread only: CSS keyframes on transform; static under reduced motion.
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useId } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';

import { colors, gradients } from '../../theme';

type BlobProps = { color: string; size: number; top: number | `${number}%`; left: number | `${number}%`; dx: number; dy: number; duration: number; delay?: number };

// a soft orb: radial gradient fading to nothing, twice the nominal size so the falloff is gentle
function Blob({ color, size, top, left, dx, dy, duration, delay = 0 }: BlobProps) {
  const reduced = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const d = size * 2;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', top, left, width: d, height: d, marginLeft: -size / 2, marginTop: -size / 2 },
        !reduced && {
          animationName: {
            from: { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
            to: { transform: [{ translateX: dx }, { translateY: dy }, { scale: 1.3 }] },
          },
          animationDuration: duration,
          animationDelay: delay,
          animationIterationCount: 'infinite',
          animationDirection: 'alternate',
          animationTimingFunction: 'ease-in-out',
        },
      ]}>
      <Svg width={d} height={d}>
        <Defs>
          <RadialGradient id={`b${id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.62} />
            <Stop offset="0.45" stopColor={color} stopOpacity={0.26} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size} cy={size} r={size} fill={`url(#b${id})`} />
      </Svg>
    </Animated.View>
  );
}

function Grid() {
  const { width, height } = useWindowDimensions();
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id="grid" width={28} height={28} patternUnits="userSpaceOnUse">
          <Line x1={0} y1={0} x2={28} y2={0} stroke="#8FB3FF" strokeWidth={0.5} opacity={0.08} />
          <Line x1={0} y1={0} x2={0} y2={28} stroke="#8FB3FF" strokeWidth={0.5} opacity={0.08} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#grid)" />
    </Svg>
  );
}

export const Aurora = memo(function Aurora({ tint = colors.cyan, accent = colors.violet }: { tint?: string; accent?: string }) {
  return (
    // clipped: the glows drift past the screen edge, and on web anything wider than the window lets the page pan sideways
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
      <LinearGradient colors={[...gradients.screen]} style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} />
      <Blob color={tint} size={180} top={-40} left={-50} dx={60} dy={40} duration={13000} />
      <Blob color={accent} size={160} top="38%" left="62%" dx={-70} dy={50} duration={17000} delay={1200} />
      <Blob color={colors.blue} size={140} top="78%" left={-30} dx={80} dy={-60} duration={15000} delay={600} />
      <Grid />
      <LinearGradient
        colors={['rgba(4,6,12,0)', 'rgba(4,6,12,0.55)']}
        style={[StyleSheet.absoluteFill, { top: '55%' }]}
      />
    </View>
  );
});
