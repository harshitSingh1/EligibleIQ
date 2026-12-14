'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ArrowUpRight, Globe2, Search, ShieldAlert, X } from 'lucide-react';
import ExperienceState from '@/components/ExperienceState';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  PROGRAM_AUDIENCE_FILTERS,
  PROGRAM_CONDITION_META,
  getProgramCondition,
  getProgramConditionLabel,
  getProgramOutcomeLabel,
  matchesProgramAudienceFilter,
  type ProgramAudienceFilterId,
  type ProgramCondition,
  type RecurringProgram,
} from '@/lib/discovery/program-directory';
import styles from './Directory.module.css';

interface ProgramsDirectoryClientProps {
  programs: readonly RecurringProgram[];
  openCycleCounts: Record<string, number>;
  catalogueUnavailable: boolean;
}

export default function ProgramsDirectoryClient({
  programs,
  openCycleCounts,
  catalogueUnavailable,
}: ProgramsDirectoryClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selectedHub, setSelectedHub] = useState<CareerHubId | 'all'>('all');
  const [selectedAudience, setSelectedAudience] = useState<ProgramAudienceFilterId>('all');
  const [selectedCondition, setSelectedCondition] = useState<ProgramCondition | 'all'>('all');

  const availableHubs = Array.from(new Set(programs.map((p) => p.hub)));
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = programs.filter((program) => {
    if (selectedHub !== 'all' && program.hub !== selectedHub) return false;
    if (!matchesProgramAudienceFilter(program, selectedAudience)) return false;
    if (selectedCondition !== 'all' && getProgramCondition(program) !== selectedCondition) {
      return false;
    }
    if (!normalizedQuery) return true;
    return [
      program.name,
      program.organization,
      program.categoryLabel,
      program.overview,
      program.formatNote,
      program.geography || 'India',
      getProgramOutcomeLabel(program),
      getProgramConditionLabel(program),
      CAREER_HUBS[program.hub].title,
      program.qualificationRelationship?.examKey || '',
      ...(program.eligibilityInfo?.degrees || []),
      ...program.aliases,
    ]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const hasFilter =
    selectedHub !== 'all' ||
    selectedAudience !== 'all' ||
    selectedCondition !== 'all' ||
    query.trim() !== '';

  const resetFilters = () => {
    setQuery('');
    setSelectedHub('all');
    setSelectedAudience('all');
    setSelectedCondition('all');
  };

  return (
    <section className={styles.section} id="program-library" aria-labelledby="library-title">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="library-title">
            Recurring <em>programs.</em>
          </h2>
        </div>
        <p>
          Explore established student programs, research schemes, and qualification pathways, and
          check whether a verified cycle is currently open without invented upcoming dates.
        </p>
      </div>

      <div className={styles.studioPanel}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarTop}>
            <label className={styles.search}>
              <Search size={19} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search IIT research, ISRO, DRDO, GSoC, GATE, NPTEL, TCS iON NQT, scholarships..."
                aria-label="Search recurring programs"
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
                  aria-label="Clear program search"
                  onClick={() => setQuery('')}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </label>

            <select
              className={styles.filterSelect}
              value={selectedCondition}
              onChange={(e) => setSelectedCondition(e.target.value as ProgramCondition | 'all')}
              aria-label="Filter programs by availability status"
            >
              <option value="all">All availability states</option>
              {(Object.entries(PROGRAM_CONDITION_META) as Array<
                [ProgramCondition, { label: string }]
              >).map(([condKey, meta]) => (
                <option key={condKey} value={condKey}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          <p className={styles.filterSectionLabel}>Pathway &amp; student stage</p>
          <div
            className={styles.filterGroup}
            role="group"
            aria-label="Filter programs by student pathway"
          >
            {PROGRAM_AUDIENCE_FILTERS.map((audience) => (
              <button
                key={audience.id}
                type="button"
                className={styles.filterBtn}
                aria-pressed={selectedAudience === audience.id}
                onClick={() =>
                  setSelectedAudience((prev) =>
                    prev === audience.id && audience.id !== 'all' ? 'all' : audience.id
                  )
                }
              >
                {audience.label}
              </button>
            ))}
          </div>

          <p className={styles.filterSectionLabel}>Career hubs</p>
          <div className={styles.filterGroup} role="group" aria-label="Filter programs by career hub">
            <button
              type="button"
              className={styles.filterBtn}
              aria-pressed={selectedHub === 'all'}
              onClick={() => setSelectedHub('all')}
            >
              All hubs ({programs.length})
            </button>
            {availableHubs.map((hubId) => (
              <button
                key={hubId}
                type="button"
                className={styles.filterBtn}
                aria-pressed={selectedHub === hubId}
                onClick={() => setSelectedHub((prev) => (prev === hubId ? 'all' : hubId))}
              >
                {CAREER_HUBS[hubId].title}
              </button>
            ))}
          </div>

          <div className={styles.activeRow}>
            <p className={styles.resultCount} role="status">
              Showing {filtered.length} of {programs.length} program guides
            </p>
            {hasFilter && (
              <button type="button" className={styles.clearBtn} onClick={resetFilters}>
                <X size={14} aria-hidden="true" />
                Reset filters
              </button>
            )}
          </div>
        </div>

        {catalogueUnavailable ? (
          <div className="mb-4">
            <ExperienceState
              kind="unavailable"
              variant="inline"
              headingLevel="h3"
              compact
              title="Live cycle counts temporarily unavailable"
              description="Established program guides remain browsable below while the live verified opportunity catalogue reconnects."
              onRetry={() => router.refresh()}
              retryLabel="Retry cycle check"
            />
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <ExperienceState
            kind="no-search-results"
            variant="section"
            headingLevel="h3"
            title="No program guides match your filter"
            description="Try clearing your search query or resetting career hub, pathway, and availability filters to browse every program guide."
            onRetry={resetFilters}
            retryLabel="Reset filters"
          />
        ) : (
          <div className={styles.gridThree}>
            {filtered.map((program, idx) => {
              const verifiedCount = openCycleCounts[program.slug] ?? 0;
              const condition = getProgramCondition(program);
              const conditionLabel = getProgramConditionLabel(program);
              const outcomeLabel = getProgramOutcomeLabel(program);
              const isDormantLike =
                condition === 'dormant' || condition === 'suspended' || condition === 'discontinued';

              return (
                <article className={styles.card} key={program.slug}>
                  <div>
                    <div className={styles.cardTop}>
                      <span className={styles.indexTag}>
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className={styles.cuePill}>{program.categoryLabel}</span>
                    </div>
                    <span className={styles.cardOrg}>{program.organization}</span>
                    <h3>
                      <Link href={`/programs/${program.slug}`}>{program.name}</Link>
                    </h3>
                    <p>{program.overview}</p>
                    <p className={styles.formatLine}>{program.formatNote}</p>

                    <div className={styles.badgeStrip}>
                      <span className={styles.conditionChip}>{outcomeLabel}</span>
                      <span
                        className={`${styles.conditionChip} ${
                          isDormantLike ? styles.conditionDormant : ''
                        }`}
                      >
                        {conditionLabel}
                      </span>
                      {program.geography && program.geography !== 'India' && (
                        <span className={styles.conditionChip}>
                          <Globe2 size={12} aria-hidden="true" />
                          {program.geography}
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className={styles.metaRow}>
                      <span>
                        {catalogueUnavailable
                          ? 'Catalogue reconnecting'
                          : verifiedCount > 0
                            ? `${verifiedCount} verified open ${verifiedCount === 1 ? 'cycle' : 'cycles'}`
                            : 'No verified open cycle listed'}
                      </span>
                    </div>
                    <div className={`${styles.cardFoot} ${styles.cardFootSpaced}`}>
                      <Link
                        href={`/programs/${program.slug}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        Explore guide
                        <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                      <Link
                        href={`/careers/${program.hub}`}
                        className="inline-flex items-center gap-1 text-sm opacity-85"
                      >
                        {CAREER_HUBS[program.hub].title}
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className={styles.noticeBox} role="note">
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>Truthful cycle status:</strong> Program guides help you prepare between
            editions. Upcoming dates are never invented here. Verified open cycles appear only when
            published in our live catalogue with an official HTTPS notice.
          </div>
        </div>
      </div>
    </section>
  );
}
