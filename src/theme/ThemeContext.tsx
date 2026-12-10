import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from './colors';

type ThemeMode = 'System' | 'Light' | 'Dark';

interface ThemeContextType {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  colors: typeof Colors.light;
  isDark: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function applyNativeColorScheme(mode: ThemeMode) {
  // Native chrome (UITabBar, alerts, menus) follows Appearance, not our
  // React theme tokens. Keep them in sync or the bottom bar stays light.
  Appearance.setColorScheme(mode === 'System' ? undefined : mode === 'Dark' ? 'dark' : 'light');
}

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const systemColorScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>('System');

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem('themeMode').then((value) => {
      if (cancelled) return;
      if (value === 'System' || value === 'Light' || value === 'Dark') {
        setThemeModeState(value);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    applyNativeColorScheme(themeMode);
  }, [themeMode]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    void AsyncStorage.setItem('themeMode', mode).catch(() => {});
  }, []);

  const isDark = themeMode === 'System' ? systemColorScheme === 'dark' : themeMode === 'Dark';
  const colors = isDark ? Colors.dark : Colors.light;

  const value = useMemo(
    () => ({ themeMode, setThemeMode, colors, isDark }),
    [themeMode, setThemeMode, colors, isDark],
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
