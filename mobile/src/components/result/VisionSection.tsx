// Vision, for the mechanic: the normalised dashboard photo with animated, tappable detection boxes, a full-screen
// pinch-zoom preview, the detector's confidence per light and the 10-class strip with the hits lit.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { lightIcon } from '../../lib/lights';
import type { Strings } from '../../lib/i18n';
import type { VisionInfo, WorkOrder } from '../../lib/types';
import { colors, lightColors, radius, spacing, type } from '../../theme';
import { Bars } from '../fx/Bars';
import { DetectionDetail, DetectionOverlay, type Detection } from '../fx/DetectionOverlay';
import { GlassCard } from '../fx/GlassCard';
import { PressableScale } from '../fx/PressableScale';
import { StatusPill } from '../fx/StatusPill';
import { ZoomViewer } from '../fx/ZoomViewer';
import { LightStrip } from '../perception/LightStrip';

export function VisionSection({ uri, headers, vision, woLights, lang, t }: {
  uri: string; headers: Record<string, string>; vision: VisionInfo; woLights: WorkOrder['perception']['lights']; lang: 'fr' | 'en'; t: Strings;
}) {
  const [sel, setSel] = useState<Detection | null>(null);
  const [zoom, setZoom] = useState(false);
  const lights = vision.lights ?? [];
  const red = lights.some((l) => l.colour === 'red');
  return (
    <GlassCard title={t.visionSection} glowColor={red ? colors.red : colors.amber}
               right={<StatusPill label={`YOLO11 · ${lights.length}`} color={red ? colors.red : colors.amber} icon="eye-outline" />}>
      <View>
        <DetectionOverlay uri={uri} headers={headers} imageSize={vision.image_size} detections={lights} lang={lang} onSelect={setSel} />
        <View style={styles.zoomBtn}>
          <PressableScale onPress={() => setZoom(true)} radius={18} glowColor={colors.cyan} scale={0.9} accessibilityLabel={t.zoom}>
            <View style={styles.zoomInner}>
              <MaterialCommunityIcons name="arrow-expand" size={18} color={colors.text} />
            </View>
          </PressableScale>
        </View>
      </View>
      <Text style={type.tiny}>{t.tapBox}</Text>
      {sel ? <DetectionDetail key={`${sel.light_id}${sel.box?.join()}`} d={sel} lang={lang} /> : null}
      <LightStrip scanning={false} found={lights} lang={lang} />
      <Bars delay={300} items={lights.map((l) => {
        const ref = woLights.find((w) => w.light_id === l.light_id)?.ref;
        return {
          label: `${ref ? `${ref} · ` : ''}${(lang === 'fr' ? l.name_fr : l.name_en) ?? l.light_id}`,
          value: l.confidence ?? 0, color: lightColors[l.colour ?? ''] ?? colors.cyan, icon: lightIcon(l.light_id),
          hint: l.colour ? `${t.colours[l.colour] ?? l.colour}` : undefined,
        };
      })} />
      <ZoomViewer visible={zoom} onClose={() => setZoom(false)} title={t.visionSection} hint={t.zoomHint}>
        <DetectionOverlay uri={uri} headers={headers} imageSize={vision.image_size} detections={lights} lang={lang} rounded={false} />
      </ZoomViewer>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  zoomBtn: { position: 'absolute', right: spacing.sm, bottom: spacing.sm },
  zoomInner: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
               backgroundColor: 'rgba(4,6,12,0.7)', borderWidth: 1, borderColor: colors.borderStrong },
  radius: { borderRadius: radius.md },
});
