'use client';

import React, { useState, useMemo } from 'react';
import {
  Database,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  RefreshCw,
  Plus,
  Play,
  RotateCcw,
  ShieldCheck,
  GitCompare,
  FileSearch,
  Activity,
  ClipboardList,
  History,
  Wrench,
  Pause,
  Lock,
  ArrowRight,
  Layers,
} from 'lucide-react';
import {
  OpportunityRecord,
  IssueReportRecord,
  OpportunityCategory,
  SourceCategory,
  OPPORTUNITY_CATEGORIES,
} from '@/lib/opportunities-data';
import {
  RegisteredSource,
  NormalizedOpportunityCandidate,
  DuplicateCandidateMatch,
  SourceChangeDiff,
  VerificationQueueItem,
  IngestionRunRecord,
  GovernanceAuditLogEntry,
  RegistrySourceType,
  IngestionMethod,
} from '@/lib/ingestion/ingestion-types';
import {
  FRESHNESS_POLICIES,
  INITIAL_REGISTERED_SOURCES,
  DEMO_SOURCE_CDAC,
  DEMO_FIXTURE_EXTRACTIONS,
  INITIAL_NORMALIZED_CANDIDATES,
  INITIAL_DUPLICATE_MATCHES,
  INITIAL_CHANGE_DIFFS,
  INITIAL_VERIFICATION_QUEUE,
  INITIAL_INGESTION_RUNS,
  INITIAL_AUDIT_LOGS,
} from '@/lib/ingestion/ingestion-data';
import {
  canonicalizeUrl,
  normalizeDeadline,
  normalizeCategory,
  normalizeExtractionToCandidate,
} from '@/lib/ingestion/normalization';
import {
  detectDuplicates,
  mergeDuplicateRecords,
} from '@/lib/ingestion/deduplication';
import {
  detectSourceChanges,
  handleSourceFailure,
} from '@/lib/ingestion/change-detection';
import {
  executeStagedIngestionRun,
  candidateToOpportunityRecord,
  buildUnifiedVerificationQueue,
  computeSourceHealthMetrics,
  globalSourceLockManager,
} from '@/lib/ingestion/ingestion-service';
import {
  Button,
  FormField,
  TextInput,
  SelectInput,
  TextareaInput,
  AccessibleModal,
  InlineAlert,
  EmptyStateCard,
} from '@/components/ui/design-system';

export type IngestionStudioModule =
  | 'overview'
  | 'sources'
  | 'runs'
  | 'extraction'
  | 'duplicates'
  | 'changes'
  | 'queue'
  | 'health'
  | 'audit'
  | 'testing';

interface IngestionGovernanceStudioProps {
  activeBrandName: string;
  isAdmin: boolean;
  userEmail: string | null;
  opportunities: OpportunityRecord[];
  reports: IssueReportRecord[];
  onUpsertOpportunity: (opp: OpportunityRecord, persistToFirestore?: boolean) => Promise<void>;
  onModerateOpportunity: (
    oppId: string,
    newStatus: 'published' | 'pending_review' | 'expired'
  ) => Promise<void>;
  onResolveIssueReport: (
    reportId: string,
    status: 'resolved' | 'dismissed',
    resolutionNotes: string
  ) => Promise<void>;
  onResetDemoOpportunities: () => void;
  onNavigateToRadar: (inspectOppId?: string) => void;
}

