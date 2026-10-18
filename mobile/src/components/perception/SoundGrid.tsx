// The 9 engine sounds the audio model knows, as tiles. While it listens, a wave runs through them; when it has
// answered, the winner grows and glows with a "1" badge, runners-up get "2" and "3", the rest fade back.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { SOUNDS } from '../../lib/lights';
import { colors, CSS_POP, fonts, radius } from '../../theme';

export function SoundGrid({ listening, ranking, lang }: { listening: boolean; ranking: string[]; lang: 'fr' | 'en' }) {
  const reduced = useReducedMotion();
  return (
    <View style={styles.grid}>
      {SOUNDS.map((s, i) => {
        const rank = ranking.indexOf(s.id);
        const c = s.normal ? colors.green : colors.amber;
        const win = rank === 0;
        const ranked = rank >= 0 && !listening;
        return (
          <Animated.View key={s.id} style={[styles.tile, {
            borderColor: ranked ? (win ? c : `${c}66`) : colors.border,
            backgroundColor: win && !listening ? `${c}22` : 'rgba(255,255,255,0.03)',
            boxShadow: win && !listening ? `0 0 20px ${c}88` : 'none',
            opacity: listening ? 1 : ranked ? 1 : 0.32,
            transform: [{ scale: win && !listening ? 1.06 : 1 }],
            transitionProperty: ['opacity', 'transform', 'borderColor', 'backgroundColor'], transitionDuration: 480,
            transitionDelay: ranked ? 150 + rank * 120 : 0, transitionTimingFunction: CSS_POP,
          }, listening && !reduced && {
            animationName: { '0%': { opacity: 0.3, transform: [{ scale: 1 }] }, '20%': { opacity: 1, transform: [{ scale: 1.05 }] },
                             '45%': { opacity: 0.3, transform: [{ scale: 1 }] }, '100%': { opacity: 0.3, transform: [{ scale: 1 }] } },
            animationDuration: 1800, animationDelay: ((i % 3) + Math.floor(i / 3)) * 140, animationIterationCount: 'infinite',
          }]}>
            <MaterialCommunityIcons name={s.icon} size={20} color={ranked || listening ? c : colors.textMute} />
            <Text style={[styles.text, ranked && { color: colors.text }]} numberOfLines={2}>{lang === 'fr' ? s.fr : s.en}</Text>
            {ranked ? (
              <Animated.View entering={ZoomIn.delay(300 + rank * 140).springify().damping(10)}
                             style={[styles.badge, { backgroundColor: win ? c : colors.surfaceSolid, borderColor: c }]}>
                <Text style={[styles.badgeText, { color: win ? colors.bg0 : c }]}>{rank + 1}</Text>
              </Animated.View>
            ) : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '31.5%', flexGrow: 1, alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 4, borderRadius: radius.md,
          borderWidth: 1 },
  text: { fontFamily: fonts.bodyMedium, fontSize: 10.5, lineHeight: 13, color: colors.textDim, textAlign: 'center' },
  badge: { position: 'absolute', top: -7, right: -5, width: 20, height: 20, borderRadius: 10, borderWidth: 1.5,
           alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.display, fontSize: 11 },
});
