import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

export type AdminThemeMode = 'light' | 'dark';

const ADMIN_THEME_STORAGE_KEY = 'bdTheme';

function readInitialAdminTheme(): AdminThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // ignore storage access errors
  }
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore matchMedia errors
  }
  return 'light';
}

interface AdminThemeContextValue {
  theme: AdminThemeMode;
  isDark: boolean;
  setTheme: (next: AdminThemeMode) => void;
  toggleTheme: () => void;
  showToast: (message: string) => void;
}

const AdminThemeContext = createContext<AdminThemeContextValue | null>(null);

export function AdminThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AdminThemeMode>(() => readInitialAdminTheme());
  const [toastMessage, setToastMessage] = useState<string>('');
  const [toastOpen, setToastOpen] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const setTheme = useCallback((next: AdminThemeMode) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AdminThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Follow OS theme changes only if user has not saved an explicit choice in bdTheme
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = (e: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') return;
      } catch {
        // ignore
      }
      setThemeState(e.matches ? 'dark' : 'light');
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === ADMIN_THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        setThemeState(e.newValue);
      }
    };
    mq.addEventListener('change', handleSystemChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mq.removeEventListener('change', handleSystemChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    const text = String(message || '').trim();
    if (!text) return;
    setToastMessage(text);
    setToastOpen(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastOpen(false);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const value = useMemo<AdminThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      showToast,
    }),
    [theme, setTheme, toggleTheme, showToast]
  );

  return (
    <AdminThemeContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            data-admin-portal="true"
            data-admin-glass-portal="1"
            data-admin-theme={theme}
            className="pointer-events-none fixed inset-0 z-[10060]"
          >
            <div
              role="status"
              aria-live="polite"
              className={`sa-toast ${toastOpen ? 'sa-toast--on' : ''}`}
            >
              <i aria-hidden="true" />
              <span>{toastMessage}</span>
            </div>
          </div>,
          document.body
        )}
    </AdminThemeContext.Provider>
  );
}

export function useAdminTheme(): AdminThemeContextValue {
  const ctx = useContext(AdminThemeContext);
  if (ctx) return ctx;
  // Safe fallback if a component renders outside AdminThemeProvider (e.g., isolated unit test)
  const fallbackTheme = readInitialAdminTheme();
  return {
    theme: fallbackTheme,
    isDark: fallbackTheme === 'dark',
    setTheme: () => {},
    toggleTheme: () => {},
    showToast: () => {},
  };
}
