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
      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[40px] min-w-[40px] rounded-full text-sm font-semibold border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] bg-[var(--eiq-surface)] hover:bg-[var(--eiq-soft-alt)] text-[var(--eiq-ink)] border-[var(--eiq-border)] hover:border-[var(--eiq-border-strong)] shadow-[var(--eiq-shadow-sm)] ${className}`}
    >
      {isDark ? (
        <>
          <Sun
            className="w-4 h-4 text-[var(--eiq-sun)] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Light</span>}
        </>
      ) : (
        <>
          <Moon
            className="w-4 h-4 text-[var(--eiq-primary)] shrink-0"
            aria-hidden="true"
          />
          {showLabel && <span>Dark</span>}
        </>
      )}
      <span className="sr-only">{actionLabel}</span>
    </button>
  );
}
