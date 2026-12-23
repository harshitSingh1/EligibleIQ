'use client';

import OpportunityBadge from '@/components/ui/OpportunityBadge';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  EyeOff,
  HelpCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import { buildUnifiedOpportunityRecommendations } from '@/lib/passport/eligibility-recommendation-engine';
import { verifiedExplorerRecords } from '@/lib/discovery/student-pathways';
import type {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import styles from './StudentWorkspaceD04.module.css';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';

export interface MyMatchesWorkspaceProps {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  loading: boolean;
  isRefreshing?: boolean;
  lastUpdatedAt?: string | null;
  error: string | null;
  isOffline?: boolean;
  onRetry?: () => void;
  onInspect: (id: string) => void;
  onPassport: () => void;
  onDiscover: () => void;
  onBookmark: (id: string) => void;
  onUnsave: (id: string) => void;
  onHideOpportunity?: (id: string) => void;
  onRestoreHiddenOpportunities?: () => void;
}

const MATCH_VIEWS = [
  { id: 'eligibleAndRelevant', label: 'Best matches' },
  { id: 'eligibleLowerRelevance', label: 'Other eligible' },
  { id: 'moreInformationNeeded', label: 'Needs checking' },
  { id: 'potentialMismatch', label: 'Requirements not met' },
] as const;

type MatchViewId = (typeof MATCH_VIEWS)[number]['id'];

export default function MyMatchesWorkspace({
  opportunities,
  profile,
  applications,
  loading,
  isRefreshing = false,
  lastUpdatedAt = null,
  error,
  isOffline = false,
  onRetry,
  onInspect,
  onPassport,
  onDiscover,
  onBookmark,
  onUnsave,
  onHideOpportunity,
  onRestoreHiddenOpportunities,
}: MyMatchesWorkspaceProps) {
  const [view, setView] = useState<MatchViewId>('eligibleAndRelevant');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);

  const verifiedOpportunities = useMemo(
    () => verifiedExplorerRecords(opportunities),
    [opportunities]
  );

  const hiddenIds = useMemo(
    () => profile.hiddenOpportunityIds || [],
    [profile.hiddenOpportunityIds]
  );

  const result = useMemo(
    () =>
      buildUnifiedOpportunityRecommendations({
        opportunities: verifiedOpportunities,
        profile,
        applications,
        hiddenOpportunityIds: hiddenIds,
      }),
    [verifiedOpportunities, profile, applications, hiddenIds]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const items = useMemo(() => {
    const groupItems = result.groups[view];
    if (!normalizedQuery) return groupItems;
    return groupItems.filter((item) =>
      [item.opp.title, item.opp.organization, item.opp.category, item.opp.location]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [result.groups, view, normalizedQuery]);

  const hiddenVerifiedCount = useMemo(
    () => verifiedOpportunities.filter((opp) => hiddenIds.includes(opp.id)).length,
    [verifiedOpportunities, hiddenIds]
  );

  const hasSearchFilter = normalizedQuery.length > 0;

  return (
    <div
      className={`student-journey ${styles.workspace}`}
      data-testid="my-matches-workspace"
    >
      <header className={styles.hero}>
        <div>
          <small>My Matches</small>
          <h1>
            Find what <em>fits you.</em>
          </h1>
          <p>
            See why each verified opportunity matches your Passport, what still needs
            checking, and which requirements do not align yet.
          </p>
          <div className={styles.heroActions}>
            <button
              type="button"
              className={styles.action}
              onClick={onPassport}
            >
              Update Passport
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.secondaryAction}
              onClick={onDiscover}
            >
              Browse full catalogue
            </button>
          </div>
        </div>

        <div className={styles.matchArt} aria-hidden="true">
          <svg viewBox="0 0 240 160" role="presentation">
            <path
              d="M34 50L120 90L206 32M120 90L198 130"
              stroke="#7c5cff"
              strokeWidth="3"
              strokeDasharray="5 5"
              fill="none"
            />
            <rect x="8" y="24" width="66" height="52" rx="14" fill="#dcebff" />
            <rect x="84" y="52" width="76" height="76" rx="20" fill="#5835dc" />
            <path
              d="M105 90L118 103L141 75"
              fill="none"
              stroke="#ffffff"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="176" y="10" width="54" height="46" rx="13" fill="#ffe2ec" />
            <rect x="170" y="106" width="60" height="44" rx="12" fill="#ffc857" />
          </svg>
        </div>
      </header>

      {loading && opportunities.length === 0 ? (
        <ExperienceState
          kind="loading"
          variant="section"
          headingLevel="h2"
          skeleton="cards"
          skeletonCount={4}
          testId="my-matches-loading"
          title="Checking verified opportunities"
          description="Loading published opportunities and comparing them against your Eligibility Passport. Synthetic records are never displayed."
        />
      ) : (error || isOffline) && opportunities.length === 0 ? (
        <ExperienceState
          kind={isOffline ? 'offline' : 'unavailable'}
          variant="section"
          headingLevel="h2"
          testId="my-matches-error"
          title={isOffline ? 'You appear to be offline' : 'Catalogue temporarily unavailable'}
          description={sanitizeUserFacingError(
            error,
            'Your Eligibility Passport remains saved, and live matches will appear once catalogue storage reconnects.'
          )}
          onRetry={onRetry}
          retryLabel="Retry matches"
          secondaryActionHref="/programs"
          secondaryActionLabel="Explore recurring programs"
        />
      ) : (
        <>
          {opportunities.length > 0 && (isRefreshing || error || isOffline) ? (
            <div className="mb-4">
              <RefreshFreshnessBar
                isRefreshing={isRefreshing}
                isOffline={isOffline}
                errorMessage={error}
                lastUpdatedAt={lastUpdatedAt}
                onRefresh={onRetry}
                label="Verified matches"
              />
            </div>
          ) : null}
          {result.profileCompletenessMessage && (
            <div
              className={styles.notice}
              data-testid="my-matches-completeness-notice"
            >
              <span>{result.profileCompletenessMessage}</span>
              <button type="button" onClick={onPassport}>
                Complete Passport ↗
              </button>
            </div>
          )}

          <div className={styles.controlsBar}>
            <div
              className={styles.tabs}
              role="group"
              aria-label="Eligibility match groups"
            >
              {MATCH_VIEWS.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  aria-pressed={view === tab.id}
                  data-testid={`match-group-tab-${tab.id}`}
                  onClick={() => {
                    setView(tab.id);
                    setLimit(12);
                  }}
                >
                  {tab.label}
                  <span>{result.groups[tab.id].length}</span>
                </button>
              ))}
            </div>

            <div className={styles.searchRow}>
              <label className={styles.search}>
                <span>Search matches</span>
                <span className={styles.searchInputWrap}>
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setLimit(12);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.preventDefault();
                        setQuery('');
                        setLimit(12);
                      }
                    }}
                    placeholder="Search roles, organizations, or categories"
                  />
                  {hasSearchFilter && (
                    <button
                      type="button"
                      className={styles.searchClear}
                      aria-label="Clear match search"
                      onClick={() => {
                        setQuery('');
                        setLimit(12);
                      }}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </label>

              {hiddenVerifiedCount > 0 && (
                <div
                  className={styles.hiddenNote}
                  data-testid="my-matches-hidden-count"
                >
                  <span>
                    {hiddenVerifiedCount} hidden{' '}
                    {hiddenVerifiedCount === 1 ? 'opportunity' : 'opportunities'}
                  </span>
                  {onRestoreHiddenOpportunities && (
                    <button
                      type="button"
                      className={styles.inlineLink}
                      onClick={onRestoreHiddenOpportunities}
                    >
                      <RotateCcw
                        size={14}
                        className="inline mr-1"
                        aria-hidden="true"
                      />
                      Restore all
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {items.length === 0 ? (
            <ExperienceState
              kind={
                hasSearchFilter
                  ? 'no-search-results'
                  : result.totalEvaluated === 0
                    ? 'empty'
                    : result.profileCompletenessMessage
                      ? 'missing-profile'
                      : 'no-matches'
              }
              variant="section"
              headingLevel="h2"
              testId="my-matches-empty"
              title={
                hasSearchFilter
                  ? `No matches found for "${query.trim()}"`
                  : result.totalEvaluated === 0
                    ? 'No verified open opportunities right now'
                    : result.profileCompletenessMessage
                      ? 'Add Passport details to unlock tailored matches'
                      : 'No openings in this match group right now'
              }
              description={
                hasSearchFilter
                  ? 'Try clearing your search or checking another eligibility group.'
                  : result.totalEvaluated === 0
                    ? 'No verified open opportunities are currently published in the live catalogue. Explore recurring programs or career pathways while preparing your Passport.'
                    : result.profileCompletenessMessage
                      ? 'Some eligibility checks are waiting on degree, graduation year, or qualification details in your Passport.'
                      : 'Listings in "Needs checking" may fit once confirmed, or you can explore the full Opportunity Radar across all eligibility stages.'
              }
              onSecondaryAction={
                !hasSearchFilter && result.totalEvaluated === 0
                  ? undefined
                  : hasSearchFilter
                  ? () => setQuery('')
                  : result.profileCompletenessMessage
                    ? onPassport
                    : onDiscover
              }
              secondaryActionHref={!hasSearchFilter && result.totalEvaluated === 0 ? '/career-pathways' : undefined}
              secondaryActionLabel={
                !hasSearchFilter && result.totalEvaluated === 0
                  ? 'Explore career pathways'
                  : hasSearchFilter
                  ? 'Clear search'
                  : result.profileCompletenessMessage
                    ? 'Update Passport'
                    : 'Explore all opportunities'
              }
              actionHref={hasSearchFilter ? undefined : '/programs'}
              actionLabel={hasSearchFilter ? undefined : 'Recurring programs'}
            />
          ) : (
            <div className={styles.cards} data-testid="my-matches-list">
              {items.slice(0, limit).map((rec) => {
                const opp = rec.opp;
                const saved = applications.some(
                  (app) =>
                    app.opportunityId === opp.id &&
                    (app.isSavedBookmark === true ||
                      (app.isSavedBookmark === undefined && app.stage === 'Saved'))
                );
                const outcomeClass =
                  rec.eligibilityOutcome === 'eligible'
                    ? styles.outcomeEligible
                    : rec.eligibilityOutcome === 'potential_mismatch'
                      ? styles.outcomeMismatch
                      : styles.outcomeNeedsCheck;
                const outcomeText =
                  rec.eligibilityOutcome === 'eligible'
                    ? 'Matches recorded requirements'
                    : rec.eligibilityOutcome === 'potential_mismatch'
                      ? 'Requirements not met'
                      : 'Needs confirmation';

                return (
                  <article
                    data-listing={opp.category}
                    className={styles.card}
                    key={opp.id}
                    data-testid={`match-card-${opp.id}`}
                  >
                    <div className={styles.cardTop}>
                      <small>
                        <OpportunityBadge category={opp.category} /> {opp.organization}
                      </small>
                      <div className={styles.cardActions}>
                        {onHideOpportunity && (
                          <button
                            type="button"
                            className={styles.iconBtn}
                            aria-label={`Hide ${opp.title} from matches`}
                            title="Hide from matches"
                            onClick={() => onHideOpportunity(opp.id)}
                          >
                            <EyeOff size={18} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-pressed={saved}
                          aria-label={`${saved ? 'Unsave' : 'Save'} ${opp.title}`}
                          title={saved ? 'Remove bookmark' : 'Save bookmark'}
                          onClick={() =>
                            saved ? onUnsave(opp.id) : onBookmark(opp.id)
                          }
                        >
                          <Bookmark
                            size={19}
                            fill={saved ? 'currentColor' : 'none'}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>

                    <h2>{opp.title}</h2>
                    <p className={styles.cardMeta}>
                      {opp.deadline
                        ? `Deadline: ${opp.deadline}`
                        : 'Deadline not specified'}
                      {opp.workMode ? ` · ${opp.workMode}` : ''}
                    </p>

                    <div className={`${styles.outcomeLabel} ${outcomeClass}`}>
                      {rec.eligibilityOutcome === 'eligible' ? (
                        <CheckCircle2 size={16} aria-hidden="true" />
                      ) : rec.eligibilityOutcome === 'potential_mismatch' ? (
                        <AlertCircle size={16} aria-hidden="true" />
                      ) : (
                        <HelpCircle size={16} aria-hidden="true" />
                      )}
                      <span>{outcomeText}</span>
                    </div>

                    <ul className={styles.reasons}>
                      {rec.matchingReasons.slice(0, 2).map((reason, idx) => (
                        <li key={`m-${idx}`} className={styles.reasonPass}>
                          <CheckCircle2 size={16} aria-hidden="true" />
                          <span>{reason}</span>
                        </li>
                      ))}
                      {rec.missingInformationReasons.slice(0, 2).map((reason, idx) => (
                        <li key={`u-${idx}`} className={styles.reasonMissing}>
                          <HelpCircle size={16} aria-hidden="true" />
                          <span>{reason}</span>
                        </li>
                      ))}
                      {rec.mismatchReasons.slice(0, 2).map((reason, idx) => (
                        <li key={`f-${idx}`} className={styles.reasonFail}>
                          <AlertCircle size={16} aria-hidden="true" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>

                    <div className={styles.cardFooter}>
                      <button
                        className={styles.detail}
                        type="button"
                        onClick={() => onInspect(opp.id)}
                      >
                        View full eligibility
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                      {rec.missingInformationReasons.length > 0 && (
                        <button
                          type="button"
                          className={styles.inlineLink}
                          onClick={onPassport}
                        >
                          Add missing details
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {items.length > limit && (
            <div>
              <button
                type="button"
                className={styles.action}
                onClick={() => setLimit((n) => n + 12)}
              >
                Show more matches
              </button>
            </div>
          )}

          <p className={styles.note}>
            Matches use published requirements and your self-reported Passport. They are
            not selection probabilities or guarantees.
          </p>
        </>
      )}
    </div>
  );
}
