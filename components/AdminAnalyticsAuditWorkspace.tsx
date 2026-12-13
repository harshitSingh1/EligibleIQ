'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { hasAdminPermission, type AdminActorIdentity } from '@/lib/admin/admin-engine';
import {
  ANALYTICS_WINDOW_LABELS,
  formatAuditTimestamp,
  serializeMinimizedAuditCsv,
  type AdminAnalyticsPayload,
  type AnalyticsTimeWindow,
  type AuditExportApiResponse,
  type AuditExportScope,
  type AuditLogsApiResponse,
} from '@/lib/admin/analytics-audit';
import {
  AnalyticsAuditHeroArtwork,
  AnalyticsDomainEmblem,
} from './AdminD06Artwork';
import {
  AuditStudioPanel,
  CatalogueIntelligencePanel,
  OperationalHealthPanel,
  StudentDiscoveryPanel,
  type AuditFilterState,
} from './AdminAnalyticsAuditPanels';
import styles from './AdminD06AnalyticsAudit.module.css';

export type AnalyticsAuditTab = 'catalogue' | 'discovery' | 'operations' | 'audit';

interface AdminAnalyticsAuditWorkspaceProps {
  actor: AdminActorIdentity;
  getToken: () => Promise<string | null>;
  initialTab?: AnalyticsAuditTab;
  onOpenIngestionMonitoring?: () => void;
  onOpenOpportunitiesCms?: () => void;
  onOpenModeration?: () => void;
}

const DEFAULT_AUDIT_FILTERS: AuditFilterState = {
  q: '',
  actor: '',
  dateFrom: '',
  dateTo: '',
  entityType: 'all',
  actionFamily: 'all',
  outcome: 'all',
  securityOnly: false,
};

function triggerClientDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export default function AdminAnalyticsAuditWorkspace({
  actor,
  getToken,
  initialTab = 'catalogue',
  onOpenIngestionMonitoring,
  onOpenOpportunitiesCms,
  onOpenModeration,
}: AdminAnalyticsAuditWorkspaceProps) {
  const canViewAnalytics = hasAdminPermission(actor.role, 'view_analytics');
  const canViewAuditLog = hasAdminPermission(actor.role, 'view_audit_log');

  const resolveAuthorizedTab = (requested: AnalyticsAuditTab): AnalyticsAuditTab => {
    if (requested === 'audit') {
      return canViewAuditLog ? 'audit' : 'catalogue';
    }
    return canViewAnalytics ? requested : canViewAuditLog ? 'audit' : 'catalogue';
  };

  const [activeTab, setActiveTab] = useState<AnalyticsAuditTab>(() =>
    resolveAuthorizedTab(initialTab)
  );
  const [timeWindow, setTimeWindow] = useState<AnalyticsTimeWindow>('30d');

  // Authoritative analytics state
  const [analyticsData, setAnalyticsData] = useState<AdminAnalyticsPayload | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Authoritative audit log state
  const [auditFilters, setAuditFilters] = useState<AuditFilterState>(DEFAULT_AUDIT_FILTERS);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [debouncedActor, setDebouncedActor] = useState('');
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditData, setAuditData] = useState<AuditLogsApiResponse | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);
  const [lastExportScope, setLastExportScope] = useState<AuditExportScope | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  // Debounce text filters for audit log queries
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(auditFilters.q.trim());
      setDebouncedActor(auditFilters.actor.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [auditFilters.q, auditFilters.actor]);

  const isAnalyticsTab = activeTab !== 'audit';

  // Fetch authoritative analytics payload when viewing any analytics tab
  useEffect(() => {
    if (!canViewAnalytics || !isAnalyticsTab) return;

    const controller = new AbortController();
    let cancelled = false;

    const loadAnalytics = async () => {
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const token = await getTokenRef.current();
        if (!token) {
          throw new Error('Authentication session is unavailable. Please sign in again.');
        }
        const res = await fetch(
          `/api/v1/admin/analytics?window=${encodeURIComponent(timeWindow)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          }
        );
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.success) {
          throw new Error(
            body?.error?.message || `Failed to load operational analytics (HTTP ${res.status}).`
          );
        }
        if (!cancelled) {
          setAnalyticsData(body.data as AdminAnalyticsPayload);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setAnalyticsError(
          err instanceof Error ? err.message : 'Unable to load authoritative analytics.'
        );
      } finally {
        if (!cancelled) {
          setAnalyticsLoading(false);
        }
      }
    };

    const timer = window.setTimeout(() => { void loadAnalytics(); }, 0);
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
      controller.abort();
    };
  }, [canViewAnalytics, isAnalyticsTab, timeWindow, refreshTick]);

  // Build query params for audit-logs endpoint
  const buildAuditQueryParams = useCallback(
    (extra?: { exportFormat?: 'csv' | 'json'; offsetOverride?: number }) => {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (debouncedActor) params.set('actor', debouncedActor);
      if (auditFilters.dateFrom) params.set('dateFrom', auditFilters.dateFrom);
      if (auditFilters.dateTo) params.set('dateTo', auditFilters.dateTo);
      if (auditFilters.entityType !== 'all') params.set('entityType', auditFilters.entityType);
      if (auditFilters.actionFamily !== 'all') {
        params.set('actionFamily', auditFilters.actionFamily);
      }
      if (auditFilters.outcome !== 'all') params.set('outcome', auditFilters.outcome);
      if (auditFilters.securityOnly) params.set('securityOnly', '1');

      if (extra?.exportFormat) {
        params.set('export', extra.exportFormat);
      } else {
        params.set('pageSize', '25');
        params.set('offset', String(extra?.offsetOverride ?? auditOffset));
      }
      return params.toString();
    },
    [
      debouncedQuery,
      debouncedActor,
      auditFilters.dateFrom,
      auditFilters.dateTo,
      auditFilters.entityType,
      auditFilters.actionFamily,
      auditFilters.outcome,
      auditFilters.securityOnly,
      auditOffset,
    ]
  );

  // Fetch authoritative audit logs when viewing audit tab
  useEffect(() => {
    if (!canViewAuditLog || activeTab !== 'audit') return;

    const controller = new AbortController();
    let cancelled = false;

    const loadAuditLogs = async () => {
      setAuditLoading(true);
      setAuditError(null);
      try {
        const token = await getTokenRef.current();
        if (!token) {
          throw new Error('Authentication session is unavailable. Please sign in again.');
        }
        const qs = buildAuditQueryParams();
        const res = await fetch(`/api/v1/admin/audit-logs?${qs}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.success) {
          throw new Error(
            body?.error?.message || `Failed to load audit log records (HTTP ${res.status}).`
          );
        }
        if (!cancelled) {
          setAuditData(body.data as AuditLogsApiResponse);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setAuditError(
          err instanceof Error ? err.message : 'Unable to load authoritative audit logs.'
        );
      } finally {
        if (!cancelled) {
          setAuditLoading(false);
        }
      }
    };

    const timer = window.setTimeout(() => { void loadAuditLogs(); }, 0);
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
      controller.abort();
    };
  }, [canViewAuditLog, activeTab, buildAuditQueryParams, refreshTick]);

  const handleAuditFiltersChange = (patch: Partial<AuditFilterState>) => {
    setAuditFilters((prev) => ({ ...prev, ...patch }));
    setAuditOffset(0);
  };

  const handleResetAuditFilters = () => {
    setAuditFilters(DEFAULT_AUDIT_FILTERS);
    setAuditOffset(0);
  };

  const handleExportAudit = async (format: 'csv' | 'json') => {
    setExportingFormat(format);
    setAuditError(null);
    try {
      const token = await getTokenRef.current();
      if (!token) {
        throw new Error('Authentication session is unavailable. Please sign in again.');
      }
      const qs = buildAuditQueryParams({ exportFormat: format });
      const res = await fetch(`/api/v1/admin/audit-logs?${qs}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) {
        throw new Error(body?.error?.message || `Audit export failed (HTTP ${res.status}).`);
      }

      const payload = body.data as AuditExportApiResponse;
      setLastExportScope(payload.scope);

      const dateSlug = payload.scope.exportedAt.slice(0, 10);
      if (format === 'csv') {
        const csvContent = serializeMinimizedAuditCsv(payload.scope, payload.records);
        triggerClientDownload(
          `eligibleiq-audit-export-${dateSlug}.csv`,
          csvContent,
          'text/csv;charset=utf-8'
        );
      } else {
        const jsonContent = JSON.stringify(
          {
            scope: payload.scope,
            records: payload.records,
          },
          null,
          2
        );
        triggerClientDownload(
          `eligibleiq-audit-export-${dateSlug}.json`,
          jsonContent,
          'application/json;charset=utf-8'
        );
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to generate audit export.');
    } finally {
      setExportingFormat(null);
    }
  };

  if (!canViewAnalytics && !canViewAuditLog) {
    return (
      <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
        <div className={styles.noticeLead}>
          <AlertTriangle size={18} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
          <div>
            <p className={styles.noticeTitle}>Access restricted</p>
            <p className={styles.noticeBody}>
              Your current administrative role ({actor.role}) does not include permissions to view
              operational analytics or administrative audit logs.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{
    key: AnalyticsAuditTab;
    label: string;
    hint: string;
    allowed: boolean;
  }> = [
    {
      key: 'catalogue',
      label: 'Catalogue intelligence',
      hint: 'Coverage, freshness & backlog',
      allowed: canViewAnalytics,
    },
    {
      key: 'discovery',
      label: 'Student discovery',
      hint: 'Privacy-safe funnel & gaps',
      allowed: canViewAnalytics,
    },
    {
      key: 'operations',
      label: 'Operational health',
      hint: 'Sources, ingestion & workers',
      allowed: canViewAnalytics,
    },
    {
      key: 'audit',
      label: 'Audit studio',
      hint: 'Append-only log & exports',
      allowed: canViewAuditLog,
    },
  ];

  const isBusy = isAnalyticsTab ? analyticsLoading : auditLoading;

  return (
    <section className={styles.studioShell} aria-label="Analytics and Audit Studio">
      {/* Editorial Hero Header */}
      <div className={styles.heroBanner}>
        <div className={styles.heroText}>
          <span className={styles.eyebrow}>
            {activeTab === 'audit'
              ? 'Security & Governance Audit'
              : 'Authoritative Operational Intelligence'}
          </span>
          <h2 className={styles.heroTitle}>
            {activeTab === 'audit'
              ? 'Administrative Audit Studio'
              : 'Analytics & Audit Logs'}
          </h2>
          <p className={styles.heroSubtitle}>
            Server-backed catalogue intelligence, privacy-preserving first-party student discovery
            (k &gt;= 5), durable ingestion health, and an append-only administrative audit timeline
            with bounded read disclosures.
          </p>

          <div className={styles.heroControls}>
            {isAnalyticsTab && canViewAnalytics && (
              <div className={styles.windowSegment} role="group" aria-label="Analytics time window">
                {(['7d', '30d', '90d', 'all'] as AnalyticsTimeWindow[]).map((win) => (
                  <button
                    key={win}
                    type="button"
                    className={`${styles.windowButton} ${
                      timeWindow === win ? styles.windowButtonActive : ''
                    }`}
                    onClick={() => setTimeWindow(win)}
                  >
                    {win === 'all' ? 'All bounded' : win.toUpperCase()}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              className={styles.refreshButton}
              disabled={isBusy}
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              <RefreshCw size={14} className={isBusy ? styles.spinIcon : undefined} />
              {isBusy ? 'Refreshing...' : 'Refresh server data'}
            </button>

            {isAnalyticsTab && analyticsData && (
              <span className={styles.heroMetaLine}>
                {ANALYTICS_WINDOW_LABELS[analyticsData.timeWindow]} · Updated{' '}
                {formatAuditTimestamp(analyticsData.generatedAt)}
              </span>
            )}
          </div>
        </div>

        <div className={styles.heroArtWrap}>
          <AnalyticsAuditHeroArtwork className={styles.heroArtSvg} />
        </div>
      </div>

      {/* Primary Domain Tab Rail */}
      <nav className={styles.tabRail} aria-label="Analytics and audit views">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              disabled={!tab.allowed}
              aria-current={isActive ? 'page' : undefined}
              className={`${styles.tabCard} ${isActive ? styles.tabCardActive : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              <AnalyticsDomainEmblem kind={tab.key} className={styles.tabEmblem} />
              <span className={styles.tabCopy}>
                <span className={styles.tabLabel}>{tab.label}</span>
                <span className={styles.tabHint}>
                  {tab.allowed ? tab.hint : 'Permission required'}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Active Workspace Panel */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        {isAnalyticsTab ? (
          analyticsError ? (
            <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
              <div className={styles.noticeLead}>
                <AlertTriangle
                  size={18}
                  className={`${styles.noticeIcon} ${styles.noticeIconCoral}`}
                />
                <div>
                  <p className={styles.noticeTitle}>Unable to load operational analytics</p>
                  <p className={styles.noticeBody}>{analyticsError}</p>
                </div>
              </div>
              <button
                type="button"
                className={styles.secondaryCta}
                onClick={() => setRefreshTick((t) => t + 1)}
              >
                Retry
              </button>
            </div>
          ) : analyticsLoading && !analyticsData ? (
            <div className={styles.panelStack}>
              <div className={styles.kpiStrip}>
                <div className={styles.skeletonCard} />
                <div className={styles.skeletonCard} />
                <div className={styles.skeletonCard} />
                <div className={styles.skeletonCard} />
              </div>
              <div className={styles.skeletonCard} />
            </div>
          ) : analyticsData ? (
            activeTab === 'catalogue' ? (
              <CatalogueIntelligencePanel
                catalogue={analyticsData.catalogue}
                disclosures={analyticsData.disclosures}
                onOpenOpportunitiesCms={onOpenOpportunitiesCms}
                onOpenModeration={onOpenModeration}
              />
            ) : activeTab === 'discovery' ? (
              <StudentDiscoveryPanel discovery={analyticsData.studentDiscovery} />
            ) : (
              <OperationalHealthPanel
                operations={analyticsData.operationalHealth}
                onOpenIngestionMonitoring={onOpenIngestionMonitoring}
                onOpenModeration={onOpenModeration}
              />
            )
          ) : null
        ) : (
          <AuditStudioPanel
            data={auditData}
            loading={auditLoading}
            error={auditError}
            filters={auditFilters}
            onFiltersChange={handleAuditFiltersChange}
            onResetFilters={handleResetAuditFilters}
            onPageChange={(nextOffset) => setAuditOffset(nextOffset)}
            onExport={handleExportAudit}
            exportingFormat={exportingFormat}
            lastExportScope={lastExportScope}
          />
        )}
      </motion.div>
    </section>
  );
}
