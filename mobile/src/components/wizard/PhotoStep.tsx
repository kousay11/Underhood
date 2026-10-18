// Step 3 · dashboard: photo for the vision model (drop zone with marching-ants border, preview under the vision
// scanner, full-screen zoom) and/or the 10 lights it knows, ticked directly in a grid (no photo needed).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn, useAnimatedProps, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';

import { useSettings } from '../../lib/settings-context';
import { colors, radius, spacing, type } from '../../theme';
import { GlassCard } from '../fx/GlassCard';
import { NeonButton } from '../fx/NeonButton';
import { PressableScale } from '../fx/PressableScale';
import { ScanOverlay } from '../fx/ScanOverlay';
import { useToast } from '../fx/Toast';
import { ZoomViewer } from '../fx/ZoomViewer';
import { LightPicker } from './LightPicker';
import type { StepProps } from './types';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

function MarchingBorder() {
  const reduced = useReducedMotion();
  const off = useSharedValue(0);
  useEffect(() => { if (!reduced) off.set(withRepeat(withTiming(-28, { duration: 900 }), -1, false)); }, [reduced, off]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: off.get() }));
  // measured, not percentages: on web an absolutely placed <svg> keeps its 300x150 default box
  const [box, setBox] = useState({ w: 0, h: 0 });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none"
          onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {box.w ? (
        <Svg width={box.w} height={box.h}>
          <AnimatedRect x={1} y={1} width={box.w - 2} height={box.h - 2} rx={16} ry={16} fill="none" stroke="rgba(61,224,255,0.65)"
                        strokeWidth={1.5} strokeDasharray="10 4" animatedProps={props} />
        </Svg>
      ) : null}
    </View>
  );
}

export function PhotoStep({ s, set }: StepProps) {
  const { t } = useSettings();
  const toast = useToast();
  const [zoom, setZoom] = useState(false);
  const pick = async (camera: boolean) => {
    if (camera && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { toast.show(t.cameraDenied, 'error'); return; }
    }
    // quality < 1 returns JPEG (never HEIC), which the backend reads directly
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85 };
    const res = camera && Platform.OS !== 'web' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled && res.assets?.[0]) set({ photo: res.assets[0].uri });
  };
  return (
    <View style={{ gap: spacing.md }}>
      <GlassCard title={t.photo} delay={0} glowColor={s.photo ? colors.cyan : undefined}>
        {s.photo ? (
          <Animated.View entering={FadeIn.duration(350)} style={{ gap: spacing.s12 }}>
            <PressableScale onPress={() => setZoom(true)} scale={0.985} radius={radius.md} accessibilityLabel={t.tapToZoom}>
              <View style={styles.preview}>
                <Image source={{ uri: s.photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
                <ScanOverlay label={t.photoReady} />
                <View style={styles.zoomHint}>
                  <MaterialCommunityIcons name="magnify-plus-outline" size={14} color={colors.text} />
                  <Text style={type.tiny}>{t.tapToZoom}</Text>
                </View>
              </View>
            </PressableScale>
            <View style={styles.row}>
              <NeonButton label={t.retake} icon="camera-retake-outline" size="md" variant="ghost" onPress={() => pick(true)} style={{ flex: 1 }} />
              <NeonButton label={t.remove} icon="trash-can-outline" size="md" variant="ghost" onPress={() => set({ photo: null })} style={{ flex: 1 }} />
            </View>
          </Animated.View>
        ) : (
          <View style={{ gap: spacing.s12 }}>
            <View style={styles.drop}>
              <MarchingBorder />
              <Animated.View style={{
                animationName: { from: { transform: [{ translateY: -5 }] }, to: { transform: [{ translateY: 5 }] } },
                animationDuration: 1600, animationIterationCount: 'infinite', animationDirection: 'alternate', animationTimingFunction: 'ease-in-out' }}>
                <MaterialCommunityIcons name="camera-iris" size={48} color={colors.cyan} />
              </Animated.View>
              <Text style={[type.small, { textAlign: 'center', paddingHorizontal: spacing.lg }]}>{t.photoHint}</Text>
            </View>
            <View style={styles.row}>
              <NeonButton label={t.takePhoto} icon="camera" size="md" onPress={() => pick(true)} style={{ flex: 1 }} />
              <NeonButton label={t.pickPhoto} icon="image-multiple-outline" size="md" variant="ghost" onPress={() => pick(false)} style={{ flex: 1 }} />
            </View>
          </View>
        )}
      </GlassCard>
      <GlassCard title={t.lightsPick} delay={90} glowColor={s.lights.length ? colors.amber : undefined}>
        <LightPicker value={s.lights} onChange={(lights) => set({ lights })} />
      </GlassCard>
      {s.photo ? (
        <ZoomViewer visible={zoom} onClose={() => setZoom(false)} title={t.photo} hint={t.zoomHint}>
          <Image source={{ uri: s.photo }} style={{ width: '100%', aspectRatio: 4 / 3 }} contentFit="contain" />
        </ZoomViewer>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000' },
  zoomHint: { position: 'absolute', bottom: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8,
              paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(4,6,12,0.7)' },
  drop: { height: 190, alignItems: 'center', justifyContent: 'center', gap: spacing.s12, borderRadius: 16, backgroundColor: 'rgba(61,224,255,0.04)' },
  row: { flexDirection: 'row', gap: spacing.sm },
});
