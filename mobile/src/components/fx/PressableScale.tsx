// Press feedback for everything tappable: scale on press-in (commit on release), lift + glow on hover (web /
// pointer devices), one haptic per press. CSS transitions on transform/opacity: UI thread, no re-render per frame.
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { haptic } from '../../lib/haptics';
import { CSS_EASE_OUT, glow, motion, radius as R } from '../../theme';

export type PressableScaleProps = {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** layout of the pressable itself (flex, width, margins): the scaled content fills it */
  style?: StyleProp<ViewStyle>;
  scale?: number;
  glowColor?: string;
  radius?: number;
  feedback?: keyof typeof haptic | 'none';
  disabled?: boolean;
} & Pick<PressableProps, 'accessibilityLabel' | 'accessibilityRole' | 'accessibilityState' | 'hitSlop' | 'testID'>;

export function PressableScale({
  children, onPress, onLongPress, style, scale = 0.96, glowColor, radius = R.lg, feedback = 'tap', disabled,
  accessibilityRole = 'button', hitSlop = 8, ...a11y
}: PressableScaleProps) {
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const lift = hovered && !pressed && !disabled ? -3 : 0;
  return (
    <Pressable
      onPress={() => {
        if (feedback !== 'none') haptic[feedback]();
        onPress?.();
      }}
      onLongPress={onLongPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      disabled={disabled}
      style={style}
      hitSlop={hitSlop}
      pressRetentionOffset={16}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled: !!disabled, ...(a11y.accessibilityState ?? {}) }}
      {...a11y}>
      <Animated.View
        style={[
          {
            opacity: disabled ? 0.45 : 1,
            transform: [{ translateY: lift }, { scale: pressed && !disabled ? scale : 1 }],
            transitionProperty: ['transform', 'opacity'],
            transitionDuration: motion.press,
            transitionTimingFunction: CSS_EASE_OUT,
          },
        ]}>
        {glowColor ? (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: radius,
                boxShadow: glow(glowColor, 26, 2),
                opacity: (hovered || pressed) && !disabled ? 1 : 0,
                transitionProperty: 'opacity',
                transitionDuration: motion.fast,
                transitionTimingFunction: CSS_EASE_OUT,
              },
            ]}
          />
        ) : null}
        {children}
      </Animated.View>
    </Pressable>
  );
}
