import { createContext, useContext, useState, useLayoutEffect, useCallback, useMemo } from 'react';

export type ThemeSetting = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
// Legacy type alias for backwards compatibility
export type Theme = ThemeSetting;

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function getSavedSetting(): ThemeSetting {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved =
      localStorage.getItem('boardly-theme') ||
      localStorage.getItem('boardly_theme') ||
      localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // fallback
  }
  return 'light';
}

function applyThemeSetting(setting: ThemeSetting): ResolvedTheme {
  if (typeof document === 'undefined') return 'light';
  const resolved: ResolvedTheme = setting === 'system' ? getSystemTheme() : setting;

  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-setting', setting);
  document.documentElement.style.colorScheme = resolved;
  // Replace the first-paint canvas colors set by the inline bootstrap.
  document.documentElement.style.backgroundColor = 'var(--bg)';
  document.documentElement.style.color = 'var(--text)';

  if (resolved === 'dark') {
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
  } else {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  }

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    const palette = getComputedStyle(document.documentElement).getPropertyValue(resolved === 'dark' ? '--bodi-midnight' : '--bodi-paper').trim();
    metaThemeColor.setAttribute('content', palette || (resolved === 'dark' ? '#100d21' : '#f8f9fd'));
  }

  return resolved;
}

export function useThemeController(canChangeTheme: boolean) {
  const [preference, setPreference] = useState<ThemeSetting>(getSavedSetting);
  const [system, setSystem] = useState(getSystemTheme);
  const themeSetting = canChangeTheme ? preference : 'light';
  const resolvedTheme = themeSetting === 'system' ? system : themeSetting;

  useLayoutEffect(() => {
    applyThemeSetting(themeSetting);
  }, [themeSetting, resolvedTheme]);

  useLayoutEffect(() => {
    if (!canChangeTheme) return;
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === 'boardly-theme') setPreference(getSavedSetting());
    };
    setPreference(getSavedSetting());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [canChangeTheme]);

  useLayoutEffect(() => {
    if (themeSetting !== 'system' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystem(getSystemTheme());
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, [themeSetting]);

  const setTheme = useCallback((next: ThemeSetting) => {
    if (!canChangeTheme) return;
    setPreference(next);
    try {
      localStorage.setItem('boardly-theme', next);
    } catch { /* Keep the in-memory preference for this session. */ }
  }, [canChangeTheme]);

  return useMemo(() => ({
    canChangeTheme, theme: resolvedTheme, resolvedTheme, themeSetting, setTheme,
    toggle: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
    isDark: resolvedTheme === 'dark',
  }), [canChangeTheme, resolvedTheme, themeSetting, setTheme]);
}

export const ThemeContext = createContext<ReturnType<typeof useThemeController>>({
  canChangeTheme: false, theme: 'light', resolvedTheme: 'light', themeSetting: 'light',
  setTheme: () => {}, toggle: () => {}, isDark: false,
});

export function useTheme() {
  return useContext(ThemeContext);
}
