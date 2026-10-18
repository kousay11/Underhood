// A brand logo on a light enamel tile (many logos are black or navy and vanish on the dark theme); falls back to
// the brand's initials when there is no logo.
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { brandLogo } from '../../lib/brands';
import { colors, fonts } from '../../theme';

export function BrandBadge({ make, size = 48, glow }: { make?: string | null; size?: number; glow?: string }) {
  const logo = brandLogo(make);
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.28 },
                  glow && { boxShadow: `0 0 ${Math.round(size * 0.45)}px ${glow}` }]}>
      {logo ? (
        <Image source={logo} style={{ width: size * 0.78, height: size * 0.78 }} contentFit="contain" transition={200}
               accessibilityLabel={make ?? undefined} />
      ) : (
        <Text style={[styles.initials, { fontSize: size * 0.34 }]}>{(make ?? '?').slice(0, 2).toUpperCase()}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#F3F5FA',
          borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
          boxShadow: 'inset 0 -6px 12px rgba(10,20,50,0.10), 0 4px 14px rgba(0,0,0,0.35)' },
  initials: { fontFamily: fonts.display, color: colors.bg2 },
});
