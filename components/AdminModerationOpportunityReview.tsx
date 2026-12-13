'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ExternalLink,
  History,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import {
  ADMIN_ROLE_LABELS,
  DEFAULT_MODERATION_CHECKLIST,
  MODERATION_CHECKLIST_ITEMS,
  evaluateChecklistReadiness,
  hasAdminPermission,
  type AdminActorIdentity,
  type AdminAuditEvent,
  type ChecklistItemResult,
  type ModerationChecklistState,
} from '@/lib/admin/admin-engine';
import { publicCatalogueRecord } from '@/lib/catalogue/records';
import { buildOpportunityEvidenceAudit } from '@/lib/admin/moderation-hub';
import type { DurableRawRecordDocument } from '@/lib/ingestion/durable-firestore-store';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type { OrganizationOpportunitySubmission } from '@/lib/organizations/organization-engine';
import styles from './AdminD06ModerationHub.module.css';

interface AdminModerationOpportunityReviewProps {
  actor: AdminActorIdentity;
  opportunity: OpportunityRecord;
  allOpportunities: OpportunityRecord[];
  auditLogs: AdminAuditEvent[];
  linkedSubmission?: OrganizationOpportunitySubmission | null;
  linkedRawRecord?: DurableRawRecordDocument | null;
  preventSelfApproval: boolean;
  isSubmitting: boolean;
  onSubmitDecision: (params: {
    opportunityId: string;
    decision: 'approve' | 'approve_and_publish' | 'request_changes' | 'reject' | 'archive';
    reason: string;
    reviewNotes: string;
    verificationStatus: OpportunityRecord['verificationStatus'];
    verificationMethod: string;
  }) => Promise<void>;
}

