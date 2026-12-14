'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { ADMIN_ROLE_LABELS, type AdminActorIdentity } from '@/lib/admin/admin-engine';
import {
  clonePlatformSettings,
  DEFAULT_PLATFORM_SETTINGS,
  diffPlatformSettings,
  validatePlatformSettingsInput,
  type AdminSettingsApiResponse,
  type PlatformSettingsValues,
} from '@/lib/admin/platform-settings';
import {
  AdminSettingsHeroArtwork,
  SettingsDomainEmblem,
} from './AdminD06Artwork';
import {
  CataloguePolicyPanel,
  CommunicationsFeaturesPanel,
  GovernanceHistoryPanel,
  InfrastructureStatusPanel,
  IngestionWorkerPanel,
} from './AdminSettingsPanels';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';
import { trapDialogFocusKeyDown } from './ui/design-system';
import styles from './AdminD06Settings.module.css';

export type AdminSettingsCategory =
  | 'catalogue'
  | 'ingestion'
  | 'communications'
  | 'infrastructure'
  | 'governance';

interface AdminSettingsWorkspaceProps {
  actor: AdminActorIdentity;
  getToken: () => Promise<string | null>;
  onOpenSources?: () => void;
  onOpenIngestionMonitoring?: () => void;
  onOpenUsersAndRoles?: () => void;
  onOpenAuditLog?: () => void;
}

const CATEGORY_ITEMS: {
  id: AdminSettingsCategory;
  label: string;
  hint: string;
}[] = [
  {
    id: 'catalogue',
    label: 'Catalogue & Freshness',
    hint: 'Thresholds, expiry & SLAs',
  },
  {
    id: 'ingestion',
    label: 'Ingestion & Workers',
    hint: 'Polling, batch & retry limits',
  },
  {
    id: 'communications',
    label: 'Comms & Features',
    hint: 'Notices, email & feature flags',
  },
  {
    id: 'infrastructure',
    label: 'Infrastructure Status',
    hint: 'Redacted provider readiness',
  },
  {
    id: 'governance',
    label: 'Safeguards & History',
    hint: 'Locked rules & version diffs',
  },
];

