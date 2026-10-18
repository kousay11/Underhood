// Circular progress with a gradient stroke. `progress` animates the arc; without it the ring spins (busy).
import { useEffect, useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { colors, EASE_OUT } from '../../theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function Ring({ progress, size = 64, stroke = 6, colorsFrom = [colors.cyan, colors.violet], track = 'rgba(255,255,255,0.08)',
                       children, duration = 1000, delay = 0, linear }: {
  progress?: number; size?: number; stroke?: number; colorsFrom?: [string, string]; track?: string; children?: ReactNode;
  duration?: number; delay?: number; linear?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const spin = progress === undefined;
  const p = useSharedValue(0);
  useEffect(() => {
    if (!spin) p.set(withDelay(delay, withTiming(progress!, { duration, easing: linear ? undefined : EASE_OUT })));
  }, [progress, spin, duration, delay, linear, p]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - (spin ? 0.28 : p.get())) }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={[{ position: 'absolute', width: size, height: size, transform: [{ rotate: '-90deg' }] },
                spin && !reduced && {
                  animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: '360deg' }] } },
                  animationDuration: 1100, animationIterationCount: 'infinite', animationTimingFunction: 'linear',
                }]}>
        <Svg width={size} height={size}>
          <Defs>
            <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colorsFrom[0]} />
              <Stop offset="1" stopColor={colorsFrom[1]} />
            </LinearGradient>
          </Defs>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
          <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={`url(#g${id})`} strokeWidth={stroke} fill="none"
                          strokeLinecap="round" strokeDasharray={`${c} ${c}`} animatedProps={animatedProps} />
        </Svg>
      </Animated.View>
      {children}
    </View>
  );
}
