import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
export default function NotFoundPage() {
  return <div className="min-h-screen flex flex-col"><main className="flex-1 flex items-center justify-center"><ExperienceState kind="not-found" title="Page or listing unavailable" description="This page may have moved or been unpublished. Explore the current opportunity catalogue instead." actionHref="/?tab=discover" actionLabel="Explore opportunities" /></main><PublicSiteFooter /></div>;
}
