// A tinted pill with a (pulsing when live) dot: "SCANNING", "3 lights", "reliable"... Swapping the label pops it in.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { fonts, radius } from '../../theme';
import { PulseDot } from './PulseDot';

export function StatusPill({ label, color, live, icon }: { label: string; color: string; live?: boolean; icon?: IconName }) {
  return (
    <Animated.View key={label} entering={ZoomIn.springify().damping(14)}
                   style={[styles.pill, { backgroundColor: `${color}1f`, borderColor: `${color}66` }]}>
      {icon ? <MaterialCommunityIcons name={icon} size={12} color={color} /> : <PulseDot color={color} size={6} active={!!live} />}
      <Text style={[styles.text, { color }]} numberOfLines={1}>{label}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4, paddingRight: 9, minHeight: 24, borderRadius: radius.full,
          borderWidth: 1, maxWidth: 190 },
  text: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase' },
});
