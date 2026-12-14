import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--eiq-canvas)]">
      <main className="flex-1 flex items-center justify-center px-4">
        <ExperienceState
          kind="not-found"
          headingLevel="h1"
          focusOnMount={true}
          eyebrow="HTTP 404"
          title="Page or listing unavailable"
          description="This page may have moved, expired, or been unpublished. Explore the current verified opportunity catalogue instead."
          actionHref="/?tab=discover"
          actionLabel="Explore opportunities"
          secondaryActionHref="/"
          secondaryActionLabel="Return home"
        />
      </main>
      <PublicSiteFooter />
    </div>
  );
}
