'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Columns3,
  ExternalLink,
  Menu,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { CareerHubHeroVector } from '@/components/career/CareerHubIllustrations';
import {
  CAREER_HUBS,
  EXAM_PATHWAYS,
  EXPERIENCE_TRACKS,
  FRESHER_TRACKS,
  GOV_TECH_ROUTES,
  HUB_DEGREES,
  classifyExperienceTrack,
  classifyFresherTrack,
  classifyGovTechRoute,
  hasDocumentedMonetaryFunding,
  isVirtualSimulationRecord,
  matchesExamPathway,
  matchesExperienceTrack,
  matchesHubDegree,
  type CareerHubId,
  type ExamPathwayId,
  type FresherTrackId,
  type GovTechRouteId,
  type HubDegree,
} from '@/lib/discovery/career-hubs';
import {
  getProgramConditionLabel,
  getProgramOutcomeLabel,
} from '@/lib/discovery/program-directory';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type { PublicExamDefinition, PublicRecurringProgram } from '@/lib/programs-exams/types';
import styles from './CareerHub.module.css';

const FRESHER_SEQUENCE = [
  {
    step: '01',
    title: 'Degree & batch fit',
    detail: 'Confirm graduating year, branch, and 0-experience baseline.',
  },
  {
    step: '02',
    title: 'Track window',
    detail: 'Off-campus drives, cohorts, trainee programs, or direct jobs.',
  },
  {
    step: '03',
    title: 'Assessment wave',
    detail: 'Complete aptitude, coding, or domain screening rounds.',
  },
  {
    step: '04',
    title: 'Offer & joining',
    detail: 'Verify documents, training terms, and onboarding schedule.',
  },
] as const;

