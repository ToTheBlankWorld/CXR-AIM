/**
 * Theme provider — resolves ThemeMode (system/light/dark, persisted) into a
 * concrete TarisTheme and feeds the palette to NativeWind as CSS variables
 * (the gluestack/PanelUI pattern: `bg-primary`, `text-text-hi`, … resolve
 * per theme). Keeps the classic TarisTheme object for legacy StyleSheet code.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme, View } from 'react-native';
import { vars } from 'nativewind';
import { ThemeMode, TarisTheme, darkTheme, lightTheme } from './tokens';
import { loadThemeMode, saveThemeMode } from '../services/stores/themeStore';

interface ThemeContextValue {
  theme: TarisTheme;
  /** user preference (system | light | dark) */
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** cycles system → light → dark → system (shell top-bar cycle button) */
  cycle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const CYCLE: ThemeMode[] = ['system', 'light', 'dark'];

function paletteVars(t: TarisTheme) {
  return vars({
    '--t-background': t.background,
    '--t-surface': t.surface,
    '--t-surface-2': t.surfaceSecondary,
    '--t-surface-3': t.surfaceContainer,
    '--t-text-hi': t.textPrimary,
    '--t-text-lo': t.textSecondary,
    '--t-text-dim': t.textDisabled,
    '--t-primary': t.primary,
    '--t-primary-hi': t.primaryHover,
    '--t-primary-lo': t.primaryPressed,
    '--t-on-primary': t.onPrimary,
    '--t-outline': t.outline,
    '--t-outline-soft': t.outlineVariant,
    '--t-online': t.statusColors.online,
    '--t-connecting': t.statusColors.connecting,
    '--t-offline': t.statusColors.offline,
    '--t-stale': t.statusColors.stale,
    '--t-info': t.statusColors.connecting,
    '--t-scrim': t.scrim,
    // soft tints for badges/pills (pre-mixed — CSS-var colors can't take /opacity)
    '--t-online-soft': t.isDark ? 'rgba(136,176,132,0.16)' : 'rgba(21,128,61,0.12)',
    '--t-connecting-soft': t.isDark ? 'rgba(120,158,196,0.16)' : 'rgba(3,105,161,0.12)',
    '--t-offline-soft': t.isDark ? 'rgba(217,109,109,0.16)' : 'rgba(185,28,28,0.12)',
    '--t-stale-soft': t.isDark ? 'rgba(217,167,82,0.16)' : 'rgba(180,83,9,0.12)',
    '--t-primary-soft': t.isDark ? 'rgba(224,133,96,0.16)' : 'rgba(0,51,102,0.10)',
  });
}

const lightVars = paletteVars(lightTheme);
const darkVars = paletteVars(darkTheme);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    loadThemeMode().then((m) => {
      if (alive) {
        setModeState(m);
        setLoaded(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    saveThemeMode(m);
  }, []);

  const cycle = useCallback(() => {
    setModeState((prev) => {
      const next = CYCLE[(CYCLE.indexOf(prev) + 1) % CYCLE.length];
      saveThemeMode(next);
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    // resolveInitialThemeMode(null) = LIGHT, but a stored SYSTEM follows the device.
    const resolved = mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;
    return {
      theme: resolved === 'dark' ? darkTheme : lightTheme,
      mode,
      setMode,
      cycle,
    };
  }, [mode, systemScheme, setMode, cycle]);

  const palette = value.theme.isDark ? darkVars : lightVars;

  if (!loaded) {
    // theme preference restore is synchronous-fast; render nothing for a frame
    return null;
  }

  // vars() returns a style object — placing it on an ancestor View cascades
  // the CSS variables to every Tailwind class below (gluestack pattern).
  return (
    <View style={palette} className="flex-1">
      <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
    </View>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}

/** Convenience: theme only (most components). */
export function useTarisTheme(): TarisTheme {
  return useTheme().theme;
}

/** ThemeMode label mapping from Theme.kt (System/Light/Dark). */
export const themeModeLabel: Record<ThemeMode, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};
