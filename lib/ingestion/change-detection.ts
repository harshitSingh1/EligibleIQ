import { OpportunityRecord } from '@/lib/opportunities-data';
import {
  NormalizedOpportunityCandidate,
  SourceChangeDiff,
  RegisteredSource,
} from '@/lib/ingestion/ingestion-types';
import { canonicalizeUrl, cleanText } from '@/lib/ingestion/normalization';

export function detectSourceChanges(
  storedOpp: OpportunityRecord,
  newObservation: NormalizedOpportunityCandidate
): SourceChangeDiff[] {
  const diffs: SourceChangeDiff[] = [];
  const detectedAt = newObservation.lastCheckedAt || '2026-11-01 11:00 IST';

  // 1. Critical: Application / Official URL change
  const oldCanonicalUrl = canonicalizeUrl(storedOpp.applicationUrl || storedOpp.officialUrl).canonicalUrl;
  const newCanonicalUrl = canonicalizeUrl(
    newObservation.officialApplicationUrl || newObservation.officialDetailUrl
  ).canonicalUrl;

  const evidenceSnippets = newObservation.rawPayload?.evidenceSnippets || [];
  const fieldsRequiringReview = newObservation.fieldsRequiringReview || [];

  if (oldCanonicalUrl !== newCanonicalUrl) {
    diffs.push({
      id: `diff-${storedOpp.id}-url-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Application URL',
      fieldChanged: 'officialUrl',
      previousValue: storedOpp.officialUrl,
      newValue: newObservation.officialApplicationUrl || '(missing / removed)',
      severity: 'Critical',
      evidenceSnippet:
        evidenceSnippets.find((e) => e.field === 'applicationUrl')?.rawText ||
        `Observed application URL: ${newObservation.officialApplicationUrl}`,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  // 2. Critical: Opportunity withdrawn or closed
  if (
    storedOpp.deadlineType !== 'Closed' &&
    (newObservation.deadlineType === 'Closed' || newObservation.deadline === 'Closed')
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-closed-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Application status (Closed/Withdrawn)',
      fieldChanged: 'deadlineType',
      previousValue: `${storedOpp.deadline} (${storedOpp.deadlineType})`,
      newValue: 'Closed / Withdrawn',
      severity: 'Critical',
      evidenceSnippet:
        newObservation.rawPayload?.rawDeadlineText ||
        newObservation.rawDeadlinePreserved ||
        'Portal notice indicates applications closed.',
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  } else if (
    // 3. Critical: Deadline materially changed
    newObservation.deadline !== 'Unknown (Needs Review)' &&
    storedOpp.deadline !== newObservation.deadline
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-deadline-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Application deadline',
      fieldChanged: 'deadline',
      previousValue: storedOpp.deadline,
      newValue: newObservation.deadline,
      severity: 'Critical',
      evidenceSnippet:
        evidenceSnippets.find((e) => e.field === 'deadline')?.rawText ||
        `Raw deadline text: "${newObservation.rawDeadlinePreserved}"`,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  // 4. Critical: Eligibility batches or academic stages changed
  const oldBatchesStr = [...(storedOpp.eligibleBatches || [])].sort().join(', ');
  const newBatchesStr = [...(newObservation.eligibleBatches || [])].sort().join(', ');
  if (
    !fieldsRequiringReview.includes('eligibilityCriteria') &&
    oldBatchesStr !== newBatchesStr
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-batches-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Education / Batch requirements',
      fieldChanged: 'eligibleBatches',
      previousValue: `Batches: ${oldBatchesStr}`,
      newValue: `Batches: ${newBatchesStr}`,
      severity: 'Critical',
      evidenceSnippet:
        newObservation.rawPayload?.rawEligibilityText ||
        `Updated batch eligibility: ${newBatchesStr}`,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  // 5. Important: Compensation / Stipend changed
  if (
    !fieldsRequiringReview.includes('compensation') &&
    cleanText(storedOpp.compensation) !== cleanText(newObservation.compensation)
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-comp-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Salary, stipend, or funding',
      fieldChanged: 'compensation',
      previousValue: storedOpp.compensation,
      newValue: newObservation.compensation,
      severity: 'Important',
      evidenceSnippet:
        newObservation.rawPayload?.rawCompensationText || newObservation.compensation,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  // 6. Important: Required documents changed
  const oldDocsStr = (storedOpp.requiredDocuments || []).join(' · ');
  const newDocsStr = (newObservation.requiredDocuments || []).join(' · ');
  if (
    newObservation.rawPayload?.rawDocumentsText &&
    oldDocsStr &&
    oldDocsStr !== newDocsStr
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-docs-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Required documents',
      fieldChanged: 'requiredDocuments',
      previousValue: oldDocsStr,
      newValue: newDocsStr,
      severity: 'Important',
      evidenceSnippet: newObservation.rawPayload.rawDocumentsText,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  // 7. Informational: Summary wording changed
  if (
    !fieldsRequiringReview.includes('summary') &&
    cleanText(storedOpp.summary) !== cleanText(newObservation.summary)
  ) {
    diffs.push({
      id: `diff-${storedOpp.id}-summary-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Description or metadata',
      fieldChanged: 'summary',
      previousValue: storedOpp.summary,
      newValue: newObservation.summary,
      severity: 'Informational',
      evidenceSnippet: newObservation.summary,
      reviewStatus: 'pending_review',
      isDemoData: newObservation.isDemoData || Boolean(storedOpp.isDemoData),
    });
  }

  return diffs;
}

