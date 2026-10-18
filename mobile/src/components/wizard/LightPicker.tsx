// The 10 warning lights the vision model knows, as a grid you can tick directly (no photo needed). While nothing is
// picked a slow highlight runs through them to invite a tap; a picked light switches on in its colour with a ring
// burst, a springing check and a tint (red ones keep pulsing); the counter rolls and a clear button pops in.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { LIGHTS } from '../../lib/lights';
import { useSettings } from '../../lib/settings-context';
import { colors, CSS_EASE_OUT, CSS_POP, fonts, lightColors, radius } from '../../theme';
import { LightIcon } from '../fx/LightIcon';
import { Odometer } from '../fx/Odometer';
import { PressableScale } from '../fx/PressableScale';

function Cell({ id, colour, label, on, idle, i, onPress }: {
  id: string; colour: string; label: string; on: boolean; idle: boolean; i: number; onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const c = lightColors[colour] ?? colors.amber;
  return (
    <Animated.View entering={ZoomIn.delay(150 + i * 45).springify().damping(14)} style={styles.cellWrap}>
      <PressableScale onPress={onPress} feedback="select" scale={0.88} radius={radius.md} glowColor={c}
                      accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}>
        <Animated.View style={[styles.cell, {
          borderColor: on ? `${c}aa` : 'transparent', backgroundColor: on ? `${c}1c` : 'transparent',
          transform: [{ scale: on ? 1.06 : 1 }],
          transitionProperty: ['borderColor', 'backgroundColor', 'transform'], transitionDuration: 320, transitionTimingFunction: CSS_POP,
        }]}>
          <View>
            {/* one-off burst each time the light is switched on */}
            {on && !reduced ? (
              <Animated.View style={[styles.burst, { borderColor: c,
                animationName: { from: { transform: [{ scale: 0.7 }], opacity: 0.9 }, to: { transform: [{ scale: 2 }], opacity: 0 } },
                animationDuration: 600, animationFillMode: 'forwards', animationTimingFunction: 'ease-out' }]} />
            ) : null}
            <Animated.View style={idle && !reduced ? {
              animationName: { '0%': { opacity: 0.45 }, '8%': { opacity: 1 }, '22%': { opacity: 1 }, '32%': { opacity: 0.45 }, '100%': { opacity: 0.45 } },
              animationDuration: 3600, animationDelay: i * 360, animationIterationCount: 'infinite' } : { opacity: 1 }}>
              <LightIcon id={id} colour={colour} size={42} lit={on || idle} pulse={on && colour === 'red'} />
            </Animated.View>
            {on ? (
              <Animated.View entering={ZoomIn.springify().damping(10)} style={[styles.check, { backgroundColor: c }]}>
                <MaterialCommunityIcons name="check-bold" size={10} color={colors.bg0} />
              </Animated.View>
            ) : null}
          </View>
          <Animated.Text numberOfLines={1} style={[styles.label, { color: on ? colors.text : colors.textDim,
            transitionProperty: 'color', transitionDuration: 250, transitionTimingFunction: CSS_EASE_OUT }]}>{label}</Animated.Text>
        </Animated.View>
      </PressableScale>
    </Animated.View>
  );
}

export function LightPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { settings, t } = useSettings();
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const red = LIGHTS.some((l) => value.includes(l.id) && l.colour === 'red');
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.head}>
        <Text style={[styles.hint, { flex: 1 }]}>{t.lightsPickHint}</Text>
        <View style={[styles.count, { borderColor: value.length ? (red ? colors.red : colors.amber) : colors.border }]}>
          <Odometer value={value.length} size={14} font={fonts.mono} color={value.length ? colors.text : colors.textMute} />
          <Text style={styles.countText}>{t.chosen}</Text>
        </View>
      </View>
      <View style={styles.grid}>
        {LIGHTS.map((l, i) => (
          <Cell key={l.id} id={l.id} colour={l.colour} label={settings.language === 'fr' ? l.fr : l.en} i={i}
                on={value.includes(l.id)} idle={value.length === 0} onPress={() => toggle(l.id)} />
        ))}
      </View>
      {value.length ? (
        <Animated.View entering={FadeIn.duration(200)} style={{ alignItems: 'flex-end' }}>
          <PressableScale onPress={() => onChange([])} radius={radius.full} feedback="tap" scale={0.94} accessibilityLabel={t.clear}>
            <View style={styles.clear}>
              <MaterialCommunityIcons name="close-circle-outline" size={14} color={colors.textDim} />
              <Text style={styles.countText}>{t.clear}</Text>
            </View>
          </PressableScale>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textDim },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.full,
           borderWidth: 1, flexShrink: 0 },
  countText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textDim },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  cellWrap: { width: '19%' },
  cell: { alignItems: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 2, borderRadius: radius.md, borderWidth: 1 },
  burst: { position: 'absolute', left: 0, top: 0, width: 42, height: 42, borderRadius: 21, borderWidth: 2 },
  check: { position: 'absolute', right: -4, top: -4, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
           borderWidth: 2, borderColor: colors.bg1 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 10, textAlign: 'center', maxWidth: '100%' },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full,
           borderWidth: 1, borderColor: colors.border },
});
