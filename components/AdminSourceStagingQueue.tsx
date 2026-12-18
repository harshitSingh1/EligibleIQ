'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  ExternalLink,
  FileSearch,
  GitCompareArrows,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
  DurableStagingProposalKind,
  DurableStagingStatus,
} from '@/lib/ingestion/durable-firestore-store';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {
  formatEvidenceCriterionResultLabel,
  formatFreshnessStatusLabel,
  formatProposalKindLabel,
  formatVerificationReadinessLabel,
} from '@/lib/admin/moderation-staging-ui';
import {
  analyzeStagingMissingInformation,
  formatOperationalTimestamp,
} from '@/lib/admin/source-studio';
import styles from './AdminD06SourceStudio.module.css';

export interface ResolveStagingItemPayload {
  stagingId: string;
  decision: 'approve_and_publish' | 'reject';
  reason: string;
  verificationStatus?: OpportunityRecord['verificationStatus'];
  verificationMethod?: string;
  verificationNotes?: string;
  expectedUpdatedAt?: string | null;
  expectedMaterialChangeHash?: string | null;
  fieldOverrides?: {
    title?: string;
    organization?: string;
    summary?: string;
    deadline?: string;
    compensation?: string;
    officialUrl?: string;
    applicationUrl?: string;
    location?: string;
  };
}

interface AdminSourceStagingQueueProps {
  stagingItems: DurableIngestionStagingItem[];
  rawRecordsByIdentity: Record<string, DurableRawRecordDocument>;
  rawRecordsAvailable?: boolean;
  assessmentsByStagingId?: Record<string, PersistedVerificationAssessment>;
  assessingStagingId?: string | null;
  onAssessEvidence?: (params: {
    stagingId: string;
    verifyLive: boolean;
    persist: boolean;
    expectedUpdatedAt?: string | null;
    expectedContentHash?: string | null;
    expectedMaterialChangeHash?: string | null;
  }) => Promise<boolean | void>;
  hideInternalFilters?: boolean;
  canModerate: boolean;
  canPublish: boolean;
  busyStagingId: string | null;
  onResolveStagingItem: (payload: ResolveStagingItemPayload) => Promise<boolean | void>;
}

interface ReviewDraftState {
  title: string;
  organization: string;
  deadline: string;
  compensation: string;
  officialUrl: string;
  applicationUrl: string;
  location: string;
  summary: string;
  verificationStatus: '' | 'officially_verified' | 'verified_third_party';
  verificationMethod: string;
  verificationNotes: string;
  decisionReason: string;
}

function buildInitialDraft(item: DurableIngestionStagingItem): ReviewDraftState {
  const opp = item.proposedOpportunity;
  return {
    title: opp.title || '',
    organization: opp.organization || '',
    deadline: opp.deadline || '',
    compensation: opp.compensation || '',
    officialUrl: opp.officialUrl || '',
    applicationUrl: opp.applicationUrl || opp.officialUrl || '',
    location: opp.location || '',
    summary: opp.summary || '',
    verificationStatus: '',
    verificationMethod: '',
    verificationNotes: '',
    decisionReason: '',
  };
}

