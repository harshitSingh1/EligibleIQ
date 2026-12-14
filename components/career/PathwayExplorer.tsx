'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Code2,
  Compass,
  GraduationCap,
  Menu,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { CareerPathwaysHeroVector } from '@/components/career/StudentToolsIllustrations';
import {
  PATHWAY_DEGREES,
  PATHWAY_GROUPS,
  pathwayOptions,
  verifiedExplorerRecords,
  type PathwayGroupId,
} from '@/lib/discovery/student-pathways';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type {
  PublicExamDefinition,
  PublicRecurringProgram,
} from '@/lib/programs-exams/types';
import styles from './StudentTools.module.css';

const GROUP_ICONS: Record<PathwayGroupId, typeof Briefcase> = {
  work: Briefcase,
  build: Code2,
  learn: BookOpen,
};

export default function PathwayExplorer({
  records,
  unavailable,
  examDefinitions = [],
  programs = [],
}: {
  records: OpportunityRecord[];
  unavailable: boolean;
  examDefinitions?: PublicExamDefinition[];
  programs?: PublicRecurringProgram[];
}) {
  const router = useRouter();
  const [degree, setDegree] = useState('');
  const [group, setGroup] = useState<'all' | PathwayGroupId>('all');
  const [activeBranch, setActiveBranch] = useState<PathwayGroupId | null>(null);

  const liveCount = useMemo(() => verifiedExplorerRecords(records).length, [records]);
  const options = useMemo(
    () => pathwayOptions(group, records, degree),
    [group, records, degree]
  );

  const visibleGroups = useMemo(
    () => PATHWAY_GROUPS.filter((g) => group === 'all' || g.id === group),
    [group]
  );

  const totalMatchingAcrossShown = useMemo(
    () => options.reduce((acc, item) => acc + item.count, 0),
    [options]
  );

  const hasFilter = degree !== '' || group !== 'all';

  return (
    <div className={styles.shell} data-surface="pathways">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className={styles.header}>
        <BrandLogo href="/" size="sm" />
        <nav className={styles.headerNav} aria-label="Primary discovery navigation">
          <Link href="/careers/freshers" className={styles.headerLink}>
            Career hubs
          </Link>
          <Link href="/programs" className={styles.headerLink}>
            Programs
          </Link>
          <Link href="/institutions" className={styles.headerLink}>
            Institutions
          </Link>
          <Link
            href="/career-pathways"
            aria-current="page"
            className={`${styles.headerLink} ${styles.headerLinkActive}`}
          >
            Pathways
          </Link>
          <Link href="/eligibility-explorer" className={styles.headerLink}>
            Eligibility
          </Link>
        </nav>
        <div className={styles.headerRight}>
          <details className={styles.mobileMenu}>
            <summary className={styles.mobileMenuSummary} aria-label="Open discovery navigation">
              <Menu size={16} aria-hidden="true" />
              <span>Menu</span>
            </summary>
            <nav aria-label="Mobile discovery navigation" className={styles.mobileMenuPanel}>
              <Link href="/careers/freshers" className={styles.mobileMenuLink}>
                Career hubs
              </Link>
              <Link href="/programs" className={styles.mobileMenuLink}>
                Programs
              </Link>
              <Link href="/institutions" className={styles.mobileMenuLink}>
                Institutions
              </Link>
              <Link href="/career-pathways" aria-current="page" className={styles.mobileMenuLink}>
                Pathways
              </Link>
              <Link href="/eligibility-explorer" className={styles.mobileMenuLink}>
                Eligibility
              </Link>
            </nav>
          </details>
          <ThemeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <section className={styles.hero} aria-labelledby="pathways-hero-title">
          <div>
            <span className={styles.eyebrow}>
              <Compass size={15} aria-hidden="true" />
              Career Pathways Map
            </span>
            <h1 id="pathways-hero-title" className={styles.heroTitle}>
              One degree. <em>Many futures.</em>
            </h1>
            <p className={styles.heroLead}>
              Trace how your qualification connects across all eleven verified student career
              hubs, then check exact eligibility before investing time in an application.
            </p>
            <div className={styles.heroActions}>
              <a href="#career-map" className={styles.primaryCta}>
                Explore the career map
                <ArrowRight size={17} aria-hidden="true" />
              </a>
              <Link href="/eligibility-explorer" className={styles.secondaryCta}>
                Check requirement fit
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
            <div className={styles.heroMetrics}>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>11</span>
                <span className={styles.metricLabel}>Connected career hubs</span>
              </div>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>3</span>
                <span className={styles.metricLabel}>Pathway branches</span>
              </div>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>
                  {unavailable ? 'Unavailable' : liveCount}
                </span>
                <span className={styles.metricLabel}>
                  {unavailable ? 'Live catalogue status' : 'Verified open records'}
                </span>
              </div>
            </div>
          </div>

          <div className={styles.stage}>
            <CareerPathwaysHeroVector />
            <span className={styles.stageCaption}>
              <Sparkles size={14} aria-hidden="true" />
              Interactive 11-hub pathway graph
            </span>
          </div>
        </section>

        <section id="career-map" className={styles.section} aria-labelledby="map-heading">
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionKicker}>Interactive Branch Map</span>
              <h2 id="map-heading" className={styles.sectionTitle}>
                Select your degree &amp; <em>direction.</em>
              </h2>
              <p className={styles.sectionSub}>
                Filter by exact published degree label or narrow to a single branch. Every node
                links directly to its dedicated career hub.
              </p>
            </div>
            {hasFilter && (
              <button
                type="button"
                className={styles.resetBtn}
                onClick={() => {
                  setDegree('');
                  setGroup('all');
                }}
              >
                <RotateCcw size={15} aria-hidden="true" />
                Reset selection
              </button>
            )}
          </div>

          <div className={styles.controlBoard}>
            <div className={styles.controlRow}>
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>
                  <GraduationCap size={15} aria-hidden="true" />
                  Your qualification
                </span>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Filter by degree qualification"
                >
                  <button
                    type="button"
                    className={styles.selectorButton}
                    aria-pressed={degree === ''}
                    onClick={() => setDegree('')}
                  >
                    All degrees
                  </button>
                  {PATHWAY_DEGREES.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={degree === d}
                      onClick={() => setDegree(d)}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>
                  <Compass size={15} aria-hidden="true" />
                  Career interest branch
                </span>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Career interest"
                >
                  <button
                    type="button"
                    className={styles.selectorButton}
                    aria-pressed={group === 'all'}
                    onClick={() => setGroup('all')}
                  >
                    All paths (11)
                  </button>
                  {PATHWAY_GROUPS.map((g) => {
                    const Icon = GROUP_ICONS[g.id];
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={styles.selectorButton}
                        aria-pressed={group === g.id}
                        onClick={() => setGroup(g.id)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        {g.label} ({g.hubs.length})
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className={styles.mapCanvas}>
            <div className={styles.originHub} data-testid="pathway-origin-node">
              <div className={styles.originOrb} aria-hidden="true">
                <span className={styles.originPulse} />
                <GraduationCap size={28} />
              </div>
              <div className={styles.originBody}>
                <span className={styles.originKicker}>Starting point</span>
                <h3 className={styles.originTitle}>
                  {degree || 'Any student or graduate degree'}
                </h3>
                <p className={styles.originMeta}>
                  {unavailable
                    ? 'Catalogue temporarily unavailable. All 11 pathway hubs remain browsable.'
                    : `Showing ${options.length} connected ${options.length === 1 ? 'hub' : 'hubs'} · ${totalMatchingAcrossShown} exact-match verified ${totalMatchingAcrossShown === 1 ? 'opening' : 'openings'}`}
                </p>
              </div>
            </div>

            {unavailable ? (
              <div className="my-4">
                <ExperienceState
                  kind="unavailable"
                  variant="inline"
                  headingLevel="h3"
                  compact
                  title="Live opening counts temporarily unavailable"
                  description="All eleven career hubs remain open to explore while we reconnect to the live verified catalogue."
                  onRetry={() => router.refresh()}
                  retryLabel="Retry counts"
                />
              </div>
            ) : null}

            {group === 'all' && (
              <svg
                className={styles.mapCanopy}
                viewBox="0 0 1200 76"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 600 0 C 600 44, 200 24, 200 76"
                  className={`${styles.canopyLine} ${
                    activeBranch === 'work' ? styles.canopyLineActive : ''
                  }`}
                />
                <path
                  d="M 600 0 C 600 44, 200 24, 200 76"
                  className={styles.canopyPulse}
                />
                <path
                  d="M 600 0 L 600 76"
                  className={`${styles.canopyLine} ${
                    activeBranch === 'build' ? styles.canopyLineActive : ''
                  }`}
                />
                <path d="M 600 0 L 600 76" className={styles.canopyPulse} />
                <path
                  d="M 600 0 C 600 44, 1000 24, 1000 76"
                  className={`${styles.canopyLine} ${
                    activeBranch === 'learn' ? styles.canopyLineActive : ''
                  }`}
                />
                <path
                  d="M 600 0 C 600 44, 1000 24, 1000 76"
                  className={styles.canopyPulse}
                />
              </svg>
            )}

            <div
              className={`${styles.branchColumns} ${
                group !== 'all' ? styles.branchColumnsSingle : ''
              }`}
              data-testid="pathway-branch-grid"
            >
              {visibleGroups.map((branch) => {
                const BranchIcon = GROUP_ICONS[branch.id];
                const branchNodes = options.filter((o) => o.groupId === branch.id);
                return (
                  <section
                    key={branch.id}
                    className={`${styles.branchColumn} ${styles.reveal}`}
                    data-branch-accent={branch.accent}
                    aria-labelledby={`branch-${branch.id}`}
                    onMouseEnter={() => setActiveBranch(branch.id)}
                    onMouseLeave={() => setActiveBranch(null)}
                    onFocus={() => setActiveBranch(branch.id)}
                  >
                    <div className={styles.branchHead}>
                      <div>
                        <span className={styles.branchBadge}>
                          <BranchIcon size={14} aria-hidden="true" />
                          {branch.hubs.length} hubs
                        </span>
                        <h3 id={`branch-${branch.id}`} className={styles.branchTitle}>
                          {branch.label}
                        </h3>
                        <p className={styles.branchTagline}>{branch.tagline}</p>
                      </div>
                    </div>

                    <div className={styles.branchRail}>
                      {branchNodes.map((node) => (
                        <Link
                          key={node.id}
                          href={`/careers/${node.id}`}
                          className={styles.hubNode}
                        >
                          <div className={styles.hubNodeTop}>
                            <h4 className={styles.hubNodeTitle}>{node.title}</h4>
                            <span className={styles.hubNodeArrow} aria-hidden="true">
                              <ArrowUpRight size={17} />
                            </span>
                          </div>
                          <p className={styles.hubNodeIntro}>{node.intro}</p>
                          <div className={styles.hubNodeFooter}>
                            <span>
                              {unavailable
                                ? 'Catalogue unavailable'
                                : `${node.count} verified ${node.count === 1 ? 'opening' : 'openings'}${degree ? ' with exact degree label' : ''}`}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>

          {(programs.length > 0 || examDefinitions.length > 0) && (
            <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {programs.length > 0 && (
                <div className={styles.controlBoard}>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <span className={styles.sectionKicker}>Recurring Programs</span>
                      <h3 className="text-base font-bold mt-1">
                        Prepare ahead for established cycles
                      </h3>
                    </div>
                    <Link href="/programs" className={styles.cardLink}>
                      All {programs.length} guides
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {programs.slice(0, 4).map((prog) => (
                      <Link
                        key={prog.slug}
                        href={`/programs/${prog.slug}`}
                        className={styles.hubNode}
                      >
                        <div className={styles.hubNodeTop}>
                          <h4 className={styles.hubNodeTitle}>{prog.name}</h4>
                          <span className={styles.hubNodeArrow} aria-hidden="true">
                            <ArrowUpRight size={15} />
                          </span>
                        </div>
                        <p className={styles.hubNodeIntro}>
                          {prog.organization} · {prog.categoryLabel}
                        </p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {examDefinitions.length > 0 && (
                <div className={styles.controlBoard}>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <span className={styles.sectionKicker}>Exam-to-Career Routes</span>
                      <h3 className="text-base font-bold mt-1">
                        Authoritative examination definitions
                      </h3>
                    </div>
                    <Link href="/careers/exam-to-career" className={styles.cardLink}>
                      Open hub
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {examDefinitions.slice(0, 4).map((examDef) => (
                      <Link
                        key={examDef.id}
                        href="/careers/exam-to-career"
                        className={styles.hubNode}
                      >
                        <div className={styles.hubNodeTop}>
                          <h4 className={styles.hubNodeTitle}>{examDef.shortTitle}</h4>
                          <span className={styles.hubNodeArrow} aria-hidden="true">
                            <ArrowUpRight size={15} />
                          </span>
                        </div>
                        <p className={styles.hubNodeIntro}>
                          {examDef.conductingBody} · {examDef.validityPeriod}
                        </p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className={styles.noticeBox} role="note">
            <ShieldAlert size={20} className={styles.noticeIcon} aria-hidden="true" />
            <div>
              <strong>Exploration guide, not eligibility confirmation.</strong> Paths show
              possibilities to investigate across all eleven career hubs. Degree counts use
              exact published labels and may omit equivalent qualifications. Always verify
              detailed criteria in the{' '}
              <Link href="/eligibility-explorer" className={styles.cardLink}>
                Eligibility Explorer
              </Link>{' '}
              and official notice.
            </div>
          </div>
        </section>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
