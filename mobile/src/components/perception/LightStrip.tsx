// The 10 warning lights the vision model knows. While it scans, a highlight ripples across them; once it is done,
// the detected ones light up in their read colour (red ones pulse) and the rest fade back.
import { ScrollView, StyleSheet, Text } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { LIGHTS } from '../../lib/lights';
import type { DetectedLight } from '../../lib/types';
import { colors, CSS_POP, fonts } from '../../theme';
import { LightIcon } from '../fx/LightIcon';

export function LightStrip({ scanning, found, lang }: { scanning: boolean; found: DetectedLight[]; lang: 'fr' | 'en' }) {
  const reduced = useReducedMotion();
  const byId = Object.fromEntries(found.map((d) => [d.light_id, d]));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {LIGHTS.map((l, i) => {
        const hit = byId[l.id];
        return (
          <Animated.View key={l.id} style={[styles.item, {
            opacity: scanning ? 1 : hit ? 1 : 0.28,
            transform: [{ scale: !scanning && hit ? 1.08 : 1 }],
            transitionProperty: ['opacity', 'transform'], transitionDuration: 450, transitionDelay: hit ? 120 : i * 25,
            transitionTimingFunction: CSS_POP,
          }, scanning && !reduced && {
            animationName: { '0%': { opacity: 0.25 }, '18%': { opacity: 1 }, '40%': { opacity: 0.25 }, '100%': { opacity: 0.25 } },
            animationDuration: 1500, animationDelay: i * 110, animationIterationCount: 'infinite',
          }]}>
            <LightIcon id={l.id} colour={hit?.colour ?? l.colour} size={30} lit={scanning || !!hit}
                       pulse={!!hit && hit.colour === 'red'} />
            <Text style={[styles.text, hit && { color: colors.text }]} numberOfLines={1}>{lang === 'fr' ? l.fr : l.en}</Text>
          </Animated.View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10, paddingVertical: 4, paddingHorizontal: 2 },
  item: { alignItems: 'center', gap: 4, width: 58 },
  text: { fontFamily: fonts.bodyMedium, fontSize: 9.5, color: colors.textMute, textAlign: 'center' },
});
