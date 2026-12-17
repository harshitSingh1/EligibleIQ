import {
  OpportunityRecord,
  IssueReportRecord,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import {
  RegisteredSource,
  RawExtractionPayload,
  NormalizedOpportunityCandidate,
  DuplicateCandidateMatch,
  SourceChangeDiff,
  VerificationQueueItem,
  IngestionRunRecord,
} from '@/lib/ingestion/ingestion-types';
import { normalizeExtractionToCandidate } from '@/lib/ingestion/normalization';
import { detectDuplicates } from '@/lib/ingestion/deduplication';
import { detectSourceChanges } from '@/lib/ingestion/change-detection';

/**
 * Concurrency & Idempotency Guard (Section 9 & Section 14)
 * Prevents duplicate concurrent runs for the same source and deduplicates retried idempotency keys.
 */
export class SourceRunLockManager {
  private activeSourceLocks = new Set<string>();
  private completedRunsByIdempotencyKey = new Map<string, IngestionRunRecord>();

  public isLocked(sourceId: string): boolean {
    return this.activeSourceLocks.has(sourceId);
  }

  public acquireLock(sourceId: string): boolean {
    if (this.activeSourceLocks.has(sourceId)) {
      return false;
    }
    this.activeSourceLocks.add(sourceId);
    return true;
  }

  public releaseLock(sourceId: string): void {
    this.activeSourceLocks.delete(sourceId);
  }

  public getIdempotentRun(idempotencyKey: string): IngestionRunRecord | undefined {
    return this.completedRunsByIdempotencyKey.get(idempotencyKey);
  }

  public recordCompletedRun(idempotencyKey: string, run: IngestionRunRecord): void {
    this.completedRunsByIdempotencyKey.set(idempotencyKey, run);
  }

  public resetAll(): void {
    this.activeSourceLocks.clear();
    this.completedRunsByIdempotencyKey.clear();
  }
}

export const globalSourceLockManager = new SourceRunLockManager();

/**
 * Executes a deterministic staged pipeline run:
 * Fetch/Fixture -> Extract -> Normalize -> Validate -> Deduplicate -> Change Diff -> Verification Queue
 */
export function executeStagedIngestionRun(params: {
  source: RegisteredSource;
  payloads: RawExtractionPayload[];
  existingOpportunities: OpportunityRecord[];
  triggerType: IngestionRunRecord['triggerType'];
  idempotencyKey: string;
  lockManager?: SourceRunLockManager;
  referenceDateIso?: string;
}): {
  runRecord: IngestionRunRecord;
  newCandidates: NormalizedOpportunityCandidate[];
  duplicateMatches: DuplicateCandidateMatch[];
  changeDiffs: SourceChangeDiff[];
  newQueueItems: VerificationQueueItem[];
  wasIdempotentReplay: boolean;
} {
  const {
    source,
    payloads,
    existingOpportunities,
    triggerType,
    idempotencyKey,
    lockManager = globalSourceLockManager,
    referenceDateIso = '2026-11-01',
  } = params;

  const existingRun = lockManager.getIdempotentRun(idempotencyKey);
  if (existingRun) {
    return {
      runRecord: existingRun,
      newCandidates: [],
      duplicateMatches: [],
      changeDiffs: [],
      newQueueItems: [],
      wasIdempotentReplay: true,
    };
  }

  const startedAt = '2026-11-01 11:05:00 IST';

  if (!lockManager.acquireLock(source.id)) {
    const blockedRun: IngestionRunRecord = {
      runId: `run-blocked-${Date.now()}`,
      sourceId: source.id,
      sourceName: source.name,
      triggerType,
      executionMode: payloads[0]?.executionMode || 'deterministic_fixture_demo',
      idempotencyKey,
      startedAt,
      completedAt: startedAt,
      finalStatus: 'blocked_concurrent_lock',
      recordsDiscovered: 0,
      recordsNormalized: 0,
      recordsRejected: 0,
      duplicateCandidatesCount: 0,
      recordsRequiringReview: 0,
      changesDetectedCount: 0,
      errorCount: 1,
      errorSummary: `Concurrent run blocked: Source "${source.id}" already has an active ingestion lock.`,
      isDemoData: true,
    };
    return {
      runRecord: blockedRun,
      newCandidates: [],
      duplicateMatches: [],
      changeDiffs: [],
      newQueueItems: [],
      wasIdempotentReplay: false,
    };
  }

  try {
    const newCandidates: NormalizedOpportunityCandidate[] = [];
    const duplicateMatches: DuplicateCandidateMatch[] = [];
    const changeDiffs: SourceChangeDiff[] = [];
    const newQueueItems: VerificationQueueItem[] = [];
    let rejectedCount = 0;

    for (const payload of payloads) {
      const candidate = normalizeExtractionToCandidate(payload, source, referenceDateIso);

      if (candidate.validationErrors.length > 0 && !candidate.title) {
        rejectedCount += 1;
        continue;
      }

      newCandidates.push(candidate);

      // Check for duplicates against existing opportunities
      const dups = detectDuplicates(candidate, existingOpportunities);
      if (dups.length > 0) {
        const topDup = dups[0];
        duplicateMatches.push(topDup);

        // Also check if this is an updated observation from the SAME primary source
        const matchedOpp = existingOpportunities.find(
          (o) => o.id === topDup.existingOpportunityId
        );
        if (
          matchedOpp &&
          (matchedOpp.primarySourceId === source.id ||
            topDup.signalBreakdown.canonicalUrlMatch)
        ) {
          const diffs = detectSourceChanges(matchedOpp, candidate);
          for (const d of diffs) {
            changeDiffs.push(d);
            newQueueItems.push({
              id: `vq-diff-${d.id}`,
              targetOpportunityId: matchedOpp.id,
              changeDiffId: d.id,
              title: matchedOpp.title,
              organization: matchedOpp.organization,
              category: matchedOpp.category,
              sourceClassification: source.sourceCategory,
              sourceName: source.name,
              officialSourceUrl: candidate.officialDetailUrl,
              officialApplicationUrl: candidate.officialApplicationUrl,
              lastVerifiedTimestamp: matchedOpp.lastChecked,
              deadline: `${d.previousValue} -> ${d.newValue}`,
              deadlineConfidence: candidate.deadlineConfidence,
              eligibilitySummary: `${candidate.eligibleStages.join(', ')} (${candidate.eligibleBatches.join(', ')})`,
              queueReason: 'Material deadline or URL change',
              severity: d.severity,
              missingOrUncertainFields: candidate.fieldsRequiringReview,
              evidenceSummary: d.evidenceSnippet,
              suggestedActions: [
                'Approve source change & update published record',
                'Reject change & keep existing verified value',
              ],
              status: 'pending',
              createdAt: payload.extractedAt,
              updatedAt: payload.extractedAt,
              isDemoData: candidate.isDemoData,
            });
          }
        } else {
          newQueueItems.push({
            id: `vq-dup-${topDup.id}`,
            targetOpportunityId: topDup.existingOpportunityId,
            candidateId: candidate.id,
            duplicateMatchId: topDup.id,
            title: candidate.title,
            organization: candidate.organization,
            category: candidate.category,
            sourceClassification: candidate.sourceType,
            sourceName: candidate.sourceName,
            officialSourceUrl: candidate.officialDetailUrl,
            officialApplicationUrl: candidate.officialApplicationUrl,
            lastVerifiedTimestamp: null,
            deadline: candidate.deadline,
            deadlineConfidence: candidate.deadlineConfidence,
            eligibilitySummary: `${candidate.eligibleStages.join(', ')} (${candidate.eligibleBatches.join(', ')})`,
            queueReason: 'Duplicate candidate detected',
            severity: topDup.fieldConflicts.length > 0 ? 'Critical' : 'Important',
            missingOrUncertainFields: candidate.fieldsRequiringReview,
            evidenceSummary: `Duplicate score ${topDup.score}% against "${topDup.existingOpportunityTitle}". ${topDup.reasons.join(' · ')}`,
            suggestedActions: [
              'Merge & preserve verified fields',
              'Link as alternate source',
              'Reject false-positive duplicate',
            ],
            status: 'pending',
            createdAt: payload.extractedAt,
            updatedAt: payload.extractedAt,
            isDemoData: candidate.isDemoData,
          });
        }
      } else {
        // Brand new opportunity discovery
        const hasMissingDeadline =
          candidate.deadline === 'Unknown (Needs Review)' ||
          candidate.fieldsRequiringReview.includes('deadline');

        newQueueItems.push({
          id: `vq-new-${candidate.id}`,
          targetOpportunityId: candidate.id,
          candidateId: candidate.id,
          title: candidate.title,
          organization: candidate.organization,
          category: candidate.category,
          sourceClassification: candidate.sourceType,
          sourceName: candidate.sourceName,
          officialSourceUrl: candidate.officialDetailUrl,
          officialApplicationUrl: candidate.officialApplicationUrl,
          lastVerifiedTimestamp: null,
          deadline: candidate.deadline,
          deadlineConfidence: candidate.deadlineConfidence,
          eligibilitySummary: `${candidate.eligibleStages.join(', ')} · Batches: ${candidate.eligibleBatches.join(', ')}`,
          queueReason: hasMissingDeadline
            ? 'Incomplete extraction / Missing deadline'
            : candidate.fieldsRequiringReview.length > 0
            ? 'Low-confidence fields'
            : 'Newly discovered opportunity',
          severity: hasMissingDeadline ? 'Critical' : 'Important',
          missingOrUncertainFields: candidate.fieldsRequiringReview,
          evidenceSummary:
            candidate.rawPayload.evidenceSnippets[0]?.rawText ||
            `Extracted from ${source.name} (${candidate.rawDeadlinePreserved})`,
          suggestedActions: hasMissingDeadline
            ? ['Hold until official deadline confirmed', 'Edit normalized fields with citation', 'Reject']
            : ['Verify and publish to Opportunity Radar', 'Edit normalized fields', 'Reject'],
          status: 'pending',
          createdAt: payload.extractedAt,
          updatedAt: payload.extractedAt,
          isDemoData: candidate.isDemoData,
        });
      }
    }

    const completedAt = '2026-11-01 11:05:02 IST';
    const runRecord: IngestionRunRecord = {
      runId: `run-${Date.now()}`,
      sourceId: source.id,
      sourceName: source.name,
      triggerType,
      executionMode: payloads[0]?.executionMode || 'deterministic_fixture_demo',
      idempotencyKey,
      startedAt,
      completedAt,
      finalStatus: rejectedCount > 0 && newCandidates.length === 0 ? 'failed' : 'succeeded',
      recordsDiscovered: payloads.length,
      recordsNormalized: newCandidates.length,
      recordsRejected: rejectedCount,
      duplicateCandidatesCount: duplicateMatches.length,
      recordsRequiringReview: newQueueItems.length,
      changesDetectedCount: changeDiffs.length,
      errorCount: rejectedCount,
      errorSummary:
        rejectedCount > 0 ? `${rejectedCount} record(s) failed mandatory validation.` : null,
      isDemoData: payloads.some((p) => Boolean(p.isDemoFixture)),
    };

    lockManager.recordCompletedRun(idempotencyKey, runRecord);

    return {
      runRecord,
      newCandidates,
      duplicateMatches,
      changeDiffs,
      newQueueItems,
      wasIdempotentReplay: false,
    };
  } finally {
    lockManager.releaseLock(source.id);
  }
}

/**
 * Converts a verified NormalizedOpportunityCandidate into a canonical OpportunityRecord
 * for the Opportunity Radar feed.
 */
export function candidateToOpportunityRecord(
  candidate: NormalizedOpportunityCandidate,
  reviewerEmail: string,
  verificationNotes: string,
  publishDirectly = true
): OpportunityRecord {
  const oppId = candidate.id.startsWith('cand-')
    ? candidate.id.replace(/^cand-/, 'opp-')
    : candidate.id;

  return {
    id: oppId,
    slug: candidate.slug,
    title: candidate.title,
    organization: candidate.organization,
    category: candidate.category,
    classification: candidate.classification,
    summary: candidate.summary,
    location: candidate.location,
    workMode: candidate.workMode,
    compensation: candidate.compensation,
    compensationType: candidate.compensationType,
    openingDate: candidate.openingDate || undefined,
    deadline:
      candidate.deadline === 'Unknown (Needs Review)' ? 'Rolling' : candidate.deadline,
    deadlineType:
      candidate.deadline === 'Unknown (Needs Review)'
        ? 'Historically estimated'
        : candidate.deadlineType,
    eligibleStages: candidate.eligibleStages,
    eligibleDegrees: candidate.eligibleDegrees,
    eligibleBatches: candidate.eligibleBatches,
    maxExperienceMonths: candidate.maxExperienceMonths,
    experienceRequirementStatus: candidate.experienceRequirementStatus,
    requiredSkills: candidate.requiredSkills,
    requiredExam: candidate.requiredExam,
    officialUrl: candidate.officialApplicationUrl || candidate.officialDetailUrl,
    canonicalUrl: candidate.canonicalUrl,
    applicationUrl: candidate.officialApplicationUrl,
    sourceType: candidate.sourceType,
    sourceName: candidate.sourceName,
    primarySourceId: candidate.sourceId,
    lastChecked: '2026-11-01 Verified',
    lastVerifiedAt: '2026-11-01 11:15 IST',
    firstDiscoveredAt: candidate.firstDiscoveredAt,
    status: publishDirectly ? 'published' : 'pending_review',
    lifecycleState: publishDirectly ? 'published' : 'verified',
    verificationStatus:
      candidate.sourceType === 'Official source'
        ? 'officially_verified'
        : 'verified_third_party',
    verificationMethod: 'Curator Evidence Review + Normalization Pipeline',
    verifiedBy: reviewerEmail,
    verificationNotes,
    createdBy: reviewerEmail,
    selectionProcess: candidate.selectionProcess,
    requiredDocuments: candidate.requiredDocuments,
    ppoAvailable: false,
    firstYearFriendly: candidate.eligibleStages.includes('First Year'),
    discoveryDelayHours: 0.5,
    alternateSources: candidate.alternateSources,
    isDemoData: candidate.isDemoData,
    revisionCount: candidate.revisionHistory.length,
  };
}

/**
 * Combines the ingestion verification queue with live student-submitted IssueReportRecords
 * so user reports and ingestion events share a single unified moderation workflow (Section 7).
 */
export function buildUnifiedVerificationQueue(
  ingestionQueue: VerificationQueueItem[],
  studentReports: IssueReportRecord[],
  opportunities: OpportunityRecord[]
): VerificationQueueItem[] {
  const reportQueueItems: VerificationQueueItem[] = studentReports
    .filter((r) => r.status === 'open')
    .map((rep) => {
      const targetOpp = opportunities.find((o) => o.id === rep.opportunityId);
      const isSuspicious =
        rep.reason === 'Suspicious organization' || rep.reason === 'Misleading description';
      const isBrokenLink = rep.reason === 'Broken link';

      return {
        id: `vq-report-${rep.id}`,
        targetOpportunityId: rep.opportunityId,
        issueReportId: rep.id,
        title: rep.opportunityTitle,
        organization: targetOpp?.organization || 'Reported Organization',
        category: targetOpp?.category || 'Internships',
        sourceClassification: targetOpp?.sourceType || 'Community submission',
        sourceName: targetOpp?.sourceName || 'User Issue Report',
        officialSourceUrl: targetOpp?.officialUrl || 'https://india.gov.in',
        officialApplicationUrl: targetOpp?.officialUrl || 'https://india.gov.in',
        lastVerifiedTimestamp: targetOpp?.lastChecked || null,
        deadline: targetOpp?.deadline || 'Unknown',
        deadlineConfidence: 'Ambiguous / Tentative (Requires manual review)',
        eligibilitySummary: targetOpp
          ? `${targetOpp.eligibleStages.join(', ')} (${targetOpp.eligibleBatches.join(', ')})`
          : 'Refer to listing',
        queueReason: isSuspicious
          ? 'Suspicious listing'
          : isBrokenLink
          ? 'Broken or redirected link'
          : 'User-reported inaccuracy',
        severity: isSuspicious || isBrokenLink ? 'Critical' : 'Important',
        missingOrUncertainFields: [rep.reason],
        evidenceSummary: `Student Report (${rep.reason}): "${rep.details}"`,
        suggestedActions: [
          'Verify official portal & resolve report',
          'Mark opportunity expired if closed',
          'Dismiss report if portal is verified valid',
        ],
        status: 'pending',
        createdAt: rep.createdAt || '2026-11-01 IST',
        updatedAt: rep.createdAt || '2026-11-01 IST',
        isDemoData: Boolean(targetOpp?.isDemoData),
      };
    });

  const existingReportIds = new Set(
    ingestionQueue.map((item) => item.issueReportId).filter(Boolean)
  );
  const merged = [
    ...reportQueueItems.filter((r) => !existingReportIds.has(r.issueReportId)),
    ...ingestionQueue,
  ];

  return merged;
}

export function computeSourceHealthMetrics(params: {
  sources: RegisteredSource[];
  candidates: NormalizedOpportunityCandidate[];
  queue: VerificationQueueItem[];
  diffs: SourceChangeDiff[];
  duplicates: DuplicateCandidateMatch[];
  opportunities: OpportunityRecord[];
}) {
  const { sources, candidates, queue, diffs, duplicates, opportunities } = params;

  const totalSources = sources.length;
  const enabledSources = sources.filter((s) => s.status !== 'paused').length;
  const neverCheckedSources = sources.filter(
    (s) => s.status === 'never_checked' || !s.lastAttemptedCheck
  ).length;
  const failingSources = sources.filter(
    (s) => s.status === 'degraded_warning' || s.status === 'failing_backoff'
  ).length;
  const totalConsecutiveFailures = sources.reduce(
    (acc, s) => acc + s.consecutiveFailures,
    0
  );

  const pendingQueueItems = queue.filter((q) => q.status === 'pending').length;
  const pendingDuplicates = duplicates.filter((d) => d.status === 'pending_review').length;
  const pendingMaterialChanges = diffs.filter((d) => d.reviewStatus === 'pending_review').length;

  const staleOrWarningOpportunities = opportunities.filter(
    (o) =>
      Boolean(o.staleVerificationWarning) ||
      Boolean(o.materialChangePending) ||
      getDeadlineMetrics(o.deadline).isExpired
  ).length;

  const demoRecordsCount =
    candidates.filter((c) => c.isDemoData).length +
    opportunities.filter((o) => o.isDemoData).length;

  const liveTestedSourcesCount = sources.filter((s) => !s.isSampleConfiguration).length;

  return {
    totalSources,
    enabledSources,
    neverCheckedSources,
    failingSources,
    totalConsecutiveFailures,
    opportunitiesDiscovered: candidates.length + opportunities.length,
    awaitingVerificationCount: pendingQueueItems,
    staleVerificationCount: staleOrWarningOpportunities,
    pendingDuplicatesCount: pendingDuplicates,
    pendingChangesCount: pendingMaterialChanges,
    demoRecordsCount,
    liveTestedSourcesCount,
  };
}
