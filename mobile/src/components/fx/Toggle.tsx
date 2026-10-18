// Switch: the thumb slides and the track lights up in the accent colour.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { colors, CSS_EASE_OUT } from '../../theme';

export function Toggle({ value, onChange, color = colors.amber, label }: { value: boolean; onChange: (v: boolean) => void; color?: string; label?: string }) {
  return (
    <Pressable onPress={() => { haptic.select(); onChange(!value); }} hitSlop={10} accessibilityRole="switch"
               accessibilityState={{ checked: value }} accessibilityLabel={label}>
      <Animated.View style={{ width: 56, height: 32, borderRadius: 16, padding: 3, borderWidth: 1,
                              backgroundColor: value ? `${color}40` : 'rgba(255,255,255,0.06)', borderColor: value ? color : 'rgba(255,255,255,0.14)',
                              boxShadow: value ? `0 0 16px ${color}77` : 'none',
                              transitionProperty: ['backgroundColor', 'borderColor'], transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT }}>
        <Animated.View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                                backgroundColor: value ? color : colors.textDim,
                                transform: [{ translateX: value ? 24 : 0 }],
                                transitionProperty: ['transform', 'backgroundColor'], transitionDuration: 220, transitionTimingFunction: CSS_EASE_OUT }}>
          <MaterialCommunityIcons name={value ? 'flash' : 'flash-off'} size={14} color={colors.bg0} />
        </Animated.View>
      </Animated.View>
      <View />
    </Pressable>
  );
}
