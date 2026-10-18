import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Intro } from '../components/Intro';
import { ToastProvider } from '../components/fx/Toast';
import { SettingsProvider } from '../lib/settings-context';
import { APP_MAX_WIDTH, colors } from '../theme';

let introShown = false;   // once per app launch

// Web: paint the page itself dark and stop it from scrolling or bouncing. Otherwise the browser's white page shows
// through overscroll (rubber band) and sideways pans whenever something pokes past the screen edge.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('ga-page-style')) {
  const style = document.createElement('style');
  style.id = 'ga-page-style';
  style.textContent = `
    html, body { background: ${colors.bg0}; height: 100%; margin: 0; overflow: hidden; overscroll-behavior: none;
                 touch-action: pan-x pan-y; -webkit-tap-highlight-color: transparent; }
    body { position: fixed; inset: 0; width: 100%; }
    #root { display: flex; height: 100%; min-height: 100dvh; overflow: hidden; background: ${colors.bg0}; }
  `;
  document.head.appendChild(style);
  let theme = document.querySelector('meta[name="theme-color"]');
  if (!theme) { theme = document.createElement('meta'); theme.setAttribute('name', 'theme-color'); document.head.appendChild(theme); }
  theme.setAttribute('content', colors.bg0);
}

export default function RootLayout() {
  const reduced = useReducedMotion();
  const [fontsLoaded] = useFonts({
    SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold,
  });
  const [intro, setIntro] = useState(!introShown);
  const { width } = useWindowDimensions();
  const wide = width > APP_MAX_WIDTH + 40;
  const endIntro = useCallback(() => { introShown = true; setIntro(false); }, []);
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: colors.bg0 }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg0 }}>
      <SafeAreaProvider>
        <SettingsProvider>
          <ToastProvider>
            <StatusBar style="light" />
            <View style={[{ flex: 1, width: '100%', maxWidth: APP_MAX_WIDTH, alignSelf: 'center', overflow: 'hidden' },
                          wide && { borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.hairline,
                                    boxShadow: '0 0 80px rgba(61,224,255,0.08)' }]}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg0 },
                                    animation: reduced ? 'fade' : 'default' }}>
              <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
              <Stack.Screen name="index" />
              <Stack.Screen name="new" options={{ animation: reduced ? 'fade' : 'slide_from_bottom' }} />
              <Stack.Screen name="progress/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="result/[id]" options={{ animation: reduced ? 'fade' : 'fade_from_bottom' }} />
              <Stack.Screen name="settings" />
            </Stack>
            </View>
            {intro ? <Intro onDone={endIntro} /> : null}
          </ToastProvider>
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
