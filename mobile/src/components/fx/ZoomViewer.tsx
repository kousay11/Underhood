// Full-screen preview: pinch to zoom, drag to pan, double-tap to zoom in/out, swipe down (or flick) to close.
// All gesture work stays on the UI thread; springs carry the finger's velocity.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation, FadeIn, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, EASE_OUT, fonts, springs } from '../../theme';

function project(v: number, rate = 0.998) {
  'worklet';
  return ((v / 1000) * rate) / (1 - rate);
}

export function ZoomViewer({ visible, onClose, children, title, hint = 'Pincer pour zoomer · double-tap · glisser vers le bas pour fermer' }: {
  visible: boolean; onClose: () => void; children: ReactNode; title?: string; hint?: string;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const dismissY = useSharedValue(0);
  const appear = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      scale.set(1); savedScale.set(1); tx.set(0); ty.set(0); dismissY.set(0);
      appear.set(0);
      appear.set(withTiming(1, { duration: 320, easing: EASE_OUT }));
    }
  }, [visible, scale, savedScale, tx, ty, dismissY, appear]);

  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onStart(() => { savedScale.set(scale.get()); })
      .onUpdate((e) => { scale.set(Math.max(0.8, Math.min(5, savedScale.get() * e.scale))); })
      .onEnd(() => {
        if (scale.get() < 1) { scale.set(withSpring(1, springs.settle)); tx.set(withSpring(0)); ty.set(withSpring(0)); }
      });
    const pan = Gesture.Pan()
      .onStart(() => { sx.set(tx.get()); sy.set(ty.get()); })
      .onUpdate((e) => {
        if (scale.get() > 1.01) { tx.set(sx.get() + e.translationX); ty.set(sy.get() + e.translationY); }
        else dismissY.set(Math.max(0, e.translationY));              // at 1x a downward drag dismisses
      })
      .onEnd((e) => {
        if (scale.get() <= 1.01) {
          if (dismissY.get() + project(e.velocityY) > height * 0.22) {
            dismissY.set(withSpring(height, { ...springs.sheet, velocity: e.velocityY, overshootClamping: true }, (f) => {
              if (f) scheduleOnRN(onClose);
            }));
          } else {
            dismissY.set(withSpring(0, { ...springs.snap, velocity: e.velocityY }));
          }
        }
      });
    const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd(() => {
      if (scale.get() > 1.2) { scale.set(withSpring(1, springs.settle)); tx.set(withSpring(0)); ty.set(withSpring(0)); }
      else scale.set(withSpring(2.5, springs.snap));
    });
    return Gesture.Simultaneous(pinch, pan, doubleTap);
  }, [height, onClose]);   // eslint-disable-line react-hooks/exhaustive-deps

  const content = useAnimatedStyle(() => ({
    transform: [{ translateY: dismissY.get() }, { translateX: tx.get() }, { translateY: ty.get() },
                { scale: scale.get() * interpolate(dismissY.get(), [0, height], [1, 0.7], Extrapolation.CLAMP) }],
  }));
  const backdrop = useAnimatedStyle(() => ({
    opacity: appear.get() * interpolate(dismissY.get(), [0, height * 0.5], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(2,4,10,0.96)' }, backdrop]} />
        <GestureDetector gesture={gesture}>
          <Animated.View style={[styles.center, content]}>
            <Animated.View entering={FadeIn.duration(260)} style={{ width: '100%' }}>{children}</Animated.View>
          </Animated.View>
        </GestureDetector>
        <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={14} style={styles.close} accessibilityRole="button" accessibilityLabel="Fermer">
            <MaterialCommunityIcons name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <Text style={[styles.hint, { bottom: insets.bottom + 18 }]}>{hint}</Text>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 8 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  title: { flex: 1, fontFamily: fonts.displayMedium, fontSize: 16, color: colors.text },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  hint: { position: 'absolute', alignSelf: 'center', fontFamily: fonts.body, fontSize: 12, color: colors.textMute },
});
