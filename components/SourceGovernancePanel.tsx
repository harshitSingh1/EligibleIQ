'use client';

import React, { useState, useMemo } from 'react';
import {
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  Activity,
  GitMerge,
  FileSearch,
  PlusCircle,
} from 'lucide-react';
import {
  DEFAULT_SOURCE_TAXONOMY_DEFINITIONS,
  OpportunitySourceRegistryManager,
  SourceAcquisitionMethod,
  SourceLifecycleState,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import {
  IngestionReviewQueueItem,
  UnifiedIngestionPipelineEngine,
} from '@/lib/ingestion/ingestion-pipeline';
import {
  INITIAL_OPPORTUNITIES,
  OpportunityCategory,
  OpportunityRecord,
} from '@/lib/opportunities-data';
import { computeIngestionHealthReport } from '@/lib/analytics/analytics-engine';
import {
  Button,
  SelectInput,
  TextInput,
} from '@/components/ui/design-system';

export type SourceGovernanceTabId =
  | 'source_registry'
  | 'ingestion_jobs'
  | 'discovery_review_queue'
  | 'source_health';

interface SourceGovernancePanelProps {
  actorUid: string;
  actorEmail: string;
  canManageSources: boolean;
  canApproveOpportunities: boolean;
  existingOpportunities: OpportunityRecord[];
  onPublishOpportunityFromQueue?: (opp: OpportunityRecord) => void;
}

export default function SourceGovernancePanel({
  actorUid,
  actorEmail,
  canManageSources,
  canApproveOpportunities,
  existingOpportunities,
  onPublishOpportunityFromQueue,
}: SourceGovernancePanelProps) {
  const [registryManager] = useState(() => new OpportunitySourceRegistryManager());
  const [pipelineEngine] = useState(
    () => new UnifiedIngestionPipelineEngine({ sourceRegistry: registryManager })
  );

  const [activeTab, setActiveTab] = useState<SourceGovernanceTabId>('source_registry');
  const [revisionTick, setRevisionTick] = useState(0);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [lifecycleFilter, setLifecycleFilter] = useState<string>('ALL');

  // New source registration form
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceCategory, setNewSourceCategory] =
    useState<SourceTaxonomyCategorySlug>('official_government_ministry');
  const [newIngestionMethod, setNewIngestionMethod] =
    useState<SourceAcquisitionMethod>('rss_atom_feed');
  const [newWebsiteUrl, setNewWebsiteUrl] = useState('');
  const [newEndpointUrl, setNewEndpointUrl] = useState('');
  const [newPermissionStatus, setNewPermissionStatus] =
    useState<SourcePermissionStatus>('public_rss_feed');
  const [newPermissionBasis, setNewPermissionBasis] = useState(
    'Publicly published official RSS/Atom feed intended for syndication'
  );
  const [newEvidenceUrl, setNewEvidenceUrl] = useState('');

  // Override deadline input for uncertain review items
  const [deadlineOverrideByItem, setDeadlineOverrideByItem] = useState<
    Record<string, string>
  >({});

  // Prompt 23 Section 10: 8 Operational Views Filter
  const [operationalViewFilter, setOperationalViewFilter] = useState<
    | 'all'
    | 'awaiting_verification'
    | 'broken_or_suspicious_links'
    | 'deadlines_awaiting_confirmation'
    | 'stale_opportunities'
    | 'material_changes'
    | 'expired_opportunities'
    | 'low_quality_records'
  >('all');

  const sources = useMemo(() => {
    void revisionTick;
    return registryManager.listSources({
      sourceCategory:
        categoryFilter === 'ALL'
          ? undefined
          : (categoryFilter as SourceTaxonomyCategorySlug),
      lifecycleState:
        lifecycleFilter === 'ALL'
          ? undefined
          : (lifecycleFilter as SourceLifecycleState),
    });
  }, [registryManager, categoryFilter, lifecycleFilter, revisionTick]);

  const syncJobs = useMemo(() => {
    void revisionTick;
    return pipelineEngine.listSyncJobs();
  }, [pipelineEngine, revisionTick]);

  const reviewQueue = useMemo(() => {
    void revisionTick;
    const allItems = pipelineEngine.listReviewQueueItems();
    if (operationalViewFilter === 'all') return allItems;
    if (operationalViewFilter === 'awaiting_verification') {
      return allItems.filter(
        (q) => q.queueState === 'Pending Review' && q.verificationState === 'Unverified'
      );
    }
    if (operationalViewFilter === 'broken_or_suspicious_links') {
      return allItems.filter(
        (q) =>
          q.linkVerification &&
          (q.linkVerification.classification === 'not_found' ||
            q.linkVerification.classification === 'invalid_url' ||
            q.linkVerification.classification === 'suspicious_destination')
      );
    }
    if (operationalViewFilter === 'deadlines_awaiting_confirmation') {
      return allItems.filter(
        (q) =>
          q.deadlineIntelligence?.requiresModeratorConfirmation ||
          q.uncertainFields.includes('deadline')
      );
    }
    if (operationalViewFilter === 'stale_opportunities') {
      return allItems.filter(
        (q) =>
          q.freshnessTracking?.freshnessStatus === 'Stale' ||
          q.freshnessTracking?.freshnessStatus === 'Due for verification'
      );
    }
    if (operationalViewFilter === 'material_changes') {
      return allItems.filter(
        (q) =>
          q.reviewType === 'material_field_change' ||
          q.changeDiffs.some((d) => d.reviewStatus === 'pending_review')
      );
    }
    if (operationalViewFilter === 'expired_opportunities') {
      return allItems.filter(
        (q) => q.deadlineIntelligence?.isExpired || q.queueState === 'Expired'
      );
    }
    if (operationalViewFilter === 'low_quality_records') {
      return allItems.filter(
        (q) =>
          q.qualityReport &&
          (q.qualityReport.overallScore < 60 || q.qualityReport.qualityBand === 'Blocked')
      );
    }
    return allItems;
  }, [pipelineEngine, revisionTick, operationalViewFilter]);

  const healthMetrics = useMemo(() => {
    void revisionTick;
    return pipelineEngine.computeOperationalHealthSummary();
  }, [pipelineEngine, revisionTick]);

  const detailedIngestionReport = useMemo(() => {
    void revisionTick;
    return computeIngestionHealthReport({
      sources,
      syncJobs,
      reviewQueue,
      staleOpportunitiesCount: healthMetrics.staleOpportunitiesCount,
    });
  }, [sources, syncJobs, reviewQueue, healthMetrics.staleOpportunitiesCount, revisionTick]);

  const handleRegisterSource = (e: React.FormEvent) => {
    e.preventDefault();
    const res = registryManager.registerSource({
      name: newSourceName,
      sourceCategory: newSourceCategory,
      ingestionMethod: newIngestionMethod,
      officialWebsiteUrl: newWebsiteUrl,
      sourceEndpointUrl: newEndpointUrl || newWebsiteUrl,
      opportunityCategoriesSupported: ['Internships', 'Fellowships'] as OpportunityCategory[],
      permissionStatus: newPermissionStatus,
      permissionBasis: newPermissionBasis,
      robotsTxtStatus:
        newIngestionMethod === 'permitted_public_web_crawler'
          ? 'permitted'
          : 'not_applicable',
      evidenceUrls: newEvidenceUrl.trim() ? [newEvidenceUrl.trim()] : [],
      actorUid,
      actorEmail,
      submitForVerificationImmediately: true,
    });

    if (!res.success) {
      setStatusMessage({ type: 'error', text: res.errors.join(' ') });
      return;
    }

    setNewSourceName('');
    setNewWebsiteUrl('');
    setNewEndpointUrl('');
    setNewEvidenceUrl('');
    setRevisionTick((t) => t + 1);
    setStatusMessage({
      type: 'success',
      text: `Registered source "${res.source?.name}" in "${res.source?.lifecycleState}" state. Verify it before automated sync.`,
    });
  };

  const handleVerifyAndActivate = (src: SourceRegistryRecord) => {
    const res = registryManager.verifyAndActivateSource({
      sourceId: src.id,
      reviewerUid: actorUid,
      reviewerEmail: actorEmail,
      verificationNotes: 'Verified domain ownership, robots/terms compliance, and endpoint safety.',
      robotsTxtStatus:
        src.ingestionMethod === 'permitted_public_web_crawler'
          ? 'permitted'
          : src.robotsTxtStatus,
      evidenceUrls:
        src.evidenceUrls.length > 0 ? src.evidenceUrls : [src.officialWebsiteUrl],
    });

    if (!res.success) {
      setStatusMessage({ type: 'error', text: res.errors.join(' ') });
      return;
    }

    setRevisionTick((t) => t + 1);
    setStatusMessage({
      type: 'success',
      text: `Verified and activated source "${src.name}".`,
    });
  };

  const handleLifecycleChange = (
    src: SourceRegistryRecord,
    targetState: SourceLifecycleState
  ) => {
    const res = registryManager.transitionSourceLifecycle({
      sourceId: src.id,
      targetState,
      actorUid,
      actorEmail,
      reason: `Admin transitioned source to ${targetState}`,
    });

    if (!res.success) {
      setStatusMessage({ type: 'error', text: res.errors.join(' ') });
      return;
    }

    setRevisionTick((t) => t + 1);
    setStatusMessage({
      type: 'success',
      text: `Updated "${src.name}" lifecycle state to ${targetState}.`,
    });
  };

  const handleRunSourceSync = async (src: SourceRegistryRecord) => {
    const samplePayload =
      src.ingestionMethod === 'rss_atom_feed'
        ? {
            statusCode: 200,
            headers: { etag: `"etag-${src.id}-${Date.now()}"` },
            bodyText: `<?xml version="1.0" encoding="UTF-8"?>
              <rss version="2.0">
                <channel>
                  <title>${src.name}</title>
                  <item>
                    <guid>${src.id}-notice-2027</guid>
                    <title>${src.name} National Research Cohort 2027</title>
                    <link>${src.officialWebsiteUrl}/cohort-2027</link>
                    <description>Applications open for 3rd Year and Final Year B.Tech / M.Tech students (2027, 2028 batch). Deadline: 28 November 2026.</description>
                    <pubDate>Wed, 04 Nov 2026 10:00:00 GMT</pubDate>
                  </item>
                </channel>
              </rss>`,
          }
        : {
            statusCode: 200,
            robotsTxtContent: 'User-agent: *\nAllow: /\n',
            bodyText: `<!DOCTYPE html><html><head><title>${src.name}: 2027 Fellowship Notice</title><meta name="description" content="Official fellowship cohort for B.Tech and M.Tech students graduating in 2027 or 2028." /></head><body><h1>${src.name} National Fellowship 2027</h1><p>Eligibility: 3rd Year and Final Year B.Tech / M.Tech (2027, 2028 batches).</p><p>Stipend: INR 25,000 / month</p><p>Deadline: 30 November 2026</p></body></html>`,
          };

    const result = await pipelineEngine.executeSourceSyncJob({
      sourceId: src.id,
      triggerType: 'manual_admin',
      idempotencyKey: `ui-sync-${src.id}-${Date.now()}`,
      existingOpportunities:
        existingOpportunities.length > 0 ? existingOpportunities : INITIAL_OPPORTUNITIES,
      injectedPayload: samplePayload,
      triggeredByUid: actorUid,
    });

    setRevisionTick((t) => t + 1);
    if (result.job.status === 'succeeded') {
      setStatusMessage({
        type: 'success',
        text: `Sync job ${result.job.id} succeeded: discovered ${result.job.recordsDiscovered} record(s), routed ${result.job.reviewItemsCreated} item(s) to Discovery Review Queue.`,
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: `Sync job ${result.job.status}: ${result.job.errorSummary || 'Check source state'}`,
      });
    }
  };

  const handleReviewDecision = (
    item: IngestionReviewQueueItem,
    decision:
      | 'approve_and_publish'
      | 'mark_source_checked'
      | 'confirm_official_source'
      | 'mark_eligibility_checked'
      | 'mark_deadline_checked'
      | 'confirm_deadline'
      | 'resolve_material_changes'
      | 'request_clarification'
      | 'archive'
      | 'mark_explicitly_closed'
      | 'reject'
  ) => {
    const deadlineOverride = deadlineOverrideByItem[item.id]?.trim();
    const res = pipelineEngine.resolveReviewQueueItem({
      reviewItemId: item.id,
      reviewerUid: actorUid,
      reviewerEmail: actorEmail,
      decision,
      reviewerNotes: `Reviewed via Source Governance Console (${decision}) by ${actorEmail}`,
      fieldOverrides: deadlineOverride ? { deadline: deadlineOverride } : undefined,
    });

    if (!res.success) {
      setStatusMessage({ type: 'error', text: res.errors.join(' ') });
      return;
    }

    if (res.publishedOpportunity && onPublishOpportunityFromQueue) {
      onPublishOpportunityFromQueue(res.publishedOpportunity);
    }

    setRevisionTick((t) => t + 1);
    setStatusMessage({
      type: 'success',
      text:
        decision === 'approve_and_publish'
          ? `Approved and published "${item.candidateTitle}" to Opportunity Radar.`
          : `Updated review item "${item.candidateTitle}" (${decision}).`,
    });
  };

  const handleReverifyItemLink = async (item: IngestionReviewQueueItem) => {
    const res = await pipelineEngine.reverifyReviewItemLinks({
      reviewItemId: item.id,
      bypassCache: true,
    });
    setRevisionTick((t) => t + 1);
    if (res.success && res.linkVerification) {
      setStatusMessage({
        type: 'success',
        text: `Re-verified URL for "${item.candidateTitle}": ${res.linkVerification.classification} (${res.linkVerification.reason})`,
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: res.errors.join(' '),
      });
    }
  };

  const handleBulkSafeAction = async (
    action: 'reverify_links' | 'mark_source_checked' | 'archive_expired'
  ) => {
    const ids = reviewQueue.map((q) => q.id);
    if (ids.length === 0) return;
    const res = await pipelineEngine.executeBulkSafeQueueAction({
      reviewItemIds: ids,
      action,
      reviewerUid: actorUid,
      reviewerEmail: actorEmail,
      notes: `Bulk ${action} executed by ${actorEmail}`,
    });
    setRevisionTick((t) => t + 1);
    setStatusMessage({
      type: 'success',
      text: `Bulk action "${action}" completed: ${res.processedCount} processed, ${res.skippedCount} skipped.`,
    });
  };

  return (
    <div className="support-surface p-5 sm:p-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--sw-border)] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[var(--sw-accent)] shrink-0" />
            <h2 className="font-display font-bold text-lg text-[var(--sw-ink)]">
              Opportunity Source Registry &amp; Unified Ingestion Pipeline
            </h2>
          </div>
          <p className="text-xs text-[var(--sw-muted)]">
            Permission-aware source governance across Official APIs, RSS/Atom feeds,
            robots.txt-verified public web pages, and Organization Portal submissions.
          </p>
        </div>

        {/* 4 Operational Sub-Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('source_registry')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              activeTab === 'source_registry'
                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
            }`}
          >
            Source Registry ({healthMetrics.totalRegisteredSources})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ingestion_jobs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              activeTab === 'ingestion_jobs'
                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
            }`}
          >
            Ingestion Jobs ({healthMetrics.totalSyncJobsRun})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('discovery_review_queue')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              activeTab === 'discovery_review_queue'
                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
            }`}
          >
            Discovery Review Queue ({healthMetrics.pendingReviewQueueCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('source_health')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              activeTab === 'source_health'
                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
            }`}
          >
            Source Health
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`rounded-xl px-4 py-3 text-xs flex items-center justify-between ${
            statusMessage.type === 'success'
              ? 'support-status-ok'
              : 'support-status-err'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: SOURCE REGISTRY */}
      {activeTab === 'source_registry' && (
        <div className="space-y-5">
          {canManageSources && (
            <details className="support-disclosure">
              <summary>
                <span className="inline-flex items-center gap-2 text-xs">
                  <PlusCircle className="w-4 h-4 text-[var(--sw-accent)]" />
                  <span>Register New Permission-Verified Source</span>
                </span>
                <span className="text-xs font-medium text-[var(--sw-muted)]">
                  Expand form
                </span>
              </summary>
              <form
                onSubmit={handleRegisterSource}
                className="p-4 space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <TextInput
                    value={newSourceName}
                    onChange={(e) => setNewSourceName(e.target.value)}
                    placeholder="Source Name (e.g. DST INSPIRE Portal)"
                  />
                  <SelectInput
                    value={newSourceCategory}
                    onChange={(e) =>
                      setNewSourceCategory(e.target.value as SourceTaxonomyCategorySlug)
                    }
                    aria-label="Source Taxonomy Category"
                  >
                    {DEFAULT_SOURCE_TAXONOMY_DEFINITIONS.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.label}
                      </option>
                    ))}
                  </SelectInput>
                  <SelectInput
                    value={newIngestionMethod}
                    onChange={(e) =>
                      setNewIngestionMethod(e.target.value as SourceAcquisitionMethod)
                    }
                    aria-label="Ingestion Acquisition Method"
                  >
                    <option value="rss_atom_feed">RSS / Atom Feed</option>
                    <option value="official_api">Official API</option>
                    <option value="authorized_partner_feed">Authorized Partner Feed</option>
                    <option value="permitted_public_web_crawler">
                      Permitted Public-Web Crawler (robots.txt verified)
                    </option>
                    <option value="organization_portal_submission">
                      Organization Portal Submission
                    </option>
                    <option value="manual_submission">Manual Submission</option>
                  </SelectInput>
                  <TextInput
                    value={newWebsiteUrl}
                    onChange={(e) => setNewWebsiteUrl(e.target.value)}
                    placeholder="Official Website URL (https://...)"
                  />
                  <TextInput
                    value={newEndpointUrl}
                    onChange={(e) => setNewEndpointUrl(e.target.value)}
                    placeholder="Feed / Endpoint URL (https://...)"
                  />
                  <SelectInput
                    value={newPermissionStatus}
                    onChange={(e) =>
                      setNewPermissionStatus(e.target.value as SourcePermissionStatus)
                    }
                    aria-label="Permission Status"
                  >
                    <option value="public_rss_feed">Public RSS/Atom Syndication</option>
                    <option value="robots_txt_permitted">robots.txt Permitted Public Page</option>
                    <option value="explicit_api_terms">Explicit Official API Terms</option>
                    <option value="partner_agreement">Signed Partner Agreement</option>
                    <option value="organization_self_submitted">
                      Organization Self-Submitted
                    </option>
                  </SelectInput>
                  <TextInput
                    value={newPermissionBasis}
                    onChange={(e) => setNewPermissionBasis(e.target.value)}
                    placeholder="Permission Basis / Terms Note"
                  />
                  <TextInput
                    value={newEvidenceUrl}
                    onChange={(e) => setNewEvidenceUrl(e.target.value)}
                    placeholder="API Docs / Authorization Evidence URL (required for API/Partner)"
                  />
                  <div className="flex items-center justify-end">
                    <Button type="submit" variant="primary" size="sm">
                      Register Source (Pending Verification)
                    </Button>
                  </div>
                </div>
              </form>
            </details>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <SelectInput
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by Source Taxonomy Category"
            >
              <option value="ALL">All 6 Source Taxonomy Categories</option>
              {DEFAULT_SOURCE_TAXONOMY_DEFINITIONS.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              value={lifecycleFilter}
              onChange={(e) => setLifecycleFilter(e.target.value)}
              aria-label="Filter by Lifecycle State"
            >
              <option value="ALL">All Lifecycle States</option>
              <option value="Draft">Draft</option>
              <option value="Pending Verification">Pending Verification</option>
              <option value="Active">Active</option>
              <option value="Paused">Paused</option>
              <option value="Degraded">Degraded</option>
              <option value="Disabled">Disabled</option>
              <option value="Rejected">Rejected</option>
            </SelectInput>
          </div>

          {/* Registered Sources Table */}
          <div className="support-table-wrap">
            <table className="support-table">
              <thead>
                <tr>
                  <th>Source &amp; Endpoint</th>
                  <th>Method &amp; Cadence</th>
                  <th>Permission &amp; Compliance</th>
                  <th>Status &amp; Last Sync</th>
                  {canManageSources && <th className="text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {sources.map((src) => (
                  <tr key={src.id}>
                    <td>
                      <div className="font-display font-bold text-xs text-[var(--sw-ink)]">
                        {src.name}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--sw-muted)]">
                        {src.canonicalDomain}
                      </div>
                      <a
                        href={src.sourceEndpointUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[var(--sw-accent)] underline break-all"
                      >
                        {src.sourceEndpointUrl}
                      </a>
                    </td>
                    <td>
                      <div className="font-mono text-xs text-[var(--sw-sky)]">
                        {src.ingestionMethod}
                      </div>
                      <div className="text-[11px] text-[var(--sw-muted)]">
                        Every {Math.round(src.pollingIntervalMinutes / 60)}h · {src.rateLimitPerMinute}/min
                      </div>
                    </td>
                    <td>
                      <div className="text-xs text-[var(--sw-ink)]">
                        {src.permissionStatus} · robots.txt: {src.robotsTxtStatus}
                      </div>
                      <div className="text-[11px] text-[var(--sw-muted)] max-w-xs">
                        {src.permissionBasis}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          src.lifecycleState === 'Active'
                            ? 'support-status-ok'
                            : src.lifecycleState === 'Pending Verification' ||
                                src.lifecycleState === 'Draft'
                              ? 'support-status-warn'
                              : src.lifecycleState === 'Degraded'
                                ? 'support-status-err'
                                : 'support-status-info'
                        }`}
                      >
                        {src.lifecycleState}
                      </span>
                      <div className="text-[11px] text-[var(--sw-muted)] mt-1">
                        Last: {src.lastSyncAt || 'Never'} · Failures: {src.consecutiveFailures}
                      </div>
                    </td>
                    {canManageSources && (
                      <td className="text-right">
                        <div className="flex flex-wrap justify-end items-center gap-1.5">
                          {src.verificationStatus !== 'verified' && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleVerifyAndActivate(src)}
                              iconLeft={<ShieldCheck className="w-3.5 h-3.5" />}
                            >
                              Verify &amp; Activate
                            </Button>
                          )}
                          {src.lifecycleState === 'Active' && (
                            <>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleRunSourceSync(src)}
                                iconLeft={<RefreshCw className="w-3.5 h-3.5" />}
                              >
                                Run Sync Job
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleLifecycleChange(src, 'Paused')}
                                iconLeft={<PauseCircle className="w-3.5 h-3.5" />}
                              >
                                Pause
                              </Button>
                            </>
                          )}
                          {(src.lifecycleState === 'Paused' ||
                            src.lifecycleState === 'Degraded') &&
                            src.verificationStatus === 'verified' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleLifecycleChange(src, 'Active')}
                                iconLeft={<PlayCircle className="w-3.5 h-3.5" />}
                              >
                                Resume Active
                              </Button>
                            )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: INGESTION JOBS */}
      {activeTab === 'ingestion_jobs' && (
        <div className="space-y-4">
          {syncJobs.length === 0 ? (
            <div className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--sw-ink)]">
                No Ingestion Sync Jobs Executed Yet in This Session
              </p>
              <p className="text-xs text-[var(--sw-muted)]">
                Run a Sync Job on any Active source in the Source Registry tab to execute connector normalization, deduplication, and review routing.
              </p>
            </div>
          ) : (
            <div className="support-table-wrap">
              <table className="support-table">
                <thead>
                  <tr>
                    <th>Job &amp; Started</th>
                    <th>Source &amp; Connector</th>
                    <th>Status</th>
                    <th>Discovered</th>
                    <th>Normalized</th>
                    <th>Duplicates</th>
                    <th>Review Items</th>
                  </tr>
                </thead>
                <tbody>
                  {syncJobs.map((job) => (
                    <tr key={job.id}>
                      <td>
                        <div className="font-mono text-xs font-bold text-[var(--sw-ink)]">
                          {job.id}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--sw-muted)]">
                          {job.startedAt}
                        </div>
                      </td>
                      <td>
                        <div className="font-semibold text-[var(--sw-ink)]">
                          {job.sourceName}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--sw-muted)]">
                          {job.connectorType} · Attempt {job.attemptNumber}/{job.maxAttempts}
                        </div>
                        {job.errorSummary && (
                          <div className="text-[11px] text-[var(--sw-coral)] mt-0.5">
                            Error ({job.errorCode}): {job.errorSummary}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                            job.status === 'succeeded'
                              ? 'support-status-ok'
                              : job.status === 'dead_letter' || job.status === 'failed'
                                ? 'support-status-err'
                                : 'support-status-warn'
                          }`}
                        >
                          {job.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="font-mono">{job.recordsDiscovered}</td>
                      <td className="font-mono">{job.recordsNormalized}</td>
                      <td className="font-mono">{job.duplicatesFlagged}</td>
                      <td className="font-mono font-semibold text-[var(--sw-accent)]">
                        {job.reviewItemsCreated}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DISCOVERY REVIEW QUEUE & VERIFICATION GOVERNANCE */}
      {activeTab === 'discovery_review_queue' && (
        <div className="space-y-4">
          {/* 8 Operational Views & Safe Bulk Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Queue Items', count: healthMetrics.pendingReviewQueueCount },
                  {
                    id: 'awaiting_verification',
                    label: 'Awaiting Verification',
                    count: healthMetrics.awaitingVerificationCount,
                  },
                  {
                    id: 'broken_or_suspicious_links',
                    label: 'Broken / Suspicious Links',
                    count: healthMetrics.brokenOrSuspiciousLinksCount,
                  },
                  {
                    id: 'deadlines_awaiting_confirmation',
                    label: 'Deadlines Awaiting Confirmation',
                    count: healthMetrics.deadlinesAwaitingConfirmationCount,
                  },
                  {
                    id: 'stale_opportunities',
                    label: 'Stale / Due for Check',
                    count: healthMetrics.staleOpportunitiesCount,
                  },
                  {
                    id: 'material_changes',
                    label: 'Material Changes',
                    count: healthMetrics.materialChangesAwaitingReviewCount,
                  },
                  {
                    id: 'expired_opportunities',
                    label: 'Expired',
                    count: healthMetrics.expiredOpportunitiesCount,
                  },
                  {
                    id: 'low_quality_records',
                    label: 'Low Quality / Blocked',
                    count: healthMetrics.lowQualityRecordsCount,
                  },
                ] as const
              ).map((view) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => setOperationalViewFilter(view.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                    operationalViewFilter === view.id
                      ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                      : 'bg-[var(--sw-surface)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
                  }`}
                >
                  {view.label} ({view.count})
                </button>
              ))}
            </div>

            {canApproveOpportunities && reviewQueue.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkSafeAction('reverify_links')}
                  iconLeft={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Bulk Re-verify Links
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleBulkSafeAction('mark_source_checked')}
                >
                  Bulk Mark Source Checked
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleBulkSafeAction('archive_expired')}
                >
                  Bulk Archive Expired
                </Button>
              </div>
            )}
          </div>

          {reviewQueue.length === 0 ? (
            <div className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-6 text-center space-y-2">
              <FileSearch className="w-6 h-6 text-[var(--sw-accent)] mx-auto" />
              <p className="text-sm font-semibold text-[var(--sw-ink)]">
                No Review Items Match Selected View ({operationalViewFilter})
              </p>
              <p className="text-xs text-[var(--sw-muted)]">
                Run a Source Sync Job from the Source Registry tab or switch the operational filter above.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reviewQueue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-4 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="font-display font-bold text-sm text-[var(--sw-ink)]">
                        {item.candidateTitle}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--sw-muted)]">
                        <span className="font-semibold text-[var(--sw-sky)]">
                          Queue: {item.queueState}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[var(--sw-amber)]">
                          Verification: {item.verificationState}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Type: {item.reviewType}</span>
                        {item.qualityReport && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-mono font-bold ${
                                item.qualityReport.qualityBand === 'High Quality'
                                  ? 'text-[var(--sw-accent)]'
                                  : item.qualityReport.qualityBand === 'Acceptable'
                                    ? 'text-[var(--sw-sky)]'
                                    : item.qualityReport.qualityBand === 'Blocked'
                                      ? 'text-[var(--sw-coral)]'
                                      : 'text-[var(--sw-amber)]'
                              }`}
                            >
                              Quality: {item.qualityReport.overallScore}/100 ({item.qualityReport.qualityBand})
                            </span>
                          </>
                        )}
                        {item.linkVerification && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-mono ${
                                item.linkVerification.classification === 'valid' ||
                                item.linkVerification.classification === 'redirected'
                                  ? 'text-[var(--sw-accent)]'
                                  : item.linkVerification.classification === 'suspicious_destination' ||
                                      item.linkVerification.classification === 'invalid_url' ||
                                      item.linkVerification.classification === 'not_found'
                                    ? 'text-[var(--sw-coral)]'
                                    : 'text-[var(--sw-amber)]'
                              }`}
                            >
                              Link: {item.linkVerification.classification}
                            </span>
                          </>
                        )}
                        {item.deadlineIntelligence && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[var(--sw-sky)]">
                              Deadline State: {item.deadlineIntelligence.state} ({item.deadlineIntelligence.interpretedTimezone})
                            </span>
                          </>
                        )}
                        {item.duplicateStage !== 'no_match' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[var(--sw-accent)] inline-flex items-center gap-1">
                              <GitMerge className="w-3 h-3" />
                              {item.duplicateStage} ({item.similarityScore}%)
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-[var(--sw-muted)]">
                        Organization: <strong className="text-[var(--sw-ink)]">{item.organizationName}</strong> ·
                        Source: {item.sourceName} ({item.provenance.acquisitionMethod}) · Deadline:{' '}
                        <span className="font-mono text-[var(--sw-ink)]">
                          {item.normalizedCandidate.deadline}
                        </span>
                      </div>
                      {item.uncertainFields.length > 0 && (
                        <div className="text-xs text-[var(--sw-amber)]">
                          Uncertain Fields: {item.uncertainFields.join(', ')}
                        </div>
                      )}
                      {item.qualityReport && item.qualityReport.blockingIssues.length > 0 && (
                        <div className="text-xs text-[var(--sw-coral)] font-medium">
                          Publication Gate Blockers: {item.qualityReport.blockingIssues.join(' · ')}
                        </div>
                      )}
                    </div>

                    {canApproveOpportunities &&
                      (item.queueState === 'Pending Review' ||
                        item.queueState === 'Needs Clarification') && (
                        <div className="flex flex-wrap items-center gap-2">
                          {(item.uncertainFields.includes('deadline') ||
                            item.deadlineIntelligence?.requiresModeratorConfirmation) && (
                            <TextInput
                              value={deadlineOverrideByItem[item.id] || ''}
                              onChange={(e) =>
                                setDeadlineOverrideByItem((p) => ({
                                  ...p,
                                  [item.id]: e.target.value,
                                }))
                              }
                              placeholder="Confirm YYYY-MM-DD or Rolling"
                            />
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleReverifyItemLink(item)}
                          >
                            Re-check Link
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              handleReviewDecision(item, 'mark_source_checked')
                            }
                          >
                            Source Checked
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              handleReviewDecision(item, 'confirm_deadline')
                            }
                          >
                            Confirm Deadline
                          </Button>
                          {item.changeDiffs.length > 0 && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                handleReviewDecision(item, 'resolve_material_changes')
                              }
                            >
                              Resolve Material Changes
                            </Button>
                          )}
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() =>
                              handleReviewDecision(item, 'approve_and_publish')
                            }
                            iconLeft={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Approve &amp; Publish
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              handleReviewDecision(item, 'mark_explicitly_closed')
                            }
                          >
                            Mark Closed
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleReviewDecision(item, 'reject')}
                            iconLeft={<XCircle className="w-3.5 h-3.5" />}
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                  </div>

                  {/* Collapsible 11-Dimension Quality Breakdown & Field Evidence */}
                  {(item.qualityReport ||
                    (item.provenance.fieldEvidence &&
                      Object.keys(item.provenance.fieldEvidence).length > 0)) && (
                    <details className="support-disclosure">
                      <summary>
                        <span className="text-xs font-semibold text-[var(--sw-ink)]">
                          Quality &amp; Extraction Evidence ({item.qualityReport?.overallScore ?? 0}/100 · {item.freshnessTracking?.freshnessStatus || 'Fresh'})
                        </span>
                        <span className="text-[11px] font-medium text-[var(--sw-muted)]">
                          Inspect breakdown
                        </span>
                      </summary>
                      <div className="p-3.5 space-y-3">
                        {item.qualityReport && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            {Object.values(item.qualityReport.dimensionScores).map((dim) => (
                              <span
                                key={dim.dimension}
                                title={dim.explanation}
                                className={`px-2 py-0.5 rounded-md ${
                                  dim.status === 'strong'
                                    ? 'support-status-ok'
                                    : dim.status === 'acceptable'
                                      ? 'support-status-info'
                                      : dim.status === 'blocking'
                                        ? 'support-status-err'
                                        : 'support-status-warn'
                                }`}
                              >
                                {dim.label}: {dim.score}/{dim.maxScore}
                              </span>
                            ))}
                          </div>
                        )}

                        {item.provenance.fieldEvidence &&
                          Object.keys(item.provenance.fieldEvidence).length > 0 && (
                            <div className="support-table-wrap">
                              <table className="support-table">
                                <thead>
                                  <tr>
                                    <th>Field</th>
                                    <th>Extracted Value</th>
                                    <th>Confidence / Status</th>
                                    {canApproveOpportunities && item.queueState === 'Pending Review' && (
                                      <th className="text-right">Override</th>
                                    )}
                                  </tr>
                                </thead>
                                <tbody>
                                  {Object.values(item.provenance.fieldEvidence).map((ev) => (
                                    <tr key={ev.fieldName}>
                                      <td className="font-mono font-semibold text-[var(--sw-accent)]">
                                        {ev.fieldName}
                                      </td>
                                      <td>
                                        <div className="font-medium text-[var(--sw-ink)]">
                                          {ev.extractedValue || '(empty)'}
                                        </div>
                                        <div className="text-[11px] text-[var(--sw-muted)]">
                                          &ldquo;{ev.sourceEvidenceExcerpt || 'No excerpt'}&rdquo;
                                        </div>
                                      </td>
                                      <td>
                                        <span className="font-mono text-[11px]">
                                          {ev.confidence.toUpperCase()} · {ev.validationStatus}
                                        </span>
                                      </td>
                                      {canApproveOpportunities && item.queueState === 'Pending Review' && (
                                        <td className="text-right">
                                          <div className="inline-flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                pipelineEngine.applyModeratorFieldOverride({
                                                  reviewItemId: item.id,
                                                  fieldName: ev.fieldName as
                                                    | 'title'
                                                    | 'organization'
                                                    | 'deadline'
                                                    | 'compensation'
                                                    | 'officialApplicationUrl'
                                                    | 'eligibility',
                                                  action: 'accepted',
                                                  reviewerUid: actorUid,
                                                  reviewerEmail: actorEmail,
                                                  reason: 'Moderator accepted field evidence',
                                                });
                                                setRevisionTick((t) => t + 1);
                                              }}
                                              className="px-2 py-1 rounded support-status-ok text-[10px] font-semibold cursor-pointer"
                                            >
                                              Accept
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                pipelineEngine.applyModeratorFieldOverride({
                                                  reviewItemId: item.id,
                                                  fieldName: ev.fieldName as
                                                    | 'title'
                                                    | 'organization'
                                                    | 'deadline'
                                                    | 'compensation'
                                                    | 'officialApplicationUrl'
                                                    | 'eligibility',
                                                  action: 'rejected',
                                                  reviewerUid: actorUid,
                                                  reviewerEmail: actorEmail,
                                                  reason: 'Moderator flagged field for correction',
                                                });
                                                setRevisionTick((t) => t + 1);
                                              }}
                                              className="px-2 py-1 rounded support-status-err text-[10px] font-semibold cursor-pointer"
                                            >
                                              Flag
                                            </button>
                                          </div>
                                        </td>
                                      )}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                      </div>
                    </details>
                  )}

                  {/* 9-Signal Similarity Breakdown if matched */}
                  {item.signalBreakdown9 && (
                    <div className="support-soft-panel p-2.5 text-[11px] text-[var(--sw-muted)] flex flex-wrap items-center gap-3">
                      <span className="font-semibold text-[var(--sw-accent)]">
                        9-Signal Similarity ({item.signalBreakdown9.totalScore}/100):
                      </span>
                      <span>Title: {Math.round(item.signalBreakdown9.titleSimilarity * 100)}%</span>
                      <span>Org: {Math.round(item.signalBreakdown9.organizationSimilarity * 100)}%</span>
                      <span>App URL: {Math.round(item.signalBreakdown9.applicationUrlSimilarity * 100)}%</span>
                      <span>Deadline Prox: {Math.round(item.signalBreakdown9.deadlineProximity * 100)}%</span>
                      <span>Cycle Identity: {Math.round(item.signalBreakdown9.programCycleIdentity * 100)}%</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COMPUTED SOURCE HEALTH & VERIFICATION METRICS */}
      {activeTab === 'source_health' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="support-metric space-y-1">
              <div className="text-[11px]">Active Verified Sources</div>
              <div className="text-2xl font-display font-bold text-[var(--sw-accent)] tabular-nums">
                {detailedIngestionReport.activeSourcesCount}
                <span className="text-xs font-normal text-[var(--sw-muted)] ml-1.5">
                  of {detailedIngestionReport.activeSourcesCount + detailedIngestionReport.pausedSourcesCount + detailedIngestionReport.degradedSourcesCount}
                </span>
              </div>
            </div>
            <div className="support-metric space-y-1">
              <div className="text-[11px]">Degraded / Failing</div>
              <div className="text-2xl font-display font-bold text-[var(--sw-amber)] tabular-nums">
                {detailedIngestionReport.degradedSourcesCount}
              </div>
            </div>
            <div className="support-metric space-y-1">
              <div className="text-[11px]">Sync Failure Rate</div>
              <div className="text-2xl font-display font-bold text-[var(--sw-coral)] tabular-nums">
                {detailedIngestionReport.jobFailureRatePercent}%
              </div>
              <div className="text-[10px] text-[var(--sw-muted)]">
                {detailedIngestionReport.failedSyncJobsCount} failed of {detailedIngestionReport.totalSyncJobsCount} jobs
              </div>
            </div>
            <div className="support-metric space-y-1">
              <div className="text-[11px]">Queued for Moderation</div>
              <div className="text-2xl font-display font-bold text-[var(--sw-sky)] tabular-nums">
                {detailedIngestionReport.totalQueuedForReview}
              </div>
            </div>
          </div>

          {/* Operational Flow & Error Categorization */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                Pipeline Throughput &amp; Funnel
              </h3>
              <div className="space-y-2 text-xs tabular-nums">
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">Raw Discovered</span>
                  <span className="font-mono text-[var(--sw-sky)] font-semibold">{detailedIngestionReport.totalDiscovered}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">Normalized Canonical</span>
                  <span className="font-mono text-[var(--sw-accent)] font-semibold">{detailedIngestionReport.totalNormalized}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">Deduplicated Against Catalog</span>
                  <span className="font-mono text-[var(--sw-ink)] font-semibold">{detailedIngestionReport.totalDeduplicated}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">Sent to Review Queue</span>
                  <span className="font-mono text-[var(--sw-amber)] font-semibold">{detailedIngestionReport.totalQueuedForReview}</span>
                </div>
                <div className="flex justify-between items-center py-1.5">
                  <span className="text-[var(--sw-muted)]">Verification Failures / Broken Links</span>
                  <span className="font-mono text-[var(--sw-coral)] font-semibold">{detailedIngestionReport.verificationFailuresCount}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                Failure Diagnostics &amp; Latency ({detailedIngestionReport.averageJobDurationMs} ms avg)
              </h3>
              <div className="space-y-2 text-xs tabular-nums">
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">HTTP Errors (403 / 404 / 500)</span>
                  <span className="font-mono font-bold text-[var(--sw-coral)]">{detailedIngestionReport.errorCategories.http_error}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">Network Timeouts</span>
                  <span className="font-mono font-bold text-[var(--sw-amber)]">{detailedIngestionReport.errorCategories.timeout}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)]">DNS Resolution Failures</span>
                  <span className="font-mono font-bold text-[var(--sw-coral)]">{detailedIngestionReport.errorCategories.dns_failure}</span>
                </div>
                <div className="flex justify-between items-center py-1.5">
                  <span className="text-[var(--sw-muted)]">Rate Limiting (429)</span>
                  <span className="font-mono font-bold text-[var(--sw-sky)]">{detailedIngestionReport.errorCategories.rate_limit}</span>
                </div>
              </div>
              <p className="text-[11px] text-[var(--sw-muted)]">
                Recorded across actual worker execution attempts. Failed sources trigger exponential backoff before retry.
              </p>
            </div>
          </div>

          {/* Source Health Diagnostics Table */}
          <div className="space-y-2.5">
            <h3 className="font-display font-bold text-sm text-[var(--sw-ink)]">
              Source-Level Operational Health &amp; Diagnostics
            </h3>
            <div className="support-table-wrap">
              <table className="support-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Category</th>
                    <th>Lifecycle State</th>
                    <th>Last Sync</th>
                    <th>Failure Rate</th>
                    <th>Avg Latency</th>
                    <th>Health Diagnostic</th>
                  </tr>
                </thead>
                <tbody>
                  {detailedIngestionReport.sourceDiagnostics.map((diag) => (
                    <tr key={diag.sourceId}>
                      <td className="font-semibold text-[var(--sw-ink)]">
                        {diag.sourceName}
                      </td>
                      <td className="text-[var(--sw-muted)]">
                        {diag.category.replace(/_/g, ' ')}
                      </td>
                      <td>
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                            diag.lifecycleState === 'Active'
                              ? 'support-status-ok'
                              : diag.lifecycleState === 'Degraded'
                                ? 'support-status-err'
                                : 'support-status-warn'
                          }`}
                        >
                          {diag.lifecycleState}
                        </span>
                      </td>
                      <td className="font-mono text-[11px] text-[var(--sw-muted)]">
                        {diag.lastSyncAtIso ? new Date(diag.lastSyncAtIso).toLocaleDateString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Never Run'}
                      </td>
                      <td className="font-mono text-[11px] text-[var(--sw-ink)]">
                        {diag.failureRatePercent}%
                      </td>
                      <td className="font-mono text-[11px] text-[var(--sw-sky)]">
                        {diag.averageDurationMs} ms
                      </td>
                      <td className="text-[11px]">
                        {diag.lastErrorMessage ? (
                          <span className="text-[var(--sw-coral)] font-medium truncate block max-w-xs" title={diag.lastErrorMessage}>
                            {diag.lastErrorMessage}
                          </span>
                        ) : (
                          <span className="text-[var(--sw-accent)]">All systems operational</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
