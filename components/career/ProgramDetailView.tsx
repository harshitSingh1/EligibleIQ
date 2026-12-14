import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ExternalLink,
  Menu,
  ShieldAlert,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DirectoryHeroVector } from '@/components/career/DirectoryIllustrations';
import { CAREER_HUBS } from '@/lib/discovery/career-hubs';
import {
  PROGRAM_CONDITION_META,
  getProgramCondition,
  getProgramConditionLabel,
  getProgramOutcomeLabel,
} from '@/lib/discovery/program-directory';
import type { PublicRecurringProgram } from '@/lib/programs-exams/types';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import styles from './Directory.module.css';

interface ProgramDetailViewProps {
  program: PublicRecurringProgram;
  cycles: readonly OpportunityRecord[];
  catalogueUnavailable: boolean;
  relatedPrograms: readonly PublicRecurringProgram[];
}

export default function ProgramDetailView({
  program,
  cycles,
  catalogueUnavailable,
  relatedPrograms,
}: ProgramDetailViewProps) {
  const hubInfo = CAREER_HUBS[program.hub];
  const explicitCycles = program.explicitCycles || [];
  const totalVerifiedCycles = cycles.length + explicitCycles.length;
  const condition = getProgramCondition(program);
  const conditionMeta = PROGRAM_CONDITION_META[condition];
  const conditionLabel = getProgramConditionLabel(program);
  const outcomeLabel = getProgramOutcomeLabel(program);
  const isDormantLike =
    condition === 'dormant' || condition === 'suspended' || condition === 'discontinued';

  return (
    <div className={styles.shell} data-surface="program-detail">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className={styles.header}>
        <Link href="/" aria-label="EligibleIQ home">
          <BrandLogo size="md" showWordmark />
        </Link>
        <div className={styles.headerActions}>
          <nav aria-label="Primary directories" className={styles.headerNav}>
            <Link className={styles.headerNavLink} href="/careers/freshers">
              Career hubs
            </Link>
            <Link className={styles.headerNavLink} href="/programs" aria-current="page">
              Programs
            </Link>
            <Link className={styles.headerNavLink} href="/institutions">
              Institutions
            </Link>
          </nav>
          <Link className={styles.exploreLink} href="/?tab=discover">
            Explore all
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <details className={styles.mobileMenu}>
            <summary className={styles.mobileMenuSummary} aria-label="Open directory navigation">
              <Menu size={16} aria-hidden="true" />
              <span>Menu</span>
            </summary>
            <nav aria-label="Mobile directories" className={styles.mobileMenuPanel}>
              <Link className={styles.mobileMenuLink} href="/careers/freshers">
                Career hubs
              </Link>
              <Link className={styles.mobileMenuLink} href="/programs" aria-current="page">
                Programs
              </Link>
              <Link className={styles.mobileMenuLink} href="/institutions">
                Institutions
              </Link>
            </nav>
          </details>
          <ThemeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <nav aria-label="Program navigation" className={styles.subNav}>
          <Link className={styles.breadcrumbLink} href="/programs">
            <ArrowLeft size={16} aria-hidden="true" />
            Program library
          </Link>
          <Link className={styles.sectionLink} href={`/careers/${program.hub}`}>
            Explore {hubInfo.title} hub
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </nav>

        <section className={styles.hero} aria-labelledby="program-detail-title">
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              {program.organization} · Program guide
            </p>
            <h1 id="program-detail-title">{program.name}</h1>
            <p className={styles.heroIntro}>{program.overview}</p>
            <div className={styles.heroMeta}>
              <span className={styles.metaTag}>{program.categoryLabel}</span>
              <span className={styles.metaTag}>{outcomeLabel}</span>
              <span className={styles.metaTag}>{conditionLabel}</span>
              {program.geography && <span className={styles.metaTag}>{program.geography}</span>}
              <span className={styles.metaTag}>{program.formatNote}</span>
            </div>
            <div className={styles.heroActions}>
              <a
                className={styles.primary}
                href={program.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Visit official program
                <ExternalLink size={17} aria-hidden="true" />
              </a>
              <Link className={styles.secondary} href={`/careers/${program.hub}`}>
                {hubInfo.title} hub
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className={styles.stage} aria-hidden="true">
            <div className={styles.stageVector}>
              <DirectoryHeroVector variant="program-detail" />
            </div>
            <span className={styles.stageCaption}>Verified cycle check · Official guide</span>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="program-scope-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="program-scope-title">
                Program <em>scope &amp; provenance.</em>
              </h2>
            </div>
            <p>
              Factual boundaries, typical target stages, qualification context, and historical
              timing cues separated cleanly from verified open application windows.
            </p>
          </div>

          {isDormantLike && (
            <div className={styles.noticeBox} role="note" style={{ marginBottom: '18px' }}>
              <ShieldAlert size={20} aria-hidden="true" />
              <div>
                <strong>Availability notice ({conditionLabel}):</strong> {conditionMeta.description}
              </div>
            </div>
          )}

          <div className={styles.detailMatrix}>
            <article className={styles.detailCard}>
              <h3>Classification &amp; Availability</h3>
              <div className={styles.detailTagRow}>
                <span className={styles.conditionChip}>{outcomeLabel}</span>
                <span
                  className={`${styles.conditionChip} ${
                    isDormantLike ? styles.conditionDormant : ''
                  }`}
                >
                  {conditionLabel}
                </span>
                {program.geography && (
                  <span className={styles.conditionChip}>{program.geography}</span>
                )}
              </div>
              <p>{conditionMeta.description}</p>
              {program.possibleOutcomes && program.possibleOutcomes.length > 0 && (
                <p>
                  <strong>Possible outcomes:</strong> {program.possibleOutcomes.join(' · ')}
                </p>
              )}
            </article>

            <article className={styles.detailCard}>
              <h3>Eligibility Scope</h3>
              {program.eligibilityInfo ? (
                <>
                  <div className={styles.detailTagRow}>
                    {program.eligibilityInfo.stageLabels.map((stageLabel) => (
                      <span key={stageLabel} className={styles.conditionChip}>
                        {stageLabel}
                      </span>
                    ))}
                    {program.eligibilityInfo.degrees.slice(0, 5).map((deg) => (
                      <span key={deg} className={styles.conditionChip}>
                        {deg}
                      </span>
                    ))}
                  </div>
                  <p>{program.eligibilityInfo.summary}</p>
                  {program.eligibilityInfo.note && <p>{program.eligibilityInfo.note}</p>}
                </>
              ) : (
                <p>
                  Eligibility rules are set exclusively by {program.organization} for each
                  announced edition. Verify degree, CGPA, and institution rules directly on the
                  official site.
                </p>
              )}
            </article>

            {program.qualificationRelationship && (
              <article className={styles.detailCard}>
                <h3>
                  Qualification Link
                  {program.qualificationRelationship.examKey
                    ? ` (${program.qualificationRelationship.examKey})`
                    : ''}
                </h3>
                <p>{program.qualificationRelationship.distinctionNote}</p>
                <p>
                  <strong>Acceptance scope:</strong>{' '}
                  {program.qualificationRelationship.acceptanceScope}
                </p>
              </article>
            )}

            <article className={styles.detailCard}>
              <h3>Historical Timing &amp; Source Provenance</h3>
              {program.historicalGuidance ? (
                <p>
                  <strong>Historical cadence ({program.historicalGuidance.timingLabel}):</strong>{' '}
                  {program.historicalGuidance.note}
                </p>
              ) : (
                <p>
                  Timing depends on official circulars from {program.organization}. Never rely on
                  guessed application dates.
                </p>
              )}
              <p>
                <strong>Official provenance:</strong>{' '}
                {program.sourceProvenance?.evidenceSummary ||
                  program.supportingEvidence ||
                  `Primary official portal verified at ${program.url}`}
              </p>
            </article>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="cycles-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="cycles-title">
                Verified <em>application windows.</em>
              </h2>
            </div>
            <p>
              Only officially verified catalogue records and explicitly recorded cycles published
              from official portals appear below. Future dates are never inferred.
            </p>
          </div>

          {catalogueUnavailable && explicitCycles.length === 0 ? (
            <ExperienceState
              kind="unavailable"
              variant="section"
              headingLevel="h3"
              title="Catalogue temporarily unavailable"
              description="We could not verify active application windows right now. Check the official program portal directly for current dates."
              secondaryActionHref="/programs"
              secondaryActionLabel="All program guides"
            >
              <a
                className={styles.secondary}
                href={program.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Check official portal
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </ExperienceState>
          ) : totalVerifiedCycles === 0 ? (
            <ExperienceState
              kind="empty"
              variant="section"
              headingLevel="h3"
              title="No verified open cycle in our catalogue"
              description="Future dates have not been confirmed here. Use the preparation journey below and check the official portal for newly announced windows."
              secondaryActionHref={`/careers/${program.hub}`}
              secondaryActionLabel={`Explore ${hubInfo.title}`}
            >
              <a
                className={styles.secondary}
                href={program.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Check official program portal
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </ExperienceState>
          ) : (
            <div className={styles.gridTwo}>
              {explicitCycles.map((cycle) => (
                <a
                  className={styles.card}
                  key={cycle.id}
                  href={cycle.applicationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>{program.organization}</span>
                      <span className={styles.cuePill}>Recorded cycle</span>
                    </div>
                    <h3>{cycle.cycleLabel}</h3>
                    <p>{cycle.notes || cycle.evidenceNote}</p>
                    <div className={styles.metaRow}>
                      <span>
                        <CalendarDays size={15} aria-hidden="true" />
                        Opens: {cycle.openingDate}
                      </span>
                      <span>Deadline: {cycle.deadline}</span>
                      {cycle.assessmentDate && (
                        <span>Assessment: {cycle.assessmentDate}</span>
                      )}
                    </div>
                  </div>
                  <div className={styles.cardFoot}>
                    <span>Open official cycle portal</span>
                    <ExternalLink size={16} aria-hidden="true" />
                  </div>
                </a>
              ))}

              {cycles.map((opening) => (
                <Link
                  className={styles.card}
                  key={opening.id}
                  href={`/opportunities/${encodeURIComponent(opening.slug || opening.id)}`}
                >
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>{opening.organization}</span>
                      <span className={styles.cuePill}>Verified cycle</span>
                    </div>
                    <h3>{opening.title}</h3>
                    <p>{opening.summary}</p>
                    <div className={styles.metaRow}>
                      <span>
                        <CalendarDays size={15} aria-hidden="true" />
                        Listed deadline: {opening.deadline}
                      </span>
                      <span>{opening.compensation || 'Not specified'}</span>
                    </div>
                  </div>
                  <div className={styles.cardFoot}>
                    <span>View eligibility &amp; details</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className={styles.section} aria-labelledby="prep-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="prep-title">
                Prepare <em>ahead.</em>
              </h2>
            </div>
            <p>
              Follow a structured preparation sequence before applications open, and never wait until
              the final deadline week.
            </p>
          </div>

          <div className={styles.studioPanel}>
            <ol className={styles.prepFlow} aria-label={`${program.name} preparation steps`}>
              {program.stepDetails.map((step, index) => (
                <li key={step.label} className={styles.prepStep}>
                  <span className={styles.prepDot}>0{index + 1}</span>
                  <strong>{step.label}</strong>
                  <span>{step.detail}</span>
                </li>
              ))}
            </ol>

            <div className={styles.noticeBox} role="note">
              <ShieldAlert size={20} aria-hidden="true" />
              <div>
                <strong>Illustrative preparation guide, not a confirmed cycle timeline:</strong>{' '}
                Exact eligibility, seats, stipends, and dates are controlled exclusively by{' '}
                {program.organization}. Always confirm rules on the official portal before applying.
              </div>
            </div>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="resources-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="resources-title">
                Official <em>resources.</em>
              </h2>
            </div>
            <p>Direct HTTPS destinations verified against the program’s primary domain.</p>
          </div>

          <div className={styles.gridTwo}>
            {program.resources.map((resource, index) => (
              <a
                key={resource.url}
                href={resource.url}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.card}
              >
                <div>
                  <div className={styles.cardTop}>
                    <span className={styles.indexTag}>0{index + 1}</span>
                    <span className={styles.cuePill}>Official HTTPS</span>
                  </div>
                  <h3>{resource.label}</h3>
                  <p>{resource.note}</p>
                </div>
                <div className={styles.cardFoot}>
                  <span>Open official portal</span>
                  <ExternalLink size={16} aria-hidden="true" />
                </div>
              </a>
            ))}

            <Link href={`/careers/${program.hub}`} className={styles.card}>
              <div>
                <div className={styles.cardTop}>
                  <span className={styles.indexTag}>HUB</span>
                  <span className={styles.cuePill}>{hubInfo.title}</span>
                </div>
                <h3>Explore {hubInfo.title}</h3>
                <p>{hubInfo.intro}</p>
              </div>
              <div className={styles.cardFoot}>
                <span>Open career hub</span>
                <ArrowRight size={16} aria-hidden="true" />
              </div>
            </Link>
          </div>
        </section>

        {relatedPrograms.length > 0 && (
          <section className={styles.section} aria-labelledby="related-programs-title">
            <div className={styles.sectionHead}>
              <div>
                <h2 id="related-programs-title">
                  Related in <em>{hubInfo.title}.</em>
                </h2>
              </div>
              <Link className={styles.sectionLink} href="/programs">
                All program guides
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <div className={styles.gridTwo}>
              {relatedPrograms.map((item) => (
                <Link key={item.slug} href={`/programs/${item.slug}`} className={styles.card}>
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>{item.organization}</span>
                      <span className={styles.cuePill}>{item.categoryLabel}</span>
                    </div>
                    <h3>{item.name}</h3>
                    <p>{item.overview}</p>
                  </div>
                  <div className={styles.cardFoot}>
                    <span>Explore program guide</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <PublicSiteFooter />
    </div>
  );
}
