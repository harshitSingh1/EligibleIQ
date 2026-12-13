'use client';

import React from 'react';
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  Server,
  AlertTriangle,
  History,
  Bell,
} from 'lucide-react';
import { ADMIN_ROLE_LABELS } from '@/lib/admin/admin-engine';
import {
  CATALOGUE_NUMERIC_BOUNDS,
  COMMUNICATIONS_NUMERIC_BOUNDS,
  INGESTION_NUMERIC_BOUNDS,
  type MandatoryPlatformSafeguard,
  type PlatformSettingsRevision,
  type PlatformSettingsValues,
  type RedactedInfrastructureStatus,
} from '@/lib/admin/platform-settings';
import styles from './AdminD06Settings.module.css';

interface PanelCommonProps {
  draft: PlatformSettingsValues;
  canEdit: boolean;
  onChangeDraft: (updater: (prev: PlatformSettingsValues) => PlatformSettingsValues) => void;
}

function parseIntOrFallback(raw: string, fallback: number): number {
  if (raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function CataloguePolicyPanel({
  draft,
  canEdit,
  onChangeDraft,
}: PanelCommonProps) {
  const staleTooClose =
    draft.catalogue.staleThresholdDays < draft.catalogue.freshnessDueDays + 7;

  return (
    <div className={styles.panelCard}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Catalogue &amp; Verification Policies</h2>
          <p className={styles.panelSubtitle}>
            Configure operational thresholds consumed by freshness workers, overview health metrics,
            and closing-soon deadline detection. Mandatory editorial safeguards remain enforced.
          </p>
        </div>
        <span className={styles.scopeTagEditable}>Editable Policy Bounds</span>
      </div>

      {staleTooClose && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
          <div className={styles.noticeLeft}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Stale listing threshold ({draft.catalogue.staleThresholdDays} days) must be at least
              7 days higher than verification due threshold ({draft.catalogue.freshnessDueDays} days).
            </span>
          </div>
        </div>
      )}

      <div className={styles.fieldGrid}>
        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-freshness-due" className={styles.fieldLabel}>
              {CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays.label}
            </label>
            <span className={styles.fieldBoundHint}>
              {CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays.min} to{' '}
              {CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays.max} days
            </span>
          </div>
          <p className={styles.fieldDescription}>
            Days after verification before a listing transitions to Due for verification.
          </p>
          <div className={styles.inputRow}>
            <input
              id="cfg-freshness-due"
              type="number"
              min={CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays.min}
              max={CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays.max}
              value={draft.catalogue.freshnessDueDays}
              disabled={!canEdit}
              onChange={(e) => {
                const val = parseIntOrFallback(
                  e.target.value,
                  draft.catalogue.freshnessDueDays
                );
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, freshnessDueDays: val },
                }));
              }}
              className={styles.numberInput}
            />
            <span className={styles.unitSuffix}>days</span>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-stale-days" className={styles.fieldLabel}>
              {CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays.label}
            </label>
            <span className={styles.fieldBoundHint}>
              {CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays.min} to{' '}
              {CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays.max} days
            </span>
          </div>
          <p className={styles.fieldDescription}>
            Maximum age before an unverified opportunity is marked stale in health audits.
          </p>
          <div className={styles.inputRow}>
            <input
              id="cfg-stale-days"
              type="number"
              min={CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays.min}
              max={CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays.max}
              value={draft.catalogue.staleThresholdDays}
              disabled={!canEdit}
              onChange={(e) => {
                const val = parseIntOrFallback(
                  e.target.value,
                  draft.catalogue.staleThresholdDays
                );
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, staleThresholdDays: val },
                }));
              }}
              className={styles.numberInput}
            />
            <span className={styles.unitSuffix}>days</span>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-closing-soon" className={styles.fieldLabel}>
              {CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays.label}
            </label>
            <span className={styles.fieldBoundHint}>
              {CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays.min} to{' '}
              {CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays.max} days
            </span>
          </div>
          <p className={styles.fieldDescription}>
            Window used by overview urgency queues and freshness checks to flag expiring listings.
          </p>
          <div className={styles.inputRow}>
            <input
              id="cfg-closing-soon"
              type="number"
              min={CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays.min}
              max={CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays.max}
              value={draft.catalogue.closingSoonWindowDays}
              disabled={!canEdit}
              onChange={(e) => {
                const val = parseIntOrFallback(
                  e.target.value,
                  draft.catalogue.closingSoonWindowDays
                );
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, closingSoonWindowDays: val },
                }));
              }}
              className={styles.numberInput}
            />
            <span className={styles.unitSuffix}>days</span>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-moderation-sla" className={styles.fieldLabel}>
              {CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours.label}
            </label>
            <span className={styles.fieldBoundHint}>
              {CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours.min} to{' '}
              {CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours.max} hours
            </span>
          </div>
          <p className={styles.fieldDescription}>
            Target moderation turnaround window highlighted across review queues and escalations.
          </p>
          <div className={styles.inputRow}>
            <input
              id="cfg-moderation-sla"
              type="number"
              min={CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours.min}
              max={CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours.max}
              value={draft.catalogue.moderationSlaHours}
              disabled={!canEdit}
              onChange={(e) => {
                const val = parseIntOrFallback(
                  e.target.value,
                  draft.catalogue.moderationSlaHours
                );
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, moderationSlaHours: val },
                }));
              }}
              className={styles.numberInput}
            />
            <span className={styles.unitSuffix}>hours</span>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-expiry-grace" className={styles.fieldLabel}>
              {CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays.label}
            </label>
            <span className={styles.fieldBoundHint}>
              {CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays.min} to{' '}
              {CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays.max} days
            </span>
          </div>
          <p className={styles.fieldDescription}>
            Grace window after deadline passage before routine archival follow-up.
          </p>
          <div className={styles.inputRow}>
            <input
              id="cfg-expiry-grace"
              type="number"
              min={CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays.min}
              max={CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays.max}
              value={draft.catalogue.defaultExpiryGraceDays}
              disabled={!canEdit}
              onChange={(e) => {
                const val = parseIntOrFallback(
                  e.target.value,
                  draft.catalogue.defaultExpiryGraceDays
                );
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, defaultExpiryGraceDays: val },
                }));
              }}
              className={styles.numberInput}
            />
            <span className={styles.unitSuffix}>days</span>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <div className={styles.fieldHeaderRow}>
            <label htmlFor="cfg-reverify-mode" className={styles.fieldLabel}>
              Re-verification priority order
            </label>
          </div>
          <p className={styles.fieldDescription}>
            Ordering policy applied when prioritizing listings that require fresh verification.
          </p>
          <div className={styles.inputRow}>
            <select
              id="cfg-reverify-mode"
              value={draft.catalogue.reverificationPriorityMode}
              disabled={!canEdit}
              onChange={(e) => {
                const mode = e.target.value as PlatformSettingsValues['catalogue']['reverificationPriorityMode'];
                onChangeDraft((prev) => ({
                  ...prev,
                  catalogue: { ...prev.catalogue, reverificationPriorityMode: mode },
                }));
              }}
              className={styles.selectInput}
            >
              <option value="closing_soon_first">Closing soon deadlines first</option>
              <option value="stale_oldest_first">Oldest unverified listings first</option>
              <option value="high_traffic_first">Highest student demand first</option>
            </select>
          </div>
        </div>
      </div>

      <div className={styles.toggleRowLocked}>
        <div className={styles.toggleInfo}>
          <span className={styles.toggleTitle}>
            Mandatory moderator self-approval &amp; evidence gates
          </span>
          <span className={styles.toggleDesc}>
            Authors can never approve their own listings, and verified official links plus evidence
            notes remain strictly required before publication. Locked at server policy level.
          </span>
        </div>
        <span className={styles.scopeTagLocked}>
          <Lock className="w-3.5 h-3.5" />
          <span>Enforced</span>
        </span>
      </div>
    </div>
  );
}

