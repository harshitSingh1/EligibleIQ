'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  Building2,
  CalendarRange,
  CheckCircle2,
  ExternalLink,
  Flag,
  History,
  Lock,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  ADMIN_ROLE_LABELS,
  hasAdminPermission,
  validateSafeExternalUrlForCheck,
  type AdminActorIdentity,
  type AdminAuditEvent,
} from '@/lib/admin/admin-engine';
import { evaluateOrganizationVerificationEvidence } from '@/lib/admin/moderation-hub';
import {
  formatEvidenceCriterionResultLabel,
  formatFreshnessStatusLabel,
  formatVerificationReadinessLabel,
} from '@/lib/admin/moderation-staging-ui';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import type {
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type { IssueReportRecord, OpportunityRecord } from '@/lib/opportunities-data';
import type {
  AdminOrgVerificationDecision,
  OrganizationAccount,
  OrganizationCampaignRecord,
} from '@/lib/organizations/organization-engine';
import styles from './AdminD06ModerationHub.module.css';

/* ============================================================================
   1. DURABLE INGESTION STAGING INSPECTOR
   ============================================================================ */

interface StagingInspectorProps {
  actor: AdminActorIdentity;
  item: DurableIngestionStagingItem;
  rawRecord?: DurableRawRecordDocument | null;
  rawRecordsAvailable?: boolean;
  evidenceAssessment?: PersistedVerificationAssessment | null;
  isSubmitting: boolean;
  onSubmitDecision: (params: {
    stagingId: string;
    decision: 'approve_and_publish' | 'reject';
    reason: string;
    verificationStatus: 'officially_verified' | 'verified_third_party';
    verificationMethod: string;
    verificationNotes: string;
    expectedUpdatedAt?: string | null;
    expectedMaterialChangeHash?: string | null;
  }) => Promise<void>;
}

export function AdminModerationStagingInspector({
  actor,
  item,
  rawRecord,
  rawRecordsAvailable = true,
  evidenceAssessment = null,
  isSubmitting,
  onSubmitDecision,
}: StagingInspectorProps) {
  const [reason, setReason] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<
    '' | 'officially_verified' | 'verified_third_party'
  >('');
  const [verificationMethod, setVerificationMethod] = useState('');
  const [verificationNotes, setVerificationNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const canModerate = hasAdminPermission(actor.role, 'approve_reject_opportunity');
  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');
  const urlCheck = useMemo(
    () => validateSafeExternalUrlForCheck(item.proposedOpportunity.officialUrl || item.canonicalUrl),
    [item.proposedOpportunity.officialUrl, item.canonicalUrl]
  );

  const handleAction = async (decision: 'approve_and_publish' | 'reject') => {
    setLocalError(null);
    if (decision === 'reject') {
      if (reason.trim().length < 5) {
        setLocalError('Provide a clear rejection reason (minimum 5 characters).');
        return;
      }
      await onSubmitDecision({
        stagingId: item.id,
        decision,
        reason: reason.trim(),
        verificationStatus: 'officially_verified',
        verificationMethod: verificationMethod.trim(),
        verificationNotes: verificationNotes.trim(),
        expectedUpdatedAt: item.updatedAt,
        expectedMaterialChangeHash: item.materialChangeHash || null,
      });
      return;
    }

    if (!rawRecordsAvailable) {
      setLocalError(
        'Raw source evidence is currently unavailable. Refresh until raw records load before approving publication.'
      );
      return;
    }
    if (
      verificationStatus !== 'officially_verified' &&
      verificationStatus !== 'verified_third_party'
    ) {
      setLocalError(
        'Select an explicit verification classification ("Officially Verified" or "Verified Third-Party Source") before publishing.'
      );
      return;
    }
    if (verificationMethod.trim().length < 3) {
      setLocalError(
        'Enter the specific verification method used (minimum 3 characters, e.g. official careers portal inspection).'
      );
      return;
    }
    if (verificationNotes.trim().length < 5) {
      setLocalError(
        'Record concrete verification evidence notes (minimum 5 characters) before publishing staged records.'
      );
      return;
    }

    await onSubmitDecision({
      stagingId: item.id,
      decision,
      reason: reason.trim() || verificationNotes.trim(),
      verificationStatus,
      verificationMethod: verificationMethod.trim(),
      verificationNotes: verificationNotes.trim(),
      expectedUpdatedAt: item.updatedAt,
      expectedMaterialChangeHash: item.materialChangeHash || null,
    });
  };

  const prop = item.proposedOpportunity;

  return (
    <div className={styles.reviewStage} data-testid="moderation-staging-inspector">
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{prop.title}</h2>
            <p className={styles.panelSub}>
              {prop.organization} · Source: <strong>{item.sourceName}</strong> ({item.connectorType})
              · Proposal: <strong>{item.proposalKind.replace(/_/g, ' ')}</strong> · Status:{' '}
              <strong>{item.status.replace(/_/g, ' ')}</strong>
            </p>
          </div>
          {urlCheck.safe && (prop.officialUrl || item.canonicalUrl) && (
            <a
              href={prop.officialUrl || item.canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryBtn}
            >
              Inspect source URL
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>

        <div className={styles.calloutInfo}>
          <ShieldCheck size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          <span>
            Governed ingestion records remain private until an authorized human moderator verifies
            source authenticity. Automated extraction and HTTP 200 checks never establish official
            authenticity on their own.
          </span>
        </div>

        {item.proposalKind === 'material_change_proposal' && (
          <div className={styles.calloutInfo} role="status">
            <ShieldAlert size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Material Change Proposal (Updates Existing Listing):</strong> Approving and
              publishing updates existing canonical record{' '}
              <strong>{item.targetOpportunityId || 'linked target'}</strong> in place without
              creating a duplicate listing.
            </div>
          </div>
        )}

        {(item.enrichmentStatus === 'incomplete_title_summary_only' ||
          item.proposedOpportunity.enrichmentStatus === 'incomplete_title_summary_only') && (
          <div className={styles.calloutWarn} role="status">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Incomplete Enrichment (Title/Summary Only):</strong> Full job description and
              eligibility text have not been fetched yet. Run another bounded ingestion pass before
              publishing.
            </div>
          </div>
        )}

        {item.qualityReport.blockingIssues.length > 0 && (
          <div className={styles.calloutWarn} role="status">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Blocking quality checks ({item.qualityReport.blockingIssues.length}):</strong>{' '}
              {item.qualityReport.blockingIssues.join(' · ')}
            </div>
          </div>
        )}

        {item.proposalKind !== 'material_change_proposal' &&
          item.validation.duplicateMatchType !== 'none' && (
            <div className={styles.calloutWarn} role="status">
              <ShieldAlert size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
              <div>
                <strong>Duplicate signal detected:</strong>{' '}
                {item.validation.duplicateMatchType.replace(/_/g, ' ')} (
                {Math.round(item.validation.duplicateSimilarityScore * 100)}% similarity
                {item.validation.matchedOpportunityId
                  ? `, matched stable ID ${item.validation.matchedOpportunityId}`
                  : ''}
                ).
              </div>
            </div>
          )}
      </section>

      <div className={styles.sideBySide}>
        {/* Left: Material Changes + Extracted Raw Evidence + Provenance */}
        <div className="flex flex-col gap-4 min-w-0">
          {item.materialChanges.length > 0 && (
            <section className={styles.panel}>
              <div>
                <h3 className={styles.panelTitle}>
                  Material Changes Detected ({item.materialChanges.length})
                </h3>
                <p className={styles.panelSub}>
                  Target stable opportunity ID: {item.targetOpportunityId || 'New listing'}
                </p>
              </div>
              <div className={styles.diffList}>
                {item.materialChanges.map((change, idx) => (
                  <div key={`${change.field}-${idx}`} className={styles.diffRow}>
                    <div className="flex items-center justify-between gap-2">
                      <strong>{change.field}</strong>
                      <span
                        className={
                          change.severity === 'critical'
                            ? styles.sevCritical
                            : change.severity === 'high'
                              ? styles.sevHigh
                              : styles.sevMedium
                        }
                      >
                        {change.severity}
                      </span>
                    </div>
                    <div className={styles.diffValues}>
                      <span className={styles.diffPrev}>
                        {change.previousValue || 'Not previously recorded'}
                      </span>
                      <span className={styles.diffNext}>
                        {change.proposedValue || 'Cleared / blank'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Recorded Extracted Evidence &amp; Provenance</h3>
            <div className={styles.evidenceGrid}>
              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>Source Provenance</h4>
                  <span className={styles.evidenceStatusOk}>Recorded</span>
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>Source Category:</strong> {item.provenance.sourceCategory}
                  </li>
                  <li className={styles.factRow}>
                    <strong>First Discovered:</strong> {item.provenance.firstDiscoveredAt}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Last Seen:</strong> {item.provenance.lastSeenAt}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Content Hash:</strong> {item.contentHashSha256.slice(0, 16)}...
                  </li>
                  <li className={styles.factRow}>
                    <strong>Extraction Mode:</strong>{' '}
                    {item.provenance.geminiAssisted
                      ? 'Structured extraction with AI assist'
                      : 'Deterministic parser'}
                  </li>
                </ul>
              </article>

              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>Quality &amp; Link Diagnostics</h4>
                  <span
                    className={
                      item.qualityReport.blockingIssues.length === 0
                        ? styles.evidenceStatusOk
                        : styles.evidenceStatusMissing
                    }
                  >
                    Score {item.qualityReport.overallScore}
                  </span>
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>Quality Tier:</strong> {item.qualityReport.qualityTier}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Audience Relevance:</strong>{' '}
                    {item.audienceRelevance?.audienceRelevance ||
                      item.audienceRelevance?.category ||
                      'unknown'}{' '}
                    (
                    {Math.round((item.audienceRelevance?.relevanceConfidence ?? 0) * 100)}%
                    confidence)
                  </li>
                  <li className={styles.factRow}>
                    <strong>Enrichment Status:</strong>{' '}
                    {item.enrichmentStatus || prop.enrichmentStatus || 'complete'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Availability Status:</strong>{' '}
                    {prop.availabilityStatus || 'Not classified'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Schema Valid:</strong> {item.validation.schemaValid ? 'Yes' : 'No'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Link Status:</strong> {item.validation.linkVerificationStatus}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Warnings:</strong>{' '}
                    {item.qualityReport.warningIssues.length > 0
                      ? item.qualityReport.warningIssues.join(', ')
                      : 'None'}
                  </li>
                </ul>
              </article>
            </div>

            {rawRecord ? (
              <div className={styles.timelineRow}>
                <strong>Captured Raw Source Snippet</strong>
                <p className={styles.panelSub}>
                  {rawRecord.minimalSnippetText ||
                    rawRecord.rawDescription ||
                    rawRecord.rawTitle}
                </p>
                <span className="text-xs opacity-75">
                  Observed {rawRecord.observationCount} time(s) · Raw deadline:{' '}
                  {rawRecord.rawDeadlineText || 'Not extracted'} · Raw eligibility:{' '}
                  {rawRecord.rawEligibilityText || 'Not extracted'}
                </span>
              </div>
            ) : (
              <p className={styles.panelSub}>
                No separate raw capture snippet is attached to this staging item.
              </p>
            )}
          </section>

          {evidenceAssessment && (
            <section className={styles.panel} aria-label="Automated evidence verification audit">
              <div className={styles.panelHeader}>
                <div>
                  <h3 className={styles.panelTitle}>
                    Automated Evidence Verification (10-Point Audit)
                  </h3>
                  <p className={styles.panelSub}>
                    Readiness: <strong>{formatVerificationReadinessLabel(evidenceAssessment.readiness)}</strong> ·{' '}
                    Freshness: <strong>{formatFreshnessStatusLabel(evidenceAssessment.freshnessStatus)}</strong> ·{' '}
                    Schema v{evidenceAssessment.version}
                  </p>
                </div>
              </div>
              <p className={styles.panelSub}>
                Assessed separately from quality score ({item.qualityReport.overallScore}). Captured:{' '}
                {evidenceAssessment.evidenceCapturedAt || 'Not recorded'} · Live verified:{' '}
                {evidenceAssessment.verifiedAt || 'Not live verified yet'}.
              </p>
              {evidenceAssessment.blockingConflicts.length > 0 && (
                <div className={styles.calloutWarn} role="status">
                  <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                  <div>
                    <strong>Blocking conflicts:</strong>{' '}
                    {evidenceAssessment.blockingConflicts.join(' · ')}
                  </div>
                </div>
              )}
              {evidenceAssessment.missingEvidence.length > 0 && (
                <div className={styles.calloutInfo} role="status">
                  <ShieldAlert size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                  <div>
                    <strong>Missing evidence:</strong>{' '}
                    {evidenceAssessment.missingEvidence.join(' · ')}
                  </div>
                </div>
              )}
              <ul className={styles.factList}>
                {evidenceAssessment.checks.map((check) => (
                  <li key={check.id} className={styles.factRow}>
                    <strong>{check.label}</strong> ({check.mandatory ? 'Mandatory' : 'Optional'}):{' '}
                    {formatEvidenceCriterionResultLabel(check.result)}
                    {check.reason ? ` (${check.reason})` : ''}
                    {check.evidenceRefs.length > 0
                      ? ` [Ref: ${check.evidenceRefs.slice(0, 2).join(', ')}]`
                      : ''}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right: Sanitized Proposed Preview + Authorized Staging Decision */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.studentPreviewBox}>
            <span className={styles.previewLabel}>Proposed Student-Facing Record</span>
            <div>
              <h3 className={styles.previewTitle}>{prop.title}</h3>
              <p className={styles.previewOrg}>
                {prop.organization} · {prop.category} · {prop.location || 'Unspecified'} (
                {prop.workMode})
              </p>
            </div>
            <p className={styles.previewSummary}>{prop.summary}</p>
            <div className={styles.previewMetaGrid}>
              <div>
                <strong>Deadline</strong>
                {prop.deadline || 'Missing'} ({prop.deadlineType})
              </div>
              <div>
                <strong>Compensation</strong>
                {prop.compensation || 'Not disclosed'}
              </div>
              <div>
                <strong>Application Fee</strong>
                {prop.applicationFee || 'Not specified'}
              </div>
              <div>
                <strong>Assessment Date</strong>
                {prop.assessmentDate || 'Not announced'}
              </div>
              <div>
                <strong>Eligibility</strong>
                {prop.eligibilitySummary || 'Not specified'}
              </div>
              <div>
                <strong>Degrees</strong>
                {prop.eligibleDegrees?.join(', ') || 'Not specified'}
              </div>
            </div>
          </section>

          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Staging Review Decision</h3>
            {item.status !== 'pending_review' && (
              <div className={styles.calloutInfo}>
                <History size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Reviewed as <strong>{item.status.replace(/_/g, ' ')}</strong>
                  {item.reviewedByEmail ? ` by ${item.reviewedByEmail}` : ''}
                  {item.reviewDecisionReason ? ` · ${item.reviewDecisionReason}` : ''}
                </span>
              </div>
            )}

            {localError && (
              <div className={styles.calloutWarn} role="alert">
                <span>{localError}</span>
              </div>
            )}

            {!rawRecordsAvailable && (
              <div className={styles.calloutWarn} role="status">
                <span>
                  Raw source capture evidence failed to load. Rejections remain enabled, while
                  publication approvals are disabled until raw evidence is available.
                </span>
              </div>
            )}

            {!canModerate ? (
              <div className={styles.calloutInfo}>
                <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Read-only role ({ADMIN_ROLE_LABELS[actor.role]}): Cannot approve or reject staged
                  ingestion records.
                </span>
              </div>
            ) : item.status === 'pending_review' ? (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="stg-verif-status" className={styles.fieldLabel}>
                    Verification Classification (Required)
                  </label>
                  <select
                    id="stg-verif-status"
                    className={styles.select}
                    value={verificationStatus}
                    onChange={(e) =>
                      setVerificationStatus(
                        e.target.value as '' | 'officially_verified' | 'verified_third_party'
                      )
                    }
                  >
                    <option value="">Select verification classification...</option>
                    <option value="officially_verified">Officially Verified</option>
                    <option value="verified_third_party">Verified Third-Party Source</option>
                  </select>
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="stg-verif-method" className={styles.fieldLabel}>
                    Verification Method (Required)
                  </label>
                  <input
                    id="stg-verif-method"
                    className={styles.input}
                    value={verificationMethod}
                    placeholder="e.g. Verified official ATS / portal announcement directly"
                    onChange={(e) => setVerificationMethod(e.target.value)}
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="stg-verif-notes" className={styles.fieldLabel}>
                    Verification Evidence Notes (Required to Publish)
                  </label>
                  <textarea
                    id="stg-verif-notes"
                    className={styles.textarea}
                    value={verificationNotes}
                    onChange={(e) => setVerificationNotes(e.target.value)}
                    placeholder="Record the official domain and listing verification performed."
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="stg-reason" className={styles.fieldLabel}>
                    Decision / Rejection Reason
                  </label>
                  <input
                    id="stg-reason"
                    className={styles.input}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Mandatory when rejecting or explaining material-change approval."
                  />
                </div>

                <div className={styles.decisionActions}>
                  {canPublish && (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isSubmitting || !rawRecordsAvailable}
                      onClick={() => void handleAction('approve_and_publish')}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {isSubmitting ? 'Publishing...' : 'Approve & Publish'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={isSubmitting}
                    onClick={() => void handleAction('reject')}
                  >
                    <XCircle size={14} aria-hidden="true" />
                    Reject Staged Item
                  </button>
                </div>
              </>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. ORGANIZATION VERIFICATION INSPECTOR
   ============================================================================ */

interface OrganizationInspectorProps {
  actor: AdminActorIdentity;
  organization: OrganizationAccount;
  auditLogs: AdminAuditEvent[];
  isSubmitting: boolean;
  onSubmitDecision: (params: {
    organizationId: string;
    decision: AdminOrgVerificationDecision;
    reason: string;
    internalReviewerNotes: string;
  }) => Promise<void>;
}

export function AdminModerationOrganizationInspector({
  actor,
  organization,
  auditLogs,
  isSubmitting,
  onSubmitDecision,
}: OrganizationInspectorProps) {
  const [reason, setReason] = useState(organization.verificationDecisionReason || '');
  const [internalNotes, setInternalNotes] = useState(organization.internalReviewerNotes || '');
  const [localError, setLocalError] = useState<string | null>(null);

  const evidence = useMemo(
    () => evaluateOrganizationVerificationEvidence(organization, auditLogs),
    [organization, auditLogs]
  );

  const canModerate = hasAdminPermission(actor.role, 'approve_reject_opportunity');

  const triggerDecision = async (decision: AdminOrgVerificationDecision) => {
    setLocalError(null);
    if (
      (decision === 'request_more_info' || decision === 'reject' || decision === 'suspend') &&
      reason.trim().length < 5
    ) {
      setLocalError(
        'Provide a clear explanation (minimum 5 characters) when requesting more info, rejecting, or suspending.'
      );
      return;
    }
    await onSubmitDecision({
      organizationId: organization.id,
      decision,
      reason: reason.trim(),
      internalReviewerNotes: internalNotes.trim(),
    });
  };

  return (
    <div className={styles.reviewStage} data-testid="moderation-organization-inspector">
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{organization.displayName}</h2>
            <p className={styles.panelSub}>
              Legal Name: <strong>{organization.legalName}</strong> · Type:{' '}
              <strong>{organization.organizationType}</strong> · Verification:{' '}
              <strong>{organization.verificationStatus}</strong> · Status:{' '}
              <strong>{organization.organizationStatus}</strong>
            </p>
          </div>
          {evidence.websiteUrlSafe && organization.officialWebsite && (
            <a
              href={organization.officialWebsite}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryBtn}
            >
              Visit official domain
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Truthful Private Document Capability Disclosure */}
        <div className={styles.calloutInfo} role="status">
          <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          <div>
            <strong>Private Document Storage Capability: Unavailable by Design.</strong>{' '}
            {evidence.privateDocumentCapabilityNote}
          </div>
        </div>

        {evidence.gaps.length > 0 && (
          <div className={styles.calloutWarn} role="status">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Evidence items requiring attention ({evidence.gaps.length}):</strong>{' '}
              {evidence.gaps.join(' · ')}
            </div>
          </div>
        )}
      </section>

      <div className={styles.sideBySide}>
        {/* Left: Authoritative Org-Type Requirements + Domain Alignment + Private Authority */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>
              Authoritative Evidence Requirements ({evidence.requirementSpec.organizationType})
            </h3>
            <div className={styles.evidenceGrid}>
              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>Official Domain &amp; Email Check</h4>
                  <span
                    className={
                      evidence.websiteUrlSafe &&
                      evidence.contactDomainAligned &&
                      evidence.representativeDomainAligned
                        ? styles.evidenceStatusOk
                        : styles.evidenceStatusMissing
                    }
                  >
                    {evidence.contactDomainAligned && evidence.representativeDomainAligned
                      ? 'Aligned'
                      : 'Mismatch'}
                  </span>
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>Expected Pattern:</strong> {evidence.requirementSpec.expectedDomainHint}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Official Website:</strong> {organization.officialWebsite || 'Missing'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Contact Email Domain:</strong>{' '}
                    {evidence.contactEmailDomain || 'Missing'} (
                    {evidence.contactDomainAligned ? 'matches domain' : 'differs from website'})
                  </li>
                  <li className={styles.factRow}>
                    <strong>Representative Email Domain:</strong>{' '}
                    {evidence.representativeEmailDomain || 'Missing'} (
                    {evidence.representativeDomainAligned
                      ? 'matches domain'
                      : 'differs from website'}
                    )
                  </li>
                </ul>
              </article>

              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>
                    Registration &amp; Authority (Private Internal View)
                  </h4>
                  <span
                    className={
                      evidence.authorityProofProvided &&
                      (!evidence.requirementSpec.registrationRequired ||
                        evidence.registrationProvided)
                        ? styles.evidenceStatusOk
                        : styles.evidenceStatusCheck
                    }
                  >
                    Internal Only
                  </span>
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>{evidence.requirementSpec.registrationLabel}:</strong>{' '}
                    {organization.registrationIdentifier || 'Not provided'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Representative:</strong> {organization.representativeName || 'Missing'}{' '}
                    ({organization.representativeDesignation || 'Designation missing'})
                  </li>
                  <li className={styles.factRow}>
                    <strong>Representative Email:</strong>{' '}
                    {organization.representativeWorkEmail || 'Missing'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Representative Phone:</strong>{' '}
                    {organization.representativePhone || 'Not provided'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Authority Proof Summary:</strong>{' '}
                    {organization.authorityProofSummary || 'Not provided'}
                  </li>
                </ul>
                <p className={styles.warningNote}>
                  Private representative contact details, registration IDs, and internal reviewer
                  notes are never exposed on public organization pages.
                </p>
              </article>
            </div>

            <div className={styles.timelineRow}>
              <strong>Supporting References &amp; Organization Notes</strong>
              <p className={styles.panelSub}>
                <strong>References:</strong> {organization.supportingReferences || 'None recorded'}
              </p>
              <p className={styles.panelSub}>
                <strong>Notes from Organization:</strong>{' '}
                {organization.verificationNotesFromOrg || 'None provided'}
              </p>
            </div>
          </section>

          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Recorded Moderator Decisions</h3>
            {evidence.recordedDecisionHistory.length === 0 ? (
              <p className={styles.panelSub}>
                No prior verification decisions are recorded for this organization.
              </p>
            ) : (
              <div className={styles.timelineList}>
                {evidence.recordedDecisionHistory.map((item, idx) => (
                  <div key={`${item.timestamp}-${idx}`} className={styles.timelineRow}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{item.action}</strong>
                      <span className="text-[11px] opacity-75">
                        {item.timestamp ? item.timestamp.slice(0, 19).replace('T', ' ') : ''}
                      </span>
                    </div>
                    <span className="text-xs opacity-85">
                      {item.actor} · {item.stateTransition} · {item.reason}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Public Identity Snapshot + Verification Decision Controls */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.studentPreviewBox}>
            <span className={styles.previewLabel}>Public Profile Identity Preview</span>
            <div className="flex items-center gap-2">
              <Building2 size={18} aria-hidden="true" />
              <h3 className={styles.previewTitle}>{organization.displayName}</h3>
            </div>
            <p className={styles.previewOrg}>
              {organization.organizationType} · {organization.city}, {organization.stateRegion},{' '}
              {organization.country}
            </p>
            <p className={styles.previewSummary}>{organization.description}</p>
            <div className={styles.previewMetaGrid}>
              <div>
                <strong>Public Slug</strong>
                /organizations/{organization.slug}
              </div>
              <div>
                <strong>Public Contact</strong>
                {organization.publicContactInfo || organization.officialContactEmail}
              </div>
            </div>
          </section>

          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Verification Decision Controls</h3>

            {localError && (
              <div className={styles.calloutWarn} role="alert">
                <span>{localError}</span>
              </div>
            )}

            {!canModerate ? (
              <div className={styles.calloutInfo}>
                <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Read-only role ({ADMIN_ROLE_LABELS[actor.role]}): You can inspect verification
                  evidence, but cannot record organization verification decisions.
                </span>
              </div>
            ) : (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="org-dec-reason" className={styles.fieldLabel}>
                    Decision Reason (Visible to Organization Members)
                  </label>
                  <textarea
                    id="org-dec-reason"
                    className={styles.textarea}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain clearly what evidence was confirmed or what follow-up is required."
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="org-internal-notes" className={styles.fieldLabel}>
                    Private Internal Reviewer Notes (Admin-Only, Never Public)
                  </label>
                  <textarea
                    id="org-internal-notes"
                    className={styles.textarea}
                    value={internalNotes}
                    onChange={(e) => setInternalNotes(e.target.value)}
                    placeholder="Optional internal trust-and-safety verification notes."
                  />
                </div>

                <div className={styles.decisionActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('under_review')}
                  >
                    Mark Under Review
                  </button>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('approve_verified')}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    {isSubmitting ? 'Saving...' : 'Approve & Verify'}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('request_more_info')}
                  >
                    Request More Info
                  </button>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('reject')}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('suspend')}
                  >
                    Suspend
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   3. CAMPAIGN APPROVAL INSPECTOR
   ============================================================================ */

interface CampaignInspectorProps {
  actor: AdminActorIdentity;
  campaign: OrganizationCampaignRecord;
  parentOrganization?: OrganizationAccount | null;
  allOpportunities: OpportunityRecord[];
  isSubmitting: boolean;
  onSubmitDecision: (params: {
    campaignId: string;
    decision: 'approve_and_publish' | 'request_changes' | 'pause' | 'reject' | 'archive';
    reason: string;
  }) => Promise<void>;
}

export function AdminModerationCampaignInspector({
  actor,
  campaign,
  parentOrganization,
  allOpportunities,
  isSubmitting,
  onSubmitDecision,
}: CampaignInspectorProps) {
  const [reason, setReason] = useState(campaign.reviewerFeedback || '');
  const [localError, setLocalError] = useState<string | null>(null);

  const canModerate = hasAdminPermission(actor.role, 'approve_reject_opportunity');
  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');
  const canArchive = hasAdminPermission(actor.role, 'archive_expire_opportunity');

  const linkedOpportunities = useMemo(
    () =>
      campaign.associatedOpportunityIds
        .map((id) => allOpportunities.find((o) => o.id === id))
        .filter((o): o is OpportunityRecord => Boolean(o)),
    [campaign.associatedOpportunityIds, allOpportunities]
  );

  const officialUrlCheck = useMemo(
    () => validateSafeExternalUrlForCheck(campaign.officialCampaignUrl || ''),
    [campaign.officialCampaignUrl]
  );

  const handleDecision = async (
    decision: 'approve_and_publish' | 'request_changes' | 'pause' | 'reject' | 'archive'
  ) => {
    setLocalError(null);
    if (
      (decision === 'request_changes' || decision === 'pause' || decision === 'reject') &&
      reason.trim().length < 5
    ) {
      setLocalError('Provide a clear moderator explanation (minimum 5 characters).');
      return;
    }
    await onSubmitDecision({
      campaignId: campaign.id,
      decision,
      reason: reason.trim(),
    });
  };

  return (
    <div className={styles.reviewStage} data-testid="moderation-campaign-inspector">
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{campaign.title}</h2>
            <p className={styles.panelSub}>
              Organization: <strong>{campaign.organizationName}</strong>
              {parentOrganization
                ? ` (${parentOrganization.verificationStatus})`
                : ''}{' '}
              · Type: <strong>{campaign.campaignType}</strong> · Status:{' '}
              <strong>{campaign.status}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {officialUrlCheck.safe && campaign.officialCampaignUrl && (
              <a
                href={campaign.officialCampaignUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.secondaryBtn}
              >
                Official campaign page
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
            {campaign.publicVisibility && (
              <Link href={`/campaigns/${campaign.slug}`} className={styles.ghostBtn}>
                View live /campaigns/{campaign.slug}
              </Link>
            )}
          </div>
        </div>

        {parentOrganization && parentOrganization.verificationStatus !== 'Verified' && (
          <div className={styles.calloutWarn} role="status">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            <span>
              Parent organization is currently{' '}
              <strong>{parentOrganization.verificationStatus}</strong>. Confirm organization
              authenticity before approving public campaign visibility.
            </span>
          </div>
        )}
      </section>

      <div className={styles.sideBySide}>
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Campaign Scope, Dates &amp; Cycles</h3>
            <p className={styles.panelSub}>{campaign.description}</p>
            <div className={styles.evidenceGrid}>
              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>Recorded Window</h4>
                  <CalendarRange size={15} aria-hidden="true" />
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>Start Date:</strong> {campaign.startDate || 'Not recorded'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>End Date:</strong> {campaign.endDate || 'Not recorded'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Recurring Program:</strong>{' '}
                    {campaign.isRecurringProgram
                      ? `Yes (${campaign.recurrenceCadence || 'Unspecified cadence'})`
                      : 'Single drive'}
                  </li>
                  <li className={styles.factRow}>
                    <strong>Public Slug:</strong> /campaigns/{campaign.slug}
                  </li>
                </ul>
              </article>

              <article className={styles.evidenceCard}>
                <div className={styles.evidenceCardHead}>
                  <h4 className={styles.evidenceTitle}>Instructions &amp; Preparation</h4>
                </div>
                <ul className={styles.factList}>
                  <li className={styles.factRow}>
                    <strong>Application Instructions:</strong>{' '}
                    {campaign.applicationInstructions || 'Not specified'}
                  </li>
                  {campaign.preparationInformation && (
                    <li className={styles.factRow}>
                      <strong>Preparation Guidance:</strong> {campaign.preparationInformation}
                    </li>
                  )}
                </ul>
              </article>
            </div>

            {campaign.programCycles && campaign.programCycles.length > 0 && (
              <div className={styles.timelineList}>
                <strong className="text-xs">Recorded Application Cycles</strong>
                {campaign.programCycles.map((cycle) => (
                  <div key={cycle.id} className={styles.timelineRow}>
                    <strong>{cycle.cycleLabel}</strong>
                    <span className="text-xs opacity-85">
                      Opens: {cycle.openingDate} · Closes: {cycle.closingDate}
                      {cycle.preparationNotes ? ` · ${cycle.preparationNotes}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>
              Linked Opportunities ({linkedOpportunities.length} resolved of{' '}
              {campaign.associatedOpportunityIds.length})
            </h3>
            {linkedOpportunities.length === 0 ? (
              <p className={styles.panelSub}>
                No published or active catalogue opportunities are linked to this campaign yet.
              </p>
            ) : (
              <div className={styles.timelineList}>
                {linkedOpportunities.map((opp) => (
                  <div key={opp.id} className={styles.timelineRow}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{opp.title}</strong>
                      <span className="text-xs font-semibold">{opp.status}</span>
                    </div>
                    <span className="text-xs opacity-80">
                      {opp.organization} · Deadline: {opp.deadline || 'Unspecified'} · Stable ID:{' '}
                      {opp.id}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Campaign Approval Controls</h3>

            {localError && (
              <div className={styles.calloutWarn} role="alert">
                <span>{localError}</span>
              </div>
            )}

            {!canModerate ? (
              <div className={styles.calloutInfo}>
                <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Read-only role ({ADMIN_ROLE_LABELS[actor.role]}): Cannot modify campaign approval
                  state.
                </span>
              </div>
            ) : (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="camp-mod-reason" className={styles.fieldLabel}>
                    Moderator Feedback / Decision Reason
                  </label>
                  <textarea
                    id="camp-mod-reason"
                    className={styles.textarea}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Provide feedback for the organization when requesting changes, pausing, or rejecting."
                  />
                </div>

                <div className={styles.decisionActions}>
                  {canPublish && (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isSubmitting}
                      onClick={() => void handleDecision('approve_and_publish')}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {isSubmitting ? 'Saving...' : 'Approve & Publish'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void handleDecision('request_changes')}
                  >
                    Request Changes
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void handleDecision('pause')}
                  >
                    <PauseCircle size={14} aria-hidden="true" />
                    Pause
                  </button>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={isSubmitting}
                    onClick={() => void handleDecision('reject')}
                  >
                    Reject
                  </button>
                  {canArchive && (
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      disabled={isSubmitting}
                      onClick={() => void handleDecision('archive')}
                    >
                      <Archive size={14} aria-hidden="true" />
                      Archive
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   4. STUDENT REPORT INSPECTOR
   ============================================================================ */

interface ReportInspectorProps {
  actor: AdminActorIdentity;
  report: IssueReportRecord;
  linkedOpportunity?: OpportunityRecord | null;
  isSubmitting: boolean;
  onOpenOpportunityInInbox: (opportunityId: string) => void;
  onResolveReport: (params: {
    reportId: string;
    resolution: 'resolved' | 'dismissed';
    reason: string;
  }) => Promise<void>;
}

export function AdminModerationReportInspector({
  actor,
  report,
  linkedOpportunity,
  isSubmitting,
  onOpenOpportunityInInbox,
  onResolveReport,
}: ReportInspectorProps) {
  const [reason, setReason] = useState(report.resolutionNotes || '');
  const [localError, setLocalError] = useState<string | null>(null);

  const canManageFlags = hasAdminPermission(actor.role, 'manage_moderation_flags');
  const oppUrlCheck = useMemo(
    () => validateSafeExternalUrlForCheck(linkedOpportunity?.officialUrl || ''),
    [linkedOpportunity?.officialUrl]
  );

  const handleResolve = async (resolution: 'resolved' | 'dismissed') => {
    setLocalError(null);
    if (reason.trim().length < 5) {
      setLocalError(
        'Provide an explicit verification and resolution explanation (minimum 5 characters).'
      );
      return;
    }
    await onResolveReport({
      reportId: report.id,
      resolution,
      reason: reason.trim(),
    });
  };

  return (
    <div className={styles.reviewStage} data-testid="moderation-report-inspector">
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{report.opportunityTitle}</h2>
            <p className={styles.panelSub}>
              Report Reason: <strong>{report.reason}</strong> · Status:{' '}
              <strong>{report.status}</strong> · Reported:{' '}
              <strong>{report.createdAt || 'Timestamp unavailable'}</strong>
            </p>
          </div>
          {linkedOpportunity && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => onOpenOpportunityInInbox(linkedOpportunity.id)}
            >
              Inspect linked opportunity
            </button>
          )}
        </div>

        <div className={styles.calloutWarn}>
          <Flag size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          <div>
            <strong>Student Report Details:</strong>{' '}
            {report.details || 'No additional description submitted by the reporter.'}
          </div>
        </div>
      </section>

      <div className={styles.sideBySide}>
        <section className={styles.studentPreviewBox}>
          <span className={styles.previewLabel}>Linked Catalogue Listing</span>
          {linkedOpportunity ? (
            <>
              <div>
                <h3 className={styles.previewTitle}>{linkedOpportunity.title}</h3>
                <p className={styles.previewOrg}>
                  {linkedOpportunity.organization} · {linkedOpportunity.category} · Status:{' '}
                  {linkedOpportunity.status}
                </p>
              </div>
              <p className={styles.previewSummary}>{linkedOpportunity.summary}</p>
              <div className={styles.previewMetaGrid}>
                <div>
                  <strong>Deadline</strong>
                  {linkedOpportunity.deadline || 'Unspecified'}
                </div>
                <div>
                  <strong>Application Fee</strong>
                  {linkedOpportunity.applicationFee || 'Not specified'}
                </div>
                <div>
                  <strong>Verification</strong>
                  {linkedOpportunity.verificationStatus}
                </div>
                <div>
                  <strong>Stable ID</strong>
                  {linkedOpportunity.id}
                </div>
              </div>
              {oppUrlCheck.safe && linkedOpportunity.officialUrl && (
                <a
                  href={linkedOpportunity.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.ghostBtn}
                >
                  Verify official listing link
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
            </>
          ) : (
            <p className={styles.panelSub}>
              Linked opportunity ID ({report.opportunityId || 'none'}) is no longer active in the
              catalogue.
            </p>
          )}
        </section>

        <section className={styles.panel}>
          <h3 className={styles.panelTitle}>Report Resolution Controls</h3>

          {localError && (
            <div className={styles.calloutWarn} role="alert">
              <span>{localError}</span>
            </div>
          )}

          {!canManageFlags ? (
            <div className={styles.calloutInfo}>
              <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
              <span>
                Read-only role ({ADMIN_ROLE_LABELS[actor.role]}): Cannot resolve or dismiss student
                reports.
              </span>
            </div>
          ) : (
            <>
              <div className={styles.fieldGroup}>
                <label htmlFor="report-res-note" className={styles.fieldLabel}>
                  Moderator Investigation &amp; Resolution Note (Mandatory, min 5 chars)
                </label>
                <textarea
                  id="report-res-note"
                  className={styles.textarea}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Document what was checked on the official source and what corrective action was taken."
                />
              </div>

              <div className={styles.decisionActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isSubmitting}
                  onClick={() => void handleResolve('resolved')}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {isSubmitting ? 'Saving...' : 'Resolve Report'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isSubmitting}
                  onClick={() => void handleResolve('dismissed')}
                >
                  Dismiss Report
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
