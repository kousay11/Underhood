// Text field on glass: the border lights up and glows on focus, the leading icon tints, the label lifts.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Animated from 'react-native-reanimated';

import type { IconName } from '../../lib/lights';
import { colors, CSS_EASE_OUT, fonts, radius, spacing, type } from '../../theme';

export function GlassInput({ label, icon, hint, accent = colors.cyan, right, multiline, style, ...input }: {
  label?: string; icon?: IconName; hint?: string; accent?: string; right?: ReactNode;
} & TextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Animated.Text style={[type.label, { color: focused ? accent : colors.textDim, transform: [{ translateX: focused ? 2 : 0 }],
          transitionProperty: ['color', 'transform'], transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT }]}>
          {label}
        </Animated.Text>
      ) : null}
      <Animated.View style={[styles.box, multiline && { alignItems: 'flex-start' }, {
        borderColor: focused ? accent : colors.border,
        backgroundColor: focused ? 'rgba(61,224,255,0.05)' : 'rgba(255,255,255,0.035)',
        boxShadow: focused ? `0 0 20px ${accent}55` : 'none',
        transitionProperty: ['borderColor', 'backgroundColor'], transitionDuration: 200, transitionTimingFunction: CSS_EASE_OUT,
      }]}>
        {icon ? (
          <Animated.View style={{ transform: [{ scale: focused ? 1.12 : 1 }], marginTop: multiline ? 12 : 0,
                                  transitionProperty: 'transform', transitionDuration: 220, transitionTimingFunction: CSS_EASE_OUT }}>
            <MaterialCommunityIcons name={icon} size={19} color={focused ? accent : colors.textMute} />
          </Animated.View>
        ) : null}
        <TextInput
          placeholderTextColor={colors.textMute}
          {...input}
          multiline={multiline}
          onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
          style={[styles.input, multiline && { minHeight: 84, textAlignVertical: 'top', paddingTop: 12 }, style]}
        />
        {right}
      </Animated.View>
      {hint ? <Text style={type.tiny}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderRadius: radius.md,
         paddingHorizontal: spacing.s12 },
  input: { flex: 1, minHeight: 48, fontFamily: fonts.body, fontSize: 15, color: colors.text, outlineStyle: 'none' } as never,
});
