/**
 * MaukaLoop Theme Manager
 * Enforces Light Mode as the default experience for first-time visitors
 * with persistent user-controlled Light / Dark mode switching.
 */

export type AppTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'maukaloop_theme_preference';
export const DEFAULT_APP_THEME: AppTheme = 'light';

export interface ThemePaletteTokens {
  mode: AppTheme;
  bgPage: string;
  surfacePrimary: string;
  surfaceSecondary: string;
  textPrimary: string;
  textSecondary: string;
  borderSubtle: string;
  accentPrimary: string;
  accentSecondary: string;
  semanticSuccess: string;
  semanticWarning: string;
  semanticDanger: string;
}

export const LIGHT_THEME_PALETTE: ThemePaletteTokens = {
  mode: 'light',
  bgPage: '#F8FAFC',
  surfacePrimary: '#FFFFFF',
  surfaceSecondary: '#F1F5F9',
  textPrimary: '#172033',
  textSecondary: '#64748B',
  borderSubtle: '#E2E8F0',
  accentPrimary: '#6D4AFF',
  accentSecondary: '#0891B2',
  semanticSuccess: '#15803D',
  semanticWarning: '#B45309',
  semanticDanger: '#DC2626',
};

export const DARK_THEME_PALETTE: ThemePaletteTokens = {
  mode: 'dark',
  bgPage: '#0B1020',
  surfacePrimary: '#121A2F',
  surfaceSecondary: '#18233B',
  textPrimary: '#F8FAFC',
  textSecondary: '#A7B4CC',
  borderSubtle: '#293650',
  accentPrimary: '#A78BFA',
  accentSecondary: '#22D3EE',
  semanticSuccess: '#34D399',
  semanticWarning: '#FBBF24',
  semanticDanger: '#F87171',
};

let memoryThemeStore: AppTheme | null = null;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage);
  } catch {
    return false;
  }
}

/**
 * Resets stored theme preference (useful for tests).
 */
export function resetThemePreferenceStore(): void {
  memoryThemeStore = null;
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('dark');
    document.documentElement.setAttribute('data-theme', DEFAULT_APP_THEME);
    document.documentElement.style.colorScheme = DEFAULT_APP_THEME;
  }
}

/**
 * Resolves the active theme.
 * Always defaults to 'light' for first-time visitors when no explicit preference is saved.
 */
export function getStoredThemePreference(): AppTheme {
  if (hasLocalStorage()) {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light') {
        memoryThemeStore = stored;
        return stored;
      }
    } catch {
      // Fall back to memory or default
    }
  }
  return memoryThemeStore ?? DEFAULT_APP_THEME;
}

/**
 * Applies the specified theme class and attributes to the root document element.
 */
export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
}

/**
 * Saves the user's explicit theme preference and updates the DOM immediately.
 */
export function setThemePreference(theme: AppTheme): AppTheme {
  memoryThemeStore = theme;
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }
  applyThemeToDocument(theme);
  return theme;
}

/**
 * Toggles between 'light' and 'dark' mode and persists the user's choice.
 */
export function toggleThemePreference(current?: AppTheme): AppTheme {
  const active = current ?? getStoredThemePreference();
  const next: AppTheme = active === 'dark' ? 'light' : 'dark';
  return setThemePreference(next);
}

/**
 * Returns the inline script used in root layout to apply any saved theme
 * before first paint while defaulting to Light Mode.
 */
export function getThemeInitScript(): string {
  return `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='dark'){document.documentElement.classList.add('dark');document.documentElement.setAttribute('data-theme','dark');document.documentElement.style.colorScheme='dark';}else{document.documentElement.classList.remove('dark');document.documentElement.setAttribute('data-theme','light');document.documentElement.style.colorScheme='light';}}catch(e){}})();`;
}
