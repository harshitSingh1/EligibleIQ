'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Bookmark, Columns3 } from 'lucide-react';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {
  DISCOVERY_COLLECTIONS,
  collectionRecords,
} from '@/lib/discovery/opportunity-tools';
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
}

export default function EditorialCollectionsShowcase({
  records,
  referenceIso,
  initialCollectionId,
  embedded = false,
  onInspectOpportunity,
  personalBookmarkCount,
  onOpenSavedBookmarks,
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

  return (
    <div className={embedded ? styles.embeddedCollections : undefined}>
      {embedded && (
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionKicker}>Curated Collections</span>
            <h1 className={styles.sectionTitle}>
              Explore <em>your kind</em> of opportunity.
            </h1>
            <p className={styles.sectionSub}>
              Verified openings grouped by academic stage, public tech track, and funding goal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {onOpenSavedBookmarks && (
              <button
                type="button"
                onClick={onOpenSavedBookmarks}
                className={styles.secondaryCta}
              >
                <Bookmark size={16} aria-hidden="true" />
                <span>
                  Saved Bookmarks
                  {typeof personalBookmarkCount === 'number' && personalBookmarkCount > 0
                    ? ` (${personalBookmarkCount})`
                    : ''}
                </span>
              </button>
            )}
            <Link href="/opportunity-collections" className={styles.secondaryCta}>
              <span>Full Editorial View</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      <div className={styles.collectionsGrid}>
        {DISCOVERY_COLLECTIONS.map((c) => {
          const matching = countsById.get(c.id) || [];
          const isPressed = activeCollection.id === c.id;
          return (
            <button
              type="button"
              key={c.id}
              data-tone={c.tone}
              aria-pressed={isPressed}
              className={styles.collectionCard}
              onClick={() => setSelectedId(c.id)}
            >
              <div className={styles.collectionCardTop}>
                <div className="min-w-0">
                  <span className={styles.collectionCategory}>{c.category}</span>
                  <h2 className={styles.collectionTitle}>{c.title}</h2>
                  <p className={styles.collectionSubtitle}>{c.subtitle}</p>
                </div>
                <CollectionArtwork kind={c.artwork} />
              </div>

              <div className={styles.collectionCardFoot}>
                <span className={styles.collectionCount}>
                  {matching.length} verified {matching.length === 1 ? 'opening' : 'openings'}
                </span>
                <span className={styles.collectionAudience}>{c.audience}</span>
              </div>
            </button>
          );
        })}
      </div>

      <section
        className={styles.activeCollectionPanel}
        aria-label={`${activeCollection.title} openings`}
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.sectionKicker}>{activeCollection.category}</span>
            <h2 className={styles.sectionTitle}>{activeCollection.title}</h2>
            <p className={styles.sectionSub}>{activeCollection.subtitle}</p>
          </div>
          <Link href={activeCollection.pathwayHref} className={styles.secondaryCta}>
            <span>Explore career hub</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {activeRecords.length === 0 ? (
          <div role="status" className={styles.emptyPanel}>
            <h3 className={styles.emptyTitle}>No verified openings in this collection yet</h3>
            <p className={styles.emptyCopy}>
              Only live, officially verified openings matching explicit criteria appear here.
              Explore the dedicated hub for standing portals and recurring cycles.
            </p>
          </div>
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