export function IngestionWorkerPanel({
  draft,
  canEdit,
  onChangeDraft,
  onOpenSources,
  onOpenWorkers,
}: PanelCommonProps & {
  onOpenSources?: () => void;
  onOpenWorkers?: () => void;
}) {
  return (
    <div className={styles.panelCard}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Ingestion &amp; Worker Policies</h2>
          <p className={styles.panelSubtitle}>
            Global runtime bounds consumed by durable ingestion batches, new source registrations,
            and background worker jobs. Source-specific schedules live in Source Management.
          </p>
        </div>
        <div className={styles.saveDockActions}>
          {onOpenSources && (
            <button type="button" onClick={onOpenSources} className={styles.secondaryButton}>
              <span>Source Management</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {onOpenWorkers && (
            <button type="button" onClick={onOpenWorkers} className={styles.secondaryButton}>
              <span>Worker Monitoring</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className={styles.fieldGrid}>
        {(
          Object.keys(INGESTION_NUMERIC_BOUNDS) as (keyof PlatformSettingsValues['ingestion'])[]
        ).map((key) => {
          const bound = INGESTION_NUMERIC_BOUNDS[key];
          const descriptions: Record<keyof PlatformSettingsValues['ingestion'], string> = {
            defaultPollingIntervalMinutes:
              'Baseline polling cadence applied when registering a new official source.',
            maxSourcesPerBatch:
              'Default cap on sources evaluated per scheduled or manual durable batch.',
            maxRecordsPerSource:
              'Default record ceiling per source run before deferring remainder to checkpoint.',
            workerBatchSizeLimit:
              'Default number of opportunities scanned per durable background worker slice.',
            maxWorkerItemAttempts:
              'Retry budget per item before moving failed jobs to the dead-letter queue.',
            workerRetryBaseBackoffMs:
              'Initial exponential retry backoff before retrying transient worker failures.',
            httpProbeTimeoutMs:
              'Maximum external HTTP probe wait before aborting slow upstream responses.',
          };

          return (
            <div key={key} className={styles.fieldBlock}>
              <div className={styles.fieldHeaderRow}>
                <label htmlFor={`cfg-ing-${key}`} className={styles.fieldLabel}>
                  {bound.label}
                </label>
                <span className={styles.fieldBoundHint}>
                  {bound.min} to {bound.max} {bound.unit}
                </span>
              </div>
              <p className={styles.fieldDescription}>{descriptions[key]}</p>
              <div className={styles.inputRow}>
                <input
                  id={`cfg-ing-${key}`}
                  type="number"
                  min={bound.min}
                  max={bound.max}
                  value={draft.ingestion[key]}
                  disabled={!canEdit}
                  onChange={(e) => {
                    const val = parseIntOrFallback(e.target.value, draft.ingestion[key]);
                    onChangeDraft((prev) => ({
                      ...prev,
                      ingestion: { ...prev.ingestion, [key]: val },
                    }));
                  }}
                  className={styles.numberInput}
                />
                <span className={styles.unitSuffix}>{bound.unit}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className={styles.toggleRowLocked}>
        <div className={styles.toggleInfo}>
          <span className={styles.toggleTitle}>
            SSRF protection, domain allowlists, robots.txt &amp; fenced worker leases
          </span>
          <span className={styles.toggleDesc}>
            Private network blocking, explicit domain/path allowlists, robots.txt compliance,
            quarantine isolation, and single-writer worker leases cannot be relaxed or disabled.
          </span>
        </div>
        <span className={styles.scopeTagLocked}>
          <Lock className="w-3.5 h-3.5" />
          <span>Enforced</span>
        </span>
      </div>
    </div>
  );
}

export function CommunicationsFeaturesPanel({
  draft,
  canEdit,
  aiKeyConfigured,
  emailProviderConfigured,
  webPushConfigured,
  onChangeDraft,
}: PanelCommonProps & {
  aiKeyConfigured: boolean;
  emailProviderConfigured: boolean;
  webPushConfigured: boolean;
}) {
  const toggleFeature = (
    key: keyof PlatformSettingsValues['features'],
    nextValue: boolean
  ) => {
    onChangeDraft((prev) => ({
      ...prev,
      features: { ...prev.features, [key]: nextValue },
    }));
  };

  return (
    <div className="space-y-4">
      {/* Platform Notice Banner */}
      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Platform Announcement Banner</h2>
            <p className={styles.panelSubtitle}>
              Publish a controlled operational notice through the public platform status contract.
              Plain text only; markup and scripts are rejected on save.
            </p>
          </div>
          <span className={styles.scopeTagEditable}>Communications</span>
        </div>

        <div className={styles.toggleRow}>
          <div className={styles.toggleInfo}>
            <span className={styles.toggleTitle}>Display public platform notice</span>
            <span className={styles.toggleDesc}>
              When enabled, verified notice details are exposed through{' '}
              <code>/api/v1/platform-config</code>.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draft.communications.announcementEnabled}
            aria-label="Display public platform notice"
            disabled={!canEdit}
            onClick={() =>
              onChangeDraft((prev) => ({
                ...prev,
                communications: {
                  ...prev.communications,
                  announcementEnabled: !prev.communications.announcementEnabled,
                },
              }))
            }
            className={styles.switchButton}
          >
            <span className={styles.switchKnob} />
          </button>
        </div>

        <div className={styles.fieldGrid}>
          <div className={styles.fieldBlock}>
            <div className={styles.fieldHeaderRow}>
              <label htmlFor="cfg-notice-title" className={styles.fieldLabel}>
                Notice title
              </label>
              <span className={styles.fieldBoundHint}>
                {draft.communications.announcementTitle.length}/120
              </span>
            </div>
            <input
              id="cfg-notice-title"
              type="text"
              maxLength={120}
              disabled={!canEdit}
              placeholder="Example: Scheduled admission portal verification window"
              value={draft.communications.announcementTitle}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  communications: {
                    ...prev.communications,
                    announcementTitle: e.target.value,
                  },
                }))
              }
              className={styles.textInput}
            />
          </div>

          <div className={styles.fieldBlock}>
            <div className={styles.fieldHeaderRow}>
              <label htmlFor="cfg-notice-severity" className={styles.fieldLabel}>
                Notice severity
              </label>
            </div>
            <select
              id="cfg-notice-severity"
              value={draft.communications.announcementSeverity}
              disabled={!canEdit}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  communications: {
                    ...prev.communications,
                    announcementSeverity: e.target.value as PlatformSettingsValues['communications']['announcementSeverity'],
                  },
                }))
              }
              className={styles.selectInput}
            >
              <option value="info">Informational</option>
              <option value="advisory">Advisory</option>
              <option value="maintenance">Maintenance</option>
            </select>
          </div>

          <div className={`${styles.fieldBlock} ${styles.fieldBlockFull}`}>
            <div className={styles.fieldHeaderRow}>
              <label htmlFor="cfg-notice-message" className={styles.fieldLabel}>
                Notice message
              </label>
              <span className={styles.fieldBoundHint}>
                {draft.communications.announcementMessage.length}/400
              </span>
            </div>
            <textarea
              id="cfg-notice-message"
              rows={2}
              maxLength={400}
              disabled={!canEdit}
              placeholder="Concise operational guidance for students and partner organizations..."
              value={draft.communications.announcementMessage}
              onChange={(e) =>
                onChangeDraft((prev) => ({
                  ...prev,
                  communications: {
                    ...prev.communications,
                    announcementMessage: e.target.value,
                  },
                }))
              }
              className={styles.textareaInput}
            />
          </div>
        </div>
      </div>

      {/* Notification Delivery Defaults */}
      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Notification Delivery Policies</h2>
            <p className={styles.panelSubtitle}>
              Firebase Authentication verification and password reset emails always stay active.
              Controls below govern optional reminder and outbox retry behavior.
            </p>
          </div>
          <span className={styles.scopeTagServer}>
            <Bell className="w-3.5 h-3.5" />
            <span>Auth Email Active</span>
          </span>
        </div>

        <div className={styles.toggleStack}>
          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>
                Optional transactional reminder emails
              </span>
              <span className={styles.toggleDesc}>
                Allows non-authentication reminder and digest items to leave the outbox when an
                external provider (Resend or SendGrid) is configured.
              </span>
              <span className={styles.toggleMeta}>
                Provider status:{' '}
                {emailProviderConfigured
                  ? 'External provider configured in server environment'
                  : 'Not configured (outbox queues safely without claiming sent)'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.communications.optionalEmailDispatchEnabled}
              aria-label="Optional transactional reminder emails"
              disabled={!canEdit}
              onClick={() =>
                onChangeDraft((prev) => ({
                  ...prev,
                  communications: {
                    ...prev.communications,
                    optionalEmailDispatchEnabled:
                      !prev.communications.optionalEmailDispatchEnabled,
                  },
                }))
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>Optional browser Web Push dispatch</span>
              <span className={styles.toggleDesc}>
                Enables opt-in VAPID browser push alerts when VAPID keys are provisioned.
              </span>
              <span className={styles.toggleMeta}>
                VAPID status:{' '}
                {webPushConfigured
                  ? 'Key pair configured in environment'
                  : 'Not configured'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.communications.optionalWebPushDispatchEnabled}
              aria-label="Optional browser Web Push dispatch"
              disabled={!canEdit}
              onClick={() =>
                onChangeDraft((prev) => ({
                  ...prev,
                  communications: {
                    ...prev.communications,
                    optionalWebPushDispatchEnabled:
                      !prev.communications.optionalWebPushDispatchEnabled,
                  },
                }))
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>
        </div>

        <div className={styles.fieldGrid}>
          {(
            ['deadlineReminderLeadDays', 'notificationMaxRetries', 'notificationBaseBackoffMs'] as const
          ).map((key) => {
            const bound = COMMUNICATIONS_NUMERIC_BOUNDS[key];
            return (
              <div key={key} className={styles.fieldBlock}>
                <div className={styles.fieldHeaderRow}>
                  <label htmlFor={`cfg-com-${key}`} className={styles.fieldLabel}>
                    {bound.label}
                  </label>
                  <span className={styles.fieldBoundHint}>
                    {bound.min} to {bound.max} {bound.unit}
                  </span>
                </div>
                <div className={styles.inputRow}>
                  <input
                    id={`cfg-com-${key}`}
                    type="number"
                    min={bound.min}
                    max={bound.max}
                    value={draft.communications[key]}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const val = parseIntOrFallback(
                        e.target.value,
                        draft.communications[key]
                      );
                      onChangeDraft((prev) => ({
                        ...prev,
                        communications: { ...prev.communications, [key]: val },
                      }));
                    }}
                    className={styles.numberInput}
                  />
                  <span className={styles.unitSuffix}>{bound.unit}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Feature Availability & Locked Monetization */}
      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Controlled Feature Availability</h2>
            <p className={styles.panelSubtitle}>
              Live availability toggles enforced across ingestion extraction, organization portal
              submissions, and public student workspaces.
            </p>
          </div>
          <span className={styles.scopeTagEditable}>Live Gates</span>
        </div>

        <div className={styles.toggleStack}>
          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>
                AI-assisted ingestion extraction (Gemini)
              </span>
              <span className={styles.toggleDesc}>
                Assists deterministic extraction for sources with AI extraction enabled. Extracted
                records still enter private staging for human approval.
              </span>
              <span className={styles.toggleMeta}>
                Server AI key status:{' '}
                {aiKeyConfigured
                  ? 'Configured on server'
                  : 'Not configured (deterministic extraction active)'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.features.aiExtractionAssistEnabled}
              aria-label="AI-assisted ingestion extraction"
              disabled={!canEdit}
              onClick={() =>
                toggleFeature(
                  'aiExtractionAssistEnabled',
                  !draft.features.aiExtractionAssistEnabled
                )
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>
                Organization &amp; partner self-submissions
              </span>
              <span className={styles.toggleDesc}>
                Allows non-admin verified accounts to submit listings into the moderation queue via{' '}
                <code>POST /api/v1/opportunities</code>.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.features.organizationSelfSubmissionsEnabled}
              aria-label="Organization self-submissions"
              disabled={!canEdit}
              onClick={() =>
                toggleFeature(
                  'organizationSelfSubmissionsEnabled',
                  !draft.features.organizationSelfSubmissionsEnabled
                )
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>Student issue reporting</span>
              <span className={styles.toggleDesc}>
                Enables student dead-link, deadline, and eligibility mismatch flags from discovery.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.features.studentIssueReportingEnabled}
              aria-label="Student issue reporting"
              disabled={!canEdit}
              onClick={() =>
                toggleFeature(
                  'studentIssueReportingEnabled',
                  !draft.features.studentIssueReportingEnabled
                )
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>Public Exam Passport workspace</span>
              <span className={styles.toggleDesc}>
                Controls public availability flag for the student Exam Passport experience.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.features.publicExamPassportEnabled}
              aria-label="Public Exam Passport workspace"
              disabled={!canEdit}
              onClick={() =>
                toggleFeature(
                  'publicExamPassportEnabled',
                  !draft.features.publicExamPassportEnabled
                )
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>Public Career Pathways &amp; Hubs</span>
              <span className={styles.toggleDesc}>
                Controls public availability flag for degree, stage, and exam-to-career hubs.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.features.publicCareerHubsEnabled}
              aria-label="Public Career Pathways and Hubs"
              disabled={!canEdit}
              onClick={() =>
                toggleFeature(
                  'publicCareerHubsEnabled',
                  !draft.features.publicCareerHubsEnabled
                )
              }
              className={styles.switchButton}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>

          <div className={`${styles.toggleRow} ${styles.toggleRowLocked}`}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleTitle}>
                Paid plans, advertisements &amp; payment processing
              </span>
              <span className={styles.toggleDesc}>
                Monetization, sponsored placements, paid memberships, and payment checkout gateways
                are permanently locked disabled until explicit approval by the platform owner.
              </span>
            </div>
            <span className={styles.scopeTagLocked}>
              <Lock className="w-3.5 h-3.5" />
              <span>Locked Disabled</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InfrastructureStatusPanel({
  infrastructure,
}: {
  infrastructure: RedactedInfrastructureStatus;
}) {
  const statusClass = (
    status: RedactedInfrastructureStatus['providers'][number]['status']
  ) => {
    if (status === 'connected_live') return styles.statusConnected;
    if (status === 'configured_unverified') return styles.statusConfigured;
    if (status === 'unavailable') return styles.statusUnavailable;
    return styles.statusUnconfigured;
  };

  return (
    <div className={styles.panelCard}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Infrastructure &amp; Provider Readiness</h2>
          <p className={styles.panelSubtitle}>
            Redacted server-side inspection distinguishing configuration presence from verified live
            availability. API keys, service accounts, and scheduler secrets never leave the server.
          </p>
        </div>
        <span className={styles.scopeTagServer}>
          <Server className="w-3.5 h-3.5" />
          <span>Env: {infrastructure.environment}</span>
        </span>
      </div>

      {infrastructure.warningSummaries.length > 0 && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerBlue}`}>
          <div className={styles.noticeLeft}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">
                {infrastructure.configurationWarningCount} environment advisory note
                {infrastructure.configurationWarningCount === 1 ? '' : 's'} detected on server
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs">
                {infrastructure.warningSummaries.map((w, idx) => (
                  <li key={`${w.variable}-${idx}`}>
                    <strong>{w.variable}</strong>: {w.message}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className={styles.infraGrid}>
        {infrastructure.providers.map((provider) => (
          <div key={provider.id} className={styles.infraCard}>
            <div className={styles.infraTopRow}>
              <div>
                <div className={styles.infraName}>{provider.name}</div>
                <div className={styles.infraCategory}>
                  {provider.category} / {provider.managedIn}
                </div>
              </div>
              <span className={`${styles.statusTag} ${statusClass(provider.status)}`}>
                {provider.statusLabel}
              </span>
            </div>
            <p className={styles.infraSummary}>{provider.summary}</p>
            <p className={styles.infraNote}>{provider.detailNote}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GovernanceHistoryPanel({
  safeguards,
  revisions,
  activeSuperAdminCount,
  superAdminCountAvailable,
  onOpenUsersAndRoles,
  onOpenAuditLog,
}: {
  safeguards: readonly MandatoryPlatformSafeguard[];
  revisions: PlatformSettingsRevision[];
  activeSuperAdminCount: number | null;
  superAdminCountAvailable: boolean;
  onOpenUsersAndRoles?: () => void;
  onOpenAuditLog?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Mandatory Safeguards &amp; Role Governance</h2>
            <p className={styles.panelSubtitle}>
              Security policies below are enforced in server routes, Firestore rules, and domain
              engines. They cannot be relaxed through platform configuration.
            </p>
          </div>
          <span className={styles.scopeTagLocked}>
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Non-Overridable</span>
          </span>
        </div>

        <div className={styles.noticeBanner}>
          <div className={styles.noticeLeft}>
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Super Admin Authority &amp; Provisioning</strong>:{' '}
              {superAdminCountAvailable
                ? `${activeSuperAdminCount} active Super Admin account${activeSuperAdminCount === 1 ? '' : 's'} registered in /admins.`
                : 'Super Admin count unavailable from /admins.'}{' '}
              First-admin provisioning resolves solely from verified{' '}
              <code>/admins/&#123;uid&#125;</code> and{' '}
              <code>public.platform_admins</code> records with last-Super-Admin demotion blocked.
            </div>
          </div>
          <div className={styles.saveDockActions}>
            {onOpenUsersAndRoles && (
              <button
                type="button"
                onClick={onOpenUsersAndRoles}
                className={styles.secondaryButton}
              >
                <span>Roles &amp; Accounts</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onOpenAuditLog && (
              <button
                type="button"
                onClick={onOpenAuditLog}
                className={styles.secondaryButton}
              >
                <span>Audit Logs</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className={styles.safeguardGrid}>
          {safeguards.map((sg) => (
            <div key={sg.key} className={styles.safeguardCard}>
              <div className={styles.safeguardTitleRow}>
                <span className={styles.safeguardTitle}>{sg.title}</span>
                <span className={styles.scopeTagLocked}>{sg.enforcementState}</span>
              </div>
              <p className={styles.fieldDescription}>{sg.description}</p>
              <span className={styles.fieldBoundHint}>Enforced at: {sg.enforcedAt}</span>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Configuration Revision History</h2>
            <p className={styles.panelSubtitle}>
              Append-only version history stored in <code>/platformSettingsRevisions</code> with
              actor attribution, change reasons, and exact field diffs.
            </p>
          </div>
          <span className={styles.scopeTagServer}>
            <History className="w-3.5 h-3.5" />
            <span>{revisions.length} recorded</span>
          </span>
        </div>

        {revisions.length === 0 ? (
          <div className={styles.emptyState}>
            No configuration updates have been saved yet. Changes committed by a Super Admin will
            appear here with version diffs and rationale.
          </div>
        ) : (
          <div className={styles.revisionList}>
            {revisions.map((rev) => (
              <div key={rev.id} className={styles.revisionCard}>
                <div className={styles.revisionHeader}>
                  <span className={styles.revisionTitle}>
                    Version {rev.previousVersion} to Version {rev.version}
                  </span>
                  <span className={styles.revisionMeta}>
                    {rev.actorEmail || rev.actorUid} ({ADMIN_ROLE_LABELS[rev.actorRole]}) |{' '}
                    {rev.createdAt ? new Date(rev.createdAt).toLocaleString() : 'Unknown time'}
                  </span>
                </div>
                <p className={styles.revisionReason}>Reason: {rev.reason}</p>
                {rev.diffs.length > 0 && (
                  <div className={styles.diffTable}>
                    {rev.diffs.map((d) => (
                      <div key={`${rev.id}-${d.path}`} className={styles.diffRow}>
                        <span className={styles.diffLabel}>{d.label}</span>
                        <span className={styles.diffOld}>{d.formattedPrevious}</span>
                        <span className={styles.diffNew}>{d.formattedNew}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
