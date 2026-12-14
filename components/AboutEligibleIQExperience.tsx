'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Calendar,
  Compass,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import type { CategoryPillarId } from '@/lib/discovery/discovery-types';
import { PillarDimensionalArtwork } from '@/components/AboutArtwork';
import styles from './AboutEligibleIQExperience.module.css';

interface JourneyStage {
  id: string;
  code: string;
  windowLabel: string;
  title: string;
  headline: string;
  summary: string;
  opensEarly: string;
  missedBecause: string;
  smartMove: string;
  actionLabel: string;
  actionHref: string;
}

const JOURNEY_STAGES: JourneyStage[] = [
  {
    id: 'year-1',
    code: '01',
    windowLabel: 'First year',
    title: 'Build foundations early',
    headline: 'Start before campus placements enter the conversation',
    summary:
      'Your career does not start in your final year, and neither should your opportunities. First-year scholarships, open-source communities, beginner hackathons, and virtual simulations build tangible proof while timelines are still wide open.',
    opensEarly:
      'Merit-cum-means scholarships, open-source onboarding cohorts, campus developer communities, and self-paced engineering simulations.',
    missedBecause:
      'Students are rarely told that scholarships and national challenges welcome first-year undergraduates before internship eligibility begins.',
    smartMove:
      'Explore open-access pillars early and record your degree and academic stage in your Eligibility Passport.',
    actionLabel: 'Explore scholarships & grants',
    actionHref: '/?tab=discover&pillar=financial_aid',
  },
  {
    id: 'year-2',
    code: '02',
    windowLabel: 'Second year',
    title: 'Move into real cohorts',
    headline: 'Spot recurring fellowships and competitions before they reopen',
    summary:
      'Annual programs open on predictable seasonal rhythms rather than last-minute announcements. Tracking recurring cycles in your second year gives you months to prepare portfolios, proposals, and coursework.',
    opensEarly:
      'Summer research programs, national engineering hackathons, paid open-source mentorships, and sophomore corporate cohorts.',
    missedBecause:
      'Without a unified radar, flagship deadlines close while students are still discovering that those programs exist.',
    smartMove:
      'Follow recurring programs ahead of their opening windows and build a realistic personal calendar.',
    actionLabel: 'Browse recurring programs',
    actionHref: '/programs',
  },
  {
    id: 'year-3',
    code: '03',
    windowLabel: 'Pre-final year',
    title: 'Align fit and flagship timelines',
    headline: 'Check exact degree, branch, and batch rules before applying',
    summary:
      'Pre-final year decisions carry real weight. Comparing your self-reported profile against documented eligibility rules helps you spot likely matches instead of guessing or disqualifying yourself unnecessarily.',
    opensEarly:
      'Summer internships, IIT and national laboratory research fellowships, PPI-linked competitions, and early qualifier cycles.',
    missedBecause:
      'Critical eligibility clauses and closing dates stay buried across dozens of separate portals until applications are hours from closing.',
    smartMove:
      'Compare your Eligibility Passport with Personalized Matches and save priority openings into your tracker.',
    actionLabel: 'Open Eligibility Passport',
    actionHref: '/?tab=passport',
  },
  {
    id: 'year-4',
    code: '04',
    windowLabel: 'Graduation & early career',
    title: 'Combine pathways without panic',
    headline: 'Coordinate jobs, exams, research, and public-sector notices',
    summary:
      'Final-year and recent graduate decisions extend well beyond one campus placement drive. Uniting off-campus roles, apprenticeships, government recruitment, and exam pathways keeps every credible option visible on one timeline.',
    opensEarly:
      'Fresher engineering roles, graduate apprenticeships, national qualifier tests, GATE-linked tracks, and public-sector technical notices.',
    missedBecause:
      'Conventional job boards bury non-corporate pathways, exam score validity windows, and official portal revisions.',
    smartMove:
      'Monitor your Application Tracker and Opportunity Calendar together so assessment dates and revised deadlines stay clear.',
    actionLabel: 'View career & exam paths',
    actionHref: '/career-pathways',
  },
];

interface SystemStep {
  id: string;
  num: string;
  name: string;
  tagline: string;
  headline: string;
  description: string;
  handoffLabel: string;
  handoffDetail: string;
  href: string;
  cta: string;
}

