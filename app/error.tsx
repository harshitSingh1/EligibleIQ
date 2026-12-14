'use client';

import { useEffect, useState } from 'react';
import ExperienceState from '@/components/ExperienceState';

export default function RouteErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const sync = () => {
      setIsOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  return (
    <main className="min-h-screen bg-[var(--eiq-canvas)] flex items-center justify-center px-4">
      <ExperienceState
        kind={isOffline ? 'offline' : 'error'}
        headingLevel="h1"
        focusOnMount={true}
        title={isOffline ? 'You appear to be offline' : 'This view could not load'}
        description={
          isOffline
            ? 'Reconnect to the internet and try again. Any unsaved work in this window has not been overwritten.'
            : 'An unexpected interruption prevented this view from loading. Try again or return to EligibleIQ. If you were submitting a form, check whether it was recorded before retrying.'
        }
        onRetry={reset}
        retryLabel="Try again"
        actionHref="/"
        actionLabel="Return home"
      />
    </main>
  );
}
