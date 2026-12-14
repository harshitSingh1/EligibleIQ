'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Layers3,
  ListFilter,
  Menu,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getIstCalendarDateKey, type OpportunityRecord } from '@/lib/opportunities-data';
import {
  buildComparisonMatrix,
  findSuggestedMonth,
  formatIstCalendarLabel,
  formatMonthHeading,
  groupEventsByDate,
  publicCalendarEvents,
} from '@/lib/discovery/opportunity-tools';
import { verifiedExplorerRecords } from '@/lib/discovery/student-pathways';
import EditorialCollectionsShowcase from './EditorialCollectionsShowcase';
import {
  CalendarHeroVector,
  CollectionsHeroVector,
  ComparisonHeroVector,
} from './OpportunityToolsIllustrations';
import styles from './OpportunityTools.module.css';

type Tool = 'calendar' | 'collections' | 'compare';

const HEADER_LINKS = [
  { id: 'calendar', label: 'Calendar', href: '/opportunity-calendar' },
  { id: 'collections', label: 'Collections', href: '/opportunity-collections' },
  { id: 'compare', label: 'Compare', href: '/opportunity-comparison' },
] as const;

const EVENT_KIND_LABELS = {
  opening: 'Applications open',
  deadline: 'Application deadline',
  assessment: 'Assessment date',
} as const;

const SECTION_TITLES = {
  eligibility: 'Eligibility & Qualifications',
  benefits: 'Fees, Benefits & Work Mode',
  process: 'Dates & Selection Process',
} as const;

interface OpportunityToolsProps {
  tool: Tool;
  records: OpportunityRecord[];
  unavailable: boolean;
  referenceIso: string;
  initialCollectionId?: string | null;
  initialCompareIds?: string[];
}

