import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  getPlatformSettingsForBackend,
  jsonError,
  jsonSuccess,
  requireServerAdminPermission,
} from '@/lib/backend';
import { loadAdminOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  listIngestionRunsFromFirestore,
  listSourcesFromFirestore,
  listStagingItemsFromFirestore,
  type DurableIngestionRunRecord,
  type DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import {
  hasAdminPermission,
  type AdminAuditEvent,
} from '@/lib/admin/admin-engine';
import type {
  IssueReportRecord,
  OpportunityRecord,
} from '@/lib/opportunities-data';
import type {
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';
import type {
  AdminOverviewDomains,
  AdminOverviewPayload,
} from '@/lib/admin/admin-overview';

const MAX_ADMIN_COLLECTION_SCAN = 300;
const MAX_AUDIT_LOG_SCAN = 60;

function normalizeTimestampString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function normalizeIssueReportDoc(
  id: string,
  data: Record<string, unknown>
): IssueReportRecord {
  const rawStatus = data.status;
  const status: IssueReportRecord['status'] =
    rawStatus === 'resolved' || rawStatus === 'dismissed' ? rawStatus : 'open';
  return {
    id,
    reporterId: typeof data.reporterId === 'string' ? data.reporterId : '',
    opportunityId: typeof data.opportunityId === 'string' ? data.opportunityId : '',
    opportunityTitle:
      typeof data.opportunityTitle === 'string'
        ? data.opportunityTitle
        : 'Untitled listing',
    reason: (typeof data.reason === 'string'
      ? data.reason
      : 'Other') as IssueReportRecord['reason'],
    details: typeof data.details === 'string' ? data.details : '',
    status,
    resolutionNotes:
      typeof data.resolutionNotes === 'string' ? data.resolutionNotes : '',
    createdAt: normalizeTimestampString(data.createdAt),
  };
}

function normalizeAuditEventDoc(
  id: string,
  data: Record<string, unknown>
): AdminAuditEvent {
  const timestamp =
    normalizeTimestampString(data.timestamp) ||
    normalizeTimestampString(data.createdAt) ||
    new Date(0).toISOString();
  return {
    id,
    timestamp,
    actorUid: typeof data.actorUid === 'string' ? data.actorUid : 'system',
    actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : '',
    actorRole: (typeof data.actorRole === 'string'
      ? data.actorRole
      : 'admin') as AdminAuditEvent['actorRole'],
    action: (typeof data.action === 'string'
      ? data.action
      : 'OPPORTUNITY_UPDATED') as AdminAuditEvent['action'],
    targetEntityType: (typeof data.targetEntityType === 'string'
      ? data.targetEntityType
      : 'system') as AdminAuditEvent['targetEntityType'],
    targetEntityId:
      typeof data.targetEntityId === 'string' ? data.targetEntityId :
      typeof data.targetId === 'string' ? data.targetId : id,
    targetLabel:
      typeof data.targetLabel === 'string'
        ? data.targetLabel
        : typeof data.summary === 'string'
          ? data.summary
          : id,
    reason: typeof data.reason === 'string' ? data.reason : undefined,
    previousState: typeof data.previousState === 'string' ? data.previousState : undefined,
    newState: typeof data.newState === 'string' ? data.newState : undefined,
  };
}

export async function GET(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('adm_overview');
  const authResult = await verifyRequestAuthToken(
    req.headers.get('authorization')
  );

  const permCheck = requireServerAdminPermission(
    authResult,
    'view_admin_dashboard'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative administrative storage is currently unavailable.',
      { status: 503, requestId }
    );
  }

  const actor = permCheck.identity;
  const canViewCatalogue = hasAdminPermission(
    actor.adminRole,
    'view_opportunities_cms'
  );
  const canViewAuditLogs = hasAdminPermission(actor.adminRole, 'view_audit_log');

  const domains: AdminOverviewDomains = {
    catalogue: { status: 'available' },
    publicOpportunities: { status: 'available' },
    reports: { status: 'available' },
    organizations: { status: 'available' },
    submissions: { status: 'available' },
    campaigns: { status: 'available' },
    sources: { status: 'available' },
    ingestion: { status: 'available' },
    auditLogs: { status: 'available' },
  };

  const [
    catalogueRes,
    publicOppsRes,
    reportsRes,
    orgsRes,
    submissionsRes,
    campaignsRes,
    sourcesRes,
    ingestionRunsRes,
    stagingPendingRes,
    auditLogsRes,
  ] = await Promise.allSettled([
    canViewCatalogue
      ? loadAdminOpportunityCatalogue(actor)
      : Promise.resolve({
          opportunities: [] as OpportunityRecord[],
          legacyReconciliationPlan: null,
          publicProjectionCount: null,
        }),
    canViewCatalogue
      ? db.collection('publicOpportunities').limit(MAX_ADMIN_COLLECTION_SCAN).get()
      : Promise.resolve(null),
    db.collection('reports').limit(MAX_ADMIN_COLLECTION_SCAN).get(),
    db.collection('organizations').limit(MAX_ADMIN_COLLECTION_SCAN).get(),
    db
      .collection('organizationOpportunitySubmissions')
      .limit(MAX_ADMIN_COLLECTION_SCAN)
      .get(),
    db.collection('campaigns').limit(MAX_ADMIN_COLLECTION_SCAN).get(),
    listSourcesFromFirestore({ limit: 200 }),
    listIngestionRunsFromFirestore({ limit: 40 }),
    listStagingItemsFromFirestore({ status: 'pending_review', limit: 100 }),
    canViewAuditLogs
      ? db.collection('adminAuditLogs').limit(MAX_AUDIT_LOG_SCAN).get()
      : Promise.resolve(null),
  ]);

  let opportunities: OpportunityRecord[] = [];
  let legacyReconciliationPlan: AdminOverviewPayload['records']['legacyReconciliationPlan'] =
    null;
  if (!canViewCatalogue) {
    domains.catalogue = {
      status: 'unavailable',
      message: 'Your role does not include catalogue access.',
    };
  } else if (catalogueRes.status === 'fulfilled') {
    opportunities = catalogueRes.value.opportunities.filter(
      (o) => !o.isDemoData
    );
    legacyReconciliationPlan = catalogueRes.value.legacyReconciliationPlan ?? null;
  } else {
    domains.catalogue = {
      status: 'unavailable',
      message: 'Opportunity catalogue could not be read from Firestore.',
    };
  }

  let publicProjectionCount: number | null = null;
  if (!canViewCatalogue) {
    domains.publicOpportunities = {
      status: 'unavailable',
      message: 'Your role does not include public projection access.',
    };
  } else if (publicOppsRes.status === 'fulfilled' && publicOppsRes.value) {
    publicProjectionCount = publicOppsRes.value.size;
  } else {
    domains.publicOpportunities = {
      status: 'unavailable',
      message: 'Public opportunity projections could not be read from Firestore.',
    };
  }

  let reports: IssueReportRecord[] = [];
  if (reportsRes.status === 'fulfilled') {
    reports = reportsRes.value.docs
      .map((docSnap) =>
        normalizeIssueReportDoc(
          docSnap.id,
          (docSnap.data() ?? {}) as Record<string, unknown>
        )
      )
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } else {
    domains.reports = {
      status: 'unavailable',
      message: 'Student issue reports could not be read from Firestore.',
    };
  }

  let orgAccounts: OrganizationAccount[] = [];
  if (orgsRes.status === 'fulfilled') {
    orgAccounts = orgsRes.value.docs.map(
      (docSnap) =>
        ({
          ...docSnap.data(),
          id: docSnap.id,
        }) as OrganizationAccount
    );
  } else {
    domains.organizations = {
      status: 'unavailable',
      message: 'Organization directory could not be read from Firestore.',
    };
  }

  let orgSubmissions: OrganizationOpportunitySubmission[] = [];
  if (submissionsRes.status === 'fulfilled') {
    orgSubmissions = submissionsRes.value.docs.map(
      (docSnap) =>
        ({
          ...docSnap.data(),
          id: docSnap.id,
        }) as OrganizationOpportunitySubmission
    );
  } else {
    domains.submissions = {
      status: 'unavailable',
      message: 'Organization submissions could not be read from Firestore.',
    };
  }

  let orgCampaigns: OrganizationCampaignRecord[] = [];
  if (campaignsRes.status === 'fulfilled') {
    orgCampaigns = campaignsRes.value.docs.map(
      (docSnap) =>
        ({
          ...docSnap.data(),
          id: docSnap.id,
        }) as OrganizationCampaignRecord
    );
  } else {
    domains.campaigns = {
      status: 'unavailable',
      message: 'Campaign records could not be read from Firestore.',
    };
  }

  let durableSources: DurableSourceDocument[] = [];
  if (sourcesRes.status === 'fulfilled') {
    durableSources = sourcesRes.value;
  } else {
    domains.sources = {
      status: 'unavailable',
      message: 'Durable source registry could not be read from Firestore.',
    };
  }

  let durableRuns: DurableIngestionRunRecord[] = [];
  let durableStagingPendingCount = 0;
  if (
    ingestionRunsRes.status === 'fulfilled' &&
    stagingPendingRes.status === 'fulfilled'
  ) {
    durableRuns = ingestionRunsRes.value;
    durableStagingPendingCount = stagingPendingRes.value.length;
  } else {
    domains.ingestion = {
      status: 'unavailable',
      message: 'Durable ingestion runs could not be read from Firestore.',
    };
  }

  let recentAuditLogs: AdminAuditEvent[] = [];
  if (!canViewAuditLogs) {
    domains.auditLogs = {
      status: 'unavailable',
      message: 'Your role does not include audit log access.',
    };
  } else if (auditLogsRes.status === 'fulfilled' && auditLogsRes.value) {
    recentAuditLogs = auditLogsRes.value.docs
      .map((docSnap) =>
        normalizeAuditEventDoc(
          docSnap.id,
          (docSnap.data() ?? {}) as Record<string, unknown>
        )
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 30);
  } else {
    domains.auditLogs = {
      status: 'unavailable',
      message: 'Administrative audit logs could not be read from Firestore.',
    };
  }

  const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });

  const payload: AdminOverviewPayload = {
    generatedAt: new Date().toISOString(),
    policyThresholds: {
      closingSoonWindowDays: platformSettings.catalogue.closingSoonWindowDays,
      freshnessDueDays: platformSettings.catalogue.freshnessDueDays,
      staleThresholdDays: platformSettings.catalogue.staleThresholdDays,
      moderationSlaHours: platformSettings.catalogue.moderationSlaHours,
    },
    domains,
    records: {
      opportunities,
      publicProjectionCount,
      legacyReconciliationPlan,
      reports,
      orgAccounts,
      orgSubmissions,
      orgCampaigns,
      durableSources,
      durableRuns,
      durableStagingPendingCount,
      recentAuditLogs,
    },
  };

  return jsonSuccess(payload, { requestId, cacheStatus: 'BYPASS' });
}
