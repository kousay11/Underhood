// A dashboard warning-light glyph in its colour, glowing; `lit` lights pulse, `blink` makes it blink like a
// flashing engine light.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { lightIcon, type IconName } from '../../lib/lights';
import { colors, CSS_EASE_OUT, lightColors } from '../../theme';

export function LightIcon({ id, icon, colour = 'amber', size = 44, lit = true, blink, pulse }: {
  id?: string; icon?: IconName; colour?: string; size?: number; lit?: boolean; blink?: boolean; pulse?: boolean;
}) {
  const reduced = useReducedMotion();
  const c = lightColors[colour] ?? colour;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {pulse && lit && !reduced ? (
        <Animated.View
          style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: c,
                   animationName: { from: { transform: [{ scale: 1 }], opacity: 0.8 }, to: { transform: [{ scale: 1.6 }], opacity: 0 } },
                   animationDuration: 1400, animationIterationCount: 'infinite', animationTimingFunction: 'ease-out' }}
        />
      ) : null}
      <Animated.View
        style={[{
          width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: lit ? `${c}24` : 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: lit ? `${c}88` : colors.border,
          boxShadow: lit ? `0 0 ${size * 0.45}px ${c}88` : 'none',
          transitionProperty: ['backgroundColor', 'borderColor', 'opacity'], transitionDuration: 260, transitionTimingFunction: CSS_EASE_OUT,
        }, blink && !reduced && {
          animationName: { '0%': { opacity: 1 }, '45%': { opacity: 1 }, '55%': { opacity: 0.15 }, '100%': { opacity: 0.15 } },
          animationDuration: 900, animationIterationCount: 'infinite',
        }]}>
        <MaterialCommunityIcons name={icon ?? lightIcon(id ?? '')} size={size * 0.52} color={lit ? c : colors.textMute} />
      </Animated.View>
    </View>
  );
}