export default function OpportunityTools({
  tool,
  records,
  unavailable,
  referenceIso,
  initialCollectionId,
  initialCompareIds,
}: OpportunityToolsProps) {
  const router = useRouter();
  const todayKey = useMemo(() => getIstCalendarDateKey(referenceIso), [referenceIso]);
  const [month, setMonth] = useState(todayKey.slice(0, 7));
  const [kind, setKind] = useState<'all' | 'opening' | 'deadline' | 'assessment'>('all');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [mobileCalendarView, setMobileCalendarView] = useState<'agenda' | 'grid'>('agenda');

  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    (initialCompareIds || []).slice(0, 3)
  );
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const now = useMemo(() => new Date(referenceIso), [referenceIso]);
  const live = useMemo(() => verifiedExplorerRecords(records, now), [records, now]);
  const events = useMemo(() => publicCalendarEvents(records, now), [records, now]);

  useEffect(() => {
    if (tool !== 'compare' || typeof window === 'undefined') return;
    const syncFromSearch = () => {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('compare') || params.get('ids');
      if (!raw) return;
      const parsed = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3);
      if (parsed.length > 0) {
        setSelectedIds((prev) => (prev.length > 0 ? prev : parsed));
      }
    };
    const timerId = window.setTimeout(syncFromSearch, 0);
    window.addEventListener('popstate', syncFromSearch);
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener('popstate', syncFromSearch);
    };
  }, [tool]);

  const monthEvents = useMemo(
    () =>
      events.filter(
        (e) => e.date.startsWith(month) && (kind === 'all' || e.kind === kind)
      ),
    [events, month, kind]
  );

  const visibleTimelineEvents = useMemo(
    () => (selectedDay ? monthEvents.filter((e) => e.date === selectedDay) : monthEvents),
    [monthEvents, selectedDay]
  );

  const groupedTimeline = useMemo(
    () => groupEventsByDate(visibleTimelineEvents),
    [visibleTimelineEvents]
  );

  const suggestedMonth = useMemo(() => {
    if (monthEvents.length > 0) return null;
    const filteredEvents =
      kind === 'all' ? events : events.filter((e) => e.kind === kind);
    const next = findSuggestedMonth(filteredEvents, month);
    return next && next !== month ? next : null;
  }, [events, kind, month, monthEvents.length]);

  const moveMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(next.toISOString().slice(0, 7));
    setSelectedDay(null);
  };

  const [yearNum, monthNum] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const firstWeekdayOffset = (new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay() + 6) % 7;

  const chosen = useMemo(
    () => selectedIds.flatMap((id) => live.filter((o) => o.id === id)),
    [live, selectedIds]
  );

  const filteredCandidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return live
      .filter(
        (o) =>
          !selectedIds.includes(o.id) &&
          (!needle ||
            `${o.title} ${o.organization} ${o.category} ${o.requiredExam || ''}`
              .toLowerCase()
              .includes(needle))
      )
      .slice(0, 50);
  }, [live, selectedIds, query]);

  const matrixRows = useMemo(() => buildComparisonMatrix(chosen), [chosen]);
  const visibleMatrixRows = useMemo(
    () => (differencesOnly ? matrixRows.filter((r) => r.hasDifference) : matrixRows),
    [matrixRows, differencesOnly]
  );

  const toggleSelectOpportunity = (id: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked
        ? prev.includes(id)
          ? prev
          : [...prev, id].slice(0, 3)
        : prev.filter((item) => item !== id)
    );
  };

  return (
    <div className={styles.shell} data-tool={tool}>
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className={styles.header}>
        <Link href="/" aria-label="EligibleIQ Home">
          <BrandLogo size="sm" showWordmark={true} />
        </Link>

        <nav className={styles.headerNav} aria-label="Student discovery tools">
          <Link href="/?tab=discover" className={styles.headerLink}>
            Discover
          </Link>
          {HEADER_LINKS.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              aria-current={tool === item.id ? 'page' : undefined}
              className={`${styles.headerLink} ${
                tool === item.id ? styles.headerLinkActive : ''
              }`}
            >
              {item.label}
            </Link>
          ))}
          <Link href="/programs" className={styles.headerLink}>
            Programs
          </Link>
        </nav>

        <div className={styles.headerRight}>
          <details className={styles.mobileMenu}>
            <summary className={styles.mobileMenuSummary} aria-label="Open discovery tools menu">
              <Menu size={16} aria-hidden="true" />
              <span>Menu</span>
            </summary>
            <nav aria-label="Mobile student discovery tools" className={styles.mobileMenuPanel}>
              <Link href="/?tab=discover" className={styles.mobileMenuLink}>
                Discover
              </Link>
              {HEADER_LINKS.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={tool === item.id ? 'page' : undefined}
                  className={styles.mobileMenuLink}
                >
                  {item.label}
                </Link>
              ))}
              <Link href="/programs" className={styles.mobileMenuLink}>
                Programs
              </Link>
            </nav>
          </details>
          <ThemeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <section className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>
              {tool === 'calendar' ? (
                <>
                  <CalendarDays size={15} aria-hidden="true" />
                  Opportunity Calendar
                </>
              ) : tool === 'collections' ? (
                <>
                  <Layers3 size={15} aria-hidden="true" />
                  Editorial Collections
                </>
              ) : (
                <>
                  <Columns3 size={15} aria-hidden="true" />
                  Opportunity Comparison
                </>
              )}
            </span>

            <h1 className={styles.heroTitle}>
              {tool === 'calendar' ? (
                <>
                  Make time <em>for your future.</em>
                </>
              ) : tool === 'collections' ? (
                <>
                  Explore <em>your kind</em> of opportunity.
                </>
              ) : (
                <>
                  Choose with <em>clarity.</em>
                </>
              )}
            </h1>

            <p className={styles.heroLead}>
              {tool === 'calendar'
                ? 'Official openings, confirmed deadlines, and explicitly scheduled assessment dates in IST, never estimated or inferred.'
                : tool === 'collections'
                  ? 'Handpicked thematic cohorts built strictly from published criteria, verified portals, and clear academic fit.'
                  : 'Compare up to three verified openings side by side across eligibility rules, fees, benefits, and selection stages.'}
            </p>

            <div className={styles.heroActions}>
              {tool === 'calendar' ? (
                <>
                  <Link href="/?tab=calendar" className={styles.primaryCta}>
                    Personal calendar
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Link>
                  <Link href="/programs" className={styles.secondaryCta}>
                    Explore recurring programs
                  </Link>
                </>
              ) : tool === 'collections' ? (
                <>
                  <Link href="/career-pathways" className={styles.primaryCta}>
                    Discover career pathways
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link href="/opportunity-comparison" className={styles.secondaryCta}>
                    Compare openings
                  </Link>
                </>
              ) : (
                <>
                  <Link href="/eligibility-explorer" className={styles.primaryCta}>
                    Check your eligibility
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link href="/opportunity-collections" className={styles.secondaryCta}>
                    Browse collections
                  </Link>
                </>
              )}
            </div>

            <div className={styles.heroMetrics}>
              {tool === 'calendar' ? (
                <>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>{unavailable ? '--' : events.length}</span>
                    <span className={styles.metricLabel}>Confirmed IST dates</span>
                  </div>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>
                      {unavailable ? '--' : events.filter((e) => e.kind === 'deadline').length}
                    </span>
                    <span className={styles.metricLabel}>Application deadlines</span>
                  </div>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>
                      {unavailable ? '--' : events.filter((e) => e.kind === 'assessment').length}
                    </span>
                    <span className={styles.metricLabel}>Recorded assessments</span>
                  </div>
                </>
              ) : tool === 'collections' ? (
                <>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>6</span>
                    <span className={styles.metricLabel}>Curated cohorts</span>
                  </div>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>{unavailable ? '--' : live.length}</span>
                    <span className={styles.metricLabel}>Live verified openings</span>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>{unavailable ? '--' : live.length}</span>
                    <span className={styles.metricLabel}>Verified options</span>
                  </div>
                  <div className={styles.metricItem}>
                    <span className={styles.metricValue}>{chosen.length}/3</span>
                    <span className={styles.metricLabel}>Currently compared</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className={styles.stage} aria-hidden="true">
            {tool === 'calendar' ? (
              <CalendarHeroVector />
            ) : tool === 'collections' ? (
              <CollectionsHeroVector />
            ) : (
              <ComparisonHeroVector />
            )}
            <span className={styles.stageCaption}>
              <Sparkles size={14} aria-hidden="true" />
              {tool === 'calendar'
                ? 'Official dates only · IST'
                : tool === 'collections'
                  ? 'Published criteria · Verified'
                  : 'Side-by-side requirement clarity'}
            </span>
          </div>
        </section>

        {unavailable ? (
          <ExperienceState
            kind="unavailable"
            variant="section"
            headingLevel="h2"
            title="Catalogue temporarily unavailable"
            description="Try again shortly. We never substitute unverified placeholders when the public catalogue cannot be reached."
            onRetry={() => router.refresh()}
            retryLabel="Retry catalogue"
            actionHref="/programs"
            actionLabel="Explore recurring programs"
          />
        ) : tool === 'calendar' ? (
          <section className={styles.section} aria-label="Interactive opportunity calendar">
            <div className={styles.calendarToolbar}>
              <div className={styles.monthNavigator}>
                <button
                  type="button"
                  className={styles.monthArrow}
                  onClick={() => moveMonth(-1)}
                  aria-label="Previous month"
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <h2 className={styles.monthHeading}>{formatMonthHeading(month)}</h2>
                <button
                  type="button"
                  className={styles.monthArrow}
                  onClick={() => moveMonth(1)}
                  aria-label="Next month"
                >
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
                {suggestedMonth && (
                  <button
                    type="button"
                    className={styles.jumpBtn}
                    onClick={() => {
                      setMonth(suggestedMonth);
                      setSelectedDay(null);
                    }}
                  >
                    Jump to {formatMonthHeading(suggestedMonth)}
                  </button>
                )}
              </div>

              <div className={styles.kindFilters} role="group" aria-label="Filter event type">
                <button
                  type="button"
                  className={styles.kindBtn}
                  aria-pressed={kind === 'all'}
                  onClick={() => {
                    setKind('all');
                    setSelectedDay(null);
                  }}
                >
                  All dates
                </button>
                {(Object.keys(EVENT_KIND_LABELS) as Array<keyof typeof EVENT_KIND_LABELS>).map(
                  (k) => (
                    <button
                      type="button"
                      key={k}
                      className={styles.kindBtn}
                      aria-pressed={kind === k}
                      onClick={() => {
                        setKind(k);
                        setSelectedDay(null);
                      }}
                    >
                      <span className={styles.eventDot} data-kind={k} aria-hidden="true" />
                      <span>{EVENT_KIND_LABELS[k]}</span>
                    </button>
                  )
                )}
              </div>
            </div>

            <div className={styles.mobileViewToggle} role="group" aria-label="Mobile calendar view">
              <button
                type="button"
                className={styles.kindBtn}
                aria-pressed={mobileCalendarView === 'agenda'}
                onClick={() => setMobileCalendarView('agenda')}
              >
                Agenda timeline
              </button>
              <button
                type="button"
                className={styles.kindBtn}
                aria-pressed={mobileCalendarView === 'grid'}
                onClick={() => setMobileCalendarView('grid')}
              >
                Month grid
              </button>
            </div>

            <div className={styles.calendarLayout}>
              <div
                key={month}
                className={`${styles.calendarCard} ${styles.monthMotion} ${
                  mobileCalendarView === 'agenda' ? styles.mobileHiddenPanel : ''
                }`}
              >
                <div className={styles.calendarGridHeader}>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <strong key={d} className={styles.calendarWeekday}>
                      {d}
                    </strong>
                  ))}
                </div>

                <div className={styles.calendarGrid}>
                  {Array.from({ length: firstWeekdayOffset }, (_, i) => (
                    <div key={`blank-${i}`} className={styles.dayBlank} aria-hidden="true" />
                  ))}
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const dayKey = `${month}-${String(i + 1).padStart(2, '0')}`;
                    const dayEvents = monthEvents.filter((e) => e.date === dayKey);
                    const isSelected = selectedDay === dayKey;
                    const isToday = todayKey === dayKey;
                    const kindsPresent = Array.from(new Set(dayEvents.map((e) => e.kind)));

                    return (
                      <button
                        type="button"
                        key={dayKey}
                        aria-pressed={isSelected}
                        aria-label={
                          dayEvents.length > 0
                            ? `${formatIstCalendarLabel(dayKey)}: ${dayEvents.length} confirmed event${dayEvents.length === 1 ? '' : 's'}`
                            : formatIstCalendarLabel(dayKey)
                        }
                        onClick={() =>
                          setSelectedDay((prev) => (prev === dayKey ? null : dayKey))
                        }
                        className={`${styles.dayCell} ${
                          dayEvents.length > 0 ? styles.dayCellHasEvents : ''
                        } ${isSelected ? styles.dayCellSelected : ''} ${
                          isToday ? styles.dayCellToday : ''
                        }`}
                      >
                        <div className={styles.dayTop}>
                          <span className={styles.dayNumber}>{i + 1}</span>
                          {dayEvents.length > 0 && (
                            <span className={styles.dayCountPill}>{dayEvents.length}</span>
                          )}
                        </div>
                        {kindsPresent.length > 0 && (
                          <div className={styles.dayMarkers} aria-hidden="true">
                            {kindsPresent.map((evKind) => (
                              <span
                                key={evKind}
                                className={styles.dayPip}
                                data-kind={evKind}
                              />
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className={styles.legendStrip}>
                  <span className={styles.legendItem}>
                    <span className={styles.eventDot} data-kind="opening" aria-hidden="true" />
                    Applications open
                  </span>
                  <span className={styles.legendItem}>
                    <span className={styles.eventDot} data-kind="deadline" aria-hidden="true" />
                    Application deadline
                  </span>
                  <span className={styles.legendItem}>
                    <span className={styles.eventDot} data-kind="assessment" aria-hidden="true" />
                    Assessment date
                  </span>
                </div>
              </div>

              <div
                className={`${styles.timelinePanel} ${
                  mobileCalendarView === 'grid' ? styles.mobileHiddenPanel : ''
                }`}
              >
                <div className={styles.timelineHeader}>
                  <h3 className={styles.timelineTitle}>
                    {selectedDay
                      ? `Dates on ${formatIstCalendarLabel(selectedDay)}`
                      : `Confirmed in ${formatMonthHeading(month)}`}
                  </h3>
                  {selectedDay && (
                    <button
                      type="button"
                      className={styles.clearDayBtn}
                      onClick={() => setSelectedDay(null)}
                    >
                      Show full month
                    </button>
                  )}
                </div>

                {groupedTimeline.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="section"
                    headingLevel="h4"
                    compact
                    title={
                      selectedDay
                        ? 'No confirmed dates on this day'
                        : 'No confirmed dates in this month'
                    }
                    description={
                      selectedDay
                        ? 'Clear the selected date or explore the rest of the month.'
                        : 'Explore recurring programs for preparation. Only explicitly recorded, officially verified dates appear here.'
                    }
                    onRetry={selectedDay ? () => setSelectedDay(null) : undefined}
                    retryLabel={selectedDay ? 'Show full month' : undefined}
                    actionHref={!selectedDay ? '/programs' : undefined}
                    actionLabel={!selectedDay ? 'Explore recurring programs' : undefined}
                  />
                ) : (
                  <div className={styles.timelineSpine}>
                    {groupedTimeline.map((group) => (
                      <div key={group.date} id={`date-${group.date}`} className={styles.dateGroup}>
                        <div className={styles.dateGroupHeader}>
                          <span className={styles.dateGroupDot} aria-hidden="true" />
                          <span className={styles.dateGroupLabel}>{group.label}</span>
                        </div>
                        <div className={styles.eventList}>
                          {group.events.map((ev) => (
                            <article key={ev.id} className={styles.eventCard}>
                              <span className={styles.eventBadge} data-kind={ev.kind}>
                                <span
                                  className={styles.eventDot}
                                  data-kind={ev.kind}
                                  aria-hidden="true"
                                />
                                {EVENT_KIND_LABELS[ev.kind]}
                              </span>
                              <h4 className={styles.eventCardTitle}>{ev.title}</h4>
                              <p className={styles.eventCardOrg}>{ev.organization}</p>
                              <div className={styles.eventCardLinks}>
                                <Link
                                  href={`/opportunities/${encodeURIComponent(ev.slug)}`}
                                  className={styles.inlineAction}
                                >
                                  <span>View details</span>
                                  <ArrowUpRight size={15} aria-hidden="true" />
                                </Link>
                                <Link
                                  href={`/opportunity-comparison?compare=${encodeURIComponent(ev.opportunityId)}`}
                                  className={styles.inlineAction}
                                >
                                  <Columns3 size={14} aria-hidden="true" />
                                  <span>Compare</span>
                                </Link>
                              </div>
                            </article>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className={styles.noticeBox}>
              <span>
                Dates shown in IST. Only explicitly recorded, officially verified dates are
                included, never estimated cycles or inferred exam schedules.
              </span>
              <div className={styles.noticeLinks}>
                <Link href="/programs" className={styles.inlineAction}>
                  Explore recurring programs
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/?tab=calendar" className={styles.inlineAction}>
                  Personal calendar
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        ) : tool === 'collections' ? (
          <section className={styles.section} aria-label="Curated opportunity collections">
            <EditorialCollectionsShowcase
              records={records}
              referenceIso={referenceIso}
              initialCollectionId={initialCollectionId}
            />

            <div className={styles.noticeBox}>
              <span>
                Collections group verified openings directly from published eligibility criteria and
                recorded program categories.
              </span>
              <div className={styles.noticeLinks}>
                <Link href="/career-pathways" className={styles.inlineAction}>
                  Discover career pathways
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/opportunity-comparison" className={styles.inlineAction}>
                  Compare side by side
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        ) : (
          <section className={styles.section} aria-label="Compare verified opportunities">
            <div className={styles.pickerBoard}>
              <div className={styles.pickerTopBar}>
                <label className={styles.searchField}>
                  <span>Find verified openings (up to 3)</span>
                  <div className={styles.searchInputWrap}>
                    <Search size={17} className={styles.searchIcon} aria-hidden="true" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search by title, organization, category, or exam"
                      className={styles.searchInput}
                    />
                  </div>
                </label>

                <div className={styles.pickerControls}>
                  <span className={styles.selectionCount}>{chosen.length}/3 selected</span>
                  <button
                    type="button"
                    className={styles.diffToggleBtn}
                    aria-pressed={differencesOnly}
                    disabled={chosen.length < 2}
                    onClick={() => setDifferencesOnly((prev) => !prev)}
                  >
                    <ListFilter size={15} aria-hidden="true" />
                    <span>Show differences only</span>
                  </button>
                  <button
                    type="button"
                    className={styles.clearBtn}
                    onClick={() => {
                      setSelectedIds([]);
                      setDifferencesOnly(false);
                    }}
                  >
                    Clear comparison
                  </button>
                </div>
              </div>

              <div className={styles.selectedTray} aria-label="Selected comparison slots">
                {[0, 1, 2].map((slotIdx) => {
                  const item = chosen[slotIdx];
                  if (!item) {
                    return (
                      <div key={`slot-${slotIdx}`} className={styles.selectedSlotEmpty}>
                        Slot {slotIdx + 1}: select an opening below
                      </div>
                    );
                  }
                  return (
                    <div key={item.id} className={styles.selectedSlot}>
                      <div className="min-w-0">
                        <div className={styles.selectedSlotTitle}>{item.title}</div>
                        <div className={styles.selectedSlotOrg}>{item.organization}</div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.title} from comparison`}
                        className={styles.removeSlotBtn}
                        onClick={() => toggleSelectOpportunity(item.id, false)}
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {live.length === 0 ? (
                <ExperienceState
                  kind="empty"
                  variant="section"
                  headingLevel="h2"
                  compact
                  title="No verified openings available to compare"
                  description="When live verified listings are published, you can select up to three side by side."
                  actionHref="/programs"
                  actionLabel="Explore recurring programs"
                />
              ) : filteredCandidates.length === 0 && chosen.length === 0 ? (
                <ExperienceState
                  kind="no-search-results"
                  variant="section"
                  headingLevel="h3"
                  compact
                  title={`No verified openings match "${query.trim()}"`}
                  description="Clear your search to browse all live verified opportunities."
                  onRetry={() => setQuery('')}
                  retryLabel="Clear search"
                />
              ) : (
                <div className={styles.pickerList} role="group" aria-label="Available verified openings">
                  {[...chosen, ...filteredCandidates].map((o) => {
                    const checked = selectedIds.includes(o.id);
                    const disabled = selectedIds.length >= 3 && !checked;
                    return (
                      <label
                        key={o.id}
                        className={`${styles.pickerOption} ${
                          checked ? styles.pickerOptionChecked : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={(e) => toggleSelectOpportunity(o.id, e.target.checked)}
                        />
                        <span className="min-w-0">
                          <span className={styles.pickerTitle}>{o.title}</span>
                          <span className={styles.pickerOrg}>
                            {o.organization} · {o.category}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {live.length > 0 && chosen.length < 2 ? (
              <ExperienceState
                kind="empty"
                variant="section"
                headingLevel="h2"
                compact
                title={
                  chosen.length === 1
                    ? 'Select one more opening to start comparing'
                    : 'Select at least two openings'
                }
                description="Choose 2 or 3 verified openings above to inspect eligibility differences, fees, benefits, and selection stages side by side."
              />
            ) : (
              chosen.length >= 2 && (
                <>
                  <div className={styles.tableScrollHint} aria-hidden="true">
                    <span>Criteria column stays pinned</span>
                    <span>Swipe to compare &rarr;</span>
                  </div>
                  <div
                    className={styles.tableWrap}
                    tabIndex={0}
                    role="region"
                    aria-label="Opportunity comparison table"
                  >
                  <table>
                    <caption>Recorded criteria, benefits, and selection stages</caption>
                    <thead>
                      <tr>
                        <th scope="col">Criteria</th>
                        {chosen.map((o) => (
                          <th scope="col" key={o.id}>
                            <Link
                              href={`/opportunities/${encodeURIComponent(o.slug || o.id)}`}
                              className={styles.matrixHeaderTitle}
                            >
                              <span>{o.title}</span>
                              <ArrowUpRight size={15} aria-hidden="true" />
                            </Link>
                            <span className={styles.matrixHeaderOrg}>
                              {o.organization} · {o.category}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {(['eligibility', 'benefits', 'process'] as const).map((sec) => {
                        const sectionRows = visibleMatrixRows.filter((r) => r.section === sec);
                        if (sectionRows.length === 0) return null;
                        return (
                          <React.Fragment key={sec}>
                            <tr className={styles.matrixSectionRow}>
                              <th colSpan={chosen.length + 1} scope="colgroup">
                                {SECTION_TITLES[sec]}
                              </th>
                            </tr>
                            {sectionRows.map((row) => (
                              <tr
                                key={row.id}
                                className={row.hasDifference ? styles.diffRow : undefined}
                              >
                                <th scope="row">
                                  <div>{row.label}</div>
                                  {row.hasDifference && (
                                    <span className={styles.diffPill}>Differs</span>
                                  )}
                                </th>
                                {row.values.map((val, colIndex) => {
                                  const stages = row.stagesList?.[colIndex];
                                  return (
                                    <td key={`${row.id}-${chosen[colIndex].id}`}>
                                      {stages && stages.length > 1 ? (
                                        <ol className={styles.stageList}>
                                          {stages.map((st, idx) => (
                                            <li key={`${chosen[colIndex].id}-st-${idx}`}>{st}</li>
                                          ))}
                                        </ol>
                                      ) : val === 'Not specified' ? (
                                        <span className={styles.unspecifiedText}>Not specified</span>
                                      ) : (
                                        val
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )
            )}

            <div className={styles.noticeBox}>
              <span>
                Missing fees, scores, or criteria are explicitly marked as &ldquo;Not specified&rdquo;
                and are never treated as free or unrestricted. Always confirm the official notice.
              </span>
              <div className={styles.noticeLinks}>
                <Link href="/eligibility-explorer" className={styles.inlineAction}>
                  Check your eligibility
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
                <Link href="/opportunity-collections" className={styles.inlineAction}>
                  Explore collections
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        )}
      </main>

      <PublicSiteFooter />
    </div>
  );
}
