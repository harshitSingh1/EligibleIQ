'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Columns3 } from 'lucide-react';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {
  DISCOVERY_COLLECTIONS,
  collectionRecords,
} from '@/lib/discovery/opportunity-tools';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from '@/components/ExperienceState';
import { CollectionArtwork } from './OpportunityToolsIllustrations';
import styles from './OpportunityTools.module.css';

interface EditorialCollectionsShowcaseProps {
  records: OpportunityRecord[];
  referenceIso: string;
  initialCollectionId?: string | null;
  embedded?: boolean;
  onInspectOpportunity?: (id: string) => void;
  personalBookmarkCount?: number;
  onOpenSavedBookmarks?: () => void;
  isLoading?: boolean;
  isRefreshing?: boolean;
  lastUpdatedAt?: string | null;
  error?: string | null;
  isOffline?: boolean;
  onRetry?: () => void;
}

export default function EditorialCollectionsShowcase({
  records,
  referenceIso,
  initialCollectionId,
  embedded = false,
  onInspectOpportunity,
  isLoading = false,
  isRefreshing = false,
  lastUpdatedAt = null,
  error = null,
  isOffline = false,
  onRetry,
}: EditorialCollectionsShowcaseProps) {
  const validInitial = DISCOVERY_COLLECTIONS.some((c) => c.id === initialCollectionId)
    ? (initialCollectionId as string)
    : DISCOVERY_COLLECTIONS[0].id;
  const [selectedId, setSelectedId] = useState<string>(validInitial);

  const now = useMemo(() => new Date(referenceIso), [referenceIso]);

  const countsById = useMemo(() => {
    const map = new Map<string, OpportunityRecord[]>();
    for (const col of DISCOVERY_COLLECTIONS) {
      map.set(col.id, collectionRecords(records, col.id, now));
    }
    return map;
  }, [records, now]);

  const activeCollection =
    DISCOVERY_COLLECTIONS.find((c) => c.id === selectedId) || DISCOVERY_COLLECTIONS[0];
  const activeRecords = countsById.get(activeCollection.id) || [];

  const showInitialLoading = isLoading && records.length === 0;
  const showUnavailableGate = !isLoading && records.length === 0 && Boolean(error || isOffline);

  return (
    <div className={embedded ? styles.embeddedCollections : undefined}>
      {records.length > 0 && (isRefreshing || isOffline || error || lastUpdatedAt) ? (
        <div className="mb-4">
          <RefreshFreshnessBar
            isRefreshing={isRefreshing}
            isOffline={isOffline}
            errorMessage={error}
            lastUpdatedAt={lastUpdatedAt}
            onRefresh={onRetry}
            label="Collections"
          />
        </div>
      ) : null}

      <label className="flex items-center gap-3 text-sm font-semibold">
        <CollectionArtwork kind={activeCollection.artwork}/>
        <select className="min-w-0 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3" aria-label="Choose collection"
          value={selectedId} onChange={e=>setSelectedId(e.target.value)}>
          {DISCOVERY_COLLECTIONS.map(c=><option key={c.id} value={c.id}>{c.title} ({countsById.get(c.id)?.length??0})</option>)}
        </select>
      </label>
      <section
        className={styles.activeCollectionPanel}
        aria-label={`${activeCollection.title} openings`}
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionKicker}>{activeCollection.category}</span>

            <p className={styles.sectionSub}>{activeCollection.subtitle}</p>
          </div>
          <Link href={activeCollection.pathwayHref} className={styles.secondaryCta}>
            <span>Explore career hub</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {showInitialLoading ? (
          <ExperienceState
            kind="loading"
            variant="section"
            headingLevel="h3"
            skeleton="cards"
            skeletonCount={3}
            title={`Loading ${activeCollection.title}`}
            description="Checking verified open opportunities for this curated collection."
          />
        ) : showUnavailableGate ? (
          <ExperienceState
            kind={isOffline ? 'offline' : 'unavailable'}
            variant="section"
            headingLevel="h3"
            title={
              isOffline
                ? 'You are offline right now'
                : 'Verified collection temporarily unavailable'
            }
            description={
              isOffline
                ? 'Reconnect to load verified openings in this collection. You can still browse recurring career hubs.'
                : sanitizeUserFacingError(
                    error,
                    'We could not retrieve verified opportunities for this collection right now.'
                  )
            }
            onRetry={onRetry}
            retryLabel="Retry collection"
            actionHref={activeCollection.pathwayHref}
            actionLabel="Explore career hub"
          />
        ) : activeRecords.length === 0 ? (
          <ExperienceState
            kind="empty"
            variant="section"
            headingLevel="h3"
            title="No verified openings in this collection yet"
            description="Only live, officially verified openings matching explicit criteria appear here. Explore the dedicated hub for standing portals and recurring cycles."
            actionHref={activeCollection.pathwayHref}
            actionLabel="Explore career hub"
            secondaryActionHref="/programs"
            secondaryActionLabel="Recurring programs"
          />
        ) : (
          <div className={styles.openingsGrid}>
            {activeRecords.map((o) => {
              const detailHref = `/opportunities/${encodeURIComponent(o.slug || o.id)}`;
              const compareHref = `/opportunity-comparison?compare=${encodeURIComponent(o.id)}`;
              return (
                <article className={styles.openingCard} key={o.id}>
                  <div>
                    <span className={styles.openingOrg}>{o.organization}</span>
                    <h3 className={styles.openingTitle}>{o.title}</h3>
                    <p className={styles.openingMeta}>
                      {o.deadline}
                      {o.workMode ? ` · ${o.workMode}` : ''}
                    </p>
                  </div>

                  <div className={styles.openingActions}>
                    {onInspectOpportunity ? (
                      <button
                        type="button"
                        onClick={() => onInspectOpportunity(o.id)}
                        className={styles.inlineAction}
                      >
                        <span>Inspect details</span>
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </button>
                    ) : (
                      <Link href={detailHref} className={styles.inlineAction}>
                        <span>View details</span>
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                    )}

                    <Link href={compareHref} className={styles.inlineAction}>
                      <Columns3 size={14} aria-hidden="true" />
                      <span>Compare</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
