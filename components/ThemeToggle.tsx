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
      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[38px] min-w-[38px] rounded-full text-xs font-semibold border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5835dc] dark:focus-visible:ring-[#b7a2ff] bg-[#fffcf8] dark:bg-[#1b1630] hover:bg-[#f5f0ff] dark:hover:bg-[#27203e] text-[#17132d] dark:text-[#f9f6ff] border-[#e9e2f5] dark:border-[#403653] hover:border-[#5835dc]/40 dark:hover:border-[#b7a2ff]/50 shadow-xs ${className}`}
    >
      {isDark ? (
        <>
          <Sun
            className="w-4 h-4 text-[#ff6686] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Light</span>}
        </>
      ) : (
        <>
          <Moon
            className="w-4 h-4 text-[#5835dc] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Dark</span>}
        </>
      )}
      <span className="sr-only">{actionLabel}</span>
    </button>
  );
}