export default function AdminSourceStagingQueue({
  stagingItems,
  rawRecordsByIdentity,
  rawRecordsAvailable = true,
  assessmentsByStagingId,
  assessingStagingId,
  onAssessEvidence,
  hideInternalFilters = false,
  canModerate,
  canPublish,
  busyStagingId,
  onResolveStagingItem,
}: AdminSourceStagingQueueProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | DurableStagingStatus>('pending_review');
  const [proposalFilter, setProposalFilter] = useState<'all' | DurableStagingProposalKind>('all');
  const [search, setSearch] = useState('');
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, ReviewDraftState>>({});
  const [localError, setLocalError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    if (hideInternalFilters) {
      return stagingItems;
    }
    const q = search.trim().toLowerCase();
    return stagingItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (proposalFilter !== 'all' && item.proposalKind !== proposalFilter) return false;
      if (q) {
        const hay = [
          item.proposedOpportunity.title,
          item.proposedOpportunity.organization,
          item.sourceName,
          item.canonicalUrl,
          item.id,
          item.targetOpportunityId || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stagingItems, statusFilter, proposalFilter, search, hideInternalFilters]);

  const openReviewDrawer = (item: DurableIngestionStagingItem) => {
    setLocalError(null);
    if (expandedReviewId === item.id) {
      setExpandedReviewId(null);
      return;
    }
    setDraftsById((prev) => ({
      ...prev,
      [item.id]: prev[item.id] || buildInitialDraft(item),
    }));
    setExpandedReviewId(item.id);
  };

  const updateDraft = (
    stagingId: string,
    patch: Partial<ReviewDraftState>,
    item: DurableIngestionStagingItem
  ) => {
    setDraftsById((prev) => ({
      ...prev,
      [stagingId]: {
        ...(prev[stagingId] || buildInitialDraft(item)),
        ...patch,
      },
    }));
  };

  const handleApproveAndPublish = async (item: DurableIngestionStagingItem) => {
    setLocalError(null);
    if (!rawRecordsAvailable) {
      setLocalError(
        'Raw source evidence is currently unavailable. Refresh until raw records load before publishing.'
      );
      return;
    }
    const draft = draftsById[item.id] || buildInitialDraft(item);
    if (
      draft.verificationStatus !== 'officially_verified' &&
      draft.verificationStatus !== 'verified_third_party'
    ) {
      setLocalError(
        'Select an explicit verification classification ("Officially verified" or "Verified third party") before publishing.'
      );
      return;
    }
    if (draft.verificationMethod.trim().length < 3) {
      setLocalError(
        'Enter the specific verification method used (at least 3 characters, e.g. Official portal check).'
      );
      return;
    }
    if (!draft.verificationNotes.trim() || draft.verificationNotes.trim().length < 8) {
      setLocalError(
        'Enter concrete verification notes (at least 8 characters) confirming source evidence before publishing.'
      );
      return;
    }
    const outcome = await onResolveStagingItem({
      stagingId: item.id,
      decision: 'approve_and_publish',
      reason:
        draft.decisionReason.trim() ||
        `Approved and published staged record from ${item.sourceName}.`,
      verificationStatus: draft.verificationStatus,
      verificationMethod: draft.verificationMethod.trim(),
      verificationNotes: draft.verificationNotes.trim(),
      expectedUpdatedAt: item.updatedAt,
      expectedMaterialChangeHash: item.materialChangeHash || null,
      fieldOverrides: {
        title: draft.title.trim() || undefined,
        organization: draft.organization.trim() || undefined,
        deadline: draft.deadline.trim() || undefined,
        compensation: draft.compensation.trim() || undefined,
        officialUrl: draft.officialUrl.trim() || undefined,
        applicationUrl: draft.applicationUrl.trim() || undefined,
        location: draft.location.trim() || undefined,
        summary: draft.summary.trim() || undefined,
      },
    });
    if (outcome !== false) {
      setExpandedReviewId(null);
    }
  };

  const handleReject = async (item: DurableIngestionStagingItem) => {
    setLocalError(null);
    const draft = draftsById[item.id] || buildInitialDraft(item);
    if (draft.decisionReason.trim().length < 5) {
      setLocalError('Provide a rejection reason of at least 5 characters.');
      return;
    }
    const outcome = await onResolveStagingItem({
      stagingId: item.id,
      decision: 'reject',
      reason: draft.decisionReason.trim(),
      expectedUpdatedAt: item.updatedAt,
      expectedMaterialChangeHash: item.materialChangeHash || null,
    });
    if (outcome !== false) {
      setExpandedReviewId(null);
    }
  };

  return (
    <div className={styles.stagingList}>
      {!hideInternalFilters && (
        <div className={styles.filterBar}>
          <input
            type="search"
            className={styles.inputField}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search staged title, organization, source, or URL..."
            aria-label="Search staged ingestion records"
          />
          <select
            className={styles.selectField}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DurableStagingStatus)}
            aria-label="Filter staging status"
          >
            <option value="pending_review">Pending review</option>
            <option value="approved_published">Approved and published</option>
            <option value="rejected">Rejected</option>
            <option value="superseded">Superseded</option>
            <option value="all">All staging states</option>
          </select>
          <select
            className={styles.selectField}
            value={proposalFilter}
            onChange={(e) =>
              setProposalFilter(e.target.value as 'all' | DurableStagingProposalKind)
            }
            aria-label="Filter proposal kind"
          >
            <option value="all">All proposals</option>
            <option value="new_discovery">New discoveries</option>
            <option value="material_change_proposal">Material change proposals</option>
            <option value="closure_detected_proposal">Closure proposals</option>
          </select>
          <div className={styles.metaCell}>
            <span className={styles.metaLabel}>Publication policy</span>
            <span className={styles.metaValue}>Mandatory moderator approval</span>
          </div>
          <div className={styles.metaCell}>
            <span className={styles.metaLabel}>Matching items</span>
            <span className={styles.metaValue}>{filteredItems.length}</span>
          </div>
        </div>
      )}

      {!rawRecordsAvailable && (
        <div className={`${styles.noticeBanner} ${styles.noticeWarning}`} role="status">
          <span>
            Raw capture snippets failed to load for this page. Rejections remain permitted, while
            publication approvals are temporarily disabled until raw source evidence is restored.
          </span>
        </div>
      )}

      {localError && (
        <div className={`${styles.noticeBanner} ${styles.noticeError}`} role="alert">
          <span>{localError}</span>
          <button
            type="button"
            className={`${styles.btnGhost} ${styles.btnSmall}`}
            onClick={() => setLocalError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className={styles.emptyState}>
          <FileSearch className="w-7 h-7 opacity-70" />
          <h3 className={styles.emptyTitle}>No staged ingestion records match this filter</h3>
          <p className={styles.emptyBody}>
            Ingested records from approved sources land in private Firestore staging and wait here
            for human review. Automated connectors never publish directly to the student catalogue.
          </p>
        </div>
      ) : (
        filteredItems.map((item) => {
          const raw = rawRecordsByIdentity[item.ingestionIdentityId];
          const analysis = analyzeStagingMissingInformation(item);
          const assessment = assessmentsByStagingId?.[item.id] ?? null;
          const deadlineOptional = /^(unspecified|deadline unspecified)$/i.test(item.proposedOpportunity.deadline || '') &&
            assessment?.checks.some((check) => check.id === 'deadline' && check.result === 'not_applicable');
          // Older captures retain legacy parser warnings. Suppress only the
          // known Unspecified false positive when the evidence audit confirms N/A.
          const warnings = [...new Set([...item.validation.issues, ...item.qualityReport.warningIssues])]
            .filter((message) => !(deadlineOptional && /could not parse an unambiguous calendar date from "(?:unspecified|deadline unspecified)"/i.test(message)));
          const isAssessing = assessingStagingId === item.id || assessingStagingId === '__batch__';
          const isReviewOpen = expandedReviewId === item.id;
          const draft = draftsById[item.id] || buildInitialDraft(item);
          const isBusy = busyStagingId === item.id;

          return (
            <article key={item.id} className={styles.stagingCard}>
              <div className={styles.stagingHeader}>
                <div className={styles.sourceCardTitleBlock}>
                  <div className={styles.actionRow}>
                    <span
                      className={`${styles.statusTag} ${
                        item.status === 'pending_review'
                          ? styles.statusPending
                          : item.status === 'approved_published'
                            ? styles.statusActive
                            : styles.statusError
                      }`}
                    >
                      {item.status === 'pending_review' && <FileSearch className="w-3.5 h-3.5" />}
                      {item.status === 'approved_published' && (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {item.status === 'rejected' && <XCircle className="w-3.5 h-3.5" />}
                      {item.status.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`${styles.statusTag} ${
                        item.proposalKind === 'material_change_proposal' ||
                        item.proposalKind === 'closure_detected_proposal'
                          ? styles.statusAttention
                          : styles.statusMuted
                      }`}
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                      {formatProposalKindLabel(item.proposalKind)}
                    </span>
                    {analysis.hasDuplicateSignal && (
                      <span className={`${styles.statusTag} ${styles.statusAttention}`}>
                        <CopyCheck className="w-3.5 h-3.5" />
                        Duplicate signal ({item.validation.duplicateSimilarityScore}%)
                      </span>
                    )}
                    {analysis.hasBlockingIssues && (
                      <span className={`${styles.statusTag} ${styles.statusError}`}>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Blocking issues
                      </span>
                    )}
                    {assessment && (
                      <>
                        <span
                          className={`${styles.statusTag} ${
                            assessment.readiness === 'ready_for_human_review'
                              ? styles.statusActive
                              : assessment.readiness === 'blocked'
                                ? styles.statusError
                                : styles.statusPending
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {formatVerificationReadinessLabel(assessment.readiness)}
                        </span>
                        <span
                          className={`${styles.statusTag} ${
                            assessment.freshnessStatus === 'fresh'
                              ? styles.statusActive
                              : assessment.freshnessStatus === 'stale'
                                ? styles.statusAttention
                                : styles.statusMuted
                          }`}
                        >
                          {formatFreshnessStatusLabel(assessment.freshnessStatus)}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className={styles.sourceName}>{item.proposedOpportunity.title}</h3>
                  <div className={styles.sectionSubtext}>
                    {item.proposedOpportunity.organization} · Source: {item.sourceName} (
                    {item.connectorType.replace(/_/g, ' ')}) · Captured{' '}
                    {formatOperationalTimestamp(item.updatedAt || item.createdAt)}
                  </div>
                </div>

                {item.status === 'pending_review' && (canModerate || canPublish) && (
                  <button
                    type="button"
                    className={isReviewOpen ? styles.btnSecondary : styles.btnPrimary}
                    onClick={() => openReviewDrawer(item)}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {isReviewOpen ? 'Close Review' : 'Review & Decide'}
                  </button>
                )}
              </div>

              <div className={styles.evidenceGrid}>
                <div className={styles.evidenceBox}>
                  <h4 className={styles.sectionHeading}>Extracted Opportunity Evidence</h4>
                  <div className={styles.formGridTwo}>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Category</span>
                      <span className={styles.metaValue}>{item.proposedOpportunity.category}</span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Deadline</span>
                      <span className={styles.metaValue}>
                        {item.proposedOpportunity.deadline || 'Missing'} (
                        {item.proposedOpportunity.deadlineType})
                      </span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Location &amp; mode</span>
                      <span className={styles.metaValue}>
                        {item.proposedOpportunity.location || 'Not extracted'} (
                        {item.proposedOpportunity.workMode})
                      </span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Compensation</span>
                      <span className={styles.metaValue}>
                        {item.proposedOpportunity.compensation || 'Not extracted'}
                      </span>
                    </div>
                  </div>
                  <div className={styles.metaCell}>
                    <span className={styles.metaLabel}>Official link</span>
                    <a
                      href={item.proposedOpportunity.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.sourceDomain}
                    >
                      {item.proposedOpportunity.officialUrl}{' '}
                      <ExternalLink className="w-3 h-3 inline" />
                    </a>
                  </div>
                  {raw ? (
                    <div className={styles.fieldGroup}>
                      <span className={styles.metaLabel}>
                        Raw capture snippet (observed {raw.observationCount}x, hash{' '}
                        {raw.contentHashSha256.slice(0, 12)})
                      </span>
                      <pre className={styles.rawExcerpt}>
                        {raw.minimalSnippetText ||
                          raw.rawDescription ||
                          'No raw text snippet stored.'}
                      </pre>
                    </div>
                  ) : (
                    <p className={styles.fieldHint}>
                      Content hash: {item.contentHashSha256.slice(0, 16)} · First discovered{' '}
                      {formatOperationalTimestamp(item.provenance.firstDiscoveredAt)}
                    </p>
                  )}
                </div>

                <div className={styles.evidenceBox}>
                  <h4 className={styles.sectionHeading}>
                    Validation, Quality &amp; Duplicate Signals
                  </h4>
                  <div className={styles.formGridTwo}>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Quality score</span>
                      <span className={styles.metaValue}>
                        {item.qualityReport.overallScore}/100 ({item.qualityReport.qualityTier})
                      </span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Duplicate match</span>
                      <span className={styles.metaValue}>
                        {item.validation.duplicateMatchType === 'none'
                          ? 'No existing match'
                          : `${item.validation.duplicateMatchType.replace(/_/g, ' ')} (${item.validation.duplicateSimilarityScore}%)`}
                      </span>
                    </div>
                  </div>
                  {item.validation.matchedOpportunityId && (
                    <p className={styles.fieldHint}>
                      Matched catalogue ID: <strong>{item.validation.matchedOpportunityId}</strong>
                    </p>
                  )}
                  {analysis.missingFields.length > 0 && (
                    <div className={styles.backoffCallout}>
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Missing fields needing curator check: {analysis.missingFields.join(', ')}.
                      </span>
                    </div>
                  )}
                  {item.qualityReport.blockingIssues.length > 0 && (
                    <div className={styles.errorCallout}>
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Blocking: {item.qualityReport.blockingIssues.join(' ')}</span>
                    </div>
                  )}
                  {warnings.length > 0 && (
                    <ul className={styles.checklistList}>
                      {warnings.slice(0, 5)
                        .map((msg, idx) => (
                          <li key={idx} className={styles.checklistItem}>
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{msg}</span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>

              {assessment && (
                <div className={styles.evidenceBox} data-testid={`evidence-assessment-${item.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className={styles.sectionHeading}>
                        Automated Evidence Verification (10-Point Audit, Human Approval Required)
                      </h4>
                      <p className={styles.fieldHint}>
                        Readiness is computed independently from Quality Score ({item.qualityReport.overallScore}/100).
                        Capture time: {assessment.evidenceCapturedAt ? formatOperationalTimestamp(assessment.evidenceCapturedAt) : 'Not recorded'}
                        {' · '}
                        Live verified time: {assessment.verifiedAt ? formatOperationalTimestamp(assessment.verifiedAt) : 'Not live-verified'}
                        {' · '}
                        Version v{assessment.version}
                      </p>
                    </div>
                    {canModerate && onAssessEvidence && (
                      <div className={styles.actionRow}>
                        <button
                          type="button"
                          disabled={isAssessing || isBusy}
                          className={`${styles.btnSecondary} ${styles.btnSmall}`}
                          onClick={() =>
                            void onAssessEvidence({
                              stagingId: item.id,
                              verifyLive: false,
                              persist: true,
                              expectedUpdatedAt: item.updatedAt,
                              expectedContentHash: item.contentHashSha256,
                              expectedMaterialChangeHash: item.materialChangeHash || null,
                            })
                          }
                        >
                          {isAssessing ? 'Running...' : 'Assess offline'}
                        </button>
                        <button
                          type="button"
                          disabled={isAssessing || isBusy}
                          className={`${styles.btnPrimary} ${styles.btnSmall}`}
                          onClick={() =>
                            void onAssessEvidence({
                              stagingId: item.id,
                              verifyLive: true,
                              persist: true,
                              expectedUpdatedAt: item.updatedAt,
                              expectedContentHash: item.contentHashSha256,
                              expectedMaterialChangeHash: item.materialChangeHash || null,
                            })
                          }
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {isAssessing ? 'Verifying...' : 'Verify live source'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className={styles.formGridTwo}>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Verification readiness</span>
                      <span className={styles.metaValue}>
                        {formatVerificationReadinessLabel(assessment.readiness)}
                      </span>
                    </div>
                    <div className={styles.metaCell}>
                      <span className={styles.metaLabel}>Observation freshness</span>
                      <span className={styles.metaValue}>
                        {formatFreshnessStatusLabel(assessment.freshnessStatus)}
                      </span>
                    </div>
                  </div>

                  {assessment.blockingConflicts.length > 0 && (
                    <div className={styles.errorCallout}>
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Blocking conflicts: {assessment.blockingConflicts.join(' | ')}
                      </span>
                    </div>
                  )}

                  {assessment.missingEvidence.length > 0 && (
                    <div className={styles.backoffCallout}>
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Missing evidence: {assessment.missingEvidence.join(' | ')}
                      </span>
                    </div>
                  )}

                  <ul className={styles.checklistList}>
                    {assessment.checks.map((chk) => (
                      <li key={chk.id} className={styles.checklistItem}>
                        {chk.result === 'passed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        ) : chk.result === 'failed' || chk.result === 'conflict' ? (
                          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div>
                            <strong>{chk.label}</strong> ({chk.mandatory ? 'Mandatory' : 'Optional'}):{' '}
                            <strong>{formatEvidenceCriterionResultLabel(chk.result)}</strong>
                            {' - '}
                            {chk.reason}
                          </div>
                          {chk.evidenceRefs.length > 0 && (
                            <div className={styles.fieldHint}>
                              Refs: {chk.evidenceRefs.slice(0, 2).join(', ')}
                            </div>
                          )}
                          {chk.excerpts && chk.excerpts.length > 0 && (
                            <div className={styles.fieldHint}>
                              Excerpt: {chk.excerpts[0]}
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {assessment.categoryPolicyNotes.length > 0 && (
                    <p className={styles.fieldHint}>
                      Policy notes: {assessment.categoryPolicyNotes.join(' ')}
                    </p>
                  )}
                </div>
              )}

              {item.materialChanges.length > 0 && (
                <div className={styles.evidenceBox}>
                  <h4 className={styles.sectionHeading}>
                    <GitCompareArrows className="w-4 h-4" />
                    Detected Material Changes Against Published Record (
                    {item.targetOpportunityId || 'Unlinked target'})
                  </h4>
                  <div className={styles.diffTable}>
                    {item.materialChanges.map((chg, idx) => (
                      <div key={`${chg.field}-${idx}`} className={styles.diffRow}>
                        <strong>
                          {chg.field} ({chg.severity})
                        </strong>
                        <span className={styles.diffPrev}>
                          Previous: {chg.previousValue || 'Empty'}
                        </span>
                        <span className={styles.diffNext}>
                          Proposed: {chg.proposedValue || 'Empty'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {item.status !== 'pending_review' && (
                <div className={styles.inspectorSection}>
                  <div className={styles.sectionSubtext}>
                    Reviewed by <strong>{item.reviewedByEmail || 'Moderator'}</strong> on{' '}
                    {formatOperationalTimestamp(item.reviewedAt)}. Reason:{' '}
                    {item.reviewDecisionReason || 'No reason recorded.'}
                    {item.publishedOpportunityId && (
                      <>
                        {' '}
                        · Published ID: <strong>{item.publishedOpportunityId}</strong>
                      </>
                    )}
                  </div>
                </div>
              )}

              {isReviewOpen && item.status === 'pending_review' && (
                <div className={styles.reviewPanel}>
                  <h4 className={styles.sectionHeading}>
                    Moderator Verification &amp; Publication Decision
                  </h4>
                  <p className={styles.sectionSubtext}>
                    Inspect extracted values against the official source link. Select explicit
                    verification status, describe the verification check, and record evidence notes
                    before approving publication, or reject with an audit reason.
                  </p>

                  <div className={styles.formGridTwo}>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Title</span>
                      <input
                        type="text"
                        className={styles.inputField}
                        value={draft.title}
                        onChange={(e) => updateDraft(item.id, { title: e.target.value }, item)}
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Organization</span>
                      <input
                        type="text"
                        className={styles.inputField}
                        value={draft.organization}
                        onChange={(e) =>
                          updateDraft(item.id, { organization: e.target.value }, item)
                        }
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Deadline (YYYY-MM-DD or Rolling)</span>
                      <input
                        type="text"
                        className={styles.inputField}
                        value={draft.deadline}
                        onChange={(e) => updateDraft(item.id, { deadline: e.target.value }, item)}
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Compensation</span>
                      <input
                        type="text"
                        className={styles.inputField}
                        value={draft.compensation}
                        onChange={(e) =>
                          updateDraft(item.id, { compensation: e.target.value }, item)
                        }
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Official detail URL</span>
                      <input
                        type="url"
                        className={styles.inputField}
                        value={draft.officialUrl}
                        onChange={(e) =>
                          updateDraft(item.id, { officialUrl: e.target.value }, item)
                        }
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Application URL</span>
                      <input
                        type="url"
                        className={styles.inputField}
                        value={draft.applicationUrl}
                        onChange={(e) =>
                          updateDraft(item.id, { applicationUrl: e.target.value }, item)
                        }
                      />
                    </label>
                  </div>

                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Summary</span>
                    <textarea
                      className={styles.textareaField}
                      value={draft.summary}
                      onChange={(e) => updateDraft(item.id, { summary: e.target.value }, item)}
                    />
                  </label>

                  <div className={styles.formGridTwo}>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Verification classification (required)</span>
                      <select
                        className={styles.selectField}
                        value={draft.verificationStatus}
                        onChange={(e) =>
                          updateDraft(
                            item.id,
                            {
                              verificationStatus: e.target.value as
                                | ''
                                | 'officially_verified'
                                | 'verified_third_party',
                            },
                            item
                          )
                        }
                      >
                        <option value="">Select verification status...</option>
                        <option value="officially_verified">Officially verified</option>
                        <option value="verified_third_party">Verified third party</option>
                      </select>
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Verification method (required)</span>
                      <input
                        type="text"
                        className={styles.inputField}
                        value={draft.verificationMethod}
                        placeholder="e.g. Verified listing directly on official ATS / careers domain"
                        onChange={(e) =>
                          updateDraft(item.id, { verificationMethod: e.target.value }, item)
                        }
                      />
                    </label>
                  </div>

                  <div className={styles.formGridTwo}>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>
                        Verification evidence notes (required to publish)
                      </span>
                      <textarea
                        className={styles.textareaField}
                        value={draft.verificationNotes}
                        onChange={(e) =>
                          updateDraft(item.id, { verificationNotes: e.target.value }, item)
                        }
                        placeholder="Confirm what was verified on the official portal (dates, eligibility, official link)."
                      />
                    </label>
                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>
                        Audit note / rejection reason (required to reject)
                      </span>
                      <textarea
                        className={styles.textareaField}
                        value={draft.decisionReason}
                        onChange={(e) =>
                          updateDraft(item.id, { decisionReason: e.target.value }, item)
                        }
                        placeholder="Explain approval context or why this staged item is rejected."
                      />
                    </label>
                  </div>

                  <div className={styles.actionRow}>
                    {canPublish && (
                      <button
                        type="button"
                        className={styles.btnCobalt}
                        disabled={isBusy || !rawRecordsAvailable}
                        onClick={() => void handleApproveAndPublish(item)}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {isBusy ? 'Publishing...' : 'Approve & Publish to Catalogue'}
                      </button>
                    )}
                    {canModerate && (
                      <button
                        type="button"
                        className={styles.btnDanger}
                        disabled={isBusy}
                        onClick={() => void handleReject(item)}
                      >
                        <XCircle className="w-4 h-4" />
                        {isBusy ? 'Rejecting...' : 'Reject Staged Item'}
                      </button>
                    )}
                    {!canPublish && (
                      <span className={styles.fieldHint}>
                        Publishing requires Admin or Super Admin permission; moderators can reject
                        invalid staged items.
                      </span>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
