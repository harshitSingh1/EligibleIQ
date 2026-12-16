'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSearch,
  History,
  PauseCircle,
  Play,
  PlusCircle,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  MASTER_SOURCE_CANDIDATES,
} from '@/lib/ingestion/master-source-library';
import {
  buildSourceOnboardingCandidates,
  type SourceOnboardingPrefill,
} from '@/lib/catalogue/coverage-audit';
import type {
  DurableIngestionCheckpoint,
  DurableIngestionRunRecord,
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
  DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  SourceAcquisitionMethod,
  SourceLifecycleState,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import type { ConnectorType } from '@/lib/ingestion/connectors/connector-registry';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {
  ACQUISITION_METHOD_OPTIONS,
  LIFECYCLE_STATE_OPTIONS,
  PERMISSION_STATUS_OPTIONS,
  ROBOTS_STATUS_OPTIONS,
  SOURCE_CATEGORY_OPTIONS,
  computeDurableSourceOperationsSummary,
  filterAndSortDurableSources,
  formatOperationalTimestamp,
  formatPollingCadence,
  getAcquisitionMethodLabel,
  getPermissionStatusLabel,
  getRobotsStatusLabel,
  getSourceCategoryLabel,
  indexCheckpointsBySourceId,
  indexRawRecordsByIdentity,
  isMethodAutomated,
  isSourceAttentionRequired,
  parseListInput,
  type SourceHealthFilter,
  type SourceSortKey,
  type SourceStudioTab,
} from '@/lib/admin/source-studio';
import {
  SourceMethodArtwork,
  SourcePipelineTopologyArtwork,
} from './AdminD06Artwork';
import AdminSourceLibraryPanel from './AdminSourceLibraryPanel';
import AdminSourceRegistrationForm, {
  type RegisterSourceFormPayload,
} from './AdminSourceRegistrationForm';
import AdminSourceStagingQueue from './AdminSourceStagingQueue';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';
import styles from './AdminD06SourceStudio.module.css';

interface DurableSourceWorkspaceProps {
  canManage: boolean;
  canModerate?: boolean;
  canPublish?: boolean;
  initialTab?: SourceStudioTab;
  initialHealthFilter?: SourceHealthFilter;
  initialDraft?: SourceOnboardingPrefill | null;
  onClearInitialDraft?: () => void;
  getToken: () => Promise<string>;
  onOpenMonitoring?: () => void;
  onOpenModerationQueue?: () => void;
}

interface SourceEditFormState {
  name: string;
  sourceCategory: SourceTaxonomyCategorySlug;
  ingestionMethod: SourceAcquisitionMethod;
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  allowedDomainsText: string;
  allowedPathsText: string;
  permissionStatus: SourcePermissionStatus;
  permissionBasis: string;
  robotsTxtStatus: SourceRegistryRecord['robotsTxtStatus'];
  evidenceUrlsText: string;
  termsNotes: string;
  attributionRequirement: string;
  pollingIntervalMinutes: number;
  rateLimitPerMinute: number;
  timeoutMs: number;
  maxRecordsPerRun: number;
  connectorType: ConnectorType;
  authMode: 'none' | 'api_key_header_env_ref' | 'bearer_env_ref' | 'hmac_partner_env_ref';
  secretEnvVarName: string;
  maxResponseBytesKb: number;
  geminiExtractionEnabled: boolean;
  connectorEnabled: boolean;
}

function buildEditState(source: DurableSourceDocument): SourceEditFormState {
  const cc = source.connectorConfig;
  const fallbackConnector: ConnectorType =
    ACQUISITION_METHOD_OPTIONS.find((item) => item.value === source.ingestionMethod)
      ?.connectorType || 'manual_and_org_submission';

  return {
    name: source.name,
    sourceCategory: source.sourceCategory,
    ingestionMethod: source.ingestionMethod,
    officialWebsiteUrl: source.officialWebsiteUrl,
    sourceEndpointUrl: source.sourceEndpointUrl,
    allowedDomainsText: (source.allowedDomains || []).join(', '),
    allowedPathsText: (source.allowedPaths || []).join(', '),
    permissionStatus: source.permissionStatus,
    permissionBasis: source.permissionBasis || '',
    robotsTxtStatus: source.robotsTxtStatus,
    evidenceUrlsText: (source.evidenceUrls || []).join('\n'),
    termsNotes: source.termsNotes || '',
    attributionRequirement: source.attributionRequirement || '',
    pollingIntervalMinutes: source.pollingIntervalMinutes,
    rateLimitPerMinute: source.rateLimitPerMinute,
    timeoutMs: source.timeoutMs,
    maxRecordsPerRun: source.maxRecordsPerRun,
    connectorType: cc?.connectorType || fallbackConnector,
    authMode: cc?.authMode || 'none',
    secretEnvVarName: cc?.secretEnvVarName || '',
    maxResponseBytesKb: Math.round((cc?.crawlPolicy?.maxResponseBytes ?? 512 * 1024) / 1024),
    geminiExtractionEnabled: Boolean(cc?.geminiExtractionEnabled),
    connectorEnabled: cc?.isEnabled ?? true,
  };
}

function renderLifecycleBadge(state: SourceLifecycleState) {
  switch (state) {
    case 'Active':
      return (
        <span className={`${styles.statusTag} ${styles.statusActive}`}>
          <CheckCircle2 className="w-3.5 h-3.5" />
          Active
        </span>
      );
    case 'Pending Verification':
      return (
        <span className={`${styles.statusTag} ${styles.statusPending}`}>
          <Clock className="w-3.5 h-3.5" />
          Pending Verification
        </span>
      );
    case 'Degraded':
      return (
        <span className={`${styles.statusTag} ${styles.statusAttention}`}>
          <AlertTriangle className="w-3.5 h-3.5" />
          Degraded
        </span>
      );
    case 'Rejected':
      return (
        <span className={`${styles.statusTag} ${styles.statusError}`}>
          <XCircle className="w-3.5 h-3.5" />
          Rejected
        </span>
      );
    case 'Paused':
      return (
        <span className={`${styles.statusTag} ${styles.statusMuted}`}>
          <PauseCircle className="w-3.5 h-3.5" />
          Paused
        </span>
      );
    case 'Disabled':
      return (
        <span className={`${styles.statusTag} ${styles.statusError}`}>
          <ShieldAlert className="w-3.5 h-3.5" />
          Disabled
        </span>
      );
    default:
      return (
        <span className={`${styles.statusTag} ${styles.statusMuted}`}>
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Draft
        </span>
      );
  }
}

export default function DurableSourceWorkspace({
  canManage,
  canModerate = false,
  canPublish = false,
  initialTab = 'registry',
  initialHealthFilter = 'all',
  initialDraft = null,
  onClearInitialDraft,
  getToken,
  onOpenMonitoring,
  onOpenModerationQueue,
}: DurableSourceWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<SourceStudioTab>(
    initialDraft ? 'register' : initialTab
  );
  const [selectedCandidateDraft, setSelectedCandidateDraft] =
    useState<SourceOnboardingPrefill | null>(initialDraft);
  const [showOnboardingCandidates, setShowOnboardingCandidates] = useState(false);
  const incomingDraftKey = initialDraft
    ? `${initialDraft.candidateId}:${initialDraft.sourceEndpointUrl}`
    : '';
  const [appliedIncomingDraftKey, setAppliedIncomingDraftKey] = useState(incomingDraftKey);
  if (incomingDraftKey !== appliedIncomingDraftKey) {
    setAppliedIncomingDraftKey(incomingDraftKey);
    if (initialDraft) {
      setSelectedCandidateDraft(initialDraft);
      setActiveTab('register');
    }
  }
  const [sources, setSources] = useState<DurableSourceDocument[]>([]);
  const [checkpoints, setCheckpoints] = useState<DurableIngestionCheckpoint[]>([]);
  const [runs, setRuns] = useState<DurableIngestionRunRecord[]>([]);
  const [rawRecords, setRawRecords] = useState<DurableRawRecordDocument[]>([]);
  const [stagingItems, setStagingItems] = useState<DurableIngestionStagingItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [notice, setNotice] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  // Registry filters
  const [search, setSearch] = useState('');
  const [lifecycleFilter, setLifecycleFilter] = useState<'all' | SourceLifecycleState>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SourceTaxonomyCategorySlug>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | SourceAcquisitionMethod>('all');
  const [healthFilter, setHealthFilter] = useState<SourceHealthFilter>(initialHealthFilter);
  const [sortBy, setSortBy] = useState<SourceSortKey>('attention_first');

  // Selected source inspector state
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<SourceEditFormState | null>(null);
  const [verificationNotes, setVerificationNotes] = useState('');
  const [verifyRobotsStatus, setVerifyRobotsStatus] =
    useState<SourceRegistryRecord['robotsTxtStatus']>('unverified');
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [urlCheckResult, setUrlCheckResult] = useState<{
    sourceId: string;
    summary: string;
    status: string;
    httpStatus: number | null;
    checkedAt: string;
  } | null>(null);

  // Busy flags
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [busyLibraryCandidateId, setBusyLibraryCandidateId] = useState<string | null>(null);
  const [busyStagingId, setBusyStagingId] = useState<string | null>(null);

  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const [referenceNowMs, setReferenceNowMs] = useState(0);
  useEffect(() => {
    const tick = () => setReferenceNowMs(Date.now());
    const initial = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      setPermissionDenied(false);
      setLoadError('You appear to be offline. Reconnect to sync the authoritative source registry.');
      setLoading(false);
      return;
    }
    try {
      const token = await tokenRef.current();
      const [srcRes, ingRes] = await Promise.all([
        fetch('/api/v1/admin/sources?mode=durable', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch('/api/v1/admin/ingestion?mode=durable', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
      ]);

      const srcJson = await srcRes.json().catch(() => null);
      const ingJson = await ingRes.json().catch(() => null);

      if (srcRes.status === 403 || ingRes.status === 403) {
        setPermissionDenied(true);
        throw new Error(
          srcJson?.error?.message ||
            ingJson?.error?.message ||
            'Your administrative role cannot access durable source management.'
        );
      }
      if (!srcRes.ok || !(srcJson?.success || srcJson?.ok)) {
        throw new Error(srcJson?.error?.message || 'Failed to load authoritative sources.');
      }
      if (!ingRes.ok || !(ingJson?.success || ingJson?.ok)) {
        throw new Error(ingJson?.error?.message || 'Failed to load durable ingestion records.');
      }

      const loadedSources: DurableSourceDocument[] = Array.isArray(srcJson.data?.sources)
        ? srcJson.data.sources
        : [];
      const loadedCheckpoints: DurableIngestionCheckpoint[] = Array.isArray(
        srcJson.data?.checkpoints
      )
        ? srcJson.data.checkpoints
        : Array.isArray(ingJson.data?.checkpoints)
          ? ingJson.data.checkpoints
          : [];

      setPermissionDenied(false);
      setSources(loadedSources);
      setCheckpoints(loadedCheckpoints);
      setRuns(Array.isArray(ingJson.data?.runs) ? ingJson.data.runs : []);
      setRawRecords(Array.isArray(ingJson.data?.rawRecords) ? ingJson.data.rawRecords : []);
      setStagingItems(Array.isArray(ingJson.data?.stagingItems) ? ingJson.data.stagingItems : []);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setLoadError(
        sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Could not reach the authoritative Firestore source registry.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadAll(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const checkpointsBySourceId = useMemo(
    () => indexCheckpointsBySourceId(checkpoints),
    [checkpoints]
  );

  const rawRecordsByIdentity = useMemo(
    () => indexRawRecordsByIdentity(rawRecords),
    [rawRecords]
  );

  const summary = useMemo(
    () =>
      computeDurableSourceOperationsSummary({
        sources,
        checkpointsBySourceId,
        stagingItems,
        runs,
        referenceNowMs,
      }),
    [sources, checkpointsBySourceId, stagingItems, runs, referenceNowMs]
  );

  const filteredSources = useMemo(
    () =>
      filterAndSortDurableSources({
        sources,
        checkpointsBySourceId,
        search,
        lifecycleFilter,
        categoryFilter,
        methodFilter,
        healthFilter,
        sortBy,
        referenceNowMs,
      }),
    [
      sources,
      checkpointsBySourceId,
      search,
      lifecycleFilter,
      categoryFilter,
      methodFilter,
      healthFilter,
      sortBy,
      referenceNowMs,
    ]
  );

  const selectedSource = useMemo(() => {
    if (!selectedSourceId) return filteredSources[0] || null;
    return (
      sources.find((s) => s.id === selectedSourceId) ||
      filteredSources[0] ||
      null
    );
  }, [selectedSourceId, sources, filteredSources]);

  // Reset the inspector only when its source or recorded revision changes.
  const selectedSourceKey = selectedSource
    ? JSON.stringify([selectedSource.id, selectedSource.updatedAt])
    : '';
  const [editSourceKey, setEditSourceKey] = useState('');
  if (editSourceKey !== selectedSourceKey) {
    setEditSourceKey(selectedSourceKey);
    setEditForm(selectedSource ? buildEditState(selectedSource) : null);
    setVerifyRobotsStatus(selectedSource?.robotsTxtStatus ?? 'unverified');
    setVerificationNotes('');
    setLifecycleReason('');
    setUrlCheckResult(null);
  }

  const handleRegisterSource = async (
    payload: RegisterSourceFormPayload
  ): Promise<boolean> => {
    if (busyAction !== null) return false;
    setBusyAction('register');
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'register_source',
          mode: 'durable',
          persistToFirestore: true,
          ...payload,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Source registration failed.');
      }
      const created: DurableSourceDocument | undefined = json.data?.source;
      setNotice({
        tone: 'success',
        text: `Registered "${created?.name || payload.name}" in Firestore (${created?.lifecycleState || 'Draft'}). Complete explicit verification before activation.`,
      });
      await loadAll();
      if (created?.id) {
        setSelectedSourceId(created.id);
      }
      setActiveTab('registry');
      return true;
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Failed to register official source.'
        ),
      });
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleOnboardMasterCandidate = async (
    candidateId: string,
    submitForVerificationImmediately: boolean
  ) => {
    if (busyLibraryCandidateId !== null) return;
    setBusyLibraryCandidateId(candidateId);
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'onboard_master_candidate',
          mode: 'durable',
          candidateId,
          submitForVerificationImmediately,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Failed to onboard Master Library candidate.');
      }
      const onboarded: DurableSourceDocument | undefined = json.data?.source;
      const alreadyRegistered = Boolean(json.data?.alreadyRegistered);
      setNotice({
        tone: alreadyRegistered ? 'warning' : 'success',
        text: alreadyRegistered
          ? `Idempotent check: "${onboarded?.name || candidateId}" is already registered in Firestore (${onboarded?.lifecycleState || 'existing'}, matched by ${json.data?.matchBasis || 'canonical identity'}). Existing configuration was preserved untouched.`
          : `Onboarded "${onboarded?.name || candidateId}" into Firestore (${onboarded?.lifecycleState || 'Draft'}). Permission status remains unverified until reviewed.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Failed to onboard Master Library candidate.'
        ),
      });
    } finally {
      setBusyLibraryCandidateId(null);
    }
  };

  const handlePreviewMasterBatch = async (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => {
    const token = await getToken();
    const res = await fetch('/api/v1/admin/sources', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'preview_master_batch',
        mode: 'durable',
        ...params,
      }),
    });
    const json = await res.json();
    if (!res.ok || !(json?.success || json?.ok)) {
      throw new Error(json?.error?.message || 'Failed to preview batch onboarding.');
    }
    return json.data?.preview as {
      totalSelected: number;
      willCreateCount: number;
      duplicateSkippedCount: number;
      validationFailedCount: number;
      targetLifecycleState: 'Draft' | 'Pending Verification';
    };
  };

  const handleOnboardMasterBatch = async (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => {
    if (!canManage || busyLibraryCandidateId !== null) return;
    setBusyLibraryCandidateId('__batch__');
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'onboard_master_batch',
          mode: 'durable',
          ...params,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Failed to batch onboard Master Library sources.');
      }
      const createdCount = Number(json.data?.createdCount ?? 0);
      const skippedDuplicateCount = Number(json.data?.skippedDuplicateCount ?? 0);
      const failedCount = Number(json.data?.failedCount ?? 0);
      const targetLifecycle = String(json.data?.targetLifecycleState || 'Draft');
      setNotice({
        tone: failedCount > 0 ? 'warning' : 'success',
        text: `Batch onboarding complete: created ${createdCount} source(s) in ${targetLifecycle} (unverified permissions), skipped ${skippedDuplicateCount} existing duplicate(s)${failedCount > 0 ? `, ${failedCount} failed validation` : ''}.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Failed to batch onboard Master Library sources.'
        ),
      });
    } finally {
      setBusyLibraryCandidateId(null);
    }
  };

  const handleSaveSourceConfig = async () => {
    if (!selectedSource || !editForm || busyAction !== null) return;
    setBusyAction('save_config');
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'update_durable_source',
          mode: 'durable',
          sourceId: selectedSource.id,
          name: editForm.name.trim(),
          sourceCategory: editForm.sourceCategory,
          ingestionMethod: editForm.ingestionMethod,
          officialWebsiteUrl: editForm.officialWebsiteUrl.trim(),
          sourceEndpointUrl: editForm.sourceEndpointUrl.trim(),
          allowedDomains: parseListInput(editForm.allowedDomainsText),
          allowedPaths: parseListInput(editForm.allowedPathsText),
          permissionStatus: editForm.permissionStatus,
          permissionBasis: editForm.permissionBasis.trim(),
          robotsTxtStatus: editForm.robotsTxtStatus,
          evidenceUrls: parseListInput(editForm.evidenceUrlsText),
          termsNotes: editForm.termsNotes.trim(),
          attributionRequirement: editForm.attributionRequirement.trim(),
          pollingIntervalMinutes: Number(editForm.pollingIntervalMinutes),
          rateLimitPerMinute: Number(editForm.rateLimitPerMinute),
          timeoutMs: Number(editForm.timeoutMs),
          maxRecordsPerRun: Number(editForm.maxRecordsPerRun),
          connectorConfig: {
            sourceId: selectedSource.id,
            connectorType: editForm.connectorType,
            endpointUrl: editForm.sourceEndpointUrl.trim(),
            httpMethod: selectedSource.connectorConfig?.httpMethod || 'GET',
            authMode: editForm.authMode,
            ...(editForm.authMode !== 'none' && editForm.secretEnvVarName.trim()
              ? { secretEnvVarName: editForm.secretEnvVarName.trim() }
              : {}),
            paginationConfig: selectedSource.connectorConfig?.paginationConfig || {
              mode: editForm.connectorType === 'official_api' ? 'cursor' : 'none',
              maxPages: editForm.connectorType === 'official_api' ? 3 : 1,
            },
            crawlPolicy: {
              requireRobotsTxt: true,
              maxDepth: 1,
              maxResponseBytes:
                Math.max(64, Math.min(4096, Number(editForm.maxResponseBytesKb) || 512)) * 1024,
            },
            geminiExtractionEnabled: editForm.geminiExtractionEnabled,
            isEnabled: editForm.connectorEnabled,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Failed to save source configuration.');
      }
      setNotice({
        tone: json.data?.reverificationTriggered ? 'warning' : 'success',
        text: json.data?.reverificationTriggered
          ? `Saved changes to "${selectedSource.name}". Because the domain, endpoint, acquisition method, or permission policy changed, this source moved to Pending Verification for re-approval.`
          : `Saved operational configuration for "${selectedSource.name}" in Firestore.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Failed to update source configuration.'
        ),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyAndActivate = async () => {
    if (!selectedSource || busyAction !== null) return;
    if (verificationNotes.trim().length < 10) {
      setNotice({
        tone: 'error',
        text: 'Enter verification notes (at least 10 characters) documenting permission and domain verification before activating.',
      });
      return;
    }
    setBusyAction('verify_activate');
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'verify_and_activate_source',
          mode: 'durable',
          persistToFirestore: true,
          sourceId: selectedSource.id,
          verificationNotes: verificationNotes.trim(),
          robotsTxtStatus: verifyRobotsStatus,
          evidenceUrls: editForm ? parseListInput(editForm.evidenceUrlsText) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Source verification failed.');
      }
      setNotice({
        tone: 'success',
        text: `Verified and activated "${selectedSource.name}". All records fetched from this source will still route to private staging for moderator review.`,
      });
      setVerificationNotes('');
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Failed to verify and activate source.'
        ),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLifecycleTransition = async (targetState: SourceLifecycleState) => {
    if (!selectedSource || busyAction !== null) return;
    const requiresReason =
      targetState === 'Paused' ||
      targetState === 'Disabled' ||
      targetState === 'Rejected' ||
      targetState === 'Degraded';

    if (requiresReason && lifecycleReason.trim().length < 5) {
      setNotice({
        tone: 'error',
        text: `Provide an audit reason (at least 5 characters) before transitioning to ${targetState}.`,
      });
      return;
    }

    setBusyAction(`lifecycle_${targetState}`);
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/sources', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'transition_source_lifecycle',
          mode: 'durable',
          persistToFirestore: true,
          sourceId: selectedSource.id,
          targetState,
          reason: lifecycleReason.trim() || `Transitioned to ${targetState}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Lifecycle update failed.');
      }
      setNotice({
        tone: 'success',
        text: `Updated "${selectedSource.name}" lifecycle state to ${targetState}.`,
      });
      setLifecycleReason('');
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Lifecycle transition failed.'
        ),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTriggerDurableRun = async (sourceIds?: string[]) => {
    if (busyAction !== null) return;
    setBusyAction(sourceIds ? `run_${sourceIds[0]}` : 'run_batch');
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/ingestion', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'run_durable_ingestion_batch',
          ...(sourceIds && sourceIds.length > 0 ? { sourceIds } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'Governed ingestion batch failed.');
      }
      const run: DurableIngestionRunRecord | undefined = json.data?.run;
      setNotice({
        tone: (run?.sourcesFailed || 0) > 0 ? 'warning' : 'success',
        text: run
          ? `Recorded run ${run.id}: evaluated ${run.sourcesEvaluated}, succeeded ${run.sourcesSucceeded}, skipped ${run.sourcesSkipped}, failed ${run.sourcesFailed}, staged ${run.totalStagedNew} new and ${run.totalStagedMaterialChanges} material changes.`
          : 'Completed governed ingestion run.',
      });
      await loadAll();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Ingestion run failed.'
        ),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSsrfEndpointCheck = async (source: DurableSourceDocument) => {
    if (busyAction !== null) return;
    setBusyAction(`check_${source.id}`);
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/ingestion', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'verify_opportunity_url',
          sourceId: source.id,
          url: source.sourceEndpointUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        throw new Error(json?.error?.message || 'SSRF-safe endpoint verification failed.');
      }
      const lv = json.data?.linkVerification;
      setUrlCheckResult({
        sourceId: source.id,
        status: String(lv?.status || 'checked'),
        httpStatus: typeof lv?.httpStatusCode === 'number' ? lv.httpStatusCode : null,
        summary:
          lv?.notes ||
          lv?.failureReason ||
          `Completed DNS-pinned check (${lv?.status || 'checked'}). HTTP responses never auto-approve sources.`,
        checkedAt: lv?.checkedAt || new Date().toISOString(),
      });
      setNotice({
        tone: lv?.status === 'verified_reachable' ? 'success' : 'warning',
        text: `${source.name}: ${lv?.status || 'checked'}${lv?.httpStatusCode ? ` (HTTP ${lv.httpStatusCode})` : ''}. Reachability checks never auto-approve or auto-publish records.`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Could not run SSRF-safe check against this source endpoint.'
        ),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveStagingItem = async (payload: {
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
  }): Promise<boolean> => {
    if (busyStagingId !== null) return false;
    setBusyStagingId(payload.stagingId);
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/ingestion', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'review_durable_staging_item',
          ...payload,
        }),
      });
      const json = await res.json();
      if (!res.ok || !(json?.success || json?.ok)) {
        if (res.status === 409) {
          void loadAll();
        }
        throw new Error(json?.error?.message || 'Failed to resolve staging record.');
      }
      setNotice({
        tone: 'success',
        text:
          payload.decision === 'approve_and_publish'
            ? `Published approved record "${json.data?.publishedOpportunity?.title || payload.stagingId}" to the student catalogue (audit ${json.data?.auditEventId || 'recorded'}).`
            : `Rejected staged item ${payload.stagingId} and recorded the audit reason.`,
      });
      await loadAll();
      return true;
    } catch (err) {
      setNotice({
        tone: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : undefined,
          'Staging review action failed.'
        ),
      });
      return false;
    } finally {
      setBusyStagingId(null);
    }
  };

  const hasSyncedSnapshot =
    Boolean(lastSyncedAt) || sources.length > 0 || runs.length > 0;
  const onboardingAnalysis = useMemo(
    () =>
      buildSourceOnboardingCandidates(sources, {
        sourcesAvailable: hasSyncedSnapshot && !loadError,
      }),
    [sources, hasSyncedSnapshot, loadError]
  );
  const unregisteredCandidates = useMemo(
    () =>
      onboardingAnalysis.candidates.filter(
        (c) => c.registrationStatus === 'unregistered_candidate'
      ),
    [onboardingAnalysis]
  );
  const metricsUnavailable = (loading || Boolean(loadError)) && !hasSyncedSnapshot;
  const hasActiveRegistryFilters = Boolean(
    search.trim() ||
      lifecycleFilter !== 'all' ||
      categoryFilter !== 'all' ||
      methodFilter !== 'all' ||
      healthFilter !== 'all'
  );

  const selectedCheckpoint = selectedSource
    ? checkpointsBySourceId[selectedSource.id]
    : undefined;

  return (
    <div className={styles.studioShell}>
      {/* Hero & Governed Pipeline Diagram */}
      <section className={styles.heroCard}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>
            <Server className="w-3.5 h-3.5" />
            Authoritative Firestore Source Operations
          </span>
          <h1 className={styles.heroTitle}>Source Management &amp; Governed Ingestion</h1>
          <p className={styles.heroLead}>
            Register official APIs, RSS/Atom feeds, permitted public crawlers, and manually
            verified portals in one durable registry. Every automated fetch is DNS-pinned against
            SSRF, obeys robots.txt and rate caps, and stages discoveries for human approval.
          </p>
          <div className={styles.heroActions}>
            {canManage && (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => setActiveTab('register')}
              >
                <PlusCircle className="w-4 h-4" />
                Register Official Source
              </button>
            )}
            {canManage && (
              <button
                type="button"
                className={styles.btnCobalt}
                disabled={busyAction !== null || summary.activeSources === 0}
                onClick={() => void handleTriggerDurableRun()}
              >
                <Play className="w-4 h-4" />
                {busyAction === 'run_batch' ? 'Running Approved Batch...' : 'Run Approved Batch'}
              </button>
            )}
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={loading}
              onClick={() => void loadAll()}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh Registry
            </button>
            {onOpenMonitoring && (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={onOpenMonitoring}
              >
                <Activity className="w-4 h-4" />
                Ingestion &amp; Worker Monitor
              </button>
            )}
          </div>
        </div>

        <div className={styles.heroDiagramWrap}>
          <SourcePipelineTopologyArtwork className={styles.heroDiagramSvg} />
          <span className={styles.diagramCaption}>
            Approved Source -&gt; SSRF &amp; Robots Guard -&gt; Private Staging -&gt; Moderator
            Approval
          </span>
        </div>
      </section>

      {/* Truthful Operational Health Strip */}
      <section className={styles.healthStrip} aria-label="Authoritative source operational health">
        <button
          type="button"
          className={`${styles.healthTile} ${styles.healthTileButton}`}
          onClick={() => {
            setActiveTab('registry');
            setHealthFilter('active');
          }}
        >
          <span className={`${styles.healthLabel} ${styles.healthAccentCobalt}`}>
            <CheckCircle2 className="w-4 h-4" />
            Active Sources
          </span>
          <span className={styles.healthValue}>
            {metricsUnavailable ? '--' : summary.activeSources}
          </span>
          <span className={styles.healthSub}>
            {metricsUnavailable
              ? loading
                ? 'Syncing Firestore registry'
                : 'Status unavailable'
              : `${summary.totalSources} total registered in Firestore`}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.healthTile} ${styles.healthTileButton}`}
          onClick={() => {
            setActiveTab('registry');
            setHealthFilter('attention');
          }}
        >
          <span className={`${styles.healthLabel} ${styles.healthAccentCoral}`}>
            <AlertTriangle className="w-4 h-4" />
            Needs Attention
          </span>
          <span className={styles.healthValue}>
            {metricsUnavailable ? '--' : summary.attentionSources}
          </span>
          <span className={styles.healthSub}>
            {metricsUnavailable
              ? loading
                ? 'Syncing Firestore registry'
                : 'Status unavailable'
              : `${summary.pendingVerificationSources} awaiting verification`}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.healthTile} ${styles.healthTileButton}`}
          onClick={() => setActiveTab('staging')}
        >
          <span className={`${styles.healthLabel} ${styles.healthAccentViolet}`}>
            <FileSearch className="w-4 h-4" />
            Staging Review Queue
          </span>
          <span className={styles.healthValue}>
            {metricsUnavailable ? '--' : summary.pendingStagingItems}
          </span>
          <span className={styles.healthSub}>
            {metricsUnavailable
              ? loading
                ? 'Syncing Firestore registry'
                : 'Status unavailable'
              : `${summary.materialChangeProposals} material change proposal${summary.materialChangeProposals === 1 ? '' : 's'}`}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.healthTile} ${styles.healthTileButton}`}
          onClick={() => setActiveTab('runs')}
        >
          <span className={`${styles.healthLabel} ${styles.healthAccentAmber}`}>
            <Activity className="w-4 h-4" />
            Recorded Runs
          </span>
          <span className={styles.healthValue}>
            {metricsUnavailable ? '--' : summary.recordedRuns}
          </span>
          <span className={styles.healthSub}>
            {metricsUnavailable
              ? loading
                ? 'Syncing Firestore registry'
                : 'Status unavailable'
              : `${summary.runsWithErrors} run${summary.runsWithErrors === 1 ? '' : 's'} with errors`}
          </span>
        </button>
      </section>

      {/* Studio Tabs */}
      <nav className={styles.tabBar} aria-label="Source management studio workspaces">
        <button
          type="button"
          className={`${styles.tabButton} ${activeTab === 'registry' ? styles.tabButtonActive : ''}`}
          onClick={() => setActiveTab('registry')}
        >
          <Server className="w-4 h-4" />
          Source Registry &amp; Governance
          <span className={styles.tabCount}>
            {metricsUnavailable ? '--' : sources.length}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.tabButton} ${activeTab === 'library' ? styles.tabButtonActive : ''}`}
          onClick={() => setActiveTab('library')}
        >
          <BookOpen className="w-4 h-4" />
          Master Source Library
          <span className={styles.tabCount}>
            {MASTER_SOURCE_CANDIDATES.length}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.tabButton} ${activeTab === 'register' ? styles.tabButtonActive : ''}`}
          onClick={() => setActiveTab('register')}
        >
          <PlusCircle className="w-4 h-4" />
          Register Official Source
        </button>
        <button
          type="button"
          className={`${styles.tabButton} ${activeTab === 'staging' ? styles.tabButtonActive : ''}`}
          onClick={() => setActiveTab('staging')}
        >
          <FileSearch className="w-4 h-4" />
          Ingestion Staging Queue
          <span
            className={`${styles.tabCount} ${
              !metricsUnavailable && summary.pendingStagingItems > 0 ? styles.tabCountCoral : ''
            }`}
          >
            {metricsUnavailable ? '--' : summary.pendingStagingItems}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.tabButton} ${activeTab === 'runs' ? styles.tabButtonActive : ''}`}
          onClick={() => setActiveTab('runs')}
        >
          <History className="w-4 h-4" />
          Recorded Runs
          <span className={styles.tabCount}>
            {metricsUnavailable ? '--' : runs.length}
          </span>
        </button>
      </nav>

      {/* Authoritative Load / Freshness / Action Banners */}
      {hasSyncedSnapshot && (
        <RefreshFreshnessBar
          isRefreshing={loading}
          isOffline={isOffline}
          errorMessage={loadError}
          lastUpdatedAt={lastSyncedAt}
          onRefresh={() => void loadAll()}
          label="Source Registry"
        />
      )}

      {notice && (
        <div
          className={`${styles.noticeBanner} ${
            notice.tone === 'error'
              ? styles.noticeError
              : notice.tone === 'warning'
                ? styles.noticeWarning
                : styles.noticeSuccess
          }`}
          role="status"
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className={`${styles.btnGhost} ${styles.btnSmall}`}
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: SOURCE REGISTRY & GOVERNANCE INSPECTOR */}
      {activeTab === 'registry' && (
        <>
          <div className={styles.filterBar}>
            <input
              type="search"
              className={styles.inputField}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search source name, domain, endpoint, or error..."
              aria-label="Search registered sources"
            />
            <select
              className={styles.selectField}
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value as SourceHealthFilter)}
              aria-label="Filter by operational focus"
            >
              <option value="all">All operational states</option>
              <option value="active">Active sources</option>
              <option value="pending_verification">Draft &amp; pending verification</option>
              <option value="attention">Needs attention (stale/degraded/errors)</option>
              <option value="paused_or_disabled">Paused, disabled, or rejected</option>
            </select>
            <select
              className={styles.selectField}
              value={lifecycleFilter}
              onChange={(e) =>
                setLifecycleFilter(e.target.value as 'all' | SourceLifecycleState)
              }
              aria-label="Filter by lifecycle state"
            >
              <option value="all">All lifecycle states</option>
              {LIFECYCLE_STATE_OPTIONS.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
            <select
              className={styles.selectField}
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | SourceTaxonomyCategorySlug)
              }
              aria-label="Filter by source category"
            >
              <option value="all">All categories</option>
              {SOURCE_CATEGORY_OPTIONS.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.label}
                </option>
              ))}
            </select>
            <select
              className={styles.selectField}
              value={methodFilter}
              onChange={(e) =>
                setMethodFilter(e.target.value as 'all' | SourceAcquisitionMethod)
              }
              aria-label="Filter by acquisition method"
            >
              <option value="all">All acquisition methods</option>
              {ACQUISITION_METHOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.actionRow}>
            <span className={styles.fieldHint}>
              Showing {filteredSources.length} of {sources.length} Firestore sources
            </span>
            <select
              className={`${styles.selectField} ${styles.sortSelect}`}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SourceSortKey)}
              aria-label="Sort registered sources"
            >
              <option value="attention_first">Sort: Attention &amp; verification first</option>
              <option value="updated_desc">Sort: Recently updated</option>
              <option value="last_sync_desc">Sort: Last successful sync</option>
              <option value="name_asc">Sort: Name (A to Z)</option>
            </select>
          </div>

          {loading && !hasSyncedSnapshot ? (
            <ExperienceState
              kind="loading"
              variant="section"
              skeleton="cards"
              skeletonCount={3}
              title="Loading authoritative Firestore sources"
              description="Fetching registered source policies, checkpoints, and ingestion history."
            />
          ) : loadError && !hasSyncedSnapshot ? (
            <ExperienceState
              kind={
                permissionDenied
                  ? 'permission-denied'
                  : isOffline
                    ? 'offline'
                    : 'unavailable'
              }
              variant="section"
              title={
                permissionDenied
                  ? 'Source registry access restricted'
                  : isOffline
                    ? 'Offline connection'
                    : 'Authoritative source registry unavailable'
              }
              description={sanitizeUserFacingError(loadError)}
              onRetry={permissionDenied ? undefined : () => void loadAll()}
              retryLabel="Retry loading sources"
              retryDisabled={loading || isOffline}
            />
          ) : filteredSources.length === 0 ? (
            <ExperienceState
              kind={sources.length === 0 ? 'empty' : 'no-search-results'}
              variant="section"
              title={
                sources.length === 0
                  ? 'No official sources registered in Firestore yet'
                  : 'No registered sources match the current filters'
              }
              description={
                sources.length === 0
                  ? 'Register an official API, RSS/Atom feed, permitted public crawler, or manually verified source to begin governed ingestion.'
                  : 'Adjust or clear your search and status filters to view registered sources.'
              }
              secondaryActionLabel={
                sources.length === 0
                  ? canManage
                    ? 'Register First Official Source'
                    : undefined
                  : hasActiveRegistryFilters
                    ? 'Reset source filters'
                    : undefined
              }
              onSecondaryAction={
                sources.length === 0
                  ? canManage
                    ? () => setActiveTab('register')
                    : undefined
                  : hasActiveRegistryFilters
                    ? () => {
                        setSearch('');
                        setLifecycleFilter('all');
                        setCategoryFilter('all');
                        setMethodFilter('all');
                        setHealthFilter('all');
                      }
                    : undefined
              }
            />
          ) : (
            <div className={styles.registrySplit}>
              {/* Left column: Compact Source Cards */}
              <div className={styles.sourceList}>
                {filteredSources.map((src) => {
                  const cp = checkpointsBySourceId[src.id];
                  const isSelected = selectedSource?.id === src.id;
                  const needsAttention = isSourceAttentionRequired(src, cp, referenceNowMs);
                  const failures = Math.max(
                    Number(src.consecutiveFailures) || 0,
                    Number(cp?.consecutiveFailures) || 0
                  );
                  const lastError = src.lastErrorSummary || cp?.lastErrorSummary;
                  const backoffActive = Boolean(
                    referenceNowMs > 0 && cp?.retryAfterIso && Date.parse(cp.retryAfterIso) > referenceNowMs
                  );

                  return (
                    <button
                      key={src.id}
                      type="button"
                      className={`${styles.sourceCard} ${
                        isSelected ? styles.sourceCardSelected : ''
                      }`}
                      onClick={() => setSelectedSourceId(src.id)}
                    >
                      <div className={styles.sourceCardTop}>
                        <SourceMethodArtwork
                          method={src.ingestionMethod}
                          className={styles.methodArtwork}
                        />
                        <div className={styles.sourceCardTitleBlock}>
                          <div className={styles.sourceCardTitleRow}>
                            <h3 className={styles.sourceName}>{src.name}</h3>
                            {renderLifecycleBadge(src.lifecycleState)}
                          </div>
                          <span className={styles.sourceDomain}>{src.canonicalDomain}</span>
                          <span className={styles.fieldHint}>
                            {getSourceCategoryLabel(src.sourceCategory)} ·{' '}
                            {getAcquisitionMethodLabel(src.ingestionMethod)}
                          </span>
                        </div>
                      </div>

                      <div className={styles.sourceMetaGrid}>
                        <div className={styles.metaCell}>
                          <span className={styles.metaLabel}>Last success</span>
                          <span className={styles.metaValue}>
                            {formatOperationalTimestamp(src.lastSuccessAt || cp?.lastSuccessAt)}
                          </span>
                        </div>
                        <div className={styles.metaCell}>
                          <span className={styles.metaLabel}>Cadence &amp; cap</span>
                          <span className={styles.metaValue}>
                            {formatPollingCadence(src.pollingIntervalMinutes)} · {src.rateLimitPerMinute}
                            /min
                          </span>
                        </div>
                        <div className={styles.metaCell}>
                          <span className={styles.metaLabel}>Health &amp; robots</span>
                          <span className={styles.metaValue}>
                            {needsAttention ? 'Attention' : src.healthStatus.replace(/_/g, ' ')} ·{' '}
                            {src.robotsTxtStatus === 'not_applicable'
                              ? 'N/A'
                              : src.robotsTxtStatus}
                          </span>
                        </div>
                      </div>

                      {lastError && (
                        <div className={styles.errorCallout}>
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            {failures > 0 ? `${failures} consecutive failure(s): ` : ''}
                            {lastError}
                          </span>
                        </div>
                      )}

                      {backoffActive && cp?.retryAfterIso && (
                        <div className={styles.backoffCallout}>
                          <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Retry backoff active until{' '}
                            {formatOperationalTimestamp(cp.retryAfterIso)}
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right column: Authoritative Governance & Connector Inspector */}
              {selectedSource && editForm && (
                <aside className={styles.inspectorPanel} aria-label="Selected source inspector">
                  <div className={styles.inspectorHeader}>
                    <div className={styles.sourceCardTitleBlock}>
                      <div className={styles.actionRow}>
                        {renderLifecycleBadge(selectedSource.lifecycleState)}
                        <span className={`${styles.statusTag} ${styles.statusMuted}`}>
                          {selectedSource.verificationStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h2 className={styles.sourceName}>{selectedSource.name}</h2>
                      <a
                        href={selectedSource.sourceEndpointUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.sourceDomain}
                      >
                        {selectedSource.sourceEndpointUrl}{' '}
                        <ExternalLink className="w-3 h-3 inline" />
                      </a>
                    </div>
                  </div>

                  {/* Quick Operational Actions */}
                  <div className={styles.inspectorSection}>
                    <h3 className={styles.sectionHeading}>
                      <Activity className="w-4 h-4" />
                      Source Telemetry &amp; Safe Operations
                    </h3>
                    <div className={styles.formGridTwo}>
                      <div className={styles.metaCell}>
                        <span className={styles.metaLabel}>Last sync attempt</span>
                        <span className={styles.metaValue}>
                          {formatOperationalTimestamp(selectedSource.lastSyncAt)}
                        </span>
                      </div>
                      <div className={styles.metaCell}>
                        <span className={styles.metaLabel}>Last successful sync</span>
                        <span className={styles.metaValue}>
                          {formatOperationalTimestamp(
                            selectedSource.lastSuccessAt || selectedCheckpoint?.lastSuccessAt
                          )}
                        </span>
                      </div>
                      <div className={styles.metaCell}>
                        <span className={styles.metaLabel}>Verified by</span>
                        <span className={styles.metaValue}>
                          {selectedSource.verifiedBy || 'Not verified yet'}
                        </span>
                      </div>
                      <div className={styles.metaCell}>
                        <span className={styles.metaLabel}>Checkpoint ETag / failures</span>
                        <span className={styles.metaValue}>
                          {selectedCheckpoint?.lastEtag ? 'ETag stored' : 'No ETag'} ·{' '}
                          {selectedCheckpoint?.consecutiveFailures ??
                            selectedSource.consecutiveFailures}{' '}
                          failures
                        </span>
                      </div>
                    </div>

                    {urlCheckResult && urlCheckResult.sourceId === selectedSource.id && (
                      <div className={styles.backoffCallout}>
                        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          DNS-pinned check ({formatOperationalTimestamp(urlCheckResult.checkedAt)}):{' '}
                          <strong>{urlCheckResult.status}</strong>
                          {urlCheckResult.httpStatus ? ` (HTTP ${urlCheckResult.httpStatus})` : ''}{' '}
                          - {urlCheckResult.summary}
                        </span>
                      </div>
                    )}

                    {canManage && (
                      <div className={styles.actionRow}>
                        {selectedSource.lifecycleState === 'Active' &&
                          isMethodAutomated(selectedSource.ingestionMethod) && (
                            <button
                              type="button"
                              className={`${styles.btnCobalt} ${styles.btnSmall}`}
                              disabled={busyAction !== null}
                              onClick={() => void handleTriggerDurableRun([selectedSource.id])}
                            >
                              <Play className="w-3.5 h-3.5" />
                              {busyAction === `run_${selectedSource.id}`
                                ? 'Running...'
                                : 'Run This Source'}
                            </button>
                          )}
                        {selectedSource.lifecycleState === 'Active' && (
                          <button
                            type="button"
                            className={`${styles.btnSecondary} ${styles.btnSmall}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleSsrfEndpointCheck(selectedSource)}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {busyAction === `check_${selectedSource.id}`
                              ? 'Checking...'
                              : 'SSRF-Safe Check'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Explicit Human Verification & Activation Panel */}
                  {canManage && selectedSource.verificationStatus !== 'verified' && (
                    <div className={styles.inspectorSection}>
                      <h3 className={styles.sectionHeading}>
                        <ShieldCheck className="w-4 h-4" />
                        Verify &amp; Activate Source
                      </h3>
                      <p className={styles.sectionSubtext}>
                        Confirm legal permission, official ownership, and robots.txt compliance.
                        HTTP 200 reachability alone never approves a source.
                      </p>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Verified robots.txt status</span>
                        <select
                          className={styles.selectField}
                          value={verifyRobotsStatus}
                          onChange={(e) =>
                            setVerifyRobotsStatus(
                              e.target.value as SourceRegistryRecord['robotsTxtStatus']
                            )
                          }
                        >
                          {ROBOTS_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>
                          Human verification notes (min 10 characters) *
                        </span>
                        <textarea
                          className={styles.textareaField}
                          value={verificationNotes}
                          onChange={(e) => setVerificationNotes(e.target.value)}
                          placeholder="Record domain ownership verification, permission evidence reviewed, and robots.txt inspection date."
                        />
                      </label>
                      <div className={styles.actionRow}>
                        <button
                          type="button"
                          className={styles.btnCobalt}
                          disabled={busyAction !== null}
                          onClick={() => void handleVerifyAndActivate()}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {busyAction === 'verify_activate'
                            ? 'Verifying...'
                            : 'Verify & Activate Source'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Lifecycle Controls */}
                  {canManage && (
                    <div className={styles.inspectorSection}>
                      <h3 className={styles.sectionHeading}>Lifecycle Controls</h3>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>
                          Audit reason (required to pause, degrade, disable, or reject)
                        </span>
                        <input
                          type="text"
                          className={styles.inputField}
                          value={lifecycleReason}
                          onChange={(e) => setLifecycleReason(e.target.value)}
                          placeholder="Document reason for lifecycle change..."
                        />
                      </label>
                      <div className={styles.actionRow}>
                        {selectedSource.lifecycleState === 'Draft' && (
                          <button
                            type="button"
                            className={`${styles.btnSecondary} ${styles.btnSmall}`}
                            disabled={busyAction !== null}
                            onClick={() =>
                              void handleLifecycleTransition('Pending Verification')
                            }
                          >
                            Submit for Verification
                          </button>
                        )}
                        {(selectedSource.lifecycleState === 'Paused' ||
                          selectedSource.lifecycleState === 'Degraded') &&
                          selectedSource.verificationStatus === 'verified' && (
                            <button
                              type="button"
                              className={`${styles.btnCobalt} ${styles.btnSmall}`}
                              disabled={busyAction !== null}
                              onClick={() => void handleLifecycleTransition('Active')}
                            >
                              Resume Active
                            </button>
                          )}
                        {selectedSource.lifecycleState === 'Active' && (
                          <button
                            type="button"
                            className={`${styles.btnSecondary} ${styles.btnSmall}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleLifecycleTransition('Paused')}
                          >
                            Pause Source
                          </button>
                        )}
                        {selectedSource.lifecycleState !== 'Disabled' && (
                          <button
                            type="button"
                            className={`${styles.btnDanger} ${styles.btnSmall}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleLifecycleTransition('Disabled')}
                          >
                            Disable
                          </button>
                        )}
                        {selectedSource.lifecycleState !== 'Rejected' && (
                          <button
                            type="button"
                            className={`${styles.btnDanger} ${styles.btnSmall}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleLifecycleTransition('Rejected')}
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Editable Configuration, Allowlists & Operational Parameters */}
                  <div className={styles.inspectorSection}>
                    <h3 className={styles.sectionHeading}>
                      <SlidersHorizontal className="w-4 h-4" />
                      Configuration, Allowlists &amp; Operational Caps
                    </h3>
                    <p className={styles.sectionSubtext}>
                      Permission basis: {getPermissionStatusLabel(selectedSource.permissionStatus)}{' '}
                      · robots.txt: {getRobotsStatusLabel(selectedSource.robotsTxtStatus)}.
                      Changing domain, endpoint, method, or permissions on an Active source
                      automatically requires re-verification.
                    </p>

                    <div className={styles.formGridTwo}>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Source name</span>
                        <input
                          type="text"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.name}
                          onChange={(e) =>
                            setEditForm((p) => (p ? { ...p, name: e.target.value } : p))
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Acquisition method</span>
                        <select
                          className={styles.selectField}
                          disabled={!canManage}
                          value={editForm.ingestionMethod}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    ingestionMethod: e.target.value as SourceAcquisitionMethod,
                                  }
                                : p
                            )
                          }
                        >
                          {ACQUISITION_METHOD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Official website URL</span>
                        <input
                          type="url"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.officialWebsiteUrl}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, officialWebsiteUrl: e.target.value } : p
                            )
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Source endpoint URL</span>
                        <input
                          type="url"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.sourceEndpointUrl}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, sourceEndpointUrl: e.target.value } : p
                            )
                          }
                        />
                      </label>
                    </div>

                    <div className={styles.formGridTwo}>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Polling interval (min)</span>
                        <input
                          type="number"
                          min={5}
                          max={43200}
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.pollingIntervalMinutes}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    pollingIntervalMinutes: Number(e.target.value) || 5,
                                  }
                                : p
                            )
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Rate limit (req/min)</span>
                        <input
                          type="number"
                          min={1}
                          max={120}
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.rateLimitPerMinute}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? { ...p, rateLimitPerMinute: Number(e.target.value) || 1 }
                                : p
                            )
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Timeout (ms)</span>
                        <input
                          type="number"
                          min={500}
                          max={30000}
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.timeoutMs}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, timeoutMs: Number(e.target.value) || 500 } : p
                            )
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Max records / run</span>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.maxRecordsPerRun}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, maxRecordsPerRun: Number(e.target.value) || 1 } : p
                            )
                          }
                        />
                      </label>
                    </div>

                    <div className={styles.formGridTwo}>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Permitted domains</span>
                        <input
                          type="text"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.allowedDomainsText}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, allowedDomainsText: e.target.value } : p
                            )
                          }
                        />
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Permitted path prefixes</span>
                        <input
                          type="text"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.allowedPathsText}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, allowedPathsText: e.target.value } : p
                            )
                          }
                          placeholder="/opportunities/, /feeds/"
                        />
                      </label>
                    </div>

                    <div className={styles.formGridTwo}>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Permission status</span>
                        <select
                          className={styles.selectField}
                          disabled={!canManage}
                          value={editForm.permissionStatus}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    permissionStatus: e.target
                                      .value as SourcePermissionStatus,
                                  }
                                : p
                            )
                          }
                        >
                          {PERMISSION_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>robots.txt status</span>
                        <select
                          className={styles.selectField}
                          disabled={!canManage}
                          value={editForm.robotsTxtStatus}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    robotsTxtStatus: e.target
                                      .value as SourceRegistryRecord['robotsTxtStatus'],
                                  }
                                : p
                            )
                          }
                        >
                          {ROBOTS_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Permission basis</span>
                      <textarea
                        className={styles.textareaField}
                        disabled={!canManage}
                        value={editForm.permissionBasis}
                        onChange={(e) =>
                          setEditForm((p) =>
                            p ? { ...p, permissionBasis: e.target.value } : p
                          )
                        }
                      />
                    </label>

                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Evidence URLs (one per line)</span>
                      <textarea
                        className={styles.textareaField}
                        disabled={!canManage}
                        value={editForm.evidenceUrlsText}
                        onChange={(e) =>
                          setEditForm((p) =>
                            p ? { ...p, evidenceUrlsText: e.target.value } : p
                          )
                        }
                      />
                    </label>

                    <label className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>Terms &amp; verification notes</span>
                      <textarea
                        className={styles.textareaField}
                        disabled={!canManage}
                        value={editForm.termsNotes}
                        onChange={(e) =>
                          setEditForm((p) => (p ? { ...p, termsNotes: e.target.value } : p))
                        }
                      />
                    </label>

                    <div className={styles.formGridTwo}>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Connector auth mode</span>
                        <select
                          className={styles.selectField}
                          disabled={!canManage}
                          value={editForm.authMode}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    authMode: e.target.value as
                                      | 'none'
                                      | 'api_key_header_env_ref'
                                      | 'bearer_env_ref'
                                      | 'hmac_partner_env_ref',
                                  }
                                : p
                            )
                          }
                        >
                          <option value="none">None</option>
                          <option value="api_key_header_env_ref">API key header (env var)</option>
                          <option value="bearer_env_ref">Bearer token (env var)</option>
                          <option value="hmac_partner_env_ref">HMAC partner (env var)</option>
                        </select>
                      </label>
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Max response cap (KB)</span>
                        <input
                          type="number"
                          min={64}
                          max={4096}
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.maxResponseBytesKb}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    maxResponseBytesKb: Number(e.target.value) || 512,
                                  }
                                : p
                            )
                          }
                        />
                      </label>
                    </div>

                    {editForm.authMode !== 'none' && (
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Secret env var name</span>
                        <input
                          type="text"
                          className={styles.inputField}
                          disabled={!canManage}
                          value={editForm.secretEnvVarName}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, secretEnvVarName: e.target.value } : p
                            )
                          }
                        />
                      </label>
                    )}

                    <div className={styles.actionRow}>
                      <label className={styles.checkboxItem}>
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={editForm.connectorEnabled}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, connectorEnabled: e.target.checked } : p
                            )
                          }
                        />
                        <span>Connector enabled</span>
                      </label>
                      <label className={styles.checkboxItem}>
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={editForm.geminiExtractionEnabled}
                          onChange={(e) =>
                            setEditForm((p) =>
                              p ? { ...p, geminiExtractionEnabled: e.target.checked } : p
                            )
                          }
                        />
                        <span>Structured AI extraction</span>
                      </label>
                    </div>

                    {canManage && (
                      <div className={styles.actionRow}>
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          disabled={busyAction !== null}
                          onClick={() => void handleSaveSourceConfig()}
                        >
                          {busyAction === 'save_config'
                            ? 'Saving Configuration...'
                            : 'Save Configuration to Firestore'}
                        </button>
                      </div>
                    )}
                  </div>
                </aside>
              )}
            </div>
          )}
        </>
      )}

      {/* TAB 1B: C01.02 MASTER OFFICIAL SOURCE LIBRARY */}
      {activeTab === 'library' && (
        <AdminSourceLibraryPanel
          durableSources={sources}
          sourcesAvailable={hasSyncedSnapshot && !loadError}
          loading={loading}
          loadError={loadError}
          canManage={canManage}
          busyCandidateId={busyLibraryCandidateId}
          onQuickOnboard={handleOnboardMasterCandidate}
          onPreviewBatch={handlePreviewMasterBatch}
          onBatchOnboard={handleOnboardMasterBatch}
          onCustomizeInForm={(prefill) => {
            setSelectedCandidateDraft(prefill);
            setActiveTab('register');
          }}
          onInspectExistingSource={(sourceId) => {
            setSelectedSourceId(sourceId);
            setHealthFilter('all');
            setLifecycleFilter('all');
            setCategoryFilter('all');
            setMethodFilter('all');
            setSearch('');
            setActiveTab('registry');
          }}
        />
      )}

      {/* TAB 2: GUIDED OFFICIAL SOURCE REGISTRATION */}
      {activeTab === 'register' && (
        <div className="space-y-4">
          {canManage &&
            onboardingAnalysis.sourcesAvailability === 'available' &&
            unregisteredCandidates.length > 0 && (
              <section className={styles.candidateStrip} aria-label="Unregistered editorial portal candidates">
                <div className={styles.outcomeTop}>
                  <div>
                    <h3 className={styles.sectionHeading}>
                      Unregistered Editorial Discovery Portals ({unregisteredCandidates.length})
                    </h3>
                    <p className={styles.sectionSubtext}>
                      Select an official resource portal below to pre-fill the registration form as
                      Draft or Pending Verification. Portals never auto-activate.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btnSecondary} ${styles.btnSmall}`}
                    aria-expanded={showOnboardingCandidates}
                    onClick={() => setShowOnboardingCandidates((prev) => !prev)}
                  >
                    {showOnboardingCandidates ? (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        Hide candidates
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        Browse candidates
                      </>
                    )}
                  </button>
                </div>

                {showOnboardingCandidates && (
                  <div className={styles.candidateGrid}>
                    {unregisteredCandidates.slice(0, 18).map((cand) => (
                      <div key={cand.id} className={styles.candidateCard}>
                        <div>
                          <p className={styles.candidateTitle}>{cand.title}</p>
                          <p className={styles.candidateMeta}>
                            {cand.organization} · {cand.canonicalDomain}
                          </p>
                          <p className={styles.candidateMeta}>
                            {cand.institutionGroup} ·{' '}
                            {cand.accessPosture === 'manual_curator_only'
                              ? 'Manual curator only'
                              : 'Public portal review'}
                          </p>
                        </div>
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className={`${styles.btnSecondary} ${styles.btnSmall}`}
                            onClick={() => {
                              setSelectedCandidateDraft(cand.prefill);
                              setShowOnboardingCandidates(false);
                            }}
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            Pre-fill form
                          </button>
                          <a
                            href={cand.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${styles.btnGhost} ${styles.btnSmall}`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Visit
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

          <AdminSourceRegistrationForm
            canManage={canManage}
            submitting={busyAction === 'register'}
            initialDraft={selectedCandidateDraft || initialDraft}
            onClearInitialDraft={() => {
              setSelectedCandidateDraft(null);
              onClearInitialDraft?.();
            }}
            onRegister={handleRegisterSource}
          />
        </div>
      )}

      {/* TAB 3: GENUINE INGESTION STAGING QUEUE */}
      {activeTab === 'staging' && (
        <div className="space-y-4">
          {onOpenModerationQueue && (
            <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>
              <span>
                Need cursor pagination across all pending staging candidates, material changes,
                and canonical listings? Review everything in the Unified Moderation Workspace.
              </span>
              <button
                type="button"
                className={`${styles.btnSecondary} ${styles.btnSmall}`}
                onClick={onOpenModerationQueue}
              >
                Open Unified Moderation Queue
              </button>
            </div>
          )}
          <AdminSourceStagingQueue
            stagingItems={stagingItems}
            rawRecordsByIdentity={rawRecordsByIdentity}
            canModerate={Boolean(canModerate)}
            canPublish={Boolean(canPublish)}
            busyStagingId={busyStagingId}
            onResolveStagingItem={handleResolveStagingItem}
          />
        </div>
      )}

      {/* TAB 4: RECORDED DURABLE INGESTION RUNS */}
      {activeTab === 'runs' && (
        <div className={styles.runsList}>
          {loading && !hasSyncedSnapshot ? (
            <ExperienceState
              kind="loading"
              variant="section"
              skeleton="list"
              skeletonCount={3}
              title="Loading recorded ingestion runs"
              description="Fetching batch worker outcomes and per-source telemetry from Firestore."
            />
          ) : loadError && !hasSyncedSnapshot ? (
            <ExperienceState
              kind={
                permissionDenied
                  ? 'permission-denied'
                  : isOffline
                    ? 'offline'
                    : 'unavailable'
              }
              variant="section"
              title={
                permissionDenied
                  ? 'Ingestion run history restricted'
                  : isOffline
                    ? 'Offline connection'
                    : 'Ingestion run history unavailable'
              }
              description={sanitizeUserFacingError(loadError)}
              onRetry={permissionDenied ? undefined : () => void loadAll()}
              retryLabel="Retry loading runs"
              retryDisabled={loading || isOffline}
            />
          ) : runs.length === 0 ? (
            <ExperienceState
              kind="empty"
              variant="section"
              title="No ingestion runs recorded in Firestore yet"
              description="Once an approved automated source executes via the scheduled worker or an admin batch run, truthful per-source outcomes, error codes, and staged record counts appear here."
            />
          ) : (
            runs.map((run) => (
              <article key={run.id} className={styles.runCard}>
                <div className={styles.runHeader}>
                  <div className={styles.sourceCardTitleBlock}>
                    <h3 className={styles.sourceName}>Run {run.id}</h3>
                    <span className={styles.fieldHint}>
                      Trigger: {run.triggerType.replace(/_/g, ' ')} by {run.triggeredBy} · Started{' '}
                      {formatOperationalTimestamp(run.startedAt)} · Completed{' '}
                      {formatOperationalTimestamp(run.completedAt)}
                    </span>
                  </div>
                  <div className={styles.actionRow}>
                    <span className={`${styles.statusTag} ${styles.statusActive}`}>
                      {run.sourcesSucceeded} succeeded
                    </span>
                    {run.sourcesSkipped > 0 && (
                      <span className={`${styles.statusTag} ${styles.statusMuted}`}>
                        {run.sourcesSkipped} skipped
                      </span>
                    )}
                    {run.sourcesFailed > 0 && (
                      <span className={`${styles.statusTag} ${styles.statusError}`}>
                        {run.sourcesFailed} failed
                      </span>
                    )}
                    <span className={`${styles.statusTag} ${styles.statusPending}`}>
                      +{run.totalStagedNew} new / {run.totalStagedMaterialChanges} changes
                    </span>
                  </div>
                </div>

                {Array.isArray(run.sourceOutcomes) && run.sourceOutcomes.length > 0 && (
                  <div className={styles.outcomeList}>
                    {run.sourceOutcomes.map((out) => (
                      <div key={`${run.id}-${out.sourceId}`} className={styles.outcomeRow}>
                        <div className={styles.outcomeTop}>
                          <strong>
                            {out.sourceName} ({out.sourceId})
                          </strong>
                          <span
                            className={`${styles.statusTag} ${
                              out.status === 'succeeded' || out.status === 'not_modified'
                                ? styles.statusActive
                                : out.status === 'failed'
                                  ? styles.statusError
                                  : styles.statusAttention
                            }`}
                          >
                            {out.status.replace(/_/g, ' ')} · {out.durationMs}ms
                          </span>
                        </div>
                        <div className={styles.fieldHint}>
                          Fetched {out.fetchedCount} · Raw {out.capturedRawCount} · Staged new{' '}
                          {out.stagedNewCount} · Material changes {out.stagedMaterialChangeCount} ·
                          Unchanged {out.skippedUnchangedCount} · Rejected malformed{' '}
                          {out.rejectedMalformedCount}
                        </div>
                        {out.errorMessage && (
                          <div className={styles.errorCallout}>
                            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                              {out.errorCode ? `[${out.errorCode}] ` : ''}
                              {out.errorMessage}
                              {out.retryAfterIso
                                ? ` (Retry after ${formatOperationalTimestamp(out.retryAfterIso)})`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}