/**
 * Handles temporary source unavailability without falsely expiring verified opportunities.
 */
export function handleSourceFailure(
  source: RegisteredSource,
  opportunities: OpportunityRecord[],
  failureReason: string,
  attemptedAt: string,
  backoffThreshold = 3
): {
  updatedSource: RegisteredSource;
  updatedOpportunities: OpportunityRecord[];
} {
  const nextFailures = source.consecutiveFailures + 1;
  const nextStatus =
    nextFailures >= backoffThreshold ? 'failing_backoff' : 'degraded_warning';

  const updatedSource: RegisteredSource = {
    ...source,
    lastAttemptedCheck: attemptedAt,
    consecutiveFailures: nextFailures,
    lastFailureReason: failureReason,
    status: nextStatus,
  };

  const updatedOpportunities = opportunities.map((opp) => {
    const belongsToSource =
      opp.primarySourceId === source.id ||
      source.linkedOpportunityIds.includes(opp.id) ||
      opp.sourceName === source.name;

    if (!belongsToSource) return opp;

    // Preserve published status and last verified fields; attach explicit freshness warning
    return {
      ...opp,
      status: opp.status, // Never auto-expired on transient network failure
      lifecycleState: 'temporarily_unavailable' as const,
      staleVerificationWarning: `Source check failed (${nextFailures}/${backoffThreshold} consecutive attempts: ${failureReason}). Preserving last verified record from ${opp.lastChecked}; verify directly on official portal before applying.`,
    };
  });

  return {
    updatedSource,
    updatedOpportunities,
  };
}

// =============================================================================
// PROMPT 22 — SECTION 12: Comprehensive 12-Field Material Change Detection & Safe Re-Extraction
// =============================================================================

export type MaterialChangeField12 =
  | 'title'
  | 'organization'
  | 'description'
  | 'eligibility'
  | 'academicRequirements'
  | 'compensation'
  | 'deadline'
  | 'startDate'
  | 'applicationUrl'
  | 'requiredDocuments'
  | 'location'
  | 'workMode'
  | 'opportunityStatus';

export interface ComprehensiveChangeDetectionReport {
  hasMaterialChanges: boolean;
  requiresModeratorReverification: boolean;
  changedFields: MaterialChangeField12[];
  criticalChangesCount: number;
  diffs: SourceChangeDiff[];
  extractionVersion: string;
  normalizationVersion: string;
  extractionMethod: 'deterministic_parser' | 'structured_json' | 'gemini_ai_assisted';
  verificationMethod: string;
}

/**
 * Prompt 22 Section 12 & Prompt 23 Section 6: Compares all material fields when a previously ingested
 * opportunity is re-fetched or re-extracted:
 * 1. Title
 * 2. Organization
 * 3. Description
 * 4. Eligibility
 * 5. Academic requirements
 * 6. Compensation
 * 7. Deadline
 * 8. Start date
 * 9. Application URL
 * 10. Required documents
 * 11. Location
 * 12. Work mode
 * 13. Opportunity status (explicit closure announcements vs active)
 */
