import type {
  AdminAnalyticsPayload,
  AnalyticsTimeWindow,
  BoundedDatasetDisclosure,
  CatalogueIntelligencePayload,
  CohortBucketItem,
  DimensionCoverageItem,
  MetricDefinitionNote,
  OperationalHealthPayload,
  SectionAvailability,
  StudentDiscoveryPayload,
} from '@/app/api/v1/admin/analytics/route';
import type {
  AuditActionFamily,
  AuditExportScope,
  AuditOutcomeCategory,
  AuthoritativeAuditRecord,
} from '@/app/api/v1/admin/audit-logs/route';

import type {
  CatalogueCoverageAuditReport,
  CoverageRoadmapTrack,
  DataLayerClassificationItem,
  SourceOnboardingAnalysis,
  SourceOnboardingCandidateItem,
  SourceOnboardingPrefill,
} from '@/lib/catalogue/coverage-audit';

export type {
  AdminAnalyticsPayload,
  AnalyticsTimeWindow,
  BoundedDatasetDisclosure,
  CatalogueIntelligencePayload,
  CohortBucketItem,
  DimensionCoverageItem,
  MetricDefinitionNote,
  OperationalHealthPayload,
  SectionAvailability,
  StudentDiscoveryPayload,
  AuditActionFamily,
  AuditExportScope,
  AuditOutcomeCategory,
  AuthoritativeAuditRecord,
  CatalogueCoverageAuditReport,
  CoverageRoadmapTrack,
  DataLayerClassificationItem,
  SourceOnboardingAnalysis,
  SourceOnboardingCandidateItem,
  SourceOnboardingPrefill,
};

export interface MinimizedAuditExportRecord {
  id: string;
  timestamp: string;
  actionFamily: AuditActionFamily;
  action: string;
  outcome: AuditOutcomeCategory;
  actorRole: string;
  actorIdentifier: string;
  targetEntityType: string;
  targetEntityId: string;
  targetLabel: string;
  previousState: string | null;
  newState: string | null;
  reason: string | null;
  sourceCollection: 'adminAuditLogs' | 'roleRegistry' | 'organizationAuditEvents';
  isSecurityEvent: boolean;
}

export interface AuditLogsApiResponse {
  events: AuthoritativeAuditRecord[];
  pagination: {
    pageSize: number;
    offset: number;
    nextOffset: number | null;
    hasMore: boolean;
    boundedTotalMatched: number;
    boundedWindowTotal: number;
    scanCaps: {
      adminAuditLogs: number;
      organizationAuditEvents: number;
    };
    possiblyTruncated: boolean;
  };
  summary: {
    securityEventCount: number;
    familyCounts: Record<AuditActionFamily, number>;
  };
  availability: {
    adminAuditLogs: boolean;
    roleRegistryAudit: boolean;
    organizationAuditEvents: boolean;
  };
  capabilities: {
    canExportAuditLogs: boolean;
    appendOnlyApplicationPolicy: boolean;
  };
}

export interface AuditExportApiResponse {
  exportFormat: 'json' | 'csv';
  scope: AuditExportScope;
  records: MinimizedAuditExportRecord[];
}

export const ANALYTICS_WINDOW_LABELS: Record<AnalyticsTimeWindow, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  all: 'All bounded records',
};

export const AUDIT_ACTION_FAMILY_LABELS: Record<AuditActionFamily, string> = {
  roles: 'Admin roles',
  organization: 'Organizations',
  opportunity: 'Opportunities',
  moderation: 'Moderation',
  source: 'Sources',
  program_exam: 'Programs & exams',
  worker: 'Workers',
  account_lifecycle: 'Account lifecycle',
  security: 'Security events',
};

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcomeCategory, string> = {
  succeeded: 'Succeeded',
  denied: 'Denied',
  blocked: 'Blocked',
  flagged: 'Flagged',
  revoked: 'Revoked',
  rejected: 'Rejected',
};

export const AUDIT_SOURCE_COLLECTION_LABELS: Record<
  AuthoritativeAuditRecord['sourceCollection'],
  string
> = {
  adminAuditLogs: 'Admin audit log',
  roleRegistry: 'Admin role registry',
  organizationAuditEvents: 'Organization audit log',
};

export const AUDIT_ENTITY_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All entity types' },
  { value: 'opportunity', label: 'Opportunity' },
  { value: 'organization', label: 'Organization' },
  { value: 'organization_membership', label: 'Organization membership' },
  { value: 'role', label: 'Admin role' },
  { value: 'user', label: 'Student account' },
  { value: 'source', label: 'Official source' },
  { value: 'program', label: 'Recurring program' },
  { value: 'exam', label: 'Examination' },
  { value: 'flag', label: 'Student report' },
  { value: 'worker', label: 'Background worker' },
  { value: 'security', label: 'Security control' },
];