export default function CareerHub({
  hub,
  openings,
  unavailable,
  examDefinitions = [],
  hubPrograms = [],
}: {
  hub: CareerHubId;
  openings: OpportunityRecord[];
  unavailable: boolean;
  examDefinitions?: PublicExamDefinition[];
  hubPrograms?: PublicRecurringProgram[];
}) {
  const router = useRouter();
  const config = CAREER_HUBS[hub];
  const tabsRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const centerActiveTab = () => {
      const nav = tabsRef.current;
      if (!nav || nav.scrollWidth <= nav.clientWidth) return;
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const navRect = nav.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const offsetWithinNav = activeRect.left - navRect.left + nav.scrollLeft;
      const targetLeft = offsetWithinNav - (nav.clientWidth - activeRect.width) / 2;
      nav.scrollLeft = Math.max(0, targetLeft);
    };
    centerActiveTab();
    window.addEventListener('resize', centerActiveTab);
    return () => window.removeEventListener('resize', centerActiveTab);
  }, [hub]);

  const [degree, setDegree] = useState<HubDegree | 'All'>('All');
  const [query, setQuery] = useState('');
  const [exam, setExam] = useState('All');
  const [experienceTrack, setExperienceTrack] = useState('all');
  const experienceTracks = EXPERIENCE_TRACKS[hub];
  const selectedExperience = experienceTracks?.find(t => t.id === experienceTrack) ?? experienceTracks?.[0];

  const [fresherTrack, setFresherTrack] = useState<FresherTrackId>('all');
  const [examPathway, setExamPathway] = useState<ExamPathwayId>('all');
  const [govRoute, setGovRoute] = useState<GovTechRouteId>('all');

  const exams = Array.from(
    new Set(
      openings
        .map((o) => o.requiredExam)
        .filter((x): x is string => Boolean(x) && x !== 'None')
    )
  ).sort();

  const normalizedQuery = query.trim().toLowerCase();

  const filtered = openings.filter((o) => {
    if (degree !== 'All' && !matchesHubDegree(o, degree)) return false;
    if (exam !== 'All' && o.requiredExam !== exam) return false;
    if (hub === 'freshers' && fresherTrack !== 'all' && classifyFresherTrack(o) !== fresherTrack)
      return false;
    if (hub === 'exam-to-career' && !matchesExamPathway(o, examPathway)) return false;
    if (hub === 'government-tech' && govRoute !== 'all' && classifyGovTechRoute(o) !== govRoute)
      return false;

    if (experienceTracks && !matchesExperienceTrack(o, hub, experienceTrack)) return false;
    if (!normalizedQuery) return true;
    return [o.title, o.organization, o.classification, o.requiredExam, ...(o.requiredSkills || [])]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const activeExamPathway =
    EXAM_PATHWAYS.find((p) => p.id === examPathway) ?? EXAM_PATHWAYS[0];

  const hasCustomFilter =
    experienceTrack !== 'all' ||
    degree !== 'All' ||
    query.trim() !== '' ||
    exam !== 'All' ||
    (hub === 'freshers' && fresherTrack !== 'all') ||
    (hub === 'exam-to-career' && examPathway !== 'all') ||
    (hub === 'government-tech' && govRoute !== 'all');

  const resetAllFilters = () => {
    setExperienceTrack('all');
    setDegree('All');
    setQuery('');
    setExam('All');
    setFresherTrack('all');
    setExamPathway('all');
    setGovRoute('all');
  };

  const heroBadge =
    hub === 'freshers'
      ? 'Start strong · 0 prior experience'
      : hub === 'exam-to-career'
        ? 'Score to shortlist'
        : hub === 'government-tech'
          ? 'Degree-first public engineering'
          : hub === 'open-source'
            ? 'Code in public'
            : hub === 'internships'
              ? 'Seasons of growth'
              : hub === 'hackathons'
                ? 'Outcome-first sprints'
                : hub === 'developer-programs'
                  ? 'Learn · build · connect'
                  : hub === 'virtual-experience'
                    ? 'Practice before applying'
                    : hub === 'scholarships' ? 'Education within reach' : hub === 'apprenticeships' ? 'Learn through practice' : 'Curiosity with rigor';

  return (
    <div className={styles.shell} data-hub={hub}>
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className={styles.header}>
        <Link href="/" aria-label="EligibleIQ home">
          <BrandLogo size="md" showWordmark />
        </Link>
        <div className={styles.headerActions}>
          <nav aria-label="Directories" className={styles.headerDirectories}>
            <Link className={styles.headerDirLink} href="/programs">
              Programs
            </Link>
            <Link className={styles.headerDirLink} href="/institutions">
              Institutions
            </Link>
          </nav>
          <Link className={styles.exploreLink} href="/?tab=discover">
            Explore
            <span> all</span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <details className={styles.mobileMenu}>
            <summary className={styles.mobileMenuSummary} aria-label="Open directory menu">
              <Menu size={16} aria-hidden="true" />
              <span>Menu</span>
            </summary>
            <nav aria-label="Mobile directories" className={styles.mobileMenuPanel}>
              <Link className={styles.mobileMenuLink} href="/programs">
                Programs
              </Link>
              <Link className={styles.mobileMenuLink} href="/institutions">
                Institutions
              </Link>
              <Link className={styles.mobileMenuLink} href="/career-pathways">
                Pathways
              </Link>
              <Link className={styles.mobileMenuLink} href="/eligibility-explorer">
                Eligibility Explorer
              </Link>
              <Link className={styles.mobileMenuLink} href="/opportunity-calendar">
                Calendar
              </Link>
            </nav>
          </details>
          <ThemeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <nav ref={tabsRef} aria-label="Career hubs" className={styles.tabs}>
          {(Object.keys(CAREER_HUBS) as CareerHubId[]).map((id) => (
            <Link
              key={id}
              href={`/careers/${id}`}
              aria-current={hub === id ? 'page' : undefined}
            >
              {CAREER_HUBS[id].title}
            </Link>
          ))}
        </nav>

        <section className={styles.hero} aria-labelledby="hub-hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              {config.title}
            </p>
            <h1 id="hub-hero-title">
              {config.lead}
              <span className={styles.heroAccent}>{config.accent}</span>
            </h1>
            <p className={styles.heroIntro}>{config.intro}</p>
            <div className={styles.heroActions}>
              <a className={styles.primary} href="#openings">
                Explore openings
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <a className={styles.secondary} href="#hub-diagram">
                {hub === 'freshers'
                  ? 'Compare fresher tracks'
                  : hub === 'exam-to-career'
                    ? 'Inspect exam pathways'
                    : hub === 'government-tech'
                      ? 'Start with your degree'
                      : hub === 'open-source'
                        ? 'Explore contribution journey'
                        : hub === 'internships'
                          ? 'Explore internship seasons'
                          : hub === 'hackathons'
                            ? 'Explore by outcome'
                            : hub === 'developer-programs'
                              ? 'Explore learning journeys'
                              : hub === 'virtual-experience'
                                ? 'Compare virtual formats'
                                : hub === 'scholarships'
                                  ? 'Compare funding routes'
                                  : hub === 'apprenticeships'
                                    ? 'Compare training routes'
                                    : 'Start with your degree'}
              </a>
            </div>
          </div>

          <div className={styles.stage} aria-hidden="true">
            <div className={styles.stageVector}>
              <CareerHubHeroVector hub={hub} />
            </div>
            <span className={styles.stageCaption}>{heroBadge}</span>
          </div>
        </section>

        {hub === 'freshers' && (
          <section className={styles.section} id="hub-diagram" aria-labelledby="freshers-diagram-title">
            <div className={styles.sectionHead}>
              <div>
                <h2 id="freshers-diagram-title">
                  Four ways in, <em>distinct rules.</em>
                </h2>
              </div>
              <p>Select any track to separate direct full-time roles from cohorts and trainee programs.</p>
            </div>

            <div className={styles.studioPanel}>
              <div className={styles.trackGrid}>
                {FRESHER_TRACKS.map((track) => {
                  const selected = fresherTrack === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      className={styles.trackCard}
                      aria-pressed={selected}
                      onClick={() =>
                        setFresherTrack((prev) => (prev === track.id ? 'all' : track.id))
                      }
                    >
                      <div>
                        <div className={styles.trackTop}>
                          <span className={styles.indexTag}>{track.index}</span>
                          <span className={styles.cuePill}>{track.cue}</span>
                        </div>
                        <h3 className="mt-3">{track.label}</h3>
                        <p className="mt-2">{track.summary}</p>
                      </div>
                      <span className={styles.trackFooter}>
                        <span>{track.entryBasis}</span>
                        <span>{selected ? 'Filtering live' : 'Filter track'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className={styles.diagramFlow} aria-label="Typical fresher launch sequence">
                {FRESHER_SEQUENCE.map((item) => (
                  <div key={item.step} className={styles.diagramStep}>
                    <div className={styles.stepDot}>{item.step}</div>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {hub === 'exam-to-career' && (
          <section className={styles.section} id="hub-diagram" aria-labelledby="exam-diagram-title">
            <div className={styles.sectionHead}>
              <div>
                <h2 id="exam-diagram-title">
                  Same word, <em>different doors.</em>
                </h2>
              </div>
              <p>
                Separate TCS iON NQT scorecards from direct TCS recruitment drives and national GATE shortlists.
              </p>
            </div>

            <div className={styles.studioPanel}>
              <div className={styles.pathwayBar}>
                <div className={styles.pathwaySwitch} role="group" aria-label="Select exam pathway">
                  <button
                    type="button"
                    aria-pressed={examPathway === 'all'}
                    onClick={() => setExamPathway('all')}
                  >
                    All exam routes
                  </button>
                  {EXAM_PATHWAYS.map((pathway) => (
                    <button
                      key={pathway.id}
                      type="button"
                      aria-pressed={examPathway === pathway.id}
                      onClick={() =>
                        setExamPathway((prev) => (prev === pathway.id ? 'all' : pathway.id))
                      }
                    >
                      {pathway.title}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.distinctionBanner}>
                <div className={styles.distinctionCopy}>
                  <small>{activeExamPathway.kind}</small>
                  <h3>{activeExamPathway.title}</h3>
                  <p>{activeExamPathway.distinction}</p>
                </div>
                <a
                  className={styles.secondary}
                  href={activeExamPathway.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {activeExamPathway.portalLabel}
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              </div>

              <div
                className={styles.diagramFlow}
                aria-label={`${activeExamPathway.title} exam-to-job steps`}
              >
                {activeExamPathway.steps.map((step, idx) => (
                  <div key={step.label} className={styles.diagramStep}>
                    <div className={styles.stepDot}>0{idx + 1}</div>
                    <strong>{step.label}</strong>
                    {step.detail && <span>{step.detail}</span>}
                  </div>
                ))}
              </div>

              <div className={styles.pathwayGrid}>
                {EXAM_PATHWAYS.map((pathway) => {
                  const isActive = examPathway === pathway.id;
                  return (
                    <button
                      key={pathway.id}
                      type="button"
                      className={styles.pathwayCard}
                      data-active={isActive}
                      aria-pressed={isActive}
                      onClick={() =>
                        setExamPathway((prev) => (prev === pathway.id ? 'all' : pathway.id))
                      }
                    >
                      <div>
                        <div className={styles.trackTop}>
                          <span className={styles.indexTag}>{pathway.index}</span>
                          <span className={styles.cuePill}>{pathway.kind}</span>
                        </div>
                        <h3 className="mt-3">{pathway.title}</h3>
                        <p className="mt-2">{pathway.distinction}</p>
                      </div>
                      <span className={styles.trackFooter}>
                        <span>{isActive ? 'Showing matching openings' : 'Compare & filter route'}</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {examDefinitions.length > 0 && (
                <div className="mt-6 pt-6 border-t border-[var(--ch-line)]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-bold">
                        Authoritative examination definitions &amp; explicit pathway mappings
                      </h3>
                      <p className="text-xs opacity-75 mt-1">
                        Official exam structures, validity windows, and explicitly mapped career routes.
                        Qualifying in an examination never guarantees selection.
                      </p>
                    </div>
                    <Link href="/?tab=passport&section=skills" className={styles.secondary}>
                      Update Exam Passport
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </Link>
                  </div>

                  <div className={styles.pathwayGrid}>
                    {examDefinitions.slice(0, 6).map((def) => {
                      const mappedCount = def.explicitMappings.reduce(
                        (sum, m) => sum + m.opportunityIds.length,
                        0
                      );
                      return (
                        <div key={def.id} className={styles.pathwayCard}>
                          <div>
                            <div className={styles.trackTop}>
                              <span className={styles.indexTag}>{def.conductingBody}</span>
                              <span className={styles.cuePill}>{def.badge}</span>
                            </div>
                            <h4 className="mt-3 font-bold text-sm">{def.officialName}</h4>
                            <p className="mt-1.5 text-xs opacity-80">{def.subtitle}</p>
                            <div className="mt-3 space-y-1 text-xs opacity-80">
                              <p>
                                <strong>Accepted scores:</strong> {def.acceptedScores}
                              </p>
                              <p>
                                <strong>Validity:</strong> {def.validityPeriod}
                              </p>
                              {def.papers.length > 0 && (
                                <p>
                                  <strong>Papers:</strong> {def.papers.slice(0, 6).join(', ')}
                                </p>
                              )}
                              {def.explicitMappings.length > 0 && (
                                <p>
                                  <strong>Explicit mappings:</strong> {def.explicitMappings.length}{' '}
                                  pathway(s)
                                  {mappedCount > 0 ? ` · ${mappedCount} linked opportunity ID(s)` : ''}
                                </p>
                              )}
                            </div>
                            <p className="mt-2.5 text-[11px] opacity-70">{def.disclaimer}</p>
                          </div>
                          <a
                            href={def.officialWebsiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.trackFooter}
                          >
                            <span>Official exam portal</span>
                            <ExternalLink size={14} aria-hidden="true" />
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {hub === 'government-tech' && (
          <section className={styles.section} id="hub-diagram" aria-labelledby="gov-diagram-title">
            <div className={styles.sectionHead}>
              <div>
                <h2 id="gov-diagram-title">
                  Start with your <em>degree.</em>
                </h2>
              </div>
              <p>
                Highlight scientific, engineering, banking IT, PSU, and public digital tracks without assuming eligibility.
              </p>
            </div>

            <div className={styles.studioPanel}>
              <div className={styles.degreeStudioBar}>
                <span className={styles.degreeBarLabel}>Step 1: Pick your qualification</span>
                <div className={styles.degrees} role="group" aria-label="Degree-first filter">
                  {(['All', ...HUB_DEGREES] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={degree === d}
                      onClick={() => setDegree(d)}
                    >
                      {d === 'All' ? 'All qualifications' : d}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.routeGrid}>
                {GOV_TECH_ROUTES.map((route) => {
                  const degreeMatches =
                    degree === 'All' || route.referencedDegrees.includes(degree);
                  const isSelected = govRoute === route.id;
                  return (
                    <div
                      key={route.id}
                      className={styles.routeCard}
                      data-selected={isSelected}
                      data-match={degreeMatches}
                    >
                      <div>
                        <div className={styles.trackTop}>
                          <span className={styles.indexTag}>{route.index}</span>
                          <span className={styles.cuePill}>{route.domain}</span>
                        </div>
                        <h3 className="mt-3">{route.title}</h3>
                        <p className={`${styles.routeAgencies} mt-1.5`}>{route.agencies}</p>
                        <p className={`${styles.routeBasis} mt-2`}>{route.selectionBasis}</p>
                        <div className={`${styles.degreeChips} mt-3`}>
                          {route.referencedDegrees.map((deg) => (
                            <span key={deg} data-highlight={degree === deg}>
                              {deg}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className={styles.routeActions}>
                        <button
                          type="button"
                          className={styles.routeFilterBtn}
                          aria-pressed={isSelected}
                          onClick={() =>
                            setGovRoute((prev) => (prev === route.id ? 'all' : route.id))
                          }
                        >
                          {isSelected ? 'Clear route filter' : 'Filter verified openings'}
                          <ChevronRight size={15} aria-hidden="true" />
                        </button>
                        <a
                          className={styles.routePortalLink}
                          href={route.portalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Official portal
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={styles.noticeBox} role="note">
                <ShieldAlert size={20} aria-hidden="true" />
                <div>
                  <strong>No assumed eligibility:</strong> Qualification chips reflect common
                  historical agency notice patterns, not automatic qualification. Branch discipline,
                  percentage thresholds, age relaxation, and GATE requirements vary by individual
                  official notice.
                </div>
              </div>
            </div>
          </section>
        )}

        {experienceTracks && (
          <section className={styles.section} id="hub-diagram" aria-labelledby="experience-title">
            <div className={styles.sectionHead}>
              <div>
                <h2 id="experience-title">
                  {hub === 'open-source' ? (
                    <>
                      Contribution <em>journey.</em>
                    </>
                  ) : hub === 'internships' ? (
                    <>
                      Explore by <em>season.</em>
                    </>
                  ) : hub === 'hackathons' ? (
                    <>
                      Start from the <em>outcome.</em>
                    </>
                  ) : hub === 'developer-programs' ? (
                    <>
                      Build your <em>dev journey.</em>
                    </>
                  ) : hub === 'virtual-experience' ? (
                    <>
                      Compare every <em>virtual format.</em>
                    </>
                  ) : (
                    <>
                      {hub === 'scholarships' ? 'Find your' : hub === 'apprenticeships' ? 'Choose your' : 'Start with your'} <em>{hub === 'scholarships' ? 'funding.' : hub === 'apprenticeships' ? 'training route.' : 'degree.'}</em>
                    </>
                  )}
                </h2>
              </div>
              <p>
                {hub === 'open-source'
                  ? 'Compare GSoC, Outreachy, LFX, and beginner contribution paths before you dive in.'
                  : hub === 'internships'
                    ? 'Inspect summer, winter, corporate, government, remote, and AICTE tracks cleanly.'
                    : hub === 'hackathons'
                      ? 'Filter verified challenges by hiring tracks, explicit PPOs, internships, or prize pools.'
                      : hub === 'developer-programs'
                        ? 'Compare Google Cloud Arcade, campus developer communities, ambassador tracks, and skill challenges.'
                        : hub === 'virtual-experience'
                          ? 'Separate self-paced job simulations from supervised virtual internships, industry training, and guided projects.'
                          : hub === 'scholarships'
                            ? 'Compare merit, income-based, national, and state funding routes, without ever assuming financial eligibility.'
                            : hub === 'apprenticeships'
                              ? 'Distinguish NATS, NAPS, graduate, and technician training routes before registering on official portals.'
                              : 'Explore lab internships, academic research programs, fellowships, and explicitly funded grants.'}
              </p>
            </div>

            <div className={styles.studioPanel}>
              {hub === 'research-fellowships' && (
                <div className={styles.degreeStudioBar}>
                  <span className={styles.degreeBarLabel}>Step 1: Pick your qualification</span>
                  <div className={styles.degrees} role="group" aria-label="Degree-first research filter">
                    {(['All', ...HUB_DEGREES] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={degree === d}
                        onClick={() => setDegree(d)}
                      >
                        {d === 'All' ? 'All qualifications' : d}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className={styles.pathwayBar}>
                <div
                  className={styles.pathwaySwitch}
                  role="group"
                  aria-label={
                    hub === 'open-source'
                      ? 'Select open-source pathway'
                      : hub === 'internships'
                        ? 'Select internship season or mode'
                        : hub === 'hackathons'
                          ? 'Select hackathon outcome'
                          : hub === 'developer-programs'
                            ? 'Select developer program pathway'
                            : hub === 'virtual-experience'
                              ? 'Select virtual experience format'
                              : hub === 'scholarships' ? 'Select scholarship funding track' : hub === 'apprenticeships' ? 'Select apprenticeship training track' : 'Select research or fellowship track'
                  }
                >
                  <button
                    type="button"
                    aria-pressed={experienceTrack === 'all'}
                    onClick={() => setExperienceTrack('all')}
                  >
                    {hub === 'open-source'
                      ? 'All pathways'
                      : hub === 'internships'
                        ? 'All internships'
                        : hub === 'hackathons'
                          ? 'All outcomes'
                          : hub === 'developer-programs'
                            ? 'All journeys'
                            : hub === 'virtual-experience'
                              ? 'All formats'
                              : hub === 'scholarships' ? 'All funding tracks' : hub === 'apprenticeships' ? 'All training tracks' : 'All research tracks'}
                  </button>
                  {experienceTracks.map((track) => (
                    <button
                      key={track.id}
                      type="button"
                      aria-pressed={experienceTrack === track.id}
                      onClick={() =>
                        setExperienceTrack((prev) => (prev === track.id ? 'all' : track.id))
                      }
                    >
                      {track.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={hub === 'internships' ? styles.trackGridThree : styles.trackGrid}>
                {experienceTracks.map((track) => {
                  const selected = experienceTrack === track.id;
                  const degreeMatches =
                    !track.referencedDegrees ||
                    degree === 'All' ||
                    track.referencedDegrees.includes(degree);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      className={styles.trackCard}
                      aria-pressed={selected}
                      data-match={degreeMatches}
                      onClick={() =>
                        setExperienceTrack((prev) => (prev === track.id ? 'all' : track.id))
                      }
                    >
                      <div>
                        <div className={styles.trackTop}>
                          <span className={styles.indexTag}>{track.index}</span>
                          <span className={styles.cuePill}>{track.cue}</span>
                        </div>
                        <h3 className="mt-3">{track.label}</h3>
                        <p className="mt-2">{track.summary}</p>
                        {track.employmentStatus && (
                          <div className={styles.trackStatusLine}>{track.employmentStatus}</div>
                        )}
                        {track.referencedDegrees && (
                          <div className={`${styles.degreeChips} mt-3`}>
                            {track.referencedDegrees.map((deg) => (
                              <span key={deg} data-highlight={degree === deg}>
                                {deg}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className={styles.trackFooter}>
                        <span>{track.basis}</span>
                        <span>{selected ? 'Filtering live' : 'Filter track'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedExperience && (
                <>
                  <div className={styles.distinctionBanner}>
                    <div className={styles.distinctionCopy}>
                      <small>
                        {selectedExperience.employmentStatus || selectedExperience.cue}
                      </small>
                      <h3>{selectedExperience.label}</h3>
                      <p>{selectedExperience.distinction}</p>
                    </div>
                    <a
                      className={styles.secondary}
                      href={selectedExperience.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {selectedExperience.portalLabel}
                      <ExternalLink size={16} aria-hidden="true" />
                    </a>
                  </div>

                  <div
                    className={styles.diagramFlow}
                    aria-label={`${selectedExperience.label} typical steps`}
                  >
                    {selectedExperience.stepDetails.map((step, idx) => (
                      <div key={step.label} className={styles.diagramStep}>
                        <div className={styles.stepDot}>0{idx + 1}</div>
                        <strong>{step.label}</strong>
                        {step.detail && <span>{step.detail}</span>}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {hub === 'virtual-experience' && (
                <div className={styles.noticeBox} role="note">
                  <ShieldAlert size={20} aria-hidden="true" />
                  <div>
                    <strong>Simulations are not employment:</strong> Self-paced job simulations,
                    vendor training labs, and guided projects build practical skill proof. Never
                    represent them as employment or a supervised internship.
                  </div>
                </div>
              )}

              {hub === 'research-fellowships' && (
                <div className={styles.noticeBox} role="note">
                  <ShieldAlert size={20} aria-hidden="true" />
                  <div>
                    <strong>No assumed eligibility or funding:</strong> Qualification tags reflect
                    common institute notice patterns, and the Funded research filter strictly
                    requires a documented stipend or grant amount on record.
                  </div>
                </div>
              )}

              {hub === 'scholarships' && (
                <div className={styles.noticeBox} role="note">
                  <ShieldAlert size={20} aria-hidden="true" />
                  <div>
                    <strong>Financial eligibility is never inferred:</strong> Family income limits,
                    domicile rules, category criteria, and institutional verification vary by
                    scheme and cycle. Confirm every requirement directly on the official scholarship
                    notice.
                  </div>
                </div>
              )}

              {hub === 'apprenticeships' && (
                <div className={styles.noticeBox} role="note">
                  <ShieldAlert size={20} aria-hidden="true" />
                  <div>
                    <strong>Supervised training, distinct portals:</strong> NATS (MoE / BoAT) serves
                    degree and diploma graduates while NAPS (MSDE) covers designated and optional
                    trades. Apprenticeships are fixed-term supervised training, not guaranteed
                    permanent employment.
                  </div>
                </div>
              )}

              <p className={styles.note}>
                Steps are illustrative workflows. Always verify current timelines, rules, and
                eligibility on the official organizer portal.
              </p>
            </div>
          </section>
        )}

        <section className={styles.section} aria-labelledby="guides-title">
          <div className={styles.sectionHead}>
            <h2 id="guides-title">
              Know your <em>options.</em>
            </h2>
            <p>Official career portals and institutional boards, not fabricated announcements.</p>
          </div>

          <div className={config.guides.length === 4 ? styles.guidesFour : styles.guides}>
            {config.guides.map((guide, i) => (
              <a
                className={styles.guide}
                key={guide.title}
                href={guide.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <div>
                  <div className={styles.guideHead}>
                    <span className={styles.guideIndex}>0{i + 1}</span>
                    <span className={styles.cuePill}>{guide.tag}</span>
                  </div>
                  <h3 className="mt-3">{guide.title}</h3>
                  <p className="mt-2">{guide.subtitle}</p>
                </div>
                <span className={styles.guideFoot}>
                  <span>Visit official portal</span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </span>
              </a>
            ))}
          </div>
        </section>

        {hubPrograms.length > 0 && (
          <section className={styles.section} aria-labelledby="hub-programs-title">
            <div className={styles.sectionHead}>
              <h2 id="hub-programs-title">
                Hidden &amp; recurring <em>programs.</em>
              </h2>
              <Link className={styles.sectionLink} href="/programs">
                All program guides ({hubPrograms.length} in hub)
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className={styles.guides}>
              {hubPrograms.slice(0, 6).map((program) => (
                <Link
                  className={styles.guide}
                  key={program.slug}
                  href={`/programs/${program.slug}`}
                >
                  <div>
                    <div className={styles.guideHead}>
                      <span className={styles.guideIndex}>{program.organization}</span>
                      <span className={styles.cuePill}>{getProgramConditionLabel(program)}</span>
                    </div>
                    <h3 className="mt-3">{program.name}</h3>
                    <p className="mt-2">{program.overview}</p>
                    <p className="mt-2 text-xs font-semibold opacity-80">
                      {getProgramOutcomeLabel(program)} · {program.formatNote}
                    </p>
                  </div>
                  <span className={styles.guideFoot}>
                    <span>Explore program guide</span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className={styles.section} id="openings" aria-labelledby="openings-title">
          <div className={styles.sectionHead}>
            <h2 id="openings-title">
              Verified <em>openings.</em>
            </h2>
            <Link
              className={styles.sectionLink}
              href={`/?tab=discover&category=${encodeURIComponent(config.category)}`}
            >
              Advanced discovery
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>

          <div className={styles.filters}>
            <label className={styles.search}>
              <Search size={19} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search roles, exams, or organizations"
                aria-label="Search hub openings"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    setQuery('');
                  }
                }}
              />
              {query.length > 0 && (
                <button
                  type="button"
                  className={styles.searchClear}
                  aria-label="Clear search query"
                  onClick={() => setQuery('')}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </label>

            {hub === 'exam-to-career' && (
              <label className={styles.exam}>
                Exam
                <select value={exam} onChange={(e) => setExam(e.target.value)}>
                  <option value="All">All listed exams</option>
                  {exams.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className={styles.degrees} role="group" aria-label="Degree filter">
              {(['All', ...HUB_DEGREES] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={degree === d}
                  onClick={() => setDegree(d)}
                >
                  {d === 'All' ? 'All degrees' : d}
                </button>
              ))}
            </div>
          </div>

          {hasCustomFilter && (
            <div className={styles.activeFilterRow}>
              {experienceTrack !== 'all' && <span className={styles.activeChip}>Track: {selectedExperience?.label}</span>}
              {hub === 'freshers' && fresherTrack !== 'all' && (
                <span className={styles.activeChip}>
                  Track: {FRESHER_TRACKS.find((t) => t.id === fresherTrack)?.label}
                </span>
              )}
              {hub === 'exam-to-career' && examPathway !== 'all' && (
                <span className={styles.activeChip}>
                  Pathway: {EXAM_PATHWAYS.find((p) => p.id === examPathway)?.title}
                </span>
              )}
              {hub === 'government-tech' && govRoute !== 'all' && (
                <span className={styles.activeChip}>
                  Route: {GOV_TECH_ROUTES.find((r) => r.id === govRoute)?.domain}
                </span>
              )}
              {degree !== 'All' && <span className={styles.activeChip}>Degree: {degree}</span>}
              {exam !== 'All' && <span className={styles.activeChip}>Exam: {exam}</span>}
              {query.trim() !== '' && (
                <span className={styles.activeChip}>Query: {query.trim()}</span>
              )}
              <button type="button" className={styles.clearBtn} onClick={resetAllFilters}>
                <X size={14} className="inline mr-1" aria-hidden="true" />
                Reset filters
              </button>
            </div>
          )}

          {unavailable ? (
            <ExperienceState
              kind="unavailable"
              variant="section"
              headingLevel="h3"
              title="Catalogue temporarily unavailable"
              description="Live verified openings could not be retrieved right now. Official career portals above remain available while we reconnect."
              onRetry={() => router.refresh()}
              retryLabel="Retry openings"
              actionHref="/programs"
              actionLabel="Browse recurring programs"
            />
          ) : filtered.length === 0 ? (
            <ExperienceState
              kind={openings.length ? 'no-search-results' : 'empty'}
              variant="section"
              headingLevel="h3"
              title={
                openings.length ? 'No openings match these filters' : 'No verified openings right now'
              }
              description={
                openings.length
                  ? 'Try clearing a track, degree, or exam filter to see all live verified entries.'
                  : 'Explore the official career portals above. We never invent openings or deadlines.'
              }
              onRetry={openings.length > 0 ? resetAllFilters : undefined}
              retryLabel={openings.length > 0 ? 'Reset filters' : undefined}
              actionHref={openings.length === 0 ? '/programs' : undefined}
              actionLabel={openings.length === 0 ? 'Recurring program guides' : undefined}
            />
          ) : (
            <>
              <p className={styles.count} role="status">
                {filtered.length} matching {filtered.length === 1 ? 'opening' : 'openings'}
              </p>
              <div className={styles.list}>
                {filtered.map((o) => {
                  const tagLabel =
                    hub === 'freshers'
                      ? FRESHER_TRACKS.find((t) => t.id === classifyFresherTrack(o))?.label
                      : hub === 'government-tech'
                        ? GOV_TECH_ROUTES.find((r) => r.id === classifyGovTechRoute(o))?.domain
                        : EXPERIENCE_TRACKS[hub]
                          ? classifyExperienceTrack(o, hub)?.label || o.classification
                          : o.requiredExam && o.requiredExam !== 'None'
                            ? o.requiredExam
                            : o.classification;

                  return (
                    <article key={o.id}>
                      <div>
                        <div className={styles.listingTop}>
                          <small>{o.organization}</small>
                          {tagLabel && <span className={styles.cuePill}>{tagLabel}</span>}
                        </div>
                        <h3 className="mt-2.5">
                          <Link href={`/opportunities/${encodeURIComponent(o.slug || o.id)}`}>
                            {o.title}
                          </Link>
                        </h3>
                        <p className="mt-2.5">{o.summary}</p>
                      </div>
                      <div>
                        <div className={styles.meta}>
                          <span>
                            <CalendarDays size={16} aria-hidden="true" />
                            {o.deadline}
                          </span>
                          {hub === 'internships' && o.workMode && <span>{o.workMode}</span>}
                          {hub === 'hackathons' && o.ppoAvailable === true && <span>PPO available</span>}
                          {hub === 'virtual-experience' &&
                            (isVirtualSimulationRecord(o) ||
                              matchesExperienceTrack(o, 'virtual-experience', 'simulation')) && (
                              <span>Practice simulation (not employment)</span>
                            )}
                          {hub === 'research-fellowships' && hasDocumentedMonetaryFunding(o) && (
                            <span>Documented funding</span>
                          )}
                          {o.requiredExam && o.requiredExam !== 'None' && (
                            <span>{o.requiredExam}</span>
                          )}
                          <span>{o.compensation || 'Not specified'}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                          <Link
                            className={styles.detail}
                            href={`/opportunities/${encodeURIComponent(o.slug || o.id)}`}
                          >
                            View eligibility &amp; details
                            <ArrowRight size={17} aria-hidden="true" />
                          </Link>
                          <Link
                            className={styles.detail}
                            href={`/opportunity-comparison?compare=${encodeURIComponent(o.id)}`}
                            aria-label={`Compare ${o.title}`}
                          >
                            <Columns3 size={15} aria-hidden="true" />
                            <span>Compare</span>
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <p className={styles.note}>
            Degree filters inspect listed qualifications only and never imply guaranteed
            eligibility. Always confirm the official notice before applying.
          </p>
        </section>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