export function detectComprehensive12FieldMaterialChanges(params: {
  storedOpp: OpportunityRecord & { openingDate?: string | null };
  newObservation: NormalizedOpportunityCandidate;
  extractionVersion?: string;
  normalizationVersion?: string;
  extractionMethod?: 'deterministic_parser' | 'structured_json' | 'gemini_ai_assisted';
  verificationMethod?: string;
}): ComprehensiveChangeDetectionReport {
  const {
    storedOpp,
    newObservation,
    extractionVersion = '23.1.0',
    normalizationVersion = '23.1.0',
    extractionMethod = 'deterministic_parser',
    verificationMethod = 'scheduled_source_recheck',
  } = params;

  const baseDiffs = detectSourceChanges(storedOpp, newObservation);
  const diffs: SourceChangeDiff[] = [...baseDiffs];
  const changedFields = new Set<MaterialChangeField12>();
  const detectedAt = newObservation.lastCheckedAt || '2026-11-01 11:00 IST';

  for (const d of baseDiffs) {
    if (d.fieldChanged === 'officialUrl') changedFields.add('applicationUrl');
    if (d.fieldChanged === 'deadline') changedFields.add('deadline');
    if (d.fieldChanged === 'deadlineType') {
      changedFields.add('deadline');
      if (/Closed/i.test(d.newValue)) {
        changedFields.add('opportunityStatus');
      }
    }
    if (d.fieldChanged === 'eligibleBatches') changedFields.add('eligibility');
    if (d.fieldChanged === 'compensation') changedFields.add('compensation');
    if (d.fieldChanged === 'requiredDocuments') changedFields.add('requiredDocuments');
    if (d.fieldChanged === 'summary') changedFields.add('description');
  }

  // 1. Title
  if (
    cleanText(storedOpp.title) &&
    cleanText(newObservation.title) &&
    cleanText(storedOpp.title) !== cleanText(newObservation.title)
  ) {
    changedFields.add('title');
    diffs.push({
      id: `diff-${storedOpp.id}-title-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Description or metadata',
      fieldChanged: 'title',
      previousValue: storedOpp.title,
      newValue: newObservation.title,
      severity: 'Important',
      evidenceSnippet: `Title updated to "${newObservation.title}"`,
      reviewStatus: 'pending_review',
    });
  }

  // 2. Organization
  if (
    cleanText(storedOpp.organization) &&
    cleanText(newObservation.organization) &&
    cleanText(storedOpp.organization) !== cleanText(newObservation.organization)
  ) {
    changedFields.add('organization');
    diffs.push({
      id: `diff-${storedOpp.id}-org-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Description or metadata',
      fieldChanged: 'organization',
      previousValue: storedOpp.organization,
      newValue: newObservation.organization,
      severity: 'Critical',
      evidenceSnippet: `Organization changed from "${storedOpp.organization}" to "${newObservation.organization}"`,
      reviewStatus: 'pending_review',
    });
  }

  // 5. Academic requirements (eligibleDegrees / requiredExam)
  const oldDegrees = [...(storedOpp.eligibleDegrees || [])].sort().join(', ');
  const newDegrees = [...(newObservation.eligibleDegrees || [])].sort().join(', ');
  if (oldDegrees && newDegrees && oldDegrees !== newDegrees) {
    changedFields.add('academicRequirements');
    diffs.push({
      id: `diff-${storedOpp.id}-academic-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Education / Batch requirements',
      fieldChanged: 'eligibleDegrees',
      previousValue: oldDegrees,
      newValue: newDegrees,
      severity: 'Critical',
      evidenceSnippet: `Academic degree requirements updated: ${newDegrees}`,
      reviewStatus: 'pending_review',
    });
  }

  // 8. Start date / Opening date
  if (
    storedOpp.openingDate &&
    newObservation.openingDate &&
    storedOpp.openingDate !== newObservation.openingDate
  ) {
    changedFields.add('startDate');
    diffs.push({
      id: `diff-${storedOpp.id}-startdate-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Opening date',
      fieldChanged: 'openingDate',
      previousValue: storedOpp.openingDate,
      newValue: newObservation.openingDate,
      severity: 'Important',
      evidenceSnippet: `Opening/start date changed to ${newObservation.openingDate}`,
      reviewStatus: 'pending_review',
    });
  }

  // 4. Eligibility (eligibleBatches / eligibleStages)
  if (!changedFields.has('eligibility')) {
    const oldBatchesStr = [...(storedOpp.eligibleBatches || [])].sort().join(', ');
    const newBatchesStr = [...(newObservation.eligibleBatches || [])].sort().join(', ');
    if (oldBatchesStr && newBatchesStr && oldBatchesStr !== newBatchesStr) {
      changedFields.add('eligibility');
      diffs.push({
        id: `diff-${storedOpp.id}-elig-${Date.now()}`,
        opportunityId: storedOpp.id,
        opportunityTitle: storedOpp.title,
        organization: storedOpp.organization,
        sourceId: newObservation.sourceId,
        sourceUrl: newObservation.officialDetailUrl,
        detectedAt,
        changeCategory: 'Education / Batch requirements',
        fieldChanged: 'eligibleBatches',
        previousValue: `Batches: ${oldBatchesStr}`,
        newValue: `Batches: ${newBatchesStr}`,
        severity: 'Critical',
        evidenceSnippet: `Updated batch eligibility: ${newBatchesStr}`,
        reviewStatus: 'pending_review',
      });
    }
  }

  // 6. Compensation
  if (
    !changedFields.has('compensation') &&
    cleanText(storedOpp.compensation) &&
    cleanText(newObservation.compensation) &&
    cleanText(storedOpp.compensation) !== cleanText(newObservation.compensation)
  ) {
    changedFields.add('compensation');
    diffs.push({
      id: `diff-${storedOpp.id}-comp12-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Salary, stipend, or funding',
      fieldChanged: 'compensation',
      previousValue: storedOpp.compensation,
      newValue: newObservation.compensation,
      severity: 'Important',
      evidenceSnippet: `Compensation updated to ${newObservation.compensation}`,
      reviewStatus: 'pending_review',
    });
  }

  // 10. Required documents
  if (!changedFields.has('requiredDocuments')) {
    const oldDocsStr = (storedOpp.requiredDocuments || []).join(' · ');
    const newDocsStr = (newObservation.requiredDocuments || []).join(' · ');
    if (oldDocsStr && newDocsStr && oldDocsStr !== newDocsStr) {
      changedFields.add('requiredDocuments');
      diffs.push({
        id: `diff-${storedOpp.id}-docs12-${Date.now()}`,
        opportunityId: storedOpp.id,
        opportunityTitle: storedOpp.title,
        organization: storedOpp.organization,
        sourceId: newObservation.sourceId,
        sourceUrl: newObservation.officialDetailUrl,
        detectedAt,
        changeCategory: 'Required documents',
        fieldChanged: 'requiredDocuments',
        previousValue: oldDocsStr,
        newValue: newDocsStr,
        severity: 'Important',
        evidenceSnippet: `Required documents updated: ${newDocsStr}`,
        reviewStatus: 'pending_review',
      });
    }
  }

  // 11. Location
  if (
    cleanText(storedOpp.location) &&
    cleanText(newObservation.location) &&
    cleanText(storedOpp.location) !== cleanText(newObservation.location)
  ) {
    changedFields.add('location');
    diffs.push({
      id: `diff-${storedOpp.id}-location-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Eligibility criteria',
      fieldChanged: 'location',
      previousValue: storedOpp.location,
      newValue: newObservation.location,
      severity: 'Important',
      evidenceSnippet: `Location changed from "${storedOpp.location}" to "${newObservation.location}"`,
      reviewStatus: 'pending_review',
    });
  }

  // 12. Work mode
  if (storedOpp.workMode && newObservation.workMode && storedOpp.workMode !== newObservation.workMode) {
    changedFields.add('workMode');
    diffs.push({
      id: `diff-${storedOpp.id}-workmode-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Description or metadata',
      fieldChanged: 'workMode',
      previousValue: storedOpp.workMode,
      newValue: newObservation.workMode,
      severity: 'Important',
      evidenceSnippet: `Work mode updated from "${storedOpp.workMode}" to "${newObservation.workMode}"`,
      reviewStatus: 'pending_review',
    });
  }

  // 13. Opportunity status (explicit closure announcement in summary or rawDeadlineText)
  if (
    !changedFields.has('opportunityStatus') &&
    storedOpp.status === 'published' &&
    /\b(applications are now closed|recruitment withdrawn|cohort cancelled|positions filled)\b/i.test(
      `${newObservation.summary} ${newObservation.rawDeadlinePreserved}`
    )
  ) {
    changedFields.add('opportunityStatus');
    diffs.push({
      id: `diff-${storedOpp.id}-status-${Date.now()}`,
      opportunityId: storedOpp.id,
      opportunityTitle: storedOpp.title,
      organization: storedOpp.organization,
      sourceId: newObservation.sourceId,
      sourceUrl: newObservation.officialDetailUrl,
      detectedAt,
      changeCategory: 'Application status (Closed/Withdrawn)',
      fieldChanged: 'deadlineType',
      previousValue: 'Open / Published',
      newValue: 'Explicitly Closed / Withdrawn',
      severity: 'Critical',
      evidenceSnippet: newObservation.summary,
      reviewStatus: 'pending_review',
    });
  }

  const fieldList = Array.from(changedFields);
  const criticalChangesCount = diffs.filter((d) => d.severity === 'Critical').length;

  return {
    hasMaterialChanges: fieldList.length > 0,
    requiresModeratorReverification: fieldList.length > 0,
    changedFields: fieldList,
    criticalChangesCount,
    diffs,
    extractionVersion,
    normalizationVersion,
    extractionMethod,
    verificationMethod,
  };
}

/**
 * Prompt 22 Section 12: Protects manually verified fields so re-extraction with lower-confidence
 * AI outputs never overwrites moderator-verified fields.
 */
export function applySafeReprocessingWithFieldProtection(params: {
  existingOpportunity: OpportunityRecord;
  reextractedCandidate: NormalizedOpportunityCandidate;
  manuallyVerifiedFields: Array<'title' | 'deadline' | 'compensation' | 'officialUrl' | 'location'>;
  candidateFieldConfidence: Record<string, 'high' | 'medium' | 'low' | 'unknown' | 'uncertain'>;
}): {
  protectedCandidate: NormalizedOpportunityCandidate;
  preservedVerifiedFields: string[];
  queuedMaterialChanges: SourceChangeDiff[];
} {
  const {
    existingOpportunity,
    reextractedCandidate,
    manuallyVerifiedFields,
    candidateFieldConfidence,
  } = params;

  const protectedCandidate: NormalizedOpportunityCandidate = {
    ...reextractedCandidate,
  };
  const preservedVerifiedFields: string[] = [];

  for (const field of manuallyVerifiedFields) {
    const conf = candidateFieldConfidence[field] || 'low';
    const isLowOrUncertain = conf === 'low' || conf === 'unknown' || conf === 'uncertain';

    // Never overwrite a manually verified field automatically; preserve verified value and route changes to review
    if (field === 'deadline') {
      protectedCandidate.deadline = existingOpportunity.deadline;
      protectedCandidate.deadlineType = existingOpportunity.deadlineType;
      preservedVerifiedFields.push('deadline');
    } else if (field === 'compensation') {
      protectedCandidate.compensation = existingOpportunity.compensation;
      preservedVerifiedFields.push('compensation');
    } else if (field === 'officialUrl') {
      protectedCandidate.officialDetailUrl = existingOpportunity.officialUrl;
      protectedCandidate.officialApplicationUrl =
        existingOpportunity.applicationUrl || existingOpportunity.officialUrl;
      preservedVerifiedFields.push('officialUrl');
    } else if (field === 'title' && isLowOrUncertain) {
      protectedCandidate.title = existingOpportunity.title;
      preservedVerifiedFields.push('title');
    } else if (field === 'location' && isLowOrUncertain) {
      protectedCandidate.location = existingOpportunity.location;
      preservedVerifiedFields.push('location');
    }
  }

  const changeReport = detectComprehensive12FieldMaterialChanges({
    storedOpp: existingOpportunity,
    newObservation: reextractedCandidate,
  });

  return {
    protectedCandidate,
    preservedVerifiedFields,
    queuedMaterialChanges: changeReport.diffs,
  };
}

