// Round glass icon button (header actions). `spin` rotates the icon once per press (e.g. settings gear).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { colors, CSS_EASE_OUT } from '../../theme';
import { PressableScale } from './PressableScale';

export function IconButton({ icon, onPress, label, spin, color = colors.text, size = 44 }: {
  icon: IconName; onPress: () => void; label: string; spin?: boolean; color?: string; size?: number;
}) {
  const [turns, setTurns] = useState(0);
  return (
    <PressableScale onPress={() => { if (spin) setTurns((t) => t + 1); onPress(); }} radius={size / 2} glowColor={colors.cyan}
                    accessibilityLabel={label} scale={0.9}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
                     backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: colors.border }}>
        <Animated.View style={{ transform: [{ rotate: `${turns * 120}deg` }], transitionProperty: 'transform',
                                transitionDuration: 500, transitionTimingFunction: CSS_EASE_OUT }}>
          <MaterialCommunityIcons name={icon} size={size * 0.48} color={color} />
        </Animated.View>
      </View>
    </PressableScale>
  );
}