const SYSTEM_STEPS: SystemStep[] = [
  {
    id: 'radar',
    num: '01',
    name: 'Opportunity Radar',
    tagline: 'Search across five pillars from Year 1 onward',
    headline: 'Discover verified opportunities before they pass you by',
    description:
      'Filter live opportunities by category pillar, academic stage, degree, branch, graduation batch, deadline window, compensation type, and recorded verification status.',
    handoffLabel: 'Connects to',
    handoffDetail:
      'Every opportunity detail view displays official links, verification status, missing field disclosures, and a direct button to save or compare eligibility.',
    href: '/?tab=discover',
    cta: 'Open Opportunity Radar',
  },
  {
    id: 'passport',
    num: '02',
    name: 'Eligibility Passport',
    tagline: 'Capture your academic stage, batch, and exam milestones once',
    headline: 'Understand where your profile meets documented requirements',
    description:
      'Record your degree, discipline, current academic year, graduation batch, scores, and exam credentials cleanly. Comparison runs against stated criteria to guide preparation, while official organizers make every final selection decision.',
    handoffLabel: 'Powers',
    handoffDetail:
      'Feeds transparent rule matching across Discovery, Personalized Matches, and Eligibility Explorer without requiring repetitive re-entry.',
    href: '/?tab=passport',
    cta: 'Set up Eligibility Passport',
  },
  {
    id: 'matches',
    num: '03',
    name: 'Personalized Matches',
    tagline: 'See likely matches alongside criteria that need a closer check',
    headline: 'Stop disqualifying yourself on assumptions',
    description:
      'Matches clearly distinguish criteria you appear to meet, fields where official notices omit details or need manual checking, and genuine mismatches such as graduation year or degree restrictions.',
    handoffLabel: 'Clarifies',
    handoffDetail:
      'Highlights exact reasons behind each guidance state so you focus effort on viable applications rather than guesswork.',
    href: '/?tab=matches',
    cta: 'View Personalized Matches',
  },
  {
    id: 'programs',
    num: '04',
    name: 'Recurring Programs & Collections',
    tagline: 'Prepare for flagship cycles before registration opens',
    headline: 'Track annual scholarships, fellowships, and challenges year-round',
    description:
      'Major fellowships, open-source programs, and national competitions run on repeating annual cycles. Keep track of preparation requirements and past cadence even when the current application window has not opened yet.',
    handoffLabel: 'Bridges',
    handoffDetail:
      'Links recurring program libraries and curated collections directly to active application cycles whenever official announcements go live.',
    href: '/programs',
    cta: 'Explore recurring programs',
  },
  {
    id: 'calendar',
    num: '05',
    name: 'Calendar & Application Tracker',
    tagline: 'Track deadlines, revisions, reminders, and submission stages',
    headline: 'Never find out too late when a deadline shifts',
    description:
      'Save opportunities, track application stages from Saved to Submitted and Assessment, and follow verified date updates on one calendar instead of scattered spreadsheets.',
    handoffLabel: 'Protects',
    handoffDetail:
      'Separates confirmed official deadlines from rolling windows or closure notices so you always prioritize active deadlines first.',
    href: '/opportunity-calendar',
    cta: 'Open Opportunity Calendar',
  },
];

const COMPARISON_ROWS = [
  {
    axis: 'When discovery starts',
    conventional: 'Focused on final-semester hiring sprints and urgent job openings.',
    eligibleiq: 'Built for students starting in Year 1 through graduation and early career.',
  },
  {
    axis: 'Scope of paths',
    conventional: 'Primarily corporate full-time listings and a narrow slice of internships.',
    eligibleiq:
      'Connects internships, jobs, scholarships, research, hackathons, open source, government notices, and exam-linked recruitment.',
  },
  {
    axis: 'Eligibility clarity',
    conventional: 'Dense prose descriptions discovered only after opening each external link.',
    eligibleiq:
      'Structured degree, batch, branch, and prerequisite fields checked transparently against your Eligibility Passport.',
  },
  {
    axis: 'Sources & dates',
    conventional: 'Mixed unverified reposts that often disappear between cycles.',
    eligibleiq:
      'Evidence-first verification states, explicit missing-data disclosures, and recurring program tracking between cycles.',
  },
];

