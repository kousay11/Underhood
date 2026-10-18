// The dashboard photo with the vision model's detections drawn on it: boxes pop in one by one with a spring,
// red lights pulse, tapping a box selects it (the rest dims) and shows its details.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { lightIcon, lightLabel } from '../../lib/lights';
import { colors, CSS_EASE_OUT, fonts, lightColors, radius } from '../../theme';
import { ScanOverlay } from './ScanOverlay';

const COLOUR_FR: Record<string, string> = { red: 'rouge', amber: 'orange', orange: 'orange', green: 'vert', blue: 'bleu', white: 'blanc' };

export type Detection = { light_id: string; box?: number[] | null; colour?: string; confidence?: number; name_fr?: string; name_en?: string };

function Box({ d, i, scale, selected, dimmed, onPress, lang }: {
  d: Detection; i: number; scale: number; selected: boolean; dimmed: boolean; onPress: () => void; lang: 'fr' | 'en';
}) {
  const reduced = useReducedMotion();
  const entering = useMemo(() => ZoomIn.delay(350 + i * 220).springify().damping(13), [i]);
  if (!d.box) return null;
  const [x1, y1, x2, y2] = d.box;
  const c = lightColors[d.colour ?? ''] ?? colors.cyan;
  const pad = 4;
  const left = x1 * scale - pad;
  const top = y1 * scale - pad;
  const w = (x2 - x1) * scale + pad * 2;
  const h = (y2 - y1) * scale + pad * 2;
  return (
    <Animated.View entering={entering} style={{ position: 'absolute', left, top, width: w, height: h }}>
      <Pressable onPress={onPress} hitSlop={10} style={StyleSheet.absoluteFill} accessibilityRole="button"
                 accessibilityLabel={`${lightLabel(d.light_id, lang)} ${Math.round((d.confidence ?? 0) * 100)}%`}>
        <Animated.View
          style={[StyleSheet.absoluteFill, {
            borderRadius: 8, borderWidth: selected ? 3 : 2, borderColor: c, backgroundColor: `${c}1c`,
            boxShadow: `0 0 ${selected ? 22 : 12}px ${c}`, opacity: dimmed ? 0.3 : 1,
            transitionProperty: 'opacity', transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT,
          }, d.colour === 'red' && !reduced && !dimmed && {
            animationName: { from: { opacity: 1 }, to: { opacity: 0.55 } }, animationDuration: 700,
            animationIterationCount: 'infinite', animationDirection: 'alternate',
          }]}
        />
      </Pressable>
      <View style={[styles.tag, { backgroundColor: c, opacity: dimmed ? 0.35 : 1 }]} pointerEvents="none">
        <MaterialCommunityIcons name={lightIcon(d.light_id)} size={11} color={colors.bg0} />
        <Text style={styles.tagText}>{Math.round((d.confidence ?? 0) * 100)}%</Text>
      </View>
    </Animated.View>
  );
}

export function DetectionOverlay({ uri, headers, imageSize, detections, scanning, lang = 'fr', onSelect, rounded = true }: {
  uri: string; headers?: Record<string, string>; imageSize?: number[] | null; detections: Detection[];
  scanning?: boolean; lang?: 'fr' | 'en'; onSelect?: (d: Detection | null) => void; rounded?: boolean;
}) {
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  // stable source; no headers object when there is no key (plain <img> on web, no CORS preflight)
  const source = useMemo(() => (headers && Object.keys(headers).length ? { uri, headers } : { uri }), [uri, headers]);
  const [iw, ih] = imageSize && imageSize.length === 2 ? imageSize : [4, 3];
  const scale = w / iw;
  const select = (i: number) => {
    haptic.select();
    const next = sel === i ? null : i;
    setSel(next);
    onSelect?.(next === null ? null : detections[next]);
  };
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}
          style={{ width: '100%', aspectRatio: iw / ih, borderRadius: rounded ? radius.md : 0, overflow: 'hidden', backgroundColor: '#000' }}>
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={350} />
      <Animated.View entering={FadeIn.duration(500)} style={[StyleSheet.absoluteFill, { backgroundColor: sel !== null ? 'rgba(0,0,0,0.35)' : 'transparent' }]} pointerEvents="none" />
      {w > 0 && !scanning ? detections.map((d, i) => (
        <Box key={`${d.light_id}${i}`} d={d} i={i} scale={scale} selected={sel === i} dimmed={sel !== null && sel !== i}
             onPress={() => select(i)} lang={lang} />
      )) : null}
      {scanning ? <ScanOverlay label={lang === 'fr' ? 'VISION IA · ANALYSE' : 'AI VISION · SCANNING'} /> : null}
    </View>
  );
}

export function DetectionDetail({ d, lang }: { d: Detection; lang: 'fr' | 'en' }) {
  const c = lightColors[d.colour ?? ''] ?? colors.cyan;
  return (
    <Animated.View entering={FadeInDown.duration(260)} style={[styles.detail, { borderColor: `${c}66` }]}>
      <View style={[styles.detailIcon, { backgroundColor: `${c}22`, boxShadow: `0 0 18px ${c}88` }]}>
        <MaterialCommunityIcons name={lightIcon(d.light_id)} size={22} color={c} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.detailTitle}>{(lang === 'fr' ? d.name_fr : d.name_en) ?? lightLabel(d.light_id, lang)}</Text>
        <Text style={styles.detailSub}>
          {(lang === 'fr' ? 'Couleur lue : ' : 'Colour read: ') + ((lang === 'fr' ? COLOUR_FR[d.colour ?? ''] : d.colour) ?? d.colour ?? '?')}
          {' · '}{Math.round((d.confidence ?? 0) * 100)}%
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tag: { position: 'absolute', top: -18, left: -1, flexDirection: 'row', alignItems: 'center', gap: 3,
         paddingHorizontal: 5, paddingVertical: 1, borderRadius: 6 },
  tagText: { fontFamily: fonts.mono, fontSize: 10, color: colors.bg0 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md, borderWidth: 1,
            backgroundColor: 'rgba(255,255,255,0.04)' },
  detailIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  detailTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  detailSub: { fontFamily: fonts.body, fontSize: 12, color: colors.textDim, marginTop: 2 },
});