export const NOT_AVAILABLE_LABEL = 'Not available';

export function formatMetricNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return NOT_AVAILABLE_LABEL;
  }
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatMetricPercent(
  value: number | null | undefined,
  decimals = 1
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return NOT_AVAILABLE_LABEL;
  }
  const rounded = Number(value.toFixed(decimals));
  return `${rounded}%`;
}

export function formatHoursDuration(hours: number | null | undefined): string {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0) {
    return NOT_AVAILABLE_LABEL;
  }
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(hours * 60));
    return `${minutes} min`;
  }
  if (hours < 48) {
    return `${Number(hours.toFixed(1))} hrs`;
  }
  const days = hours / 24;
  return `${Number(days.toFixed(1))} days`;
}

export function formatAuditTimestamp(iso: string | null | undefined): string {
  if (!iso) return NOT_AVAILABLE_LABEL;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(new Date(ms));
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return NOT_AVAILABLE_LABEL;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

export function formatAuditActionLabel(action: string): string {
  if (!action) return NOT_AVAILABLE_LABEL;
  return action
    .replace(/[._-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSourceTypeLabel(sourceType: string): string {
  const normalized = sourceType.trim().toLowerCase();
  const map: Record<string, string> = {
    official_portal: 'Official portal',
    organization_submission: 'Organization submission',
    verified_partner: 'Verified partner',
    official_api: 'Official API',
    rss_feed: 'RSS / Atom feed',
    public_crawl: 'Permitted public crawl',
    manual_admin: 'Manual admin entry',
    unknown: 'Unclassified source',
  };
  if (map[normalized]) return map[normalized];
  return normalized
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Neutralizes spreadsheet formula injection (CSV Injection / DDE) for any cell
 * beginning with =, +, -, @, tab, or carriage return (including after leading whitespace).
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const raw = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmedLeading = raw.replace(/^[\s]+/, '');
  const needsFormulaGuard =
    /^[=+\-@\t\r]/.test(raw) || /^[=+\-@]/.test(trimmedLeading);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function serializeMinimizedAuditCsv(
  scope: AuditExportScope,
  records: MinimizedAuditExportRecord[]
): string {
  const lines: string[] = [];

  const metaRows: Array<[string, string]> = [
    ['Export Scope', 'EligibleIQ Administrative Audit Export (Data-Minimized)'],
    ['Exported At (UTC)', scope.exportedAt],
    ['Exported By', `${scope.exportedByEmail} (${scope.exportedByRole})`],
    [
      'Records Included',
      `${scope.recordsIncluded} of ${scope.boundedTotalMatched} matched (cap ${scope.exportCap})`,
    ],
    [
      'Filters Applied',
      [
        scope.filtersApplied.q ? `query=${scope.filtersApplied.q}` : null,
        scope.filtersApplied.dateFrom ? `from=${scope.filtersApplied.dateFrom}` : null,
        scope.filtersApplied.dateTo ? `to=${scope.filtersApplied.dateTo}` : null,
        scope.filtersApplied.actor ? `actor=${scope.filtersApplied.actor}` : null,
        scope.filtersApplied.entityType !== 'all'
          ? `entity=${scope.filtersApplied.entityType}`
          : null,
        scope.filtersApplied.actionFamily !== 'all'
          ? `family=${scope.filtersApplied.actionFamily}`
          : null,
        scope.filtersApplied.outcome !== 'all'
          ? `outcome=${scope.filtersApplied.outcome}`
          : null,
        scope.filtersApplied.securityOnly ? 'securityOnly=true' : null,
      ]
        .filter(Boolean)
        .join('; ') || 'None (bounded window)',
    ],
    ['Data Minimization', scope.dataMinimizationApplied],
    ['Retention Policy', scope.retentionNotice],
  ];

  for (const [k, v] of metaRows) {
    lines.push(`${sanitizeCsvCell(k)},${sanitizeCsvCell(v)}`);
  }
  lines.push('');

  const headers = [
    'Event ID',
    'Timestamp (UTC)',
    'Action Family',
    'Action',
    'Outcome',
    'Security Event',
    'Actor Role',
    'Actor Identifier',
    'Target Entity Type',
    'Target Entity ID',
    'Target Label',
    'Previous State',
    'New State',
    'Reason',
    'Source Collection',
  ];
  lines.push(headers.map(sanitizeCsvCell).join(','));

  for (const rec of records) {
    lines.push(
      [
        rec.id,
        rec.timestamp,
        rec.actionFamily,
        rec.action,
        rec.outcome,
        rec.isSecurityEvent ? 'Yes' : 'No',
        rec.actorRole,
        rec.actorIdentifier,
        rec.targetEntityType,
        rec.targetEntityId,
        rec.targetLabel,
        rec.previousState ?? '',
        rec.newState ?? '',
        rec.reason ?? '',
        rec.sourceCollection,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}
