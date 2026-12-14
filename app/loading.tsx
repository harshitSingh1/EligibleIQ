import ExperienceState from '@/components/ExperienceState';

export default function Loading() {
  return (
    <main className="min-h-screen bg-[var(--eiq-canvas)] px-4 sm:px-6 py-10">
      <div className="max-w-6xl mx-auto">
        <ExperienceState
          kind="loading"
          variant="section"
          headingLevel="h1"
          skeleton="cards"
          skeletonCount={6}
          title="Loading verified opportunities"
          description="Fetching current catalogue status and deadlines."
        />
      </div>
    </main>
  );
}
