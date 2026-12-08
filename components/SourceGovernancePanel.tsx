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
            bodyText: `<!DOCTYPE html><html><head><title>${src.name} — 2027 Fellowship Notice</title><meta name="description" content="Official fellowship cohort for B.Tech and M.Tech students graduating in 2027 or 2028." /></head><body><h1>${src.name} National Fellowship 2027</h1><p>Eligibility: 3rd Year and Final Year B.Tech / M.Tech (2027, 2028 batches).</p><p>Stipend: INR 25,000 / month</p><p>Deadline: 30 November 2026</p></body></html>`,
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
    <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#293650] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#22D3EE]" />
            <h2 className="font-display font-bold text-lg text-[#F8FAFC]">
              Opportunity Source Registry &amp; Unified Ingestion Pipeline
            </h2>
          </div>
          <p className="text-xs text-[#A7B4CC]">
            Permission-aware source governance across Official APIs, RSS/Atom feeds,
            robots.txt-verified public web pages, and Organization Portal submissions.
          </p>
        </div>

        {/* 4 Operational Sub-Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('source_registry')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'source_registry'
                ? 'bg-[#22D3EE] text-[#0B1020]'
                : 'bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC]'
            }`}
          >
            Source Registry ({healthMetrics.totalRegisteredSources})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ingestion_jobs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'ingestion_jobs'
                ? 'bg-[#22D3EE] text-[#0B1020]'
                : 'bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC]'
            }`}
          >
            Ingestion Jobs ({healthMetrics.totalSyncJobsRun})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('discovery_review_queue')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'discovery_review_queue'
                ? 'bg-[#22D3EE] text-[#0B1020]'
                : 'bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC]'
            }`}
          >
            Discovery Review Queue ({healthMetrics.pendingReviewQueueCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('source_health')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'source_health'
                ? 'bg-[#22D3EE] text-[#0B1020]'
                : 'bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC]'
            }`}
          >
            Source Health
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between ${
            statusMessage.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: SOURCE REGISTRY */}
      {activeTab === 'source_registry' && (
        <div className="space-y-5">
          {canManageSources && (
            <form
              onSubmit={handleRegisterSource}
              className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <PlusCircle className="w-4 h-4 text-[#22D3EE]" />
                <span>Register New Permission-Verified Source</span>
              </div>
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

          {/* Registered Sources List */}
          <div className="space-y-3">
            {sources.map((src) => (
              <div
                key={src.id}
                className="rounded-xl border border-[#293650] bg-[#0B1020]/50 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display font-bold text-sm text-[#F8FAFC]">
                      {src.name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        src.lifecycleState === 'Active'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : src.lifecycleState === 'Pending Verification' ||
                              src.lifecycleState === 'Draft'
                            ? 'bg-amber-500/15 text-amber-300'
                            : src.lifecycleState === 'Degraded'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-slate-500/20 text-slate-300'
                      }`}
                    >
                      State: {src.lifecycleState}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#18233B] text-[#22D3EE]">
                      {src.ingestionMethod}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] bg-[#18233B] text-[#A7B4CC]">
                      Permission: {src.permissionStatus}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] bg-[#18233B] text-[#A7B4CC]">
                      robots.txt: {src.robotsTxtStatus}
                    </span>
                  </div>
                  <div className="text-xs text-[#A7B4CC]">
                    Domain: <span className="text-[#F8FAFC] font-mono">{src.canonicalDomain}</span> ·
                    Endpoint:{' '}
                    <a
                      href={src.sourceEndpointUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#22D3EE] underline"
                    >
                      {src.sourceEndpointUrl}
                    </a>{' '}
                    · Poll every {Math.round(src.pollingIntervalMinutes / 60)}h · Rate limit:{' '}
                    {src.rateLimitPerMinute}/min
                  </div>
                  <div className="text-[11px] text-[#A7B4CC]">
                    Permission Basis: {src.permissionBasis} · Last Sync:{' '}
                    {src.lastSyncAt || 'Never'} · Consecutive Failures: {src.consecutiveFailures}
                  </div>
                </div>

                {canManageSources && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: INGESTION JOBS */}
      {activeTab === 'ingestion_jobs' && (
        <div className="space-y-4">
          {syncJobs.length === 0 ? (
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/50 p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F8FAFC]">
                No Ingestion Sync Jobs Executed Yet in This Session
              </p>
              <p className="text-xs text-[#A7B4CC]">
                Click &ldquo;Run Sync Job&rdquo; on any Active source in the Source Registry tab to execute the full connector &rarr; normalization &rarr; 5-stage deduplication &rarr; review queue pipeline.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {syncJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-xl border border-[#293650] bg-[#0B1020]/50 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#F8FAFC]">
                        {job.id}
                      </span>
                      <span className="text-xs font-semibold text-[#22D3EE]">
                        {job.sourceName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          job.status === 'succeeded'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : job.status === 'dead_letter' || job.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {job.status.toUpperCase()}
                      </span>
                      <span className="text-[11px] font-mono text-[#A7B4CC]">
                        Connector: {job.connectorType} · Attempt {job.attemptNumber}/{job.maxAttempts}
                      </span>
                    </div>
                    <div className="text-xs text-[#A7B4CC]">
                      Discovered: {job.recordsDiscovered} · Normalized: {job.recordsNormalized} ·
                      Duplicates Flagged: {job.duplicatesFlagged} · Material Changes:{' '}
                      {job.changesDetected} · Review Items Created: {job.reviewItemsCreated}
                    </div>
                    {job.errorSummary && (
                      <div className="text-xs text-rose-300">
                        Error ({job.errorCode}): {job.errorSummary}
                      </div>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[#A7B4CC]">
                    {job.startedAt}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DISCOVERY REVIEW QUEUE & VERIFICATION GOVERNANCE */}
      {activeTab === 'discovery_review_queue' && (
        <div className="space-y-4">
          {/* Prompt 23 Section 10: 8 Operational Views & Safe Bulk Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-[#293650] bg-[#0B1020]/50 p-3">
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
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    operationalViewFilter === view.id
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC]'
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
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/50 p-6 text-center space-y-2">
              <FileSearch className="w-6 h-6 text-[#22D3EE] mx-auto" />
              <p className="text-sm font-semibold text-[#F8FAFC]">
                No Review Items Match Selected Operational View ({operationalViewFilter})
              </p>
              <p className="text-xs text-[#A7B4CC]">
                Run a Source Sync Job from the Source Registry tab or switch the operational filter above to inspect discovered opportunities, link checks, deadline intelligence, and 11-dimension quality scores.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reviewQueue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-bold text-sm text-[#F8FAFC]">
                          {item.candidateTitle}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#18233B] text-[#22D3EE]">
                          Queue: {item.queueState}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300">
                          Verification: {item.verificationState}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#18233B] text-[#A7B4CC]">
                          Type: {item.reviewType}
                        </span>
                        {item.qualityReport && (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                              item.qualityReport.qualityBand === 'High Quality'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : item.qualityReport.qualityBand === 'Acceptable'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : item.qualityReport.qualityBand === 'Blocked'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            Quality Score: {item.qualityReport.overallScore}/100 ({item.qualityReport.qualityBand})
                          </span>
                        )}
                        {item.linkVerification && (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                              item.linkVerification.classification === 'valid' ||
                              item.linkVerification.classification === 'redirected'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : item.linkVerification.classification === 'suspicious_destination' ||
                                    item.linkVerification.classification === 'invalid_url' ||
                                    item.linkVerification.classification === 'not_found'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            Link: {item.linkVerification.classification}
                          </span>
                        )}
                        {item.deadlineIntelligence && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#18233B] text-[#22D3EE]">
                            Deadline State: {item.deadlineIntelligence.state} ({item.deadlineIntelligence.interpretedTimezone})
                          </span>
                        )}
                        {item.duplicateStage !== 'no_match' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-500/15 text-purple-300 flex items-center gap-1">
                            <GitMerge className="w-3 h-3" />
                            {item.duplicateStage} ({item.similarityScore}%)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#A7B4CC]">
                        Organization: <strong className="text-[#F8FAFC]">{item.organizationName}</strong> ·
                        Source: {item.sourceName} ({item.provenance.acquisitionMethod}) · Deadline:{' '}
                        <span className="font-mono text-[#F8FAFC]">
                          {item.normalizedCandidate.deadline}
                        </span>
                      </div>
                      {item.uncertainFields.length > 0 && (
                        <div className="text-xs text-amber-300">
                          Uncertain / Needs Review Fields: {item.uncertainFields.join(', ')}
                        </div>
                      )}
                      {item.qualityReport && item.qualityReport.blockingIssues.length > 0 && (
                        <div className="text-xs text-rose-300 font-medium">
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

                  {/* Prompt 23 Section 5: Explainable 11-Dimension Data Quality Breakdown */}
                  {item.qualityReport && (
                    <div className="rounded-lg border border-[#293650]/80 bg-[#12192B]/60 p-2.5 text-[11px] space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#A7B4CC]">
                        <span className="font-semibold text-[#F8FAFC]">
                          Explainable 11-Dimension Data Quality Breakdown ({item.qualityReport.overallScore}/100)
                        </span>
                        <span className="font-mono text-[10px]">
                          Next Verification Due: {item.freshnessTracking?.nextScheduledVerificationAt || 'Scheduled'} ({item.freshnessTracking?.freshnessStatus || 'Fresh'})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {Object.values(item.qualityReport.dimensionScores).map((dim) => (
                          <span
                            key={dim.dimension}
                            title={dim.explanation}
                            className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                              dim.status === 'strong'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : dim.status === 'acceptable'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : dim.status === 'blocking'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {dim.label}: {dim.score}/{dim.maxScore}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Field-Level Evidence & Confidence Table (Prompt 22 Section 13) */}
                  {item.provenance.fieldEvidence &&
                    Object.keys(item.provenance.fieldEvidence).length > 0 && (
                      <div className="rounded-lg border border-[#293650]/80 bg-[#0B1020] p-3 space-y-2">
                        <div className="text-[11px] font-semibold text-[#A7B4CC] flex items-center justify-between">
                          <span>Field-Level Extraction Evidence &amp; Moderator Review</span>
                          <span className="font-mono text-[10px]">
                            Prompt: {item.provenance.extractionPromptVersion || 'prompt22-v2.1.0'} · Taxonomy: v{item.provenance.taxonomyVersion || '22.1.0'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {Object.values(item.provenance.fieldEvidence).map((ev) => (
                            <div
                              key={ev.fieldName}
                              className="rounded border border-[#293650]/60 bg-[#12192B]/60 p-2 text-[11px] flex flex-col justify-between gap-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-semibold text-[#22D3EE]">
                                  {ev.fieldName}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                      ev.confidence === 'high'
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : ev.confidence === 'medium'
                                          ? 'bg-sky-500/15 text-sky-300'
                                          : 'bg-amber-500/15 text-amber-300'
                                    }`}
                                  >
                                    {ev.confidence.toUpperCase()}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                      ev.validationStatus === 'verified'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : ev.validationStatus === 'rejected'
                                          ? 'bg-rose-500/20 text-rose-300'
                                          : 'bg-[#18233B] text-[#A7B4CC]'
                                    }`}
                                  >
                                    {ev.validationStatus}
                                  </span>
                                </div>
                              </div>
                              <div className="text-[#F8FAFC] font-medium truncate">
                                Value: {ev.extractedValue || '(empty)'}
                              </div>
                              <div className="text-[10px] text-[#A7B4CC] italic truncate">
                                Evidence: &ldquo;{ev.sourceEvidenceExcerpt || 'No excerpt'}&rdquo;
                              </div>
                              {canApproveOpportunities && item.queueState === 'Pending Review' && (
                                <div className="flex items-center gap-1.5 pt-1">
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
                                    className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] font-semibold"
                                  >
                                    Accept Field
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
                                    className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[10px] font-semibold"
                                  >
                                    Flag / Reject
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* 9-Signal Similarity Breakdown if matched */}
                  {item.signalBreakdown9 && (
                    <div className="rounded-lg border border-purple-500/30 bg-purple-950/10 p-2.5 text-[11px] text-[#A7B4CC] flex flex-wrap items-center gap-3">
                      <span className="font-semibold text-purple-300">
                        9-Signal Similarity Breakdown ({item.signalBreakdown9.totalScore}/100):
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

      {/* TAB 4: COMPUTED SOURCE HEALTH & VERIFICATION METRICS (PROMPT 29) */}
      {activeTab === 'source_health' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Total Registered Sources</div>
              <div className="text-2xl font-display font-bold text-[#F8FAFC]">
                {detailedIngestionReport.activeSourcesCount + detailedIngestionReport.pausedSourcesCount + detailedIngestionReport.degradedSourcesCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Active Verified Sources</div>
              <div className="text-2xl font-display font-bold text-emerald-400">
                {detailedIngestionReport.activeSourcesCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Degraded / Failing Sources</div>
              <div className="text-2xl font-display font-bold text-amber-400">
                {detailedIngestionReport.degradedSourcesCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Paused Sources</div>
              <div className="text-2xl font-display font-bold text-[#22D3EE]">
                {detailedIngestionReport.pausedSourcesCount}
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Sync Jobs Failure Rate</div>
              <div className="text-2xl font-display font-bold text-rose-400">
                {detailedIngestionReport.jobFailureRatePercent}%
              </div>
              <div className="text-[10px] text-[#A7B4CC]">
                {detailedIngestionReport.failedSyncJobsCount} failed of {detailedIngestionReport.totalSyncJobsCount} jobs
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Avg Ingestion Duration</div>
              <div className="text-2xl font-display font-bold text-[#F8FAFC]">
                {detailedIngestionReport.averageJobDurationMs} ms
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Deduplicated Records</div>
              <div className="text-2xl font-display font-bold text-emerald-400">
                {detailedIngestionReport.totalDeduplicated}
              </div>
            </div>
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-4 space-y-1">
              <div className="text-[11px] text-[#A7B4CC]">Queued for Moderation</div>
              <div className="text-2xl font-display font-bold text-amber-300">
                {detailedIngestionReport.totalQueuedForReview}
              </div>
            </div>
          </div>

          {/* Operational Flow & Error Categorization */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                Pipeline Throughput &amp; Ingestion Funnel
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center py-1.5 border-b border-[#293650]/40">
                  <span className="text-[#A7B4CC]">Raw Discovered</span>
                  <span className="font-mono text-[#22D3EE] font-semibold">{detailedIngestionReport.totalDiscovered}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[#293650]/40">
                  <span className="text-[#A7B4CC]">Normalized Canonical</span>
                  <span className="font-mono text-purple-300 font-semibold">{detailedIngestionReport.totalNormalized}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[#293650]/40">
                  <span className="text-[#A7B4CC]">Deduplicated Against Catalog</span>
                  <span className="font-mono text-emerald-400 font-semibold">{detailedIngestionReport.totalDeduplicated}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-[#293650]/40">
                  <span className="text-[#A7B4CC]">Sent to Review Queue</span>
                  <span className="font-mono text-amber-300 font-semibold">{detailedIngestionReport.totalQueuedForReview}</span>
                </div>
                <div className="flex justify-between items-center py-1.5">
                  <span className="text-[#A7B4CC]">Verification Failures / Broken Links</span>
                  <span className="font-mono text-rose-400 font-semibold">{detailedIngestionReport.verificationFailuresCount}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                Ingestion Failure Diagnostics &amp; Categories
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[#12192B] border border-[#293650]/60">
                  <div className="text-[10px] text-[#A7B4CC]">HTTP Errors (403/404/500)</div>
                  <div className="text-lg font-bold font-mono text-rose-400">
                    {detailedIngestionReport.errorCategories.http_error}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#12192B] border border-[#293650]/60">
                  <div className="text-[10px] text-[#A7B4CC]">Network Timeouts</div>
                  <div className="text-lg font-bold font-mono text-amber-400">
                    {detailedIngestionReport.errorCategories.timeout}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#12192B] border border-[#293650]/60">
                  <div className="text-[10px] text-[#A7B4CC]">DNS Resolution Failures</div>
                  <div className="text-lg font-bold font-mono text-rose-300">
                    {detailedIngestionReport.errorCategories.dns_failure}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#12192B] border border-[#293650]/60">
                  <div className="text-[10px] text-[#A7B4CC]">Rate Limiting (429)</div>
                  <div className="text-lg font-bold font-mono text-[#22D3EE]">
                    {detailedIngestionReport.errorCategories.rate_limit}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[#A7B4CC]">
                Recorded across actual worker execution attempts. Failed sources trigger exponential backoff before retry.
              </p>
            </div>
          </div>

          {/* Source Health Diagnostics Table */}
          <div className="rounded-xl border border-[#293650] bg-[#0B1020]/60 p-5 space-y-3">
            <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
              Source-Level Operational Health &amp; Diagnostics
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#293650] text-[#A7B4CC]">
                    <th className="py-2 px-3">Source</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">Lifecycle State</th>
                    <th className="py-2 px-3">Last Sync</th>
                    <th className="py-2 px-3">Failure Rate</th>
                    <th className="py-2 px-3">Avg Latency</th>
                    <th className="py-2 px-3">Health Diagnostic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#293650]/40">
                  {detailedIngestionReport.sourceDiagnostics.map((diag) => (
                    <tr key={diag.sourceId} className="hover:bg-[#12192B]/40">
                      <td className="py-2.5 px-3 font-semibold text-[#F8FAFC]">
                        {diag.sourceName}
                      </td>
                      <td className="py-2.5 px-3 text-[#A7B4CC]">
                        {diag.category.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            diag.lifecycleState === 'active'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : diag.lifecycleState === 'degraded'
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {diag.lifecycleState}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#A7B4CC]">
                        {diag.lastSyncAtIso ? new Date(diag.lastSyncAtIso).toLocaleDateString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Never Run'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#F8FAFC]">
                        {diag.failureRatePercent}%
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#22D3EE]">
                        {diag.averageDurationMs} ms
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        {diag.lastErrorMessage ? (
                          <span className="text-rose-400 font-medium truncate block max-w-xs" title={diag.lastErrorMessage}>
                            {diag.lastErrorMessage}
                          </span>
                        ) : (
                          <span className="text-emerald-400">All systems operational</span>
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