export default function AdminModerationOpportunityReview({
  actor,
  opportunity,
  allOpportunities,
  auditLogs,
  linkedSubmission,
  linkedRawRecord,
  preventSelfApproval,
  isSubmitting,
  onSubmitDecision,
}: AdminModerationOpportunityReviewProps) {
  const [checklist, setChecklist] = useState<ModerationChecklistState>(
    DEFAULT_MODERATION_CHECKLIST
  );
  const [reason, setReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState(opportunity.verificationNotes || '');
  const [verificationStatus, setVerificationStatus] = useState<
    OpportunityRecord['verificationStatus']
  >(
    opportunity.verificationStatus === 'officially_verified' ||
      opportunity.verificationStatus === 'verified_third_party'
      ? opportunity.verificationStatus
      : 'officially_verified'
  );
  const [verificationMethod, setVerificationMethod] = useState(
    'Manual official source & eligibility check'
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const audit = useMemo(
    () =>
      buildOpportunityEvidenceAudit({
        opportunity,
        allOpportunities,
        auditLogs,
        linkedSubmission,
        linkedRawRecord,
      }),
    [opportunity, allOpportunities, auditLogs, linkedSubmission, linkedRawRecord]
  );

  const sanitizedPreview = useMemo(() => publicCatalogueRecord(opportunity), [opportunity]);
  const readiness = useMemo(() => evaluateChecklistReadiness(checklist), [checklist]);

  const canModerate = hasAdminPermission(actor.role, 'approve_reject_opportunity');
  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');
  const canArchive = hasAdminPermission(actor.role, 'archive_expire_opportunity');

  const isSelfSubmissionBlocked =
    preventSelfApproval &&
    opportunity.createdBy === actor.uid &&
    (actor.role === 'moderator' || opportunity.status === 'pending_review');

  const setCheckItem = (key: keyof ModerationChecklistState, val: ChecklistItemResult) => {
    setChecklist((prev) => ({ ...prev, [key]: val }));
  };

  const triggerDecision = async (
    decision: 'approve' | 'approve_and_publish' | 'request_changes' | 'reject' | 'archive'
  ) => {
    setLocalError(null);
    if ((decision === 'approve' || decision === 'approve_and_publish') && readiness.needsAttentionCount > 0) {
      setLocalError(
        'Resolve checklist items marked "Needs attention" before approving or publishing.'
      );
      return;
    }
    if ((decision === 'request_changes' || decision === 'reject') && reason.trim().length < 5) {
      setLocalError(
        'Provide a clear decision reason (minimum 5 characters) when requesting changes or rejecting.'
      );
      return;
    }
    if (
      decision === 'approve_and_publish' &&
      reviewNotes.trim().length < 5 &&
      !opportunity.verificationNotes?.trim()
    ) {
      setLocalError(
        'Record concrete verification evidence notes (at least 5 characters) before publishing.'
      );
      return;
    }

    await onSubmitDecision({
      opportunityId: opportunity.id,
      decision,
      reason: reason.trim(),
      reviewNotes: reviewNotes.trim(),
      verificationStatus,
      verificationMethod: verificationMethod.trim(),
    });
  };

  return (
    <div className={styles.reviewStage} data-testid="moderation-opportunity-review">
      {/* Header Summary */}
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{opportunity.title}</h2>
            <p className={styles.panelSub}>
              {opportunity.organization} · {opportunity.category} · Stable ID:{' '}
              <strong>{opportunity.id}</strong> · Revision{' '}
              <strong>v{opportunity.revisionCount || 1}</strong> · Current Status:{' '}
              <strong>{opportunity.status}</strong>
            </p>
          </div>
          {audit.urlSafety.officialSafe && opportunity.officialUrl && (
            <a
              href={opportunity.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryBtn}
            >
              Inspect official source
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Missing Fields & Duplicate Alerts */}
        {audit.missingFields.length > 0 && (
          <div className={styles.calloutWarn} role="status">
            <AlertTriangle size={17} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Missing or unrecorded metadata ({audit.missingFields.length}):</strong>{' '}
              {audit.missingFields.join(', ')}. Confirm against the official notice before
              publication.
            </div>
          </div>
        )}

        {audit.duplicateCandidates.length > 0 && (
          <div className={styles.calloutWarn} role="status">
            <ShieldAlert size={17} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Potential duplicate listings detected ({audit.duplicateCandidates.length}):</strong>{' '}
              {audit.duplicateCandidates
                .slice(0, 3)
                .map((d) => `"${d.title}" (${d.organization}, ${d.status}: ${d.reason})`)
                .join(' · ')}
            </div>
          </div>
        )}

        {audit.resubmissionNotes.length > 0 && (
          <div className={styles.calloutInfo}>
            <History size={17} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              <strong>Organization resubmission response:</strong>{' '}
              {audit.resubmissionNotes[audit.resubmissionNotes.length - 1].note} (by{' '}
              {audit.resubmissionNotes[audit.resubmissionNotes.length - 1].author})
            </div>
          </div>
        )}
      </section>

      {/* Side-by-Side Workspace: 7 Structured Evidence Sections + Sanitized Student Preview */}
      <div className={styles.sideBySide}>
        {/* Left: 7 Structured Review Sections + Revision History */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.panel} aria-labelledby="mod-evidence-sections-title">
            <div>
              <h3 id="mod-evidence-sections-title" className={styles.panelTitle}>
                Evidence Inspection Across 7 Mandatory Review Areas
              </h3>
              <p className={styles.panelSub}>
                Verify every section against official announcements. HTTP 200 responses never
                establish institutional authenticity on their own.
              </p>
            </div>

            <div className={styles.evidenceGrid}>
              {audit.sections.map((section) => (
                <article key={section.id} className={styles.evidenceCard}>
                  <div className={styles.evidenceCardHead}>
                    <h4 className={styles.evidenceTitle}>{section.title}</h4>
                    <span
                      className={
                        section.status === 'verified_data'
                          ? styles.evidenceStatusOk
                          : section.status === 'needs_check'
                            ? styles.evidenceStatusCheck
                            : styles.evidenceStatusMissing
                      }
                    >
                      {section.status === 'verified_data'
                        ? 'Recorded'
                        : section.status === 'needs_check'
                          ? 'Verify'
                          : 'Missing'}
                    </span>
                  </div>
                  <ul className={styles.factList}>
                    {section.facts.map((fact) => (
                      <li key={fact.label} className={styles.factRow}>
                        <strong>{fact.label}:</strong> {fact.value}
                      </li>
                    ))}
                  </ul>
                  {section.warningNote && (
                    <p className={styles.warningNote}>{section.warningNote}</p>
                  )}
                </article>
              ))}
            </div>
          </section>

          {/* Genuine Previous Revision & Audit History */}
          <section className={styles.panel} aria-labelledby="mod-rev-history-title">
            <div>
              <h3 id="mod-rev-history-title" className={styles.panelTitle}>
                Genuine Revision &amp; Audit History
              </h3>
              <p className={styles.panelSub}>
                Authoritative server audit records for stable ID {opportunity.id}. Unavailable
                history is never fabricated.
              </p>
            </div>
            {audit.revisionHistory.length === 0 ? (
              <p className={styles.panelSub}>
                No prior moderation audit records exist for this opportunity yet.
              </p>
            ) : (
              <div className={styles.timelineList}>
                {audit.revisionHistory.map((item, idx) => (
                  <div key={`${item.timestamp}-${idx}`} className={styles.timelineRow}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{item.action}</strong>
                      <span className="text-[11px] opacity-75">
                        {item.timestamp ? item.timestamp.slice(0, 19).replace('T', ' ') : ''}
                      </span>
                    </div>
                    <span className="text-xs opacity-85">
                      {item.actor}
                      {item.summary ? ` · ${item.summary}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Sanitized Student-Facing Preview + 10-Point Checklist + Decision Controls */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className={styles.studentPreviewBox} aria-label="Sanitized student preview">
            <span className={styles.previewLabel}>
              Sanitized Student-Facing Preview (Internal Notes Stripped)
            </span>
            <div>
              <h3 className={styles.previewTitle}>{sanitizedPreview.title}</h3>
              <p className={styles.previewOrg}>
                {sanitizedPreview.organization} · {sanitizedPreview.category} ·{' '}
                {sanitizedPreview.location || 'Location unspecified'} ({sanitizedPreview.workMode})
              </p>
            </div>
            <p className={styles.previewSummary}>{sanitizedPreview.summary}</p>
            <div className={styles.previewMetaGrid}>
              <div>
                <strong>Deadline</strong>
                {sanitizedPreview.deadline || 'Not specified'} ({sanitizedPreview.deadlineType})
              </div>
              <div>
                <strong>Compensation</strong>
                {sanitizedPreview.compensation || 'Not disclosed'}
              </div>
              <div>
                <strong>Application Fee</strong>
                {sanitizedPreview.applicationFee || 'Not specified'}
              </div>
              <div>
                <strong>Official Source</strong>
                {sanitizedPreview.sourceName || 'Not specified'}
              </div>
            </div>
            {sanitizedPreview.officialUrl && audit.urlSafety.officialSafe && (
              <a
                href={sanitizedPreview.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.ghostBtn}
              >
                Preview student outbound apply link
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
          </section>

          {/* 10-Point Verification Checklist */}
          <section className={styles.panel} aria-labelledby="mod-checklist-title">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="mod-checklist-title" className={styles.panelTitle}>
                  10-Point Verification Checklist
                </h3>
                <p className={styles.panelSub}>
                  {readiness.passedOrNaCount}/{MODERATION_CHECKLIST_ITEMS.length} passed ·{' '}
                  {readiness.needsAttentionCount} needs attention
                </p>
              </div>
            </div>

            <div className={styles.checklistGrid}>
              {MODERATION_CHECKLIST_ITEMS.map((item) => {
                const state = checklist[item.key];
                return (
                  <div key={item.key} className={styles.checklistRow}>
                    <span>{item.question}</span>
                    <div className={styles.checklistToggleGroup}>
                      <button
                        type="button"
                        disabled={!canModerate}
                        onClick={() => setCheckItem(item.key, 'pass')}
                        className={`${styles.checkBtn} ${
                          state === 'pass' ? styles.checkBtnPass : ''
                        }`}
                      >
                        Pass
                      </button>
                      <button
                        type="button"
                        disabled={!canModerate}
                        onClick={() => setCheckItem(item.key, 'needs_attention')}
                        className={`${styles.checkBtn} ${
                          state === 'needs_attention' ? styles.checkBtnWarn : ''
                        }`}
                      >
                        Flag
                      </button>
                      <button
                        type="button"
                        disabled={!canModerate}
                        onClick={() => setCheckItem(item.key, 'not_applicable')}
                        className={`${styles.checkBtn} ${
                          state === 'not_applicable' ? styles.checkBtnPass : ''
                        }`}
                      >
                        N/A
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Decision Controls */}
          <section className={styles.panel} aria-labelledby="mod-decision-title">
            <h3 id="mod-decision-title" className={styles.panelTitle}>
              Authorized Moderator Decision
            </h3>

            {isSelfSubmissionBlocked && (
              <div className={styles.calloutWarn} role="alert">
                <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Self-approval protection active: You submitted this listing and cannot approve or
                  publish your own submission. Another authorized moderator must review it.
                </span>
              </div>
            )}

            {localError && (
              <div className={styles.calloutWarn} role="alert">
                <span>{localError}</span>
              </div>
            )}

            {!canModerate ? (
              <div className={styles.calloutInfo}>
                <Lock size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span>
                  Read-only role ({ADMIN_ROLE_LABELS[actor.role]}): You can inspect all evidence and
                  revision history, but cannot execute moderation transitions.
                </span>
              </div>
            ) : (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="mod-verif-status" className={styles.fieldLabel}>
                    Verification Classification (for Approval / Publication)
                  </label>
                  <select
                    id="mod-verif-status"
                    className={styles.select}
                    value={verificationStatus}
                    onChange={(e) =>
                      setVerificationStatus(
                        e.target.value as OpportunityRecord['verificationStatus']
                      )
                    }
                  >
                    <option value="officially_verified">Officially Verified (Direct Source)</option>
                    <option value="verified_third_party">Verified Third-Party Source</option>
                    <option value="needs_review">Needs Review</option>
                  </select>
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="mod-verif-method" className={styles.fieldLabel}>
                    Verification Method
                  </label>
                  <input
                    id="mod-verif-method"
                    className={styles.input}
                    value={verificationMethod}
                    onChange={(e) => setVerificationMethod(e.target.value)}
                    placeholder="e.g., Verified official career portal announcement & PDF brochure"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="mod-review-notes" className={styles.fieldLabel}>
                    Recorded Evidence &amp; Internal Reviewer Notes
                  </label>
                  <textarea
                    id="mod-review-notes"
                    className={styles.textarea}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Cite the exact official notice, circular number, or manual domain check completed."
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="mod-decision-reason" className={styles.fieldLabel}>
                    Decision Reason / Feedback (Mandatory for Request Changes or Reject)
                  </label>
                  <input
                    id="mod-decision-reason"
                    className={styles.input}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain clearly what must be corrected or why the listing is rejected."
                  />
                </div>

                <div className={styles.decisionActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting || isSelfSubmissionBlocked}
                    onClick={() => void triggerDecision('approve')}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    Approve (Hold Publish)
                  </button>

                  {canPublish && (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isSubmitting || isSelfSubmissionBlocked}
                      onClick={() => void triggerDecision('approve_and_publish')}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {isSubmitting ? 'Saving...' : 'Approve & Publish'}
                    </button>
                  )}

                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('request_changes')}
                  >
                    Request Changes
                  </button>

                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={isSubmitting}
                    onClick={() => void triggerDecision('reject')}
                  >
                    Reject Listing
                  </button>

                  {canArchive && (
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      disabled={isSubmitting}
                      onClick={() => void triggerDecision('archive')}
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
