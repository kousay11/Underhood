// Brand picker: every brand of the manuals catalog with its logo, in a scrolling grid that filters live as you type
// (tiles spring out and the rest glide into place). Picking one collapses the grid into a single brand card;
// "Change" opens it again. A brand outside the catalog can still be used as typed.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition, ZoomIn, ZoomOut } from 'react-native-reanimated';

import { BRANDS, fold } from '../../lib/brands';
import { useSettings } from '../../lib/settings-context';
import { colors, CSS_EASE_OUT, CSS_POP, fonts, radius, spacing, type } from '../../theme';
import { BrandBadge } from '../fx/BrandBadge';
import { NeonButton } from '../fx/NeonButton';
import { Odometer } from '../fx/Odometer';
import { PressableScale } from '../fx/PressableScale';

const COLS = 4;
const GAP = 10;
const LAYOUT = LinearTransition.springify().damping(18).stiffness(180);

function Tile({ name, width, selected, onPress, i }: { name: string; width: number; selected: boolean; onPress: () => void; i: number }) {
  return (
    <Animated.View entering={ZoomIn.delay(Math.min(i, 12) * 25).springify().damping(14)} exiting={ZoomOut.duration(140)}
                   layout={LAYOUT} style={{ width }}>
      <PressableScale onPress={onPress} feedback="select" glowColor={colors.cyan} radius={radius.md} scale={0.92}
                      accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={name}>
        <Animated.View style={[styles.tile, {
          borderColor: selected ? colors.cyan : colors.border, backgroundColor: selected ? 'rgba(61,224,255,0.1)' : 'rgba(255,255,255,0.03)',
          transform: [{ scale: selected ? 1.04 : 1 }],
          transitionProperty: ['borderColor', 'backgroundColor', 'transform'], transitionDuration: 260, transitionTimingFunction: CSS_POP,
        }]}>
          <BrandBadge make={name} size={Math.min(54, width - 18)} glow={selected ? 'rgba(61,224,255,0.7)' : undefined} />
          <Text style={[styles.name, selected && { color: colors.text }]} numberOfLines={1}>{name}</Text>
        </Animated.View>
      </PressableScale>
    </Animated.View>
  );
}

export function BrandPicker({ value, catalog, onChange }: { value?: string; catalog: string[]; onChange: (make: string) => void }) {
  const { t } = useSettings();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(!value);
  const [focused, setFocused] = useState(false);
  const [w, setW] = useState(0);
  const all = useMemo(() => {
    const seen = new Map<string, string>();
    for (const b of [...catalog, ...BRANDS]) if (!seen.has(fold(b))) seen.set(fold(b), b);
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [catalog]);
  const q = fold(query);
  const shown = useMemo(() => {
    if (!q) return all;
    // names starting with the query first, then names containing it
    return all.filter((b) => fold(b).includes(q)).sort((a, b) => Number(!fold(a).startsWith(q)) - Number(!fold(b).startsWith(q)));
  }, [all, q]);
  const tileW = w ? (w - GAP * (COLS - 1)) / COLS : 0;
  const pick = (b: string) => { onChange(b); setQuery(''); setOpen(false); };

  if (value && !open) {
    return (
      <Animated.View key="picked" entering={FadeIn.duration(300)} layout={LAYOUT} style={styles.picked}>
        <Animated.View entering={ZoomIn.springify().damping(10)}>
          <BrandBadge make={value} size={64} glow="rgba(61,224,255,0.55)" />
        </Animated.View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.pickedName} numberOfLines={1}>{value}</Text>
        </View>
        <NeonButton label={t.change} icon="swap-horizontal" size="md" variant="ghost" onPress={() => setOpen(true)} />
      </Animated.View>
    );
  }

  return (
    <Animated.View key="grid" entering={FadeIn.duration(250)} style={{ gap: spacing.s12 }}>
      <Animated.View style={[styles.search, {
        borderColor: focused ? colors.cyan : colors.border, boxShadow: focused ? '0 0 18px rgba(61,224,255,0.3)' : 'none',
        transitionProperty: 'borderColor', transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT,
      }]}>
        <MaterialCommunityIcons name="magnify" size={19} color={focused ? colors.cyan : colors.textDim} />
        <TextInput value={query} onChangeText={setQuery} placeholder={t.searchMake} placeholderTextColor={colors.textMute}
                   style={styles.searchInput} autoCorrect={false} autoCapitalize="words" onFocus={() => setFocused(true)}
                   onBlur={() => setFocused(false)} onSubmitEditing={() => { if (shown[0]) pick(shown[0]); else if (query.trim()) pick(query.trim()); }} />
        <View style={styles.count}>
          <Odometer value={shown.length} size={13} font={fonts.mono} color={colors.cyan} />
          <Text style={type.tiny}>{t.brandsCount}</Text>
        </View>
      </Animated.View>

      <View style={styles.box}>
        <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} style={styles.scroll}
                    contentContainerStyle={styles.grid} keyboardShouldPersistTaps="handled"
                    onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width) - 1)}>
          {tileW ? shown.map((b, i) => (
            <Tile key={b} name={b} width={tileW} i={i} selected={fold(value ?? '') === fold(b)} onPress={() => pick(b)} />
          )) : null}
          {!shown.length ? (
            <Animated.View entering={FadeInDown.duration(250)} style={styles.empty}>
              <MaterialCommunityIcons name="car-off" size={28} color={colors.textMute} />
              <Text style={type.small}>{t.noBrand}</Text>
            </Animated.View>
          ) : null}
        </ScrollView>
        {/* fades hint that the grid scrolls */}
        <LinearGradient pointerEvents="none" colors={['rgba(13,22,44,0.95)', 'rgba(13,22,44,0)']} style={[styles.fade, { top: 0 }]} />
        <LinearGradient pointerEvents="none" colors={['rgba(13,22,44,0)', 'rgba(13,22,44,0.95)']} style={[styles.fade, { bottom: 0 }]} />
      </View>

      {query.trim() && !shown.length ? (   // a brand outside the catalog, used as typed
        <Animated.View entering={FadeInDown.duration(220)}>
          <PressableScale onPress={() => pick(query.trim())} radius={radius.md} glowColor={colors.violet} feedback="select"
                          accessibilityLabel={`${t.useBrand} ${query.trim()}`}>
            <View style={styles.custom}>
              <MaterialCommunityIcons name="pencil-plus-outline" size={18} color={colors.violet} />
              <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>{t.useBrand} « {query.trim()} »</Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color={colors.textDim} />
            </View>
          </PressableScale>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 10, borderRadius: radius.md,
            backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 11, fontFamily: fonts.body, fontSize: 15, color: colors.text,
                 outlineStyle: 'none' } as never,
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  box: { borderRadius: radius.md, overflow: 'hidden' },
  scroll: { maxHeight: 336 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: GAP, paddingVertical: 12 },
  fade: { position: 'absolute', left: 0, right: 0, height: 16 },
  tile: { alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 4, borderRadius: radius.md, borderWidth: 1 },
  name: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textDim, maxWidth: '100%' },
  empty: { width: '100%', alignItems: 'center', gap: 6, paddingVertical: spacing.lg },
  custom: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, borderWidth: 1,
            borderColor: 'rgba(139,92,255,0.45)', backgroundColor: 'rgba(139,92,255,0.08)' },
  picked: { flexDirection: 'row', alignItems: 'center', gap: spacing.s12 },
  pickedName: { fontFamily: fonts.display, fontSize: 22, color: colors.text },
});