export default function AdminSettingsWorkspace({
  actor,
  getToken,
  onOpenSources,
  onOpenIngestionMonitoring,
  onOpenUsersAndRoles,
  onOpenAuditLog,
}: AdminSettingsWorkspaceProps) {
  const [activeCategory, setActiveCategory] =
    useState<AdminSettingsCategory>('catalogue');
  const [serverData, setServerData] = useState<AdminSettingsApiResponse | null>(null);
  const [draft, setDraft] = useState<PlatformSettingsValues>(() =>
    clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS)
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [permissionDeniedError, setPermissionDeniedError] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const confirmModalRef = useRef<HTMLFormElement>(null);
  const confirmReasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!confirmOpen) return;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    confirmReasonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault();
        setConfirmOpen(false);
        return;
      }
      trapDialogFocusKeyDown(confirmModalRef.current, event);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActive?.isConnected) {
        previousActive.focus();
      }
    };
  }, [confirmOpen, saving]);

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

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const fetchSettings = useCallback(async (preserveDirtyDraft = false) => {
    setLoading(true);
    setLoadError(null);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      setPermissionDeniedError(false);
      setLoadError('You appear to be offline. Reconnect to load authoritative platform configuration.');
      setLoading(false);
      return;
    }
    try {
      const token = await getTokenRef.current();
      if (!token) {
        setPermissionDeniedError(false);
        setLoadError('Verified administrator session token unavailable.');
        setLoading(false);
        return;
      }

      const res = await fetch('/api/v1/admin/settings', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });

      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) {
        setPermissionDeniedError(res.status === 403);
        setLoadError(
          sanitizeUserFacingError(
            body?.error?.message,
            'Unable to load authoritative platform configuration.'
          )
        );
        setLoading(false);
        return;
      }

      const payload = body.data as AdminSettingsApiResponse;
      setServerData(payload);
      setPermissionDeniedError(false);
      setLastSyncedAt(new Date().toISOString());
      if (!preserveDirtyDraft) {
        setDraft(clonePlatformSettings(payload.document.settings));
      }
      setConflictNotice(null);
    } catch {
      setPermissionDeniedError(false);
      setLoadError(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'Offline connection prevented loading platform configuration.'
          : 'Network error while loading platform configuration.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchSettings(false); }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchSettings]);

  const canEdit = Boolean(serverData?.canEdit);
  const storageAvailable =
    serverData?.document.storageSource !== 'firestore_unavailable';
  const editableNow = canEdit && storageAvailable && !loading;

  const baseSettings = serverData?.document.settings ?? DEFAULT_PLATFORM_SETTINGS;
  const pendingDiffs = useMemo(
    () => diffPlatformSettings(baseSettings, draft),
    [baseSettings, draft]
  );

  const clientValidation = useMemo(
    () => validatePlatformSettingsInput(draft, baseSettings),
    [draft, baseSettings]
  );

  const aiKeyConfigured = useMemo(() => {
    const provider = serverData?.infrastructure.providers.find(
      (p) => p.id === 'ai_extraction'
    );
    return Boolean(provider?.configured);
  }, [serverData]);

  const emailProviderConfigured = useMemo(() => {
    const provider = serverData?.infrastructure.providers.find(
      (p) => p.id === 'transactional_email'
    );
    return Boolean(provider?.configured);
  }, [serverData]);

  const webPushConfigured = useMemo(() => {
    const provider = serverData?.infrastructure.providers.find(
      (p) => p.id === 'web_push'
    );
    return Boolean(provider?.configured);
  }, [serverData]);

  const handleDiscard = () => {
    setDraft(clonePlatformSettings(baseSettings));
    setSaveError(null);
    setConflictNotice(null);
  };

  const handleCommitSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverData || !editableNow || saving) return;

    const cleanReason = changeReason.replace(/\s+/g, ' ').trim();
    if (cleanReason.length < 5) {
      setSaveError('Enter a brief rationale of at least 5 characters for the audit log.');
      return;
    }
    if (!clientValidation.valid) {
      setSaveError(clientValidation.errors.join(' '));
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccessNotice(null);

    try {
      const token = await getTokenRef.current();
      if (!token) {
        setSaveError('Verified session token unavailable. Re-authenticate and try again.');
        setSaving(false);
        return;
      }

      const res = await fetch('/api/v1/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          expectedVersion: serverData.document.version,
          settings: draft,
          reason: cleanReason,
        }),
      });

      const body = await res.json().catch(() => null);
      if (res.status === 409) {
        setConfirmOpen(false);
        setConflictNotice(
          sanitizeUserFacingError(
            body?.error?.message,
            'Another Super Admin updated platform settings first. Reload latest settings before saving.'
          )
        );
        setSaving(false);
        return;
      }

      if (!res.ok || !body?.success) {
        setSaveError(
          sanitizeUserFacingError(
            body?.error?.message,
            'Failed to persist platform settings update.'
          )
        );
        setSaving(false);
        return;
      }

      const nextDoc = body.data.document as AdminSettingsApiResponse['document'];
      const nextRevs = body.data.revisions as AdminSettingsApiResponse['revisions'];
      setServerData((prev) =>
        prev
          ? {
              ...prev,
              document: nextDoc,
              revisions: nextRevs,
            }
          : prev
      );
      setDraft(clonePlatformSettings(nextDoc.settings));
      setChangeReason('');
      setConfirmOpen(false);
      setSaveSuccessNotice(
        `Saved Platform Configuration Version ${nextDoc.version} (${pendingDiffs.length} change${pendingDiffs.length === 1 ? '' : 's'} logged to audit trail).`
      );
    } catch {
      setSaveError('Network error while saving platform settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className={styles.studioShell}
    >
      {/* Hero Header */}
      <section className={styles.heroBanner}>
        <div className={styles.heroText}>
          <span className={styles.eyebrow}>Platform Control Center</span>
          <h1 className={styles.heroTitle}>
            Authoritative Settings &amp; Safeguards
          </h1>
          <p className={styles.heroSubtitle}>
            Manage server-enforced catalogue freshness thresholds, ingestion &amp; worker limits,
            operational notices, and inspected provider readiness. Mandatory security safeguards
            and monetization locks remain immutable.
          </p>

          <div className={styles.heroMetaRow}>
            <span className={styles.versionChip}>
              {serverData
                ? `Config v${serverData.document.version}`
                : 'Loading version'}
            </span>
            {serverData && !serverData.canEdit && (
              <span className={`${styles.versionChip} ${styles.roleChipLocked}`}>
                <Lock className="w-3.5 h-3.5" />
                <span>Read-only ({ADMIN_ROLE_LABELS[actor.role]})</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void fetchSettings(false)}
              disabled={loading}
              className={styles.refreshButton}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Reload Server State</span>
            </button>
            {serverData?.document.updatedAt && (
              <span className={styles.heroMetaCaption}>
                Updated {new Date(serverData.document.updatedAt).toLocaleString()} by{' '}
                {serverData.document.updatedByEmail || serverData.document.updatedByUid}
              </span>
            )}
          </div>
        </div>

        <div className={styles.heroArtWrap}>
          <AdminSettingsHeroArtwork className={styles.heroArtSvg} />
        </div>
      </section>

      {/* Truthful Storage / Freshness / RBAC / Conflict / Success Banners */}
      {serverData && (
        <RefreshFreshnessBar
          isRefreshing={loading}
          isOffline={isOffline}
          errorMessage={loadError}
          lastUpdatedAt={lastSyncedAt}
          onRefresh={() => void fetchSettings(pendingDiffs.length > 0)}
          label="Platform Configuration"
        />
      )}

      {serverData && serverData.document.storageSource !== 'firestore_persisted' && (
        <div
          className={`${styles.noticeBanner} ${
            serverData.document.storageSource === 'firestore_unavailable'
              ? styles.noticeBannerCoral
              : styles.noticeBannerBlue
          }`}
        >
          <div className={styles.noticeLeft}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {serverData.document.storageMessage ||
                'Running on baseline defaults until settings are persisted.'}
            </span>
          </div>
        </div>
      )}

      {serverData && !serverData.canEdit && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
          <div className={styles.noticeLeft}>
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Modification access is restricted to <strong>Super Admin</strong> accounts. Your
              current role ({ADMIN_ROLE_LABELS[actor.role]}) can inspect active thresholds,
              redacted readiness, and revision history in read-only mode.
            </span>
          </div>
        </div>
      )}

      {conflictNotice && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
          <div className={styles.noticeLeft}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{conflictNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchSettings(false)}
            className={styles.secondaryButton}
          >
            Load Latest Server Version
          </button>
        </div>
      )}

      {saveSuccessNotice && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerBlue}`}>
          <div className={styles.noticeLeft}>
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{saveSuccessNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveSuccessNotice(null)}
            className={styles.secondaryButton}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Category Sidebar + Control Panels */}
      {loading && !serverData ? (
        <ExperienceState
          kind="loading"
          variant="section"
          skeleton="detail"
          skeletonCount={2}
          eyebrow="Platform Control Center"
          title="Loading authoritative configuration"
          description="Fetching versioned settings, worker bounds, and provider readiness from Firestore."
        />
      ) : !serverData && loadError ? (
        <ExperienceState
          kind={
            permissionDeniedError
              ? 'permission-denied'
              : isOffline
                ? 'offline'
                : 'unavailable'
          }
          variant="section"
          eyebrow="Platform Control Center"
          title={
            permissionDeniedError
              ? 'Platform configuration access restricted'
              : isOffline
                ? 'Offline connection'
                : 'Authoritative platform configuration unavailable'
          }
          description={sanitizeUserFacingError(
            loadError,
            'Authoritative platform settings could not be loaded right now.'
          )}
          onRetry={permissionDeniedError ? undefined : () => void fetchSettings(false)}
          retryLabel="Retry loading configuration"
          retryDisabled={loading || isOffline}
        />
      ) : serverData ? (
        <div className={styles.workspaceGrid}>
          <aside className={styles.categorySidebar} aria-label="Settings Categories">
            <div className={styles.sidebarSectionTitle}>Configuration Domains</div>
            {CATEGORY_ITEMS.map((item) => {
              const isActive = activeCategory === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveCategory(item.id)}
                  className={`${styles.sidebarItem} ${isActive ? styles.sidebarItemActive : ''}`}
                >
                  <SettingsDomainEmblem
                    kind={item.id}
                    className={styles.sidebarEmblem}
                  />
                  <div className={styles.sidebarLabelWrap}>
                    <span className={styles.sidebarLabel}>{item.label}</span>
                    <span className={styles.sidebarHint}>{item.hint}</span>
                  </div>
                </button>
              );
            })}

            {(onOpenSources || onOpenIngestionMonitoring || onOpenUsersAndRoles || onOpenAuditLog) && (
              <>
                <div className={styles.sidebarDivider} />
                <div className={styles.sidebarSectionTitle}>Related Workspaces</div>
                {onOpenSources && (
                  <button
                    type="button"
                    onClick={onOpenSources}
                    className={styles.sidebarQuickLink}
                  >
                    <span>Source Management</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {onOpenIngestionMonitoring && (
                  <button
                    type="button"
                    onClick={onOpenIngestionMonitoring}
                    className={styles.sidebarQuickLink}
                  >
                    <span>Ingestion &amp; Workers</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {onOpenUsersAndRoles && (
                  <button
                    type="button"
                    onClick={onOpenUsersAndRoles}
                    className={styles.sidebarQuickLink}
                  >
                    <span>Users &amp; Roles</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {onOpenAuditLog && (
                  <button
                    type="button"
                    onClick={onOpenAuditLog}
                    className={styles.sidebarQuickLink}
                  >
                    <span>Security Audit Trail</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
          </aside>

          <div className={styles.controlColumn}>
            {activeCategory === 'catalogue' && (
              <CataloguePolicyPanel
                draft={draft}
                canEdit={editableNow}
                onChangeDraft={setDraft}
              />
            )}

            {activeCategory === 'ingestion' && (
              <IngestionWorkerPanel
                draft={draft}
                canEdit={editableNow}
                onChangeDraft={setDraft}
                onOpenSources={onOpenSources}
                onOpenWorkers={onOpenIngestionMonitoring}
              />
            )}

            {activeCategory === 'communications' && (
              <CommunicationsFeaturesPanel
                draft={draft}
                canEdit={editableNow}
                aiKeyConfigured={aiKeyConfigured}
                emailProviderConfigured={emailProviderConfigured}
                webPushConfigured={webPushConfigured}
                onChangeDraft={setDraft}
              />
            )}

            {activeCategory === 'infrastructure' && (
              <InfrastructureStatusPanel infrastructure={serverData.infrastructure} />
            )}

            {activeCategory === 'governance' && (
              <GovernanceHistoryPanel
                safeguards={serverData.safeguards}
                revisions={serverData.revisions}
                activeSuperAdminCount={serverData.infrastructure.activeSuperAdminCount}
                superAdminCountAvailable={serverData.infrastructure.superAdminCountAvailable}
                onOpenUsersAndRoles={onOpenUsersAndRoles}
                onOpenAuditLog={onOpenAuditLog}
              />
            )}

            {/* Unsaved Changes Review Bar (only for editable Super Admin sessions) */}
            {editableNow && pendingDiffs.length > 0 && (
              <div className={styles.saveDock}>
                <div className={styles.saveDockText}>
                  <span className={styles.saveDockTitle}>
                    {pendingDiffs.length} pending configuration change
                    {pendingDiffs.length === 1 ? '' : 's'} (target v
                    {serverData.document.version + 1})
                  </span>
                  <span className={styles.saveDockSubtitle}>
                    {clientValidation.valid
                      ? 'Validated against server bounds. Review diff and record reason to commit.'
                      : clientValidation.errors[0]}
                  </span>
                </div>
                <div className={styles.saveDockActions}>
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className={styles.ghostLightButton}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Discard</span>
                  </button>
                  <button
                    type="button"
                    disabled={!clientValidation.valid}
                    onClick={() => {
                      setSaveError(null);
                      setConfirmOpen(true);
                    }}
                    className={styles.primaryButton}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Preview &amp; Commit</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Change Preview & Rationale Confirmation Dialog */}
      {confirmOpen && serverData && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-confirm-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setConfirmOpen(false);
            }
          }}
        >
          <form ref={confirmModalRef} onSubmit={handleCommitSave} className={styles.modalCard}>
            <div className={styles.panelHeader}>
              <div>
                <h3 id="settings-confirm-title" className={styles.panelTitle}>
                  Review Configuration Diff (v{serverData.document.version} to v
                  {serverData.document.version + 1})
                </h3>
                <p className={styles.panelSubtitle}>
                  All edits execute atomically against Firestore, record a revision snapshot, and
                  append an immutable admin audit event.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation modal"
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
                className={styles.secondaryButton}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className={styles.diffTable}>
              {pendingDiffs.map((d) => (
                <div key={d.path} className={styles.diffRow}>
                  <span className={styles.diffLabel}>{d.label}</span>
                  <span className={styles.diffOld}>{d.formattedPrevious}</span>
                  <span className={styles.diffNew}>{d.formattedNew}</span>
                </div>
              ))}
            </div>

            <div className={styles.fieldBlock}>
              <div className={styles.fieldHeaderRow}>
                <label htmlFor="cfg-change-reason" className={styles.fieldLabel}>
                  Recorded Change Reason (Required)
                </label>
                <span className={styles.fieldBoundHint}>
                  {changeReason.trim().length}/500
                </span>
              </div>
              <textarea
                ref={confirmReasonRef}
                id="cfg-change-reason"
                rows={3}
                required
                minLength={5}
                maxLength={500}
                placeholder="Explain why these thresholds or feature flags are changing..."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                className={`${styles.textareaInput} ${styles.textInputLightArea}`}
              />
            </div>

            {saveError && (
              <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
                <div className={styles.noticeLeft}>
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{saveError}</span>
                </div>
              </div>
            )}

            <div className={styles.saveDockActions}>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
                className={styles.secondaryButton}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || changeReason.trim().length < 5}
                className={styles.primaryButton}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Committing Update...' : 'Commit Configuration Update'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
