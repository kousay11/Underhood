// Skeleton placeholder with a light sweep (loading states keep their layout instead of a spinner blink).
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { radius as R } from '../../theme';

export function Shimmer({ height = 16, width = '100%', radius = R.sm }: { height?: number; width?: DimensionValue; radius?: number }) {
  const reduced = useReducedMotion();
  return (
    <View style={{ height, width, borderRadius: radius, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)' }}>
      {!reduced ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, {
            animationName: { from: { transform: [{ translateX: '-100%' }] }, to: { transform: [{ translateX: '100%' }] } },
            animationDuration: 1400, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
          }]}>
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(160,200,255,0.14)', 'rgba(255,255,255,0)']}
                          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}
    </View>
  );
}
