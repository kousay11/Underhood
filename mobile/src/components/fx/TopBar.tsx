// Top bar layout shared by every screen: fixed-size side slots that never shrink, a centre that takes the rest and
// truncates its text instead of pushing the buttons out of place.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '../../theme';

export function TopBar({ left, right, title, subtitle, children }: {
  left?: ReactNode; right?: ReactNode; title?: string; subtitle?: ReactNode; children?: ReactNode;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.side}>{left}</View>
      <View style={styles.centre}>
        {children ?? (
          <>
            {title ? <Text style={styles.title} numberOfLines={1}>{title}</Text> : null}
            {typeof subtitle === 'string' ? <Text style={styles.sub} numberOfLines={1}>{subtitle}</Text> : subtitle}
          </>
        )}
      </View>
      <View style={[styles.side, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  side: { width: 44, flexShrink: 0, alignItems: 'flex-start', justifyContent: 'center' },
  centre: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.displayMedium, fontSize: 17, color: colors.text, maxWidth: '100%' },
  sub: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMute, maxWidth: '100%' },
});