const ACTIVE_PILLARS = CATEGORY_PILLARS.filter(
  (pillar): pillar is typeof pillar & { id: Exclude<CategoryPillarId, 'all'> } =>
    pillar.id !== 'all'
);

export default function AboutEligibleIQExperience() {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [activeSystemIdx, setActiveSystemIdx] = useState(0);
  const stageRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const systemTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleSystemTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % SYSTEM_STEPS.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + SYSTEM_STEPS.length) % SYSTEM_STEPS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = SYSTEM_STEPS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveSystemIdx(nextIdx);
      systemTabRefs.current[nextIdx]?.focus();
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;

        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idxAttr = entry.target.getAttribute('data-stage-index');
          const idx = idxAttr ? Number(idxAttr) : -1;
          if (idx >= 0 && entry.intersectionRatio >= bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        }

        if (bestIdx >= 0) {
          setActiveStageIdx(bestIdx);
        }
      },
      {
        rootMargin: '-34% 0px -42% 0px',
        threshold: [0.2, 0.5, 0.8],
      }
    );

    for (const el of stageRefs.current) {
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const currentStage = JOURNEY_STAGES[activeStageIdx] ?? JOURNEY_STAGES[0];
  const currentSystem = SYSTEM_STEPS[activeSystemIdx] ?? SYSTEM_STEPS[0];
  const trackProgressPct = ((activeStageIdx + 1) / JOURNEY_STAGES.length) * 100;

  return (
    <div className={styles.aboutRoot}>
      <section className={`${styles.sectionBlock} ${styles.revealBlock}`} aria-labelledby="discovery-gap-title">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>Why EligibleIQ exists</span>
            <h2 id="discovery-gap-title" className={styles.sectionTitle}>
              Closing the opportunity <em>discovery gap.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Talented students rarely miss opportunities because they lack potential. They miss them because discovery happens backwards.
          </p>
        </div>

        <div className={styles.gapBand}>
          <article className={styles.gapItem}>
            <span className={styles.gapIndex}>01 / Timing</span>
            <h3>Discovered too late</h3>
            <p>
              Fellowships, research attachments, and flagship challenges close months before conventional placement preparation even starts.
            </p>
          </article>
          <article className={styles.gapItem}>
            <span className={styles.gapIndex}>02 / Visibility</span>
            <h3>Never known to exist</h3>
            <p>
              Opportunities across scholarships, open source, government labs, and exam-linked cadres live fragmented across hundreds of portals.
            </p>
          </article>
          <article className={styles.gapItem}>
            <span className={styles.gapIndex}>03 / Eligibility</span>
            <h3>Assumed ineligible</h3>
            <p>
              Unclear branch, batch, or qualification wording causes students to walk away from paths they were genuinely qualified to pursue.
            </p>
          </article>
        </div>
      </section>

      <section
        id="journey"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="journey-heading"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>Scroll-driven opportunity journey</span>
            <h2 id="journey-heading" className={styles.sectionTitle}>
              Your career does not start in your final year. <em>Neither should your opportunities.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Scroll through or select any academic stage to inspect what opens early, why students miss it, and how to act ahead of the deadline.
          </p>
        </div>

        <div className={styles.journeyLayout}>
          <div className={styles.journeyRail}>
            <div className={styles.journeyTrackLine} aria-hidden="true">
              <div
                className={styles.journeyTrackProgress}
                style={{ height: `${trackProgressPct}%` }}
              />
            </div>

            {JOURNEY_STAGES.map((stage, idx) => {
              const isActive = idx === activeStageIdx;
              return (
                <button
                  key={stage.id}
                  ref={(node) => {
                    stageRefs.current[idx] = node;
                  }}
                  type="button"
                  data-stage-index={idx}
                  aria-pressed={isActive}
                  onClick={() => setActiveStageIdx(idx)}
                  className={
                    isActive
                      ? `${styles.journeyStepButton} ${styles.journeyStepActive}`
                      : styles.journeyStepButton
                  }
                >
                  <div className={styles.journeyStepMeta}>
                    <span className={styles.journeyStepCode}>Stage {stage.code}</span>
                    <span className={styles.journeyStepWindow}>{stage.windowLabel}</span>
                  </div>
                  <h3>{stage.title}</h3>
                  <p>{stage.summary}</p>
                </button>
              );
            })}
          </div>

          <aside className={styles.journeySpotlight} aria-live="polite">
            <div className={styles.spotlightTop}>
              <span className={styles.spotlightPhase}>
                Stage {currentStage.code}: {currentStage.windowLabel}
              </span>
              <div className={styles.spotlightDots} aria-hidden="true">
                {JOURNEY_STAGES.map((stage, idx) => (
                  <span
                    key={stage.id}
                    className={
                      idx === activeStageIdx
                        ? `${styles.spotlightDot} ${styles.spotlightDotActive}`
                        : styles.spotlightDot
                    }
                  />
                ))}
              </div>
            </div>

            <div>
              <h3>{currentStage.headline}</h3>
            </div>

            <div className={styles.spotlightGrid}>
              <div className={styles.spotlightRow}>
                <span>What opens in this window</span>
                <p>{currentStage.opensEarly}</p>
              </div>
              <div className={styles.spotlightRow}>
                <span>Why students find out too late</span>
                <p>{currentStage.missedBecause}</p>
              </div>
              <div className={styles.spotlightRow}>
                <span>Intelligent preparation</span>
                <p>{currentStage.smartMove}</p>
              </div>
            </div>

            <Link href={currentStage.actionHref} className={styles.spotlightAction}>
              <span>{currentStage.actionLabel}</span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </aside>
        </div>
      </section>

      <section
        id="pillars"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="pillars-heading"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>Five opportunity pillars</span>
            <h2 id="pillars-heading" className={styles.sectionTitle}>
              Every credible student pathway, <em>organized in one place.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Select any pillar to launch the live Opportunity Radar filtered directly to its verified categories.
          </p>
        </div>

        <div className={styles.pillarsGrid}>
          {ACTIVE_PILLARS.map((pillar, idx) => {
            const isFeatured = idx < 2;
            return (
              <Link
                key={pillar.id}
                href={`/?tab=discover&pillar=${encodeURIComponent(pillar.id)}`}
                className={
                  isFeatured
                    ? `${styles.pillarCard} ${styles.pillarCardFeatured}`
                    : styles.pillarCard
                }
              >
                <div>
                  <div className={styles.pillarTop}>
                    <div className={styles.pillarArtBox}>
                      <PillarDimensionalArtwork pillar={pillar.id} />
                    </div>
                    <span className={styles.pillarArrow} aria-hidden="true">
                      <ArrowUpRight size={18} />
                    </span>
                  </div>
                  <h3>{pillar.title}</h3>
                  <p className={styles.pillarDesc}>{pillar.description}</p>
                </div>
                <div className={styles.pillarCategories}>
                  Includes: {pillar.categories.join(', ')}
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section
        id="system"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="system-heading"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>How the system connects</span>
            <h2 id="system-heading" className={styles.sectionTitle}>
              Discover earlier, check eligibility, <em>apply on time.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Five connected workspaces turn scattered discovery into an organized sequence from first search to final submission.
          </p>
        </div>

        <div className={styles.systemShell}>
          <div className={styles.systemSteps} role="tablist" aria-label="EligibleIQ workflow stages" aria-orientation="vertical">
            {SYSTEM_STEPS.map((step, idx) => {
              const isActive = idx === activeSystemIdx;
              return (
                <button
                  key={step.id}
                  ref={(node) => {
                    systemTabRefs.current[idx] = node;
                  }}
                  id={`about-system-tab-${step.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`about-system-panel-${step.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveSystemIdx(idx)}
                  onKeyDown={(e) => handleSystemTabKeyDown(e, idx)}
                  className={
                    isActive
                      ? `${styles.systemStepBtn} ${styles.systemStepActive}`
                      : styles.systemStepBtn
                  }
                >
                  <span className={styles.systemNum}>{step.num}</span>
                  <span className={styles.systemStepText}>
                    <strong>{step.name}</strong>
                    <span>{step.tagline}</span>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div
            id={`about-system-panel-${currentSystem.id}`}
            aria-labelledby={`about-system-tab-${currentSystem.id}`}
            className={styles.systemDetailCard}
            role="tabpanel"
          >
            <div>
              <span className={styles.eyebrow}>
                Step {currentSystem.num}: {currentSystem.name}
              </span>
              <h3>{currentSystem.headline}</h3>
              <p className={styles.systemDetailBody}>{currentSystem.description}</p>
            </div>

            <div className={styles.systemHandoff}>
              <span>{currentSystem.handoffLabel}</span>
              <p>{currentSystem.handoffDetail}</p>
            </div>

            <div>
              <Link href={currentSystem.href} className={styles.primaryBtn}>
                {currentSystem.cta}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section
        id="difference"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="difference-heading"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>Not a conventional job board</span>
            <h2 id="difference-heading" className={styles.sectionTitle}>
              Built for student timelines, <em>not placement panic.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Conventional job boards optimize for urgent corporate hiring at the end of a degree. EligibleIQ is structured around how students actually grow across college.
          </p>
        </div>

        <div className={styles.ledger}>
          <div className={styles.ledgerHead} aria-hidden="true">
            <span>Dimension</span>
            <span>Conventional job boards</span>
            <span>EligibleIQ</span>
          </div>
          {COMPARISON_ROWS.map((row) => (
            <div key={row.axis} className={styles.ledgerRow}>
              <div className={styles.ledgerAxis}>{row.axis}</div>
              <div className={styles.ledgerConventional}>{row.conventional}</div>
              <div className={styles.ledgerEligible}>{row.eligibleiq}</div>
            </div>
          ))}
        </div>
      </section>

      <section
        id="trust"
        className={`${styles.sectionBlock} ${styles.revealBlock}`}
        aria-labelledby="trust-heading"
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.eyebrow}>Trust principles</span>
            <h2 id="trust-heading" className={styles.sectionTitle}>
              Transparent evidence over <em>vague promises.</em>
            </h2>
          </div>
          <p className={styles.sectionLead}>
            Every record distinguishes confirmed source checks from missing or unverified fields. <Link href="/trust">Read full verification principles.</Link>
          </p>
        </div>

        <div className={styles.trustRow}>
          <article className={styles.trustPrinciple}>
            <span className={styles.trustIcon} aria-hidden="true">
              <ShieldCheck size={20} />
            </span>
            <h3>Recorded source distinction</h3>
            <p>
              Official organizer verification, trusted third-party checks, and items needing review are clearly separated so you know how a listing was checked.
            </p>
          </article>
          <article className={styles.trustPrinciple}>
            <span className={styles.trustIcon} aria-hidden="true">
              <Compass size={20} />
            </span>
            <h3>Guidance, never false guarantees</h3>
            <p>
              Eligibility Passport comparisons highlight matching and uncertain criteria against your profile. The official organizer makes every final selection decision.
            </p>
          </article>
          <article className={styles.trustPrinciple}>
            <span className={styles.trustIcon} aria-hidden="true">
              <Calendar size={20} />
            </span>
            <h3>Official deadlines and cycles</h3>
            <p>
              Confirmed deadlines, rolling windows, historical program schedules, and closure updates are labeled explicitly so preparation never rests on guesswork.
            </p>
          </article>
        </div>

        <div className={styles.closingSplit}>
          <div className={styles.closingPrimary}>
            <div>
              <h2>
                Never find out <em>too late.</em>
              </h2>
              <p>
                Discover earlier, understand eligibility, prepare intelligently and apply on time across verified internships, scholarships, research, challenges, and exam pathways.
              </p>
            </div>
            <div className={styles.closingPrimaryActions}>
              <Link href="/?tab=discover" className={styles.closingInverseLink}>
                Explore opportunities
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
              <Link href="/trust" className={styles.closingGhostLink}>
                <Layers size={16} aria-hidden="true" />
                Trust &amp; verification
              </Link>
            </div>
          </div>

          <div className={styles.closingSecondary}>
            <div>
              <span className={styles.eyebrow}>Organizations &amp; institutions</span>
              <h3>Reach prepared, eligible students</h3>
              <p>
                Universities, research laboratories, foundations, and employers can submit verified opportunities and recurring cycles through our dedicated organization portal.
              </p>
            </div>
            <div>
              <Link href="/organizations" className={styles.secondaryBtn}>
                <Building2 size={17} aria-hidden="true" />
                For organizations
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
