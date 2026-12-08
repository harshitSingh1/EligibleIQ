'use client';

import React, { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import {
  AppTheme,
  DEFAULT_APP_THEME,
  applyThemeToDocument,
  getStoredThemePreference,
  toggleThemePreference,
} from '@/lib/theme/theme-manager';

export interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export function ThemeToggle({
  className = '',
  showLabel = false,
}: ThemeToggleProps) {
  const [theme, setTheme] = useState<AppTheme>(DEFAULT_APP_THEME);

  useEffect(() => {
    const initial = getStoredThemePreference();
    applyThemeToDocument(initial);
    queueMicrotask(() => {
      setTheme(initial);
    });
  }, []);

  const handleToggle = () => {
    const next = toggleThemePreference(theme);
    setTheme(next);
  };

  const isDark = theme === 'dark';
  const actionLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={actionLabel}
      aria-pressed={isDark}
      title={actionLabel}
      data-testid="theme-toggle-button"
      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[38px] min-w-[38px] rounded-xl text-xs font-semibold border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] dark:focus-visible:ring-[#22D3EE] bg-white/80 dark:bg-[#121A2F]/90 hover:bg-[#F1F5F9] dark:hover:bg-[#18233B] text-[#0F172A] dark:text-[#F8FAFC] border-[#CBD5E1]/90 dark:border-[#293650] hover:border-[#6D4AFF]/45 dark:hover:border-[#3B4C6E] shadow-xs ${className}`}
    >
      {isDark ? (
        <>
          <Sun
            className="w-4 h-4 text-[#FBBF24] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Light</span>}
        </>
      ) : (
        <>
          <Moon
            className="w-4 h-4 text-[#6D4AFF] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Dark</span>}
        </>
      )}
      <span className="sr-only">{actionLabel}</span>
    </button>
  );
}
