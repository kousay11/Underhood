// Three dots hopping in turn: "an agent is working on it".
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

export function TypingDots({ color, size = 5 }: { color: string; size?: number }) {
  const reduced = useReducedMotion();
  return (
    <View style={{ flexDirection: 'row', gap: size * 0.8, alignItems: 'center', height: size * 3 }}>
      {[0, 1, 2].map((i) => (
        <Animated.View key={i} style={[{ width: size, height: size, borderRadius: size, backgroundColor: color },
          !reduced && {
            animationName: { '0%': { transform: [{ translateY: 0 }], opacity: 0.4 }, '30%': { transform: [{ translateY: -size }], opacity: 1 },
                             '60%': { transform: [{ translateY: 0 }], opacity: 0.4 }, '100%': { transform: [{ translateY: 0 }], opacity: 0.4 } },
            animationDuration: 1100, animationDelay: i * 160, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
          }]} />
      ))}
    </View>
  );
}
