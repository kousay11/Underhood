// Screen shell: aurora background, safe areas, a fixed top bar and scrolling content.
// The top bar never moves or resizes; once content scrolls under it, a dark backdrop with a hairline fades in
// (opacity only) so the bar stays readable.
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type ScrollViewProps } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type AnimatedRef,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { Aurora } from './Aurora';

export function Screen({ children, header, footer, tint, accent, scroll = true, contentStyle, scrollRef, ...rest }: {
  children: ReactNode; header?: ReactNode; footer?: ReactNode; tint?: string; accent?: string; scroll?: boolean;
  contentStyle?: ScrollViewProps['contentContainerStyle']; scrollRef?: AnimatedRef<Animated.ScrollView>;
} & Pick<ScrollViewProps, 'keyboardShouldPersistTaps'>) {
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { scrollY.set(e.contentOffset.y); });
  const backdrop = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.get(), [0, 24], [0, 1], Extrapolation.CLAMP) }));
  return (
    <View style={styles.root}>
      <Aurora tint={tint} accent={accent} />
      {header ? (
        <View style={[styles.bar, { paddingTop: insets.top + spacing.sm }]}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, backdrop]}>
            <LinearGradient colors={['rgba(4,6,12,0.94)', 'rgba(4,6,12,0.82)']} style={StyleSheet.absoluteFill} />
            <View style={styles.hairline} />
          </Animated.View>
          {header}
        </View>
      ) : null}
      {scroll ? (
        <Animated.ScrollView
          ref={scrollRef}
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          style={styles.flex}
          contentContainerStyle={[{ padding: spacing.md, paddingTop: header ? spacing.sm : insets.top + spacing.md,
                                    paddingBottom: insets.bottom + (footer ? 120 : 40), gap: spacing.md }, contentStyle]}
          {...rest}>
          {children}
        </Animated.ScrollView>
      ) : (
        <View style={[styles.flex, { paddingTop: header ? 0 : insets.top }]}>{children}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>{footer}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg0, overflow: 'hidden' },
  flex: { flex: 1 },
  bar: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm, zIndex: 2 },
  hairline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: colors.hairline },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
});
