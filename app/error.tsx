'use client';
import ExperienceState from '@/components/ExperienceState';
export default function RouteErrorBoundary({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main><ExperienceState kind="error" title="This view could not load" description="Try again or return to EligibleIQ. If you were saving changes, check their status before submitting again." actionHref="/" actionLabel="Return home"><button type="button" onClick={reset}>Try again</button></ExperienceState></main>;
}
