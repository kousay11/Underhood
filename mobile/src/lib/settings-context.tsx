import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { strings, type Strings } from './i18n';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from './storage';

interface Ctx {
  settings: Settings;
  t: Strings;
  ready: boolean;
  update: (s: Partial<Settings>) => Promise<void>;
}

const SettingsContext = createContext<Ctx>({
  settings: DEFAULT_SETTINGS,
  t: strings('fr'),
  ready: false,
  update: async () => {},
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      setReady(true);
    });
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveSettings(next);
  }, [settings]);

  const value = useMemo(() => ({ settings, t: strings(settings.language), ready, update }), [settings, ready, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  return useContext(SettingsContext);
}