export default function IngestionGovernanceStudio({
  activeBrandName,
  isAdmin,
  userEmail,
  opportunities,
  reports,
  onUpsertOpportunity,
  onModerateOpportunity,
  onResolveIssueReport,
  onResetDemoOpportunities,
  onNavigateToRadar,
}: IngestionGovernanceStudioProps) {
  const [activeModule, setActiveModule] = useState<IngestionStudioModule>('overview');

  // Core Ingestion & Governance State
  const [sources, setSources] = useState<RegisteredSource[]>(INITIAL_REGISTERED_SOURCES);
  const [candidates, setCandidates] = useState<NormalizedOpportunityCandidate[]>(
    INITIAL_NORMALIZED_CANDIDATES
  );
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateCandidateMatch[]>(
    INITIAL_DUPLICATE_MATCHES
  );
  const [changeDiffs, setChangeDiffs] = useState<SourceChangeDiff[]>(INITIAL_CHANGE_DIFFS);
  const [ingestionQueue, setIngestionQueue] = useState<VerificationQueueItem[]>(
    INITIAL_VERIFICATION_QUEUE
  );
  const [runs, setRuns] = useState<IngestionRunRecord[]>(INITIAL_INGESTION_RUNS);
  const [auditLogs, setAuditLogs] = useState<GovernanceAuditLogEntry[]>(INITIAL_AUDIT_LOGS);

  // 12-Step Controlled Demo Progress State (0 = not started, 1..6 = milestones covering all 12 steps)
  const [demoStep, setDemoStep] = useState<number>(0);

  // Filter & Selection State across modules
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceStatusFilter, setSourceStatusFilter] = useState<string>('ALL');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<string>('ALL');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>(
    INITIAL_NORMALIZED_CANDIDATES[0]?.id || ''
  );
  const [probeLoadingId, setProbeLoadingId] = useState<string | null>(null);

  // Add Source Modal State
  const [showAddSourceModal, setShowAddSourceModal] = useState(false);
  const [newSourceForm, setNewSourceForm] = useState({
    name: '',
    organization: '',
    canonicalUrl: 'https://',
    sourceCategory: 'Official source' as SourceCategory,
    sourceType: 'Official organization' as RegistrySourceType,
    ingestionMethod: 'Permitted public page extraction' as IngestionMethod,
    supportedCategory: 'Internships' as OpportunityCategory,
    pollingFrequencyHours: 12,
    accessConstraintsNotes: 'Public careers notice page. Respects robots.txt and rate limits.',
  });
  const [newSourceError, setNewSourceError] = useState<string | null>(null);

  // Reviewer Action Modal / Reason Prompt State
  const [decisionNoteInput, setDecisionNoteInput] = useState<Record<string, string>>({});
  const [editCandidateModal, setEditCandidateModal] =
    useState<NormalizedOpportunityCandidate | null>(null);
  const [editDeadlineValue, setEditDeadlineValue] = useState('');
  const [editCompensationValue, setEditCompensationValue] = useState('');
  const [editReasonValue, setEditReasonValue] = useState('');

  // Module J Sandbox Interactive State
  const [sandboxUrl, setSandboxUrl] = useState(
    'https://www.nrsc.gov.in/careers/internships/?utm_source=whatsapp&utm_medium=group&fbclid=IwAR123#apply'
  );
  const [sandboxDeadlineText, setSandboxDeadlineText] = useState(
    'Expected to open in March 2027 (Tentative)'
  );
  const [sandboxCategoryText, setSandboxCategoryText] = useState(
    'AICTE National Research Fellowship'
  );

  const actorEmail = userEmail || 'demo-reviewer@maukaloop.local';
  const actorRole: GovernanceAuditLogEntry['actorRole'] = isAdmin
    ? 'Authenticated Admin'
    : 'Demo Reviewer (Local Session)';

  const appendAuditLog = (
    actionType: GovernanceAuditLogEntry['actionType'],
    targetId: string,
    targetTitle: string,
    reason: string,
    changeSummary: string,
    isDemoData = false
  ) => {
    const entry: GovernanceAuditLogEntry = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: '2026-11-01 11:25 IST',
      actorId: userEmail || 'session-reviewer',
      actorEmail,
      actorRole,
      actionType,
      targetId,
      targetTitle,
      reason,
      changeSummary,
      isDemoData,
    };
    setAuditLogs((prev) => [entry, ...prev]);
  };

  // Unified Verification Queue (merges ingestion items + open student IssueReports)
  const unifiedQueue = useMemo(() => {
    return buildUnifiedVerificationQueue(ingestionQueue, reports, opportunities);
  }, [ingestionQueue, reports, opportunities]);

  // Dynamic Source Health & Pipeline Metrics
  const healthMetrics = useMemo(() => {
    return computeSourceHealthMetrics({
      sources,
      candidates,
      queue: unifiedQueue,
      diffs: changeDiffs,
      duplicates: duplicateMatches,
      opportunities,
    });
  }, [sources, candidates, unifiedQueue, changeDiffs, duplicateMatches, opportunities]);

  const filteredSources = useMemo(() => {
    return sources.filter((s) => {
      if (sourceStatusFilter !== 'ALL' && s.status !== sourceStatusFilter) return false;
      if (sourceTypeFilter !== 'ALL' && s.sourceType !== sourceTypeFilter) return false;
      if (sourceSearch.trim()) {
        const q = sourceSearch.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.organization.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          s.canonicalUrl.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sources, sourceStatusFilter, sourceTypeFilter, sourceSearch]);

  const selectedCandidate = useMemo(() => {
    return candidates.find((c) => c.id === selectedCandidateId) || candidates[0] || null;
  }, [candidates, selectedCandidateId]);

  // ==========================================================================
  // 12-STEP CONTROLLED DEMONSTRATION WORKFLOW RUNNER (SECTION 11)
  // ==========================================================================
  const handleRunNextDemoMilestone = async () => {
    if (demoStep === 0) {
      // Steps 1, 2, 3, 4: Register Demo Source -> Discover -> Extract -> Normalize
      setSources((prev) =>
        prev.some((s) => s.id === DEMO_SOURCE_CDAC.id) ? prev : [DEMO_SOURCE_CDAC, ...prev]
      );

      const result = executeStagedIngestionRun({
        source: DEMO_SOURCE_CDAC,
        payloads: [DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery],
        existingOpportunities: opportunities,
        triggerType: 'controlled_demo_fixture',
        idempotencyKey: `demo-step1-${Date.now()}`,
      });

      setRuns((prev) => [result.runRecord, ...prev]);
      setCandidates((prev) => {
        const nextIds = new Set(result.newCandidates.map((c) => c.id));
        return [...result.newCandidates, ...prev.filter((p) => !nextIds.has(p.id))];
      });
      if (result.newCandidates[0]) {
        setSelectedCandidateId(result.newCandidates[0].id);
      }
      setIngestionQueue((prev) => [...result.newQueueItems, ...prev]);

      appendAuditLog(
        'DEMO_WORKFLOW_STEP',
        DEMO_SOURCE_CDAC.id,
        'Steps 1–4: Source Registered, Extracted & Normalized (C-DAC HPC Winter Internship)',
        'Executed synthetic fixture primaryOfficialDiscovery.',
        'Canonicalized URL (stripped utm_source), parsed "22 November 2026" -> 2026-11-22 IST, queued for verification.',
        true
      );
      setDemoStep(1);
      setActiveModule('extraction');
      return;
    }

    if (demoStep === 1) {
      // Steps 5 & 6: Conflicting Aggregator Duplicate Discovered -> Reviewer Inspects & Links Alternate Source
      const primaryCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
        DEMO_SOURCE_CDAC
      );
      const tempOpp = candidateToOpportunityRecord(
        primaryCand,
        actorEmail,
        'Baseline official record for duplicate comparison',
        false
      );

      const aggSource =
        sources.find((s) => s.id === 'src-unstop-partner-feed') || INITIAL_REGISTERED_SOURCES[5];
      const dupCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.conflictingAggregatorDuplicate,
        aggSource
      );

      const detected = detectDuplicates(dupCand, [tempOpp, ...opportunities]);
      setCandidates((prev) =>
        prev.some((c) => c.id === dupCand.id) ? prev : [dupCand, ...prev]
      );
      if (detected.length > 0) {
        setDuplicateMatches((prev) => [
          detected[0],
          ...prev.filter((d) => d.id !== detected[0].id),
        ]);
      }

      appendAuditLog(
        'DEMO_WORKFLOW_STEP',
        dupCand.id,
        'Steps 5–6: Conflicting Aggregator Duplicate Flagged (INR 45k vs Official INR 15k)',
        'Deterministic duplicate detector matched canonical URL & organization (Score: 95%).',
        'Flagged stipend conflict (INR 45,000 unverified vs INR 15,000 official) and deadline conflict (Nov 25 vs Nov 22).',
        true
      );
      setDemoStep(2);
      setActiveModule('duplicates');
      return;
    }

    if (demoStep === 2) {
      // Step 7: Reviewer resolves duplicate (preserving official verified fields) & publishes C-DAC Demo Opportunity to Radar
      const primaryCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
        DEMO_SOURCE_CDAC
      );
      const publishedDemoOpp = candidateToOpportunityRecord(
        {
          ...primaryCand,
          alternateSources: [
            {
              sourceId: 'src-unstop-partner-feed',
              sourceName: 'Unstop Verified Campus Hackathons & Challenges Directory',
              sourceUrl:
                'https://unstop.com/internships/cdac-hpc-ai-winter-internship-2027-demo',
              sourceType: 'Trusted third-party source',
              discoveredAt: '2026-11-01 11:05 IST',
            },
          ],
        },
        actorEmail,
        'Verified against C-DAC official circular; preserved INR 15,000/mo stipend and 2026-11-22 deadline over conflicting aggregator claim.',
        true
      );

      await onUpsertOpportunity(publishedDemoOpp, false);

      setDuplicateMatches((prev) =>
        prev.map((d) =>
          d.newCandidateId.includes('cdac')
            ? {
                ...d,
                status: 'merged',
                resolvedBy: actorEmail,
                resolvedAt: '2026-11-01 11:15 IST',
                resolutionNotes:
                  'Merged alternate source reference while preserving official C-DAC stipend (INR 15,000) and deadline (2026-11-22).',
              }
            : d
        )
      );

      setIngestionQueue((prev) =>
        prev.map((q) =>
          q.targetOpportunityId === primaryCand.id
            ? {
                ...q,
                status: 'verified_published',
                reviewedBy: actorEmail,
                reviewerDecisionNotes: 'Verified official C-DAC evidence snippets and published.',
              }
            : q
        )
      );

      appendAuditLog(
        'OPPORTUNITY_VERIFIED_PUBLISHED',
        publishedDemoOpp.id,
        publishedDemoOpp.title,
        'Step 7: Verified official C-DAC evidence and published to Opportunity Radar (labeled Demo Data).',
        'Status: published · Deadline: 2026-11-22 · Preserved verified INR 15,000/mo stipend.',
        true
      );
      setDemoStep(3);
      setActiveModule('queue');
      return;
    }

    if (demoStep === 3) {
      // Steps 8, 9, 10: Later Fixture Changes Deadline (2026-11-22 -> 2026-11-29) & Application URL -> Diff Engine Enters Review Queue
      const primaryCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
        DEMO_SOURCE_CDAC
      );
      const currentOpp =
        opportunities.find((o) => o.id === 'opp-ext-demo-cdac-v1') ||
        candidateToOpportunityRecord(primaryCand, actorEmail, 'Verified', true);

      const updatedCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.officialDeadlineAndUrlUpdate,
        DEMO_SOURCE_CDAC
      );

      const diffs = detectSourceChanges(currentOpp, updatedCand);
      setChangeDiffs((prev) => [...diffs, ...prev]);

      // Attach non-alarming materialChangePending banner to the live Opportunity Radar record
      await onUpsertOpportunity(
        {
          ...currentOpp,
          materialChangePending: {
            summary:
              'Official Corrigendum II detected: Deadline extended to 2026-11-29 and application portal URL updated (Awaiting curator confirmation).',
            detectedAt: '2026-11-01 11:20 IST',
            severity: 'Critical',
          },
        },
        false
      );

      const diffQueueItems: VerificationQueueItem[] = diffs.map((d) => ({
        id: `vq-demo-diff-${d.id}`,
        targetOpportunityId: currentOpp.id,
        changeDiffId: d.id,
        title: currentOpp.title,
        organization: currentOpp.organization,
        category: currentOpp.category,
        sourceClassification: 'Official source',
        sourceName: DEMO_SOURCE_CDAC.name,
        officialSourceUrl: updatedCand.officialDetailUrl,
        officialApplicationUrl: updatedCand.officialApplicationUrl,
        lastVerifiedTimestamp: currentOpp.lastChecked,
        deadline: `${d.previousValue} -> ${d.newValue}`,
        deadlineConfidence: 'Confirmed fixed date (IST)',
        eligibilitySummary: '2nd, 3rd & Final Year B.Tech/M.Tech (2027, 2028, 2029)',
        queueReason: 'Material deadline or URL change',
        severity: d.severity,
        missingOrUncertainFields: [],
        evidenceSummary: d.evidenceSnippet,
        suggestedActions: ['Approve change & update published record', 'Reject diff'],
        status: 'pending',
        createdAt: '2026-11-01 11:20 IST',
        updatedAt: '2026-11-01 11:20 IST',
        isDemoData: true,
      }));

      setIngestionQueue((prev) => [...diffQueueItems, ...prev]);

      appendAuditLog(
        'DEMO_WORKFLOW_STEP',
        currentOpp.id,
        'Steps 8–10: Corrigendum II Source Diffs Detected (Deadline & Application URL)',
        `Diff engine detected ${diffs.length} changes without blindly overwriting the live listing.`,
        'Flagged Critical deadline change (2026-11-22 -> 2026-11-29) and URL update in Review Queue.',
        true
      );
      setDemoStep(4);
      setActiveModule('changes');
      return;
    }

    if (demoStep === 4) {
      // Steps 11 & 12: Reviewer Approves Correction -> Published Record Updated & Audit Log Recorded
      const primaryCand = normalizeExtractionToCandidate(
        DEMO_FIXTURE_EXTRACTIONS.officialDeadlineAndUrlUpdate,
        DEMO_SOURCE_CDAC
      );
      const updatedOpp: OpportunityRecord = {
        ...candidateToOpportunityRecord(
          primaryCand,
          actorEmail,
          'Approved Corrigendum II: Extended deadline to 2026-11-29 and updated portal link.',
          true
        ),
        id: 'opp-ext-demo-cdac-v1',
        deadlineType: 'Extended',
        materialChangePending: null,
        revisionCount: 2,
      };

      await onUpsertOpportunity(updatedOpp, false);

      setChangeDiffs((prev) =>
        prev.map((d) =>
          d.opportunityId === 'opp-ext-demo-cdac-v1'
            ? {
                ...d,
                reviewStatus: 'approved_published',
                reviewerId: actorEmail,
                reviewedAt: '2026-11-01 11:25 IST',
                reviewerReason: 'Verified C-DAC Corrigendum II notice; approved deadline extension and v2 portal link.',
              }
            : d
        )
      );

      setIngestionQueue((prev) =>
        prev.map((q) =>
          q.targetOpportunityId === 'opp-ext-demo-cdac-v1'
            ? {
                ...q,
                status: 'verified_published',
                reviewedBy: actorEmail,
                reviewerDecisionNotes: 'Approved Corrigendum II changes.',
              }
            : q
        )
      );

      appendAuditLog(
        'CHANGE_DIFF_APPROVED',
        updatedOpp.id,
        updatedOpp.title,
        'Steps 11–12: Approved Corrigendum II deadline extension (2026-11-29) & application URL update.',
        'Updated published Opportunity Radar record to revision #2 and cleared pending-change warning.',
        true
      );
      setDemoStep(5);
      setActiveModule('audit');
    }
  };

  const handleResetDemoWorkflow = () => {
    globalSourceLockManager.resetAll();
    setSources(INITIAL_REGISTERED_SOURCES);
    setCandidates(INITIAL_NORMALIZED_CANDIDATES);
    setDuplicateMatches(INITIAL_DUPLICATE_MATCHES);
    setChangeDiffs(INITIAL_CHANGE_DIFFS);
    setIngestionQueue(INITIAL_VERIFICATION_QUEUE);
    setRuns(INITIAL_INGESTION_RUNS);
    setDemoStep(0);
    onResetDemoOpportunities();
    appendAuditLog(
      'DEMO_WORKFLOW_RESET',
      'demo-pipeline',
      'Controlled Demonstration Workflow Reset',
      'Reset all synthetic Demo Data fixtures without modifying production Firestore or user records.',
      'Restored baseline source registry and verification queue.',
      true
    );
  };

  // ==========================================================================
  // SOURCE REGISTRY ACTIONS (MODULE B)
  // ==========================================================================
  const handleAddSourceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setNewSourceError(null);

    const canon = canonicalizeUrl(newSourceForm.canonicalUrl);
    if (!canon.isValid) {
      setNewSourceError(canon.error || 'Please enter a valid http/https canonical URL.');
      return;
    }
    if (!newSourceForm.name.trim() || !newSourceForm.organization.trim()) {
      setNewSourceError('Source name and organization are required.');
      return;
    }

    const stableId = `src-${newSourceForm.organization
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32)}-${Date.now().toString().slice(-4)}`;

    const newSource: RegisteredSource = {
      id: stableId,
      name: newSourceForm.name.trim(),
      organization: newSourceForm.organization.trim(),
      canonicalUrl: canon.canonicalUrl,
      sourceCategory: newSourceForm.sourceCategory,
      sourceType: newSourceForm.sourceType,
      trustClassification:
        newSourceForm.sourceCategory === 'Official source'
          ? 'Official primary authority'
          : newSourceForm.sourceCategory === 'Community submission'
          ? 'Community untrusted (Mandatory manual verification)'
          : 'Secondary aggregator (Requires primary link verification)',
      supportedCategories: [newSourceForm.supportedCategory],
      geographicCoverage: 'Pan-India',
      ingestionMethod: newSourceForm.ingestionMethod,
      extractionCapabilities: ['Title', 'Deadline (IST)', 'Official Application Link'],
      pollingFrequencyHours: Number(newSourceForm.pollingFrequencyHours) || 12,
      freshnessThresholdHours: (Number(newSourceForm.pollingFrequencyHours) || 12) * 3,
      lastAttemptedCheck: null,
      lastSuccessfulCheck: null,
      lastContentChangeDetected: null,
      lastVerifiedTimestamp: null,
      status: 'never_checked',
      consecutiveFailures: 0,
      lastFailureReason: null,
      assignedReviewer: actorEmail,
      accessConstraintsNotes: newSourceForm.accessConstraintsNotes.trim(),
      robotsTxtCompliant: true,
      isSampleConfiguration: true,
      linkedOpportunityIds: [],
    };

    setSources((prev) => [newSource, ...prev]);
    appendAuditLog(
      'SOURCE_REGISTERED',
      newSource.id,
      newSource.name,
      `Registered new ${newSource.sourceType} (${newSource.ingestionMethod}).`,
      `Canonical URL: ${newSource.canonicalUrl}`,
      false
    );
    setShowAddSourceModal(false);
    setNewSourceForm({
      name: '',
      organization: '',
      canonicalUrl: 'https://',
      sourceCategory: 'Official source',
      sourceType: 'Official organization',
      ingestionMethod: 'Permitted public page extraction',
      supportedCategory: 'Internships',
      pollingFrequencyHours: 12,
      accessConstraintsNotes: 'Public careers notice page. Respects robots.txt and rate limits.',
    });
  };

  const handleToggleSourcePause = (source: RegisteredSource) => {
    const nextStatus = source.status === 'paused' ? 'active_healthy' : 'paused';
    setSources((prev) =>
      prev.map((s) => (s.id === source.id ? { ...s, status: nextStatus } : s))
    );
    appendAuditLog(
      'SOURCE_STATUS_CHANGED',
      source.id,
      source.name,
      `Administrator toggled source status to ${nextStatus}.`,
      `Previous status: ${source.status} -> New status: ${nextStatus}`,
      false
    );
  };

  const handleManualSourceCheck = async (
    source: RegisteredSource,
    mode: 'live_http_probe' | 'deterministic_fixture'
  ) => {
    setProbeLoadingId(source.id);
    const startedAt = '2026-11-01 11:30:00 IST';
    try {
      const res = await fetch('/api/ingestion/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceId: source.id,
          url: source.canonicalUrl,
          mode,
        }),
      });
      const data = await res.json();

      if (data.ok) {
        setSources((prev) =>
          prev.map((s) =>
            s.id === source.id
              ? {
                  ...s,
                  lastAttemptedCheck: '2026-11-01 11:30 IST',
                  lastSuccessfulCheck: '2026-11-01 11:30 IST',
                  lastVerifiedTimestamp: '2026-11-01 11:30 IST',
                  status: 'active_healthy',
                  consecutiveFailures: 0,
                  lastFailureReason: null,
                  isSampleConfiguration: mode === 'live_http_probe' ? false : s.isSampleConfiguration,
                }
              : s
          )
        );

        const newRun: IngestionRunRecord = {
          runId: `run-${Date.now()}`,
          sourceId: source.id,
          sourceName: source.name,
          triggerType: mode === 'live_http_probe' ? 'server_http_probe' : 'manual_admin',
          executionMode:
            mode === 'live_http_probe'
              ? 'server_api_live_check'
              : 'deterministic_fixture_demo',
          idempotencyKey: `idem-${source.id}-${Date.now()}`,
          startedAt,
          completedAt: '2026-11-01 11:30:02 IST',
          finalStatus: 'succeeded',
          recordsDiscovered: 1,
          recordsNormalized: 1,
          recordsRejected: 0,
          duplicateCandidatesCount: 0,
          recordsRequiringReview: 0,
          changesDetectedCount: 0,
          errorCount: 0,
          errorSummary: null,
          isDemoData: mode !== 'live_http_probe',
        };
        setRuns((prev) => [newRun, ...prev]);

        appendAuditLog(
          'MANUAL_CHECK_RUN',
          source.id,
          source.name,
          `Manual check (${mode}) succeeded (HTTP ${data.httpStatus || 200}).`,
          `Extracted title: "${data.extractedTitle}"`,
          mode !== 'live_http_probe'
        );
      } else {
        const failureResult = handleSourceFailure(
          source,
          opportunities,
          data.error || 'Upstream check failed',
          '2026-11-01 11:30 IST'
        );
        setSources((prev) =>
          prev.map((s) => (s.id === source.id ? failureResult.updatedSource : s))
        );
        for (const opp of failureResult.updatedOpportunities) {
          if (opp.staleVerificationWarning) {
            await onUpsertOpportunity(opp, false);
          }
        }

        const failedRun: IngestionRunRecord = {
          runId: `run-fail-${Date.now()}`,
          sourceId: source.id,
          sourceName: source.name,
          triggerType: mode === 'live_http_probe' ? 'server_http_probe' : 'manual_admin',
          executionMode:
            mode === 'live_http_probe'
              ? 'server_api_live_check'
              : 'deterministic_fixture_demo',
          idempotencyKey: `idem-fail-${source.id}-${Date.now()}`,
          startedAt,
          completedAt: '2026-11-01 11:30:03 IST',
          finalStatus: 'failed',
          recordsDiscovered: 0,
          recordsNormalized: 0,
          recordsRejected: 0,
          duplicateCandidatesCount: 0,
          recordsRequiringReview: 0,
          changesDetectedCount: 0,
          errorCount: 1,
          errorSummary: `${data.error}. Preserved published records with freshness warning.`,
          isDemoData: true,
        };
        setRuns((prev) => [failedRun, ...prev]);
      }
    } finally {
      setProbeLoadingId(null);
    }
  };

  const handleSimulateSourceOutage = async (source: RegisteredSource) => {
    const failureResult = handleSourceFailure(
      source,
      opportunities,
      'Simulated HTTP 503 Gateway Timeout (Testing Failure Backoff Policy)',
      '2026-11-01 11:32 IST'
    );
    setSources((prev) =>
      prev.map((s) => (s.id === source.id ? failureResult.updatedSource : s))
    );
    for (const opp of failureResult.updatedOpportunities) {
      if (opp.staleVerificationWarning) {
        await onUpsertOpportunity(opp, false);
      }
    }
    appendAuditLog(
      'SOURCE_STATUS_CHANGED',
      source.id,
      source.name,
      'Simulated temporary source unavailability (HTTP 503).',
      `Consecutive failures: ${failureResult.updatedSource.consecutiveFailures}. Linked opportunities preserved (NOT expired) with freshness warning.`,
      true
    );
  };

  // ==========================================================================
  // DUPLICATE, DIFF & VERIFICATION QUEUE ACTIONS (MODULES E, F, G)
  // ==========================================================================
  const handleResolveDuplicate = async (
    dup: DuplicateCandidateMatch,
    decision: 'merge_preserve_verified' | 'link_alternate' | 'reject_false_positive'
  ) => {
    const note =
      decisionNoteInput[dup.id]?.trim() ||
      (decision === 'reject_false_positive'
        ? 'Reviewed side-by-side: distinct cohorts/roles, keeping separate.'
        : 'Linked alternate source while preserving verified official fields.');

    const existingOpp = opportunities.find((o) => o.id === dup.existingOpportunityId);
    const candidate = candidates.find((c) => c.id === dup.newCandidateId);

    if (decision !== 'reject_false_positive' && existingOpp && candidate) {
      const merged = mergeDuplicateRecords(existingOpp, candidate, actorEmail, note, false);
      await onUpsertOpportunity(merged.mergedOpportunity, isAdmin && !merged.mergedOpportunity.isDemoData);
    } else if (decision === 'link_alternate' && existingOpp) {
      const updatedOpp: OpportunityRecord = {
        ...existingOpp,
        alternateSources: [
          ...(existingOpp.alternateSources || []),
          {
            sourceId: 'src-unstop-partner-feed',
            sourceName: dup.newCandidateSource,
            sourceUrl: 'https://unstop.com/hackathons',
            sourceType: 'Trusted third-party source',
            discoveredAt: '2026-11-01 IST',
          },
        ],
      };
      await onUpsertOpportunity(updatedOpp, isAdmin && !updatedOpp.isDemoData);
    }

    setDuplicateMatches((prev) =>
      prev.map((d) =>
        d.id === dup.id
          ? {
              ...d,
              status:
                decision === 'reject_false_positive'
                  ? 'rejected_false_positive'
                  : decision === 'link_alternate'
                  ? 'linked_alternate'
                  : 'merged',
              resolvedBy: actorEmail,
              resolvedAt: '2026-11-01 11:35 IST',
              resolutionNotes: note,
            }
          : d
      )
    );

    setIngestionQueue((prev) =>
      prev.map((q) =>
        q.duplicateMatchId === dup.id
          ? {
              ...q,
              status: decision === 'reject_false_positive' ? 'rejected' : 'merged',
              reviewedBy: actorEmail,
              reviewerDecisionNotes: note,
            }
          : q
      )
    );

    appendAuditLog(
      decision === 'reject_false_positive' ? 'DUPLICATE_FALSE_POSITIVE' : 'DUPLICATE_MERGED',
      dup.existingOpportunityId,
      dup.existingOpportunityTitle,
      note,
      `Decision: ${decision} on duplicate candidate "${dup.newCandidateTitle}" (Score: ${dup.score}%).`,
      Boolean(dup.isDemoData)
    );
  };

  const handleResolveDiff = async (
    diff: SourceChangeDiff,
    decision: 'approve' | 'reject'
  ) => {
    const note =
      decisionNoteInput[diff.id]?.trim() ||
      (decision === 'approve'
        ? `Verified official notice; approved ${diff.changeCategory} update.`
        : `Rejected unconfirmed change; retained existing verified value.`);

    const targetOpp = opportunities.find((o) => o.id === diff.opportunityId);
    if (decision === 'approve' && targetOpp) {
      const updatedOpp: OpportunityRecord = {
        ...targetOpp,
        deadline: diff.fieldChanged === 'deadline' ? diff.newValue : targetOpp.deadline,
        deadlineType:
          diff.fieldChanged === 'deadline' ? 'Extended' : targetOpp.deadlineType,
        officialUrl:
          diff.fieldChanged === 'officialUrl' ? diff.newValue : targetOpp.officialUrl,
        compensation:
          diff.fieldChanged === 'compensation' ? diff.newValue : targetOpp.compensation,
        lastChecked: '2026-11-01 Verified',
        materialChangePending: null,
        revisionCount: (targetOpp.revisionCount || 1) + 1,
      };
      await onUpsertOpportunity(updatedOpp, isAdmin && !updatedOpp.isDemoData);
    } else if (decision === 'reject' && targetOpp) {
      await onUpsertOpportunity(
        {
          ...targetOpp,
          materialChangePending: null,
        },
        false
      );
    }

    setChangeDiffs((prev) =>
      prev.map((d) =>
        d.id === diff.id
          ? {
              ...d,
              reviewStatus:
                decision === 'approve' ? 'approved_published' : 'rejected_discarded',
              reviewerId: actorEmail,
              reviewedAt: '2026-11-01 11:36 IST',
              reviewerReason: note,
            }
          : d
      )
    );

    setIngestionQueue((prev) =>
      prev.map((q) =>
        q.changeDiffId === diff.id
          ? {
              ...q,
              status: decision === 'approve' ? 'verified_published' : 'rejected',
              reviewedBy: actorEmail,
              reviewerDecisionNotes: note,
            }
          : q
      )
    );

    appendAuditLog(
      decision === 'approve' ? 'CHANGE_DIFF_APPROVED' : 'CHANGE_DIFF_REJECTED',
      diff.opportunityId,
      diff.opportunityTitle,
      note,
      `${diff.changeCategory}: "${diff.previousValue}" -> "${diff.newValue}" (${decision})`,
      Boolean(diff.isDemoData)
    );
  };

  const handleQueueDecision = async (
    item: VerificationQueueItem,
    action: 'verify_publish' | 'reject' | 'mark_expired' | 'escalate'
  ) => {
    const note = decisionNoteInput[item.id]?.trim() || '';
    if ((action === 'reject' || action === 'mark_expired') && !note) {
      setDecisionNoteInput((prev) => ({
        ...prev,
        [item.id]: 'Mandatory: Confirmed on official portal / missing confirmed deadline circular.',
      }));
      return;
    }

    const finalReason =
      note || 'Verified against primary source evidence and eligibility criteria.';

    if (item.issueReportId) {
      if (isAdmin) {
        await onResolveIssueReport(
          item.issueReportId,
          action === 'reject' ? 'dismissed' : 'resolved',
          finalReason
        );
      }
      if (action === 'mark_expired' && isAdmin) {
        await onModerateOpportunity(item.targetOpportunityId, 'expired');
      }
      appendAuditLog(
        'USER_REPORT_RESOLVED',
        item.targetOpportunityId,
        item.title,
        finalReason,
        `Queue action: ${action} on user report ${item.issueReportId}`,
        Boolean(item.isDemoData)
      );
      return;
    }

    if (item.changeDiffId) {
      const matchedDiff = changeDiffs.find((d) => d.id === item.changeDiffId);
      if (matchedDiff) {
        await handleResolveDiff(
          matchedDiff,
          action === 'verify_publish' ? 'approve' : 'reject'
        );
      }
      return;
    }

    if (item.duplicateMatchId) {
      const matchedDup = duplicateMatches.find((d) => d.id === item.duplicateMatchId);
      if (matchedDup) {
        await handleResolveDuplicate(
          matchedDup,
          action === 'reject' ? 'reject_false_positive' : 'link_alternate'
        );
      }
      return;
    }

    if (action === 'verify_publish' && item.candidateId) {
      const cand = candidates.find((c) => c.id === item.candidateId);
      if (cand) {
        const oppRecord = candidateToOpportunityRecord(
          cand,
          actorEmail,
          finalReason,
          true
        );
        await onUpsertOpportunity(oppRecord, isAdmin && !oppRecord.isDemoData);
        setCandidates((prev) =>
          prev.map((c) =>
            c.id === cand.id
              ? {
                  ...c,
                  lifecycleState: 'published',
                  lastVerifiedAt: '2026-11-01 11:40 IST',
                  verifiedBy: actorEmail,
                  verificationNotes: finalReason,
                }
              : c
          )
        );
      }
    }

    setIngestionQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              status:
                action === 'verify_publish'
                  ? 'verified_published'
                  : action === 'reject'
                  ? 'rejected'
                  : action === 'mark_expired'
                  ? 'closed_expired'
                  : 'escalated',
              reviewedBy: actorEmail,
              reviewerDecisionNotes: finalReason,
              updatedAt: '2026-11-01 11:40 IST',
            }
          : q
      )
    );

    appendAuditLog(
      action === 'verify_publish'
        ? 'OPPORTUNITY_VERIFIED_PUBLISHED'
        : action === 'mark_expired'
        ? 'OPPORTUNITY_MARKED_EXPIRED'
        : 'OPPORTUNITY_REJECTED',
      item.targetOpportunityId,
      item.title,
      finalReason,
      `Queue item ${item.id} transitioned to ${action}.`,
      Boolean(item.isDemoData)
    );
  };

  const handleSaveEditedCandidate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCandidateModal || !editReasonValue.trim()) return;

    const normDeadline = normalizeDeadline(editDeadlineValue, '2026-11-01');
    const updatedCand: NormalizedOpportunityCandidate = {
      ...editCandidateModal,
      deadline: normDeadline.deadline,
      deadlineType: normDeadline.deadlineType,
      deadlineConfidence: normDeadline.deadlineConfidence,
      compensation: editCompensationValue.trim() || editCandidateModal.compensation,
      fieldsRequiringReview: editCandidateModal.fieldsRequiringReview.filter(
        (f) =>
          (f !== 'deadline' || normDeadline.requiresReview) &&
          (f !== 'compensation' || !editCompensationValue.trim())
      ),
      revisionHistory: [
        ...editCandidateModal.revisionHistory,
        {
          revision: editCandidateModal.revisionHistory.length + 1,
          timestamp: '2026-11-01 11:42 IST',
          actor: actorEmail,
          summary: `Manual field override (${editReasonValue.trim()}): Deadline="${normDeadline.deadline}", Compensation="${editCompensationValue.trim()}"`,
        },
      ],
    };

    setCandidates((prev) =>
      prev.map((c) => (c.id === updatedCand.id ? updatedCand : c))
    );
    setIngestionQueue((prev) =>
      prev.map((q) =>
        q.candidateId === updatedCand.id
          ? {
              ...q,
              deadline: updatedCand.deadline,
              deadlineConfidence: updatedCand.deadlineConfidence,
              missingOrUncertainFields: updatedCand.fieldsRequiringReview,
            }
          : q
      )
    );

    appendAuditLog(
      'FIELD_MANUAL_OVERRIDE',
      updatedCand.id,
      updatedCand.title,
      editReasonValue.trim(),
      `Updated candidate fields: Deadline=${updatedCand.deadline}, Compensation=${updatedCand.compensation}`,
      updatedCand.isDemoData
    );
    setEditCandidateModal(null);
  };

  const moduleTabs: { id: IngestionStudioModule; label: string; badge?: number }[] = [
    { id: 'overview', label: 'A. Pipeline Overview' },
    { id: 'sources', label: 'B. Source Registry', badge: sources.length },
    { id: 'runs', label: 'C. Ingestion Runs', badge: runs.length },
    { id: 'extraction', label: 'D. Extraction Review', badge: candidates.length },
    {
      id: 'duplicates',
      label: 'E. Duplicate Review',
      badge: duplicateMatches.filter((d) => d.status === 'pending_review').length,
    },
    {
      id: 'changes',
      label: 'F. Change Detection',
      badge: changeDiffs.filter((d) => d.reviewStatus === 'pending_review').length,
    },
    {
      id: 'queue',
      label: 'G. Verification Queue',
      badge: unifiedQueue.filter((q) => q.status === 'pending').length,
    },
    { id: 'health', label: 'H. Source Health' },
    { id: 'audit', label: 'I. Audit Log', badge: auditLogs.length },
    { id: 'testing', label: 'J. Config & Sandbox' },
  ];

  return (
    <div className="space-y-6">
      {/* =====================================================================
          HEADER & EXPLICIT AUTHORIZATION / SCHEDULING BOUNDARY DISCLOSURE
         ===================================================================== */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className="font-semibold text-[#1D4ED8]">
                {activeBrandName} · Prompt 7 Data Platform &amp; Trust Engine
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">/internal/ingestion-governance</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#047857]">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Zero Fabricated Deadlines Policy</span>
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A]">
              Ingestion Pipeline, Source Provenance &amp; Verification Workflow Engine
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              Transforms discovered source content into verified, traceable opportunity listings:
              <strong>
                {' '}
                Source Registry → Fetch/Discover → Extract → Normalize → Validate → Deduplicate →
                Verification Queue → Publish → Monitor Changes
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="md"
              onClick={() => onNavigateToRadar()}
              rightIcon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Inspect Live Opportunity Radar
            </Button>
          </div>
        </div>

        {/* Security & Scheduling Boundary Status Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#E2E8F0] text-xs">
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-semibold text-[#0F172A]">
                Authorization Boundary:{' '}
                {isAdmin ? (
                  <span className="text-[#047857]">Verified Admin ({userEmail})</span>
                ) : (
                  <span className="text-[#B45309]">Session Sandbox Mode (Not Admin)</span>
                )}
              </div>
              <p className="text-[#475569] mt-0.5">
                {isAdmin
                  ? 'Firestore Security Rules (isAdmin()) permit production writes to /opportunities and /reports.'
                  : 'UI visibility does not grant DB write access; Firestore rules reject unverified writes. Actions run in session state.'}
              </p>
            </div>
          </div>

          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 flex items-start gap-2.5">
            <Activity className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-semibold text-[#0F172A]">
                Server Fetch &amp; Scheduling Boundary
              </div>
              <p className="text-[#475569] mt-0.5">
                Polite HTTP checks run via Next.js Server Route{' '}
                <code className="font-mono text-[11px]">/api/ingestion/check</code> with SSRF &amp;
                concurrency locks. External cron daemon is unconfigured (manual &amp; fixture triggers active).
              </p>
            </div>
          </div>

          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-semibold text-[#0F172A]">
                Non-Endorsement &amp; Demo Data Separation
              </div>
              <p className="text-[#B45309] mt-0.5">
                Registered portals are public reference configurations, not organizational partnerships. Synthetic fixtures are tagged{' '}
                <strong>Demo Data</strong> and never written to production Firestore.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          CONTROLLED 12-STEP DEMONSTRATION WORKFLOW RUNNER (SECTION 11)
         ===================================================================== */}
      <div className="bg-[#0F172A] text-white rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-300">
              <span>Controlled Demonstration Workflow (Synthetic Fixtures · Repeatable)</span>
              <span>·</span>
              <span>Milestone {demoStep} / 5 (Covers All 12 Pipeline Steps)</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Walkthrough: C-DAC Winter Internship Discovery → Conflicting Duplicate → Publish → Corrigendum Diff → Audit
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl">
              Step through the complete lifecycle deterministically without relying on fragile external websites. Every published demo record is visibly labeled{' '}
              <strong className="text-amber-300">Demo Data (Synthetic Fixture)</strong> in the Opportunity Radar and can be reset in 1 click.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {demoStep < 5 ? (
              <Button
                variant="primary"
                size="md"
                onClick={handleRunNextDemoMilestone}
                leftIcon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {demoStep === 0 && 'Run Steps 1–4: Register Source, Extract & Normalize'}
                {demoStep === 1 && 'Run Steps 5–6: Detect Conflicting Aggregator Duplicate'}
                {demoStep === 2 && 'Run Step 7: Verify Official Evidence & Publish to Radar'}
                {demoStep === 3 && 'Run Steps 8–10: Simulate Corrigendum Deadline/URL Diff'}
                {demoStep === 4 && 'Run Steps 11–12: Approve Diff & Record Audit Trail'}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => onNavigateToRadar('opp-ext-demo-cdac-v1')}
                rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Inspect Published Demo Record in Opportunity Radar
              </Button>
            )}

            <Button
              variant="outline"
              size="md"
              onClick={handleResetDemoWorkflow}
              className="bg-slate-800 text-white border-slate-700 hover:bg-slate-700"
              leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Reset Demo Workflow
            </Button>
          </div>
        </div>

        {/* 5 Milestone Progress Pills */}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs pt-2">
          {[
            {
              step: 1,
              title: '1–4. Extract & Normalize',
              desc: 'Register C-DAC demo source, extract evidence, canonicalize URL & IST date',
            },
            {
              step: 2,
              title: '5–6. Duplicate Conflict',
              desc: 'Flag aggregator listing claiming INR 45k vs official INR 15k stipend',
            },
            {
              step: 3,
              title: '7. Verify & Publish',
              desc: 'Preserve verified fields, link alternate source & publish to Radar',
            },
            {
              step: 4,
              title: '8–10. Source Diff Queue',
              desc: 'Detect Corrigendum II deadline extension (Nov 22 -> Nov 29) & URL change',
            },
            {
              step: 5,
              title: '11–12. Approve & Audit',
              desc: 'Approve diff, update live Opportunity Radar record & log audit decision',
            },
          ].map((m) => {
            const done = demoStep >= m.step;
            const current = demoStep + 1 === m.step;
            return (
              <div
                key={m.step}
                className={`rounded-lg p-3 border transition-colors ${
                  done
                    ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-100'
                    : current
                    ? 'bg-blue-950/70 border-blue-400 text-white'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{m.title}</span>
                  {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
                <p className="text-[11px] opacity-85 mt-1 leading-snug">{m.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          MODULE NAVIGATION BAR (MODULES A – J)
         ===================================================================== */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white border border-[#E2E8F0] rounded-xl p-2">
        {moduleTabs.map((tab) => {
          const isActive = activeModule === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveModule(tab.id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                isActive
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`font-mono tabular-nums text-[11px] px-1.5 py-0.2 rounded ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-[#0F172A]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          MODULE A — PIPELINE OVERVIEW
         ===================================================================== */}
      {activeModule === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Module A — Staged Ingestion &amp; Verification Pipeline Architecture
                </h2>
                <p className="text-xs text-[#64748B]">
                  Click any stage card below to inspect live records, error paths, and governance rules at that stage.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#475569]">
                Timezone Policy: Asia/Kolkata (IST, UTC+05:30)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  step: '01. Source Registry',
                  count: `${sources.length} Registered (${healthMetrics.enabledSources} Active)`,
                  status:
                    healthMetrics.failingSources > 0
                      ? `${healthMetrics.failingSources} Degraded`
                      : 'Healthy',
                  input: 'Curated publisher URLs & freshness policies',
                  output: 'Typed RegisteredSource records with stable IDs',
                  errorPath: 'Invalid URLs rejected; consecutive failures trigger backoff',
                  targetModule: 'sources' as IngestionStudioModule,
                },
                {
                  step: '02. Fetch & Discover',
                  count: `${runs.length} Tracked Runs`,
                  status: 'Server API + Fixture Adapter',
                  input: 'Official API / RSS / Sitemap / Public Page / Fixture',
                  output: 'Raw observation response + HTTP status',
                  errorPath: 'SSRF guard, 5.5s timeout, concurrent lock & idempotency check',
                  targetModule: 'runs' as IngestionStudioModule,
                },
                {
                  step: '03. Extract & Evidence',
                  count: `${candidates.length} Extracted Payloads`,
                  status: 'Raw Snippets Preserved',
                  input: 'Public notice HTML / structured feed / fixture',
                  output: 'RawExtractionPayload with selector citations',
                  errorPath: 'Missing fields left empty (never fabricated)',
                  targetModule: 'extraction' as IngestionStudioModule,
                },
                {
                  step: '04. Normalize & Validate',
                  count: `${
                    candidates.filter((c) => c.fieldsRequiringReview.length > 0).length
                  } Flagged Uncertain`,
                  status: 'Strict Date Discipline',
                  input: 'RawExtractionPayload',
                  output: 'NormalizedOpportunityCandidate (IST dates, canonical URLs)',
                  errorPath: '"Expected / Tentative / TBA" blocked from confirmed deadline',
                  targetModule: 'extraction' as IngestionStudioModule,
                },
                {
                  step: '05. Deduplicate',
                  count: `${duplicateMatches.length} Candidate Matches`,
                  status: `${
                    duplicateMatches.filter((d) => d.status === 'pending_review').length
                  } Pending Review`,
                  input: 'Normalized candidate vs canonical OpportunityRecords',
                  output: 'Explainable 0–100% score + field conflict table',
                  errorPath: 'Never overwrites verified official fields with aggregator claims',
                  targetModule: 'duplicates' as IngestionStudioModule,
                },
                {
                  step: '06. Source-Change Diff',
                  count: `${changeDiffs.length} Detected Diffs`,
                  status: `${
                    changeDiffs.filter((d) => d.reviewStatus === 'pending_review').length
                  } Pending Approval`,
                  input: 'New observation vs stored OpportunityRecord',
                  output: 'Critical / Important / Informational SourceChangeDiff',
                  errorPath: 'Critical changes attach warning banner & enter review queue',
                  targetModule: 'changes' as IngestionStudioModule,
                },
                {
                  step: '07. Verification Queue',
                  count: `${
                    unifiedQueue.filter((q) => q.status === 'pending').length
                  } Pending Decisions`,
                  status: `Includes ${reports.filter((r) => r.status === 'open').length} User Reports`,
                  input: 'New discoveries + incomplete fields + diffs + user reports',
                  output: 'Audited curator decision (Publish / Edit / Merge / Reject)',
                  errorPath: 'Rejections & overrides require mandatory reason',
                  targetModule: 'queue' as IngestionStudioModule,
                },
                {
                  step: '08. Publish & Monitor',
                  count: `${
                    opportunities.filter((o) => o.status === 'published').length
                  } Live in Radar`,
                  status: `${healthMetrics.demoRecordsCount} Demo Tagged`,
                  input: 'Verified OpportunityRecord',
                  output: 'Live Opportunity Radar feed + 12-Part Detail Provenance',
                  errorPath: 'Transient source outages show freshness warning (never auto-expired)',
                  targetModule: 'health' as IngestionStudioModule,
                },
              ].map((st) => (
                <button
                  key={st.step}
                  type="button"
                  onClick={() => setActiveModule(st.targetModule)}
                  className="text-left bg-[#F8FAFC] hover:bg-white border border-[#E2E8F0] hover:border-[#1D4ED8] rounded-xl p-4 space-y-2.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-bold text-[#1D4ED8]">
                      {st.step}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-semibold text-[#0F172A] bg-white px-2 py-0.5 rounded border border-[#E2E8F0]">
                      {st.count}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#0F172A]">{st.status}</div>
                  <div className="text-[11px] text-[#475569] space-y-1">
                    <div>
                      <strong className="text-[#0F172A]">In:</strong> {st.input}
                    </div>
                    <div>
                      <strong className="text-[#0F172A]">Out:</strong> {st.output}
                    </div>
                    <div className="text-[#B45309]">
                      <strong>Guardrail:</strong> {st.errorPath}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE B — SOURCE REGISTRY
         ===================================================================== */}
      {activeModule === 'sources' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Module B — Registered Source Registry ({filteredSources.length} / {sources.length})
                </h2>
                <p className="text-xs text-[#64748B]">
                  Each source uses a stable ID (`src-*`), explicit trust classification, and configurable freshness policy. Sample configurations are explicitly labeled unless tested via live HTTP probe.
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={() => setShowAddSourceModal(true)}
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              >
                Register New Source
              </Button>
            </div>

            {/* Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Search by Name, Org, ID or URL">
                {(props) => (
                  <TextInput
                    {...props}
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                    placeholder="e.g., ISRO, DRDO, Razorpay, Unstop..."
                  />
                )}
              </FormField>

              <FormField label="Filter by Health Status">
                {(props) => (
                  <SelectInput
                    {...props}
                    value={sourceStatusFilter}
                    onChange={(e) => setSourceStatusFilter(e.target.value)}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="active_healthy">Active &amp; Healthy</option>
                    <option value="degraded_warning">Degraded / Warning</option>
                    <option value="failing_backoff">Failing (Backoff Active)</option>
                    <option value="paused">Paused</option>
                    <option value="never_checked">Never Checked</option>
                  </SelectInput>
                )}
              </FormField>

              <FormField label="Filter by Source Type">
                {(props) => (
                  <SelectInput
                    {...props}
                    value={sourceTypeFilter}
                    onChange={(e) => setSourceTypeFilter(e.target.value)}
                  >
                    <option value="ALL">All Source Types</option>
                    <option value="Government portal">Government portal</option>
                    <option value="Official organization">Official organization</option>
                    <option value="University / Research institute">
                      University / Research institute
                    </option>
                    <option value="Third-party aggregator">Third-party aggregator</option>
                  </SelectInput>
                )}
              </FormField>
            </div>

            {/* Source Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-4">Source ID &amp; Publisher</th>
                    <th className="py-3 px-4">Trust &amp; Ingestion Method</th>
                    <th className="py-3 px-4">Cadence &amp; Last Check</th>
                    <th className="py-3 px-4">Status &amp; Failures</th>
                    <th className="py-3 px-4 text-right">Governance Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredSources.map((src) => (
                    <tr key={src.id} className="hover:bg-slate-50/80">
                      <td className="py-4 px-4 space-y-1">
                        <div className="font-mono text-[11px] text-[#475569]">{src.id}</div>
                        <div className="font-bold text-[#0F172A]">{src.name}</div>
                        <div className="text-[#475569]">
                          {src.organization} ·{' '}
                          <a
                            href={src.canonicalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#1D4ED8] hover:underline font-mono"
                          >
                            {src.canonicalUrl}
                          </a>
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {src.isSampleConfiguration
                            ? 'Config State: Sample Configuration (Fixture Ready)'
                            : 'Config State: Live Server HTTP Probe Verified'}
                        </div>
                      </td>

                      <td className="py-4 px-4 space-y-1">
                        <div className="font-semibold text-[#0F172A]">{src.sourceType}</div>
                        <div className="text-[#047857] font-medium">
                          {src.trustClassification}
                        </div>
                        <div className="text-[#475569]">Method: {src.ingestionMethod}</div>
                        <div className="text-[11px] text-[#64748B]">
                          Categories: {src.supportedCategories.join(', ')}
                        </div>
                      </td>

                      <td className="py-4 px-4 font-mono tabular-nums space-y-1">
                        <div>Every {src.pollingFrequencyHours}h (Stale &gt;{src.freshnessThresholdHours}h)</div>
                        <div className="text-[#475569]">
                          Last OK: {src.lastSuccessfulCheck || 'Never'}
                        </div>
                        <div className="text-[#64748B]">
                          Last Change: {src.lastContentChangeDetected || 'None'}
                        </div>
                      </td>

                      <td className="py-4 px-4 space-y-1">
                        <div className="inline-flex items-center gap-1.5 font-semibold">
                          {src.status === 'active_healthy' && (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" />
                              <span className="text-[#047857]">Active &amp; Healthy</span>
                            </>
                          )}
                          {(src.status === 'degraded_warning' ||
                            src.status === 'failing_backoff') && (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" />
                              <span className="text-[#B45309]">
                                {src.status === 'failing_backoff'
                                  ? 'Backoff Active'
                                  : 'Degraded Warning'}{' '}
                                ({src.consecutiveFailures} fails)
                              </span>
                            </>
                          )}
                          {src.status === 'paused' && (
                            <>
                              <Pause className="w-3.5 h-3.5 text-[#475569]" />
                              <span className="text-[#475569]">Paused</span>
                            </>
                          )}
                          {src.status === 'never_checked' && (
                            <span className="text-[#475569]">Never Checked</span>
                          )}
                        </div>
                        {src.lastFailureReason && (
                          <p className="text-[11px] text-[#B91C1C] max-w-xs">
                            {src.lastFailureReason}
                          </p>
                        )}
                        <p className="text-[11px] text-[#64748B] max-w-xs">
                          {src.accessConstraintsNotes}
                        </p>
                      </td>

                      <td className="py-4 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            loading={probeLoadingId === src.id}
                            onClick={() =>
                              handleManualSourceCheck(src, 'deterministic_fixture')
                            }
                            leftIcon={<RefreshCw className="w-3 h-3" aria-hidden="true" />}
                          >
                            Fixture Check
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={probeLoadingId === src.id}
                            onClick={() => handleManualSourceCheck(src, 'live_http_probe')}
                          >
                            Live Server Probe
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSimulateSourceOutage(src)}
                            className="text-[#B45309] hover:bg-amber-50"
                          >
                            Simulate 503
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleSourcePause(src)}
                          >
                            {src.status === 'paused' ? 'Resume' : 'Pause'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE C — INGESTION RUNS
         ===================================================================== */}
      {activeModule === 'runs' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Module C — Ingestion Run History &amp; Idempotency Log ({runs.length})
                </h2>
                <p className="text-xs text-[#64748B]">
                  Every run records its trigger type, execution mode label, idempotency key, record counts, and safe error summary.
                </p>
              </div>
              <Button
                variant="outline"
                size="md"
                onClick={() => {
                  const res = executeStagedIngestionRun({
                    source: DEMO_SOURCE_CDAC,
                    payloads: [DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery],
                    existingOpportunities: opportunities,
                    triggerType: 'manual_admin',
                    idempotencyKey: 'idem-fixed-replay-key-01',
                  });
                  if (res.wasIdempotentReplay) {
                    appendAuditLog(
                      'MANUAL_CHECK_RUN',
                      DEMO_SOURCE_CDAC.id,
                      'Idempotent Run Replay Verified',
                      'Retried identical idempotencyKey (idem-fixed-replay-key-01); prevented duplicate record creation.',
                      `Returned cached run ${res.runRecord.runId}.`,
                      true
                    );
                  } else {
                    setRuns((prev) => [res.runRecord, ...prev]);
                  }
                }}
              >
                Test Idempotency Key Replay Guard
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-4">Run ID &amp; Source</th>
                    <th className="py-3 px-4">Trigger &amp; Mode</th>
                    <th className="py-3 px-4">Window (IST)</th>
                    <th className="py-3 px-4">Pipeline Counts</th>
                    <th className="py-3 px-4">Status &amp; Error Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {runs.map((r) => (
                    <tr key={r.runId} className="hover:bg-slate-50/80">
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-[#0F172A]">{r.runId}</div>
                        <div className="text-[#475569]">{r.sourceName}</div>
                        <div className="font-mono text-[11px] text-[#64748B]">
                          Key: {r.idempotencyKey}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F172A]">{r.triggerType}</div>
                        <div className="font-mono text-[11px] text-[#1D4ED8]">
                          {r.executionMode}
                        </div>
                        {r.isDemoData && (
                          <span className="text-[11px] font-semibold text-[#B45309]">
                            Demo / Fixture Run
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-[#475569]">
                        <div>Start: {r.startedAt}</div>
                        <div>End: {r.completedAt}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums">
                        <div>
                          Discovered: <strong>{r.recordsDiscovered}</strong> · Normalized:{' '}
                          <strong>{r.recordsNormalized}</strong>
                        </div>
                        <div className="text-[#475569]">
                          Dups: {r.duplicateCandidatesCount} · Diffs: {r.changesDetectedCount} ·
                          Queue: {r.recordsRequiringReview}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold ${
                            r.finalStatus === 'succeeded'
                              ? 'text-[#047857]'
                              : r.finalStatus === 'failed'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {r.finalStatus}
                        </span>
                        {r.errorSummary && (
                          <p className="text-[11px] text-[#B91C1C] mt-1 max-w-sm">
                            {r.errorSummary}
                          </p>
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

      {/* =====================================================================
          MODULE D — EXTRACTION REVIEW (RAW EVIDENCE VS NORMALIZED FIELDS)
         ===================================================================== */}
      {activeModule === 'extraction' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Module D — Side-by-Side Extraction Evidence &amp; Normalization Review
                </h2>
                <p className="text-xs text-[#64748B]">
                  Original extracted source values are preserved alongside normalized fields so reviewers can verify what the source actually stated.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {candidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCandidateId(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      selectedCandidate?.id === c.id
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    {c.organization} ({c.deadline === 'Unknown (Needs Review)' ? 'Missing Date' : c.deadline})
                  </button>
                ))}
              </div>
            </div>

            {selectedCandidate ? (
              <div className="space-y-6">
                {selectedCandidate.fieldsRequiringReview.length > 0 && (
                  <InlineAlert
                    tone="warning"
                    title={`Evidence Discipline Guard: ${selectedCandidate.fieldsRequiringReview.length} field(s) require manual curator verification`}
                    description={`Flagged fields: ${selectedCandidate.fieldsRequiringReview.join(
                      ', '
                    )}. ${selectedCandidate.verificationNotes || 'Ambiguous or missing source values are never auto-promoted to confirmed facts.'}`}
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditCandidateModal(selectedCandidate);
                          setEditDeadlineValue(
                            selectedCandidate.deadline === 'Unknown (Needs Review)'
                              ? '2026-11-28'
                              : selectedCandidate.deadline
                          );
                          setEditCompensationValue(selectedCandidate.compensation);
                          setEditReasonValue('');
                        }}
                      >
                        Edit Normalized Fields with Citation
                      </Button>
                    }
                  />
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Left Column: Raw Extraction Payload & Evidence Snippets */}
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                      <div className="flex items-center gap-2">
                        <FileSearch className="w-4 h-4 text-[#475569]" />
                        <h3 className="font-display text-sm font-bold text-[#0F172A]">
                          Original Extracted Values (Verbatim from Source)
                        </h3>
                      </div>
                      <span className="font-mono text-[11px] text-[#475569]">
                        Confidence: {selectedCandidate.rawPayload.extractionConfidence}
                      </span>
                    </div>

                    <dl className="space-y-2.5 text-xs">
                      <div>
                        <dt className="text-[#64748B] font-medium">Raw Source URL</dt>
                        <dd className="font-mono text-[#0F172A] break-all">
                          {selectedCandidate.rawPayload.sourceUrl}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B] font-medium">Raw Title</dt>
                        <dd className="font-mono bg-white border border-[#E2E8F0] rounded px-2 py-1 text-[#0F172A]">
                          &quot;{selectedCandidate.rawPayload.rawTitle}&quot;
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B] font-medium">Raw Deadline Text</dt>
                        <dd className="font-mono bg-white border border-[#E2E8F0] rounded px-2 py-1 text-[#B45309] font-semibold">
                          &quot;{selectedCandidate.rawDeadlinePreserved}&quot;
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B] font-medium">Raw Compensation Text</dt>
                        <dd className="font-mono bg-white border border-[#E2E8F0] rounded px-2 py-1 text-[#0F172A]">
                          &quot;{selectedCandidate.rawPayload.rawCompensationText || '(empty in source)'}&quot;
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B] font-medium">Raw Eligibility Text</dt>
                        <dd className="bg-white border border-[#E2E8F0] rounded px-2 py-1 text-[#0F172A]">
                          {selectedCandidate.rawPayload.rawEligibilityText}
                        </dd>
                      </div>
                    </dl>

                    <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                      <div className="text-xs font-bold text-[#0F172A]">
                        Captured Source Evidence Snippets ({selectedCandidate.rawPayload.evidenceSnippets.length})
                      </div>
                      {selectedCandidate.rawPayload.evidenceSnippets.map((ev, idx) => (
                        <div
                          key={idx}
                          className="bg-white border border-[#E2E8F0] rounded-lg p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono text-[#475569]">
                            <span>Field: {ev.field}</span>
                            <span>Selector: {ev.selectorOrLocation}</span>
                          </div>
                          <p className="text-[#0F172A] italic">&ldquo;{ev.rawText}&rdquo;</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right Column: Normalized Canonical Candidate */}
                  <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#047857]" />
                        <h3 className="font-display text-sm font-bold text-[#0F172A]">
                          Normalized Candidate Fields (Canonical Schema)
                        </h3>
                      </div>
                      <span className="font-mono text-[11px] text-[#047857] font-semibold">
                        Lifecycle: {selectedCandidate.lifecycleState}
                      </span>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="sm:col-span-2">
                        <dt className="text-[#64748B]">Canonicalized URL (Tracking Stripped)</dt>
                        <dd className="font-mono text-[#1D4ED8] break-all">
                          {selectedCandidate.canonicalUrl}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Normalized Title</dt>
                        <dd className="font-semibold text-[#0F172A]">{selectedCandidate.title}</dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Normalized Organization Key</dt>
                        <dd className="font-mono text-[#0F172A]">
                          {selectedCandidate.organization} (key: {selectedCandidate.normalizedOrgKey})
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Normalized Deadline &amp; Policy</dt>
                        <dd className="font-mono font-bold text-[#0F172A]">
                          {selectedCandidate.deadline} ({selectedCandidate.deadlineType})
                        </dd>
                        <dd className="text-[11px] text-[#475569]">
                          {selectedCandidate.deadlineConfidence} · {selectedCandidate.timezonePolicy}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Recurrence Classification</dt>
                        <dd className="font-semibold text-[#0F172A]">
                          {selectedCandidate.recurrenceCycle}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Normalized Category</dt>
                        <dd className="font-semibold text-[#0F172A]">
                          {selectedCandidate.category} ({selectedCandidate.classification})
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Normalized Compensation</dt>
                        <dd className="font-mono text-[#0F172A]">
                          {selectedCandidate.compensationType}: {selectedCandidate.compensation}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-[#64748B]">Normalized Academic Eligibility</dt>
                        <dd className="text-[#0F172A]">
                          Stages: <strong>{selectedCandidate.eligibleStages.join(', ')}</strong> ·
                          Degrees: <strong>{selectedCandidate.eligibleDegrees.join(', ')}</strong> ·
                          Batches: <strong className="font-mono">{selectedCandidate.eligibleBatches.join(', ')}</strong>
                        </dd>
                      </div>
                    </dl>

                    <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5">
                      <div className="text-xs font-bold text-[#0F172A]">Revision History</div>
                      {selectedCandidate.revisionHistory.map((rev) => (
                        <div key={rev.revision} className="text-[11px] text-[#475569] font-mono">
                          v{rev.revision} ({rev.timestamp}) by {rev.actor}: {rev.summary}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <EmptyStateCard title="No extracted candidates in buffer." />
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE E — DUPLICATE REVIEW
         ===================================================================== */}
      {activeModule === 'duplicates' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module E — Deterministic Duplicate Detection &amp; Side-by-Side Merge Review
              </h2>
              <p className="text-xs text-[#64748B]">
                Matches across canonical URLs, application URLs, organization keys, normalized titles, and batch cycles. Verified official fields are protected against unverified third-party overwrites.
              </p>
            </div>

            {duplicateMatches.length === 0 ? (
              <EmptyStateCard title="Zero duplicate candidates awaiting review." />
            ) : (
              <div className="space-y-4">
                {duplicateMatches.map((dup) => (
                  <div
                    key={dup.id}
                    className="border border-[#E2E8F0] rounded-xl p-5 space-y-4 bg-[#F8FAFC]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-white bg-[#1D4ED8] px-2.5 py-1 rounded">
                          Match Score: {dup.score}%
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {dup.classification}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#475569]">
                          Recommended: <strong>{dup.recommendedAction}</strong>
                        </span>
                        {dup.isDemoData && (
                          <span className="font-bold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 rounded">
                            Demo Data
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#047857]">
                        Status: {dup.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-1">
                        <div className="text-[11px] font-bold text-[#047857]">
                          CANONICAL RECORD (EXISTING VERIFIED)
                        </div>
                        <div className="font-bold text-[#0F172A] text-sm">
                          {dup.existingOpportunityTitle}
                        </div>
                        <div className="text-[#475569]">
                          {dup.existingOpportunityOrg} · Source: {dup.existingOpportunitySource}
                        </div>
                        <div className="font-mono text-[11px] text-[#64748B]">
                          ID: {dup.existingOpportunityId}
                        </div>
                      </div>

                      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-1">
                        <div className="text-[11px] font-bold text-[#B45309]">
                          NEW DISCOVERED CANDIDATE
                        </div>
                        <div className="font-bold text-[#0F172A] text-sm">
                          {dup.newCandidateTitle}
                        </div>
                        <div className="text-[#475569]">
                          {dup.newCandidateOrg} · Source: {dup.newCandidateSource}
                        </div>
                        <div className="font-mono text-[11px] text-[#64748B]">
                          ID: {dup.newCandidateId}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <div className="font-semibold text-[#0F172A]">Match Signals:</div>
                      <ul className="list-disc list-inside text-[#475569]">
                        {dup.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>

                    {dup.fieldConflicts.length > 0 && (
                      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
                        <div className="px-4 py-2 bg-[#FFFBEB] border-b border-[#FDE68A] text-xs font-bold text-[#B45309]">
                          Field-Level Conflicts Detected ({dup.fieldConflicts.length}) — Verified Official Values Protected by Default
                        </div>
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-[#E2E8F0] text-[11px] text-[#64748B]">
                              <th className="py-2 px-4">Field</th>
                              <th className="py-2 px-4">Existing Verified Value (Preserved)</th>
                              <th className="py-2 px-4">New Candidate Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0]">
                            {dup.fieldConflicts.map((fc, i) => (
                              <tr key={i}>
                                <td className="py-2 px-4 font-mono font-semibold text-[#0F172A]">
                                  {fc.field}
                                </td>
                                <td className="py-2 px-4 font-mono text-[#047857] font-semibold">
                                  {fc.existingValue}
                                </td>
                                <td className="py-2 px-4 font-mono text-[#B45309]">
                                  {fc.newValue} ({fc.newSource})
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {dup.status === 'pending_review' && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                        <input
                          type="text"
                          value={decisionNoteInput[dup.id] || ''}
                          onChange={(e) =>
                            setDecisionNoteInput({
                              ...decisionNoteInput,
                              [dup.id]: e.target.value,
                            })
                          }
                          placeholder="Add reviewer resolution note..."
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() =>
                              handleResolveDuplicate(dup, 'merge_preserve_verified')
                            }
                          >
                            Merge &amp; Preserve Verified Fields
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleResolveDuplicate(dup, 'link_alternate')}
                          >
                            Link as Alternate Source
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              handleResolveDuplicate(dup, 'reject_false_positive')
                            }
                          >
                            Reject False Positive
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE F — SOURCE-CHANGE DETECTION
         ===================================================================== */}
      {activeModule === 'changes' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module F — Source-Change Diff Detector ({changeDiffs.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Compares new source observations against stored records. Critical and Important changes enter the review queue rather than blindly overwriting published listings.
              </p>
            </div>

            <div className="space-y-4">
              {changeDiffs.map((diff) => (
                <div
                  key={diff.id}
                  className="border border-[#E2E8F0] rounded-xl p-5 space-y-3 bg-[#F8FAFC]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-bold px-2 py-0.5 rounded border ${
                          diff.severity === 'Critical'
                            ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                            : diff.severity === 'Important'
                            ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                            : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                        }`}
                      >
                        {diff.severity} Change
                      </span>
                      <span className="font-semibold text-[#0F172A]">
                        {diff.changeCategory}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#0F172A]">{diff.opportunityTitle}</span>
                      <span className="text-[#475569]">({diff.organization})</span>
                      {diff.isDemoData && (
                        <span className="font-bold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 rounded">
                          Demo Data
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[#475569]">
                      Detected: {diff.detectedAt} · Status: <strong>{diff.reviewStatus}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3">
                      <div className="text-[11px] text-[#64748B]">
                        Previous Stored Value ({diff.fieldChanged})
                      </div>
                      <div className="font-mono font-semibold text-[#B91C1C] mt-0.5">
                        {diff.previousValue}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3">
                      <div className="text-[11px] text-[#64748B]">
                        Newly Observed Source Value ({diff.fieldChanged})
                      </div>
                      <div className="font-mono font-semibold text-[#047857] mt-0.5">
                        {diff.newValue}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-[#475569] bg-white border border-[#E2E8F0] rounded-lg p-3">
                    <strong className="text-[#0F172A]">Evidence Snippet:</strong> &ldquo;
                    {diff.evidenceSnippet}&rdquo;
                  </div>

                  {diff.reviewStatus === 'pending_review' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                      <input
                        type="text"
                        value={decisionNoteInput[diff.id] || ''}
                        onChange={(e) =>
                          setDecisionNoteInput({
                            ...decisionNoteInput,
                            [diff.id]: e.target.value,
                          })
                        }
                        placeholder="Add verification note before approving or rejecting diff..."
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleResolveDiff(diff, 'approve')}
                        >
                          Approve &amp; Update Published Record
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleResolveDiff(diff, 'reject')}
                        >
                          Reject Change
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE G — UNIFIED VERIFICATION & MODERATION QUEUE
         ===================================================================== */}
      {activeModule === 'queue' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module G — Unified Verification &amp; Moderation Queue ({unifiedQueue.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Combines newly discovered opportunities, incomplete extractions (missing/tentative deadlines), duplicate candidates, material source diffs, and student-submitted issue reports in one workflow.
              </p>
            </div>

            <div className="space-y-4">
              {unifiedQueue.map((item) => (
                <div
                  key={item.id}
                  className="border border-[#E2E8F0] rounded-xl p-5 space-y-3 bg-[#F8FAFC]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-bold px-2 py-0.5 rounded border ${
                          item.severity === 'Critical'
                            ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                            : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                        }`}
                      >
                        {item.queueReason}
                      </span>
                      <span className="font-semibold text-[#1D4ED8]">{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#0F172A] text-sm">{item.title}</span>
                      <span className="text-[#475569]">({item.organization})</span>
                      {item.isDemoData && (
                        <span className="font-bold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 rounded">
                          Demo Data
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-semibold text-[#0F172A]">
                      Status: {item.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white border border-[#E2E8F0] rounded-lg p-3.5">
                    <div>
                      <div className="text-[#64748B]">Source &amp; Classification</div>
                      <div className="font-semibold text-[#0F172A]">
                        {item.sourceClassification} · {item.sourceName}
                      </div>
                      <a
                        href={item.officialSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#1D4ED8] hover:underline font-mono text-[11px]"
                      >
                        {item.officialSourceUrl}
                      </a>
                    </div>
                    <div>
                      <div className="text-[#64748B]">Deadline &amp; Confidence</div>
                      <div className="font-mono font-bold text-[#0F172A]">{item.deadline}</div>
                      <div className="text-[11px] text-[#B45309]">{item.deadlineConfidence}</div>
                    </div>
                    <div>
                      <div className="text-[#64748B]">Eligibility &amp; Missing Fields</div>
                      <div className="text-[#0F172A]">{item.eligibilitySummary}</div>
                      {item.missingOrUncertainFields.length > 0 && (
                        <div className="text-[11px] text-[#B91C1C] font-semibold">
                          Uncertain: {item.missingOrUncertainFields.join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-[#475569]">
                    <strong className="text-[#0F172A]">Evidence / Report Summary:</strong>{' '}
                    {item.evidenceSummary}
                  </div>

                  {item.status === 'pending' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                      <input
                        type="text"
                        value={decisionNoteInput[item.id] || ''}
                        onChange={(e) =>
                          setDecisionNoteInput({
                            ...decisionNoteInput,
                            [item.id]: e.target.value,
                          })
                        }
                        placeholder="Mandatory reason for rejection, override, or verification..."
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleQueueDecision(item, 'verify_publish')}
                        >
                          Verify &amp; Publish
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleQueueDecision(item, 'mark_expired')}
                        >
                          Mark Closed/Expired
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleQueueDecision(item, 'reject')}
                        >
                          Reject (Requires Reason)
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE H — SOURCE HEALTH & FRESHNESS POLICIES
         ===================================================================== */}
      {activeModule === 'health' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-6">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module H — Source Freshness, Reliability &amp; Policy Monitor
              </h2>
              <p className="text-xs text-[#64748B]">
                Distinguishes live HTTP probe results from demonstration fixtures and enforces source-specific check intervals.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              {[
                { label: 'Total Registered Sources', val: healthMetrics.totalSources },
                { label: 'Enabled Sources', val: healthMetrics.enabledSources },
                { label: 'Never Checked', val: healthMetrics.neverCheckedSources },
                { label: 'Degraded / Failing', val: healthMetrics.failingSources },
                { label: 'Consecutive Failures', val: healthMetrics.totalConsecutiveFailures },
                { label: 'Awaiting Verification', val: healthMetrics.awaitingVerificationCount },
                { label: 'Pending Duplicates', val: healthMetrics.pendingDuplicatesCount },
                { label: 'Pending Source Diffs', val: healthMetrics.pendingChangesCount },
                { label: 'Stale / Warning Listings', val: healthMetrics.staleVerificationCount },
                { label: 'Live HTTP Tested Sources', val: healthMetrics.liveTestedSourcesCount },
                { label: 'Demo Fixture Records', val: healthMetrics.demoRecordsCount },
                {
                  label: 'Published Radar Listings',
                  val: opportunities.filter((o) => o.status === 'published').length,
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3.5 space-y-1"
                >
                  <div className="text-[11px] text-[#64748B]">{m.label}</div>
                  <div className="font-mono tabular-nums text-lg font-bold text-[#0F172A]">
                    {m.val}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <h3 className="font-display text-sm font-bold text-[#0F172A]">
                Configured Freshness &amp; Failure Backoff Policies by Category / Source Type
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {FRESHNESS_POLICIES.map((pol) => (
                  <div
                    key={pol.id}
                    className="border border-[#E2E8F0] rounded-lg p-4 space-y-1.5 bg-[#F8FAFC]"
                  >
                    <div className="font-bold text-[#0F172A]">{pol.policyName}</div>
                    <div className="text-[#1D4ED8] font-medium">Applies to: {pol.appliesTo}</div>
                    <div className="font-mono text-[#0F172A]">
                      Check Interval: Every {pol.targetCheckIntervalHours}h · Stale Warning: &gt;
                      {pol.staleWarningThresholdHours}h · Backoff after{' '}
                      {pol.consecutiveFailureBackoffThreshold} fails
                    </div>
                    <p className="text-[#475569]">{pol.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE I — GOVERNANCE AUDIT LOG
         ===================================================================== */}
      {activeModule === 'audit' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module I — Administrative Verification &amp; Pipeline Audit Log ({auditLogs.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Immutable session log recording every source registration, manual check, field override, duplicate merge, diff approval, and publication decision.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor &amp; Role</th>
                    <th className="py-3 px-4">Action &amp; Target</th>
                    <th className="py-3 px-4">Mandatory Reason &amp; Delta Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#475569] whitespace-nowrap">
                        {log.timestamp}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0F172A]">{log.actorEmail}</div>
                        <div className="text-[11px] text-[#64748B]">{log.actorRole}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-[#1D4ED8]">{log.actionType}</div>
                        <div className="font-medium text-[#0F172A]">{log.targetTitle}</div>
                        {log.isDemoData && (
                          <span className="text-[11px] font-semibold text-[#B45309]">
                            Demo Data Event
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 space-y-1">
                        <div className="text-[#0F172A]">
                          <strong>Reason:</strong> {log.reason}
                        </div>
                        <div className="text-[#475569] font-mono text-[11px]">
                          {log.changeSummary}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE J — CONFIGURATION & INTERACTIVE NORMALIZATION TESTBENCH
         ===================================================================== */}
      {activeModule === 'testing' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-6">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Module J — Live Normalization, Deadline Discipline &amp; URL Canonicalization Testbench
              </h2>
              <p className="text-xs text-[#64748B]">
                Test the actual deterministic functions from <code className="font-mono">/lib/ingestion/normalization.ts</code> on arbitrary URLs, tentative deadlines, and category strings.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
              {/* 1. URL Canonicalization Tester */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                <div className="font-bold text-[#0F172A]">
                  1. URL Canonicalization &amp; Tracking Stripper
                </div>
                <FormField label="Input Raw URL">
                  {(props) => (
                    <TextInput
                      {...props}
                      mono
                      value={sandboxUrl}
                      onChange={(e) => setSandboxUrl(e.target.value)}
                    />
                  )}
                </FormField>
                {(() => {
                  const res = canonicalizeUrl(sandboxUrl);
                  return (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3 space-y-1 font-mono text-[11px]">
                      <div>
                        Valid: <strong>{res.isValid ? 'true' : 'false'}</strong>
                      </div>
                      <div className="text-[#1D4ED8] break-all">
                        Canonical: {res.canonicalUrl || '(none)'}
                      </div>
                      {res.error && <div className="text-[#B91C1C]">Error: {res.error}</div>}
                    </div>
                  );
                })()}
              </div>

              {/* 2. Deadline Normalization & Ambiguity Guard Tester */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                <div className="font-bold text-[#0F172A]">
                  2. Deadline Parser &amp; Tentative Date Guard
                </div>
                <FormField label="Input Raw Deadline String">
                  {(props) => (
                    <TextInput
                      {...props}
                      value={sandboxDeadlineText}
                      onChange={(e) => setSandboxDeadlineText(e.target.value)}
                    />
                  )}
                </FormField>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Expected in March 2027 (TBA)',
                    '22 November 2026',
                    'Rolling applications',
                    '',
                  ].map((sample) => (
                    <button
                      key={sample || 'empty'}
                      type="button"
                      onClick={() => setSandboxDeadlineText(sample)}
                      className="px-2 py-1 bg-white border border-[#E2E8F0] rounded text-[11px] hover:border-[#1D4ED8] cursor-pointer"
                    >
                      {sample || '(Empty)'}
                    </button>
                  ))}
                </div>
                {(() => {
                  const res = normalizeDeadline(sandboxDeadlineText, '2026-11-01');
                  return (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3 space-y-1 font-mono text-[11px]">
                      <div>
                        Normalized: <strong>{res.deadline}</strong>
                      </div>
                      <div>Confidence: {res.deadlineConfidence}</div>
                      <div
                        className={
                          res.requiresReview
                            ? 'text-[#B91C1C] font-bold'
                            : 'text-[#047857] font-bold'
                        }
                      >
                        Requires Manual Review: {res.requiresReview ? 'YES (Blocked)' : 'NO'}
                      </div>
                      {res.reviewReason && (
                        <div className="text-[#B45309] font-sans">{res.reviewReason}</div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* 3. Category Mapping Tester */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                <div className="font-bold text-[#0F172A]">3. Taxonomy Category Mapper</div>
                <FormField label="Input Raw Title / Hint">
                  {(props) => (
                    <TextInput
                      {...props}
                      value={sandboxCategoryText}
                      onChange={(e) => setSandboxCategoryText(e.target.value)}
                    />
                  )}
                </FormField>
                {(() => {
                  const res = normalizeCategory('', sandboxCategoryText);
                  return (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3 space-y-1 font-mono text-[11px]">
                      <div>
                        Canonical Category: <strong>{res.category}</strong>
                      </div>
                      <div>Classification: {res.classification}</div>
                      <div>Requires Review: {res.requiresReview ? 'true' : 'false'}</div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: REGISTER NEW SOURCE
         ===================================================================== */}
      <AccessibleModal
        isOpen={showAddSourceModal}
        onClose={() => setShowAddSourceModal(false)}
        title="Register Opportunity Source in Source Registry"
        subtitle="Creates a typed RegisteredSource with a stable ID and explicit freshness policy."
      >
        <form onSubmit={handleAddSourceSubmit} className="space-y-4 text-xs">
          {newSourceError && (
            <InlineAlert tone="error" title="Validation Error" description={newSourceError} />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Source Name" required>
              {(props) => (
                <TextInput
                  {...props}
                  required
                  value={newSourceForm.name}
                  onChange={(e) =>
                    setNewSourceForm({ ...newSourceForm, name: e.target.value })
                  }
                  placeholder="e.g., BARC Official Career & Training Portal"
                />
              )}
            </FormField>
            <FormField label="Organization / Publisher" required>
              {(props) => (
                <TextInput
                  {...props}
                  required
                  value={newSourceForm.organization}
                  onChange={(e) =>
                    setNewSourceForm({ ...newSourceForm, organization: e.target.value })
                  }
                  placeholder="e.g., Bhabha Atomic Research Centre"
                />
              )}
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="Canonical Source URL (https://)" required>
                {(props) => (
                  <TextInput
                    {...props}
                    mono
                    required
                    value={newSourceForm.canonicalUrl}
                    onChange={(e) =>
                      setNewSourceForm({ ...newSourceForm, canonicalUrl: e.target.value })
                    }
                    placeholder="https://www.barc.gov.in/careers"
                  />
                )}
              </FormField>
            </div>
            <FormField label="Source Trust Category" required>
              {(props) => (
                <SelectInput
                  {...props}
                  value={newSourceForm.sourceCategory}
                  onChange={(e) =>
                    setNewSourceForm({
                      ...newSourceForm,
                      sourceCategory: e.target.value as SourceCategory,
                    })
                  }
                >
                  <option value="Official source">Official source</option>
                  <option value="Authorized partner source">Authorized partner source</option>
                  <option value="Trusted third-party source">Trusted third-party source</option>
                  <option value="Community submission">Community submission</option>
                </SelectInput>
              )}
            </FormField>
            <FormField label="Ingestion Method" required>
              {(props) => (
                <SelectInput
                  {...props}
                  value={newSourceForm.ingestionMethod}
                  onChange={(e) =>
                    setNewSourceForm({
                      ...newSourceForm,
                      ingestionMethod: e.target.value as IngestionMethod,
                    })
                  }
                >
                  <option value="Official API">Official API</option>
                  <option value="Permitted RSS / Atom feed">Permitted RSS / Atom feed</option>
                  <option value="Public sitemap discovery">Public sitemap discovery</option>
                  <option value="Permitted public page extraction">
                    Permitted public page extraction
                  </option>
                  <option value="Manual / Curator-assisted entry">
                    Manual / Curator-assisted entry
                  </option>
                </SelectInput>
              )}
            </FormField>
            <FormField label="Primary Opportunity Category" required>
              {(props) => (
                <SelectInput
                  {...props}
                  value={newSourceForm.supportedCategory}
                  onChange={(e) =>
                    setNewSourceForm({
                      ...newSourceForm,
                      supportedCategory: e.target.value as OpportunityCategory,
                    })
                  }
                >
                  {OPPORTUNITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectInput>
              )}
            </FormField>
            <FormField label="Check Frequency (Hours)" required>
              {(props) => (
                <TextInput
                  {...props}
                  type="number"
                  min={1}
                  max={168}
                  mono
                  value={newSourceForm.pollingFrequencyHours}
                  onChange={(e) =>
                    setNewSourceForm({
                      ...newSourceForm,
                      pollingFrequencyHours: Number(e.target.value),
                    })
                  }
                />
              )}
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button variant="ghost" size="md" onClick={() => setShowAddSourceModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md">
              Register Source
            </Button>
          </div>
        </form>
      </AccessibleModal>

      {/* =====================================================================
          MODAL 2: EDIT NORMALIZED CANDIDATE FIELDS WITH MANDATORY REASON
         ===================================================================== */}
      <AccessibleModal
        isOpen={Boolean(editCandidateModal)}
        onClose={() => setEditCandidateModal(null)}
        title="Edit Normalized Candidate Fields"
        subtitle="Requires a mandatory citation or verification reason for the Audit Log."
      >
        {editCandidateModal && (
          <form onSubmit={handleSaveEditedCandidate} className="space-y-4 text-xs">
            <FormField
              label="Normalized Deadline (YYYY-MM-DD or Rolling)"
              required
              helpText={`Original raw deadline text: "${editCandidateModal.rawDeadlinePreserved}"`}
            >
              {(props) => (
                <TextInput
                  {...props}
                  mono
                  required
                  value={editDeadlineValue}
                  onChange={(e) => setEditDeadlineValue(e.target.value)}
                />
              )}
            </FormField>

            <FormField label="Normalized Compensation / Stipend" required>
              {(props) => (
                <TextInput
                  {...props}
                  required
                  value={editCompensationValue}
                  onChange={(e) => setEditCompensationValue(e.target.value)}
                />
              )}
            </FormField>

            <FormField
              label="Mandatory Verification Citation / Override Reason"
              required
              helpText="Explain which official circular or webpage confirmed this field."
            >
              {(props) => (
                <TextareaInput
                  {...props}
                  rows={2}
                  required
                  value={editReasonValue}
                  onChange={(e) => setEditReasonValue(e.target.value)}
                  placeholder="e.g., Confirmed closing date 2026-11-28 in official BARC Training Division circular PDF..."
                />
              )}
            </FormField>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
              <Button variant="ghost" size="md" onClick={() => setEditCandidateModal(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md">
                Save Override &amp; Log Audit Entry
              </Button>
            </div>
          </form>
        )}
      </AccessibleModal>
    </div>
  );
}
