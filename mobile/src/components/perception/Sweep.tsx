// A glowing scan line that sweeps across its parent, left to right, over and over ("the model is listening").
// Place it inside a relatively positioned box; it fills it and ignores touches.
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

export function Sweep({ color, duration = 1700 }: { color: string; duration?: number }) {
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  if (reduced) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Animated.View style={[styles.beam, {
          animationName: { from: { transform: [{ translateX: -40 }] }, to: { transform: [{ translateX: w }] } },
          animationDuration: duration, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
        }]}>
          <LinearGradient colors={['rgba(0,0,0,0)', `${color}55`, 'rgba(0,0,0,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                          style={StyleSheet.absoluteFill} />
          <View style={[styles.line, { backgroundColor: color, boxShadow: `0 0 12px 2px ${color}` }]} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  beam: { position: 'absolute', top: -6, bottom: -6, left: 0, width: 40 },
  line: { position: 'absolute', left: 19, top: 0, bottom: 0, width: 2, borderRadius: 1 },
});
