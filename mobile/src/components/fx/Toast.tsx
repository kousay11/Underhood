// Toasts: slide in from the top, leave the way they came, ~20% faster.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '../../lib/haptics';
import { colors, EASE_OUT, fonts, radius } from '../../theme';

type Kind = 'info' | 'success' | 'error';
type ToastItem = { id: number; text: string; kind: Kind };
const TOAST_IN = FadeInUp.duration(300).easing(EASE_OUT);
const TOAST_OUT = FadeOutUp.duration(240).easing(EASE_OUT);
const ICON = { info: 'information-outline', success: 'check-circle-outline', error: 'alert-octagon-outline' } as const;
const TINT = { info: colors.cyan, success: colors.green, error: colors.red };

const Ctx = createContext<{ show: (text: string, kind?: Kind) => void }>({ show: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const insets = useSafeAreaInsets();
  const show = useCallback((text: string, kind: Kind = 'info') => {
    const id = next.current++;
    if (kind === 'error') haptic.error(); else if (kind === 'success') haptic.success();
    setItems((xs) => [...xs.slice(-2), { id, text, kind }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 2800);
  }, []);
  const value = useMemo(() => ({ show }), [show]);
  return (
    <Ctx value={value}>
      {children}
      <View pointerEvents="none" style={[styles.host, { top: insets.top + 8 }]}>
        {items.map((t) => (
          <Animated.View key={t.id} entering={TOAST_IN} exiting={TOAST_OUT}
                         style={[styles.toast, { borderColor: `${TINT[t.kind]}66`, boxShadow: `0 10px 30px rgba(0,0,0,0.5), 0 0 18px ${TINT[t.kind]}44` }]}>
            <MaterialCommunityIcons name={ICON[t.kind]} size={20} color={TINT[t.kind]} />
            <Text style={styles.text}>{t.text}</Text>
          </Animated.View>
        ))}
      </View>
    </Ctx>
  );
}

export function useToast() {
  return use(Ctx);
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 16, right: 16, gap: 8, zIndex: 50 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.md,
           backgroundColor: 'rgba(14, 22, 44, 0.96)', borderWidth: 1 },
  text: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.text },
});
