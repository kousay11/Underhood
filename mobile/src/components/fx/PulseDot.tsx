// Live status dot: a solid core with a ring that keeps expanding and fading (paused under reduced motion).
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

export function PulseDot({ color, size = 10, active = true }: { color: string; size?: number; active?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <View style={{ width: size * 2.6, height: size * 2.6, alignItems: 'center', justifyContent: 'center' }}>
      {active && !reduced ? (
        <Animated.View
          style={{
            position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: color,
            animationName: { from: { transform: [{ scale: 1 }], opacity: 0.7 }, to: { transform: [{ scale: 2.6 }], opacity: 0 } },
            animationDuration: 1600, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out',
          }}
        />
      ) : null}
      <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color, boxShadow: `0 0 10px ${color}` }} />
    </View>
  );
}
