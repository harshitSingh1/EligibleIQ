import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { FieldPath } from 'firebase-admin/firestore';
import { hasAdminPermission } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  isTenantId,
  normalizeOrganizationMembership,
} from '@/lib/backend/auth/organization-access';
import type {
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationMemberRecord,
  OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';

const DEFAULT_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = 25;
const MAX_FILTERED_SCAN = 100;

export interface AuthorizedOrgDirectoryItem {
  id: string;
  slug: string;
  displayName: string;
  legalName: string;
  organizationType: string;
  organizationStatus: string;
  verificationStatus: string;
  officialWebsite: string;
  officialDomain: string;
  city: string;
  stateRegion: string;
  country: string;
  publicContactInfo: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
  representativeSummary: {
    name: string;
    roleTitle: string;
    hasAuthorityProofSummary: boolean;
  };
  metrics: {
    activeMemberCount: number;
    activeOwnerCount: number;
    publishedListingCount: number;
    pendingSubmissionCount: number;
    campaignCount: number;
    publishedCampaignCount: number;
  };
}

export interface AuthorizedOrgInspectorDetail {
  organization: AuthorizedOrgDirectoryItem;
  memberships: Array<
    Pick<
      OrganizationMemberRecord,
      'id' | 'uid' | 'role' | 'status' | 'email' | 'displayName' | 'joinedAt' | 'updatedAt' | 'designation'
    >
  >;
  lastOwnerProtected: boolean;
  pendingInvitationCount: number;
  publishedListings: Array<{
    id: string;
    title: string;
    category: string;
    deadline: string;
    status: string;
  }>;
  pendingSubmissions: Array<{
    id: string;
    title: string;
    category: string;
    workflowState: string;
    updatedAt: string;
  }>;
  campaigns: Array<{
    id: string;
    title: string;
    campaignType: string;
    status: string;
    startDate: string;
    endDate: string;
  }>;
  recentEvents: Array<{
    id: string;
    action: string;
    actorUid: string;
    targetId: string;
    timestamp: string;
  }>;
}

function clampPageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw || '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

// Derive the display hostname from the recorded website, not an invented domain field.
function getRecordedWebsiteHostname(website: unknown): string {
  if (typeof website !== 'string' || !website.trim()) return '';
  try {
    const url = new URL(website.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

function projectOrgBase(
  id: string,
  raw: Partial<OrganizationAccount>,
  metrics: AuthorizedOrgDirectoryItem['metrics']
): AuthorizedOrgDirectoryItem {
  return {
    id,
    slug: typeof raw.slug === 'string' ? raw.slug : id,
    displayName: typeof raw.displayName === 'string' && raw.displayName.trim() ? raw.displayName.trim() : id,
    legalName: typeof raw.legalName === 'string' ? raw.legalName.trim() : '',
    organizationType: typeof raw.organizationType === 'string' ? raw.organizationType : 'Company',
    organizationStatus: typeof raw.organizationStatus === 'string' ? raw.organizationStatus : 'Draft',
    verificationStatus: typeof raw.verificationStatus === 'string' ? raw.verificationStatus : 'Not Submitted',
    officialWebsite: typeof raw.officialWebsite === 'string' ? raw.officialWebsite : '',
    officialDomain: getRecordedWebsiteHostname(raw.officialWebsite),
    city: typeof raw.city === 'string' ? raw.city : '',
    stateRegion: typeof raw.stateRegion === 'string' ? raw.stateRegion : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    publicContactInfo: typeof raw.publicContactInfo === 'string' ? raw.publicContactInfo : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    verifiedAt: typeof raw.verificationDate === 'string' ? raw.verificationDate : null,
    representativeSummary: {
      name: typeof raw.representativeName === 'string' ? raw.representativeName : '',
      roleTitle: typeof raw.representativeDesignation === 'string' ? raw.representativeDesignation : '',
      hasAuthorityProofSummary: Boolean(
        typeof raw.authorityProofSummary === 'string' && raw.authorityProofSummary.trim().length > 0
      ),
    },
    metrics,
  };
}

async function computeOrgSummaryMetrics(
  db: NonNullable<ReturnType<typeof getFirebaseAdminFirestore>>,
  orgId: string
): Promise<AuthorizedOrgDirectoryItem['metrics']> {
  const [memSnap, oppSnap, subSnap, campSnap] = await Promise.allSettled([
    db.collection('organizationMemberships').where('organizationId', '==', orgId).limit(100).get(),
    db.collection('opportunities').where('organizationId', '==', orgId).limit(100).get(),
    db
      .collection('organizationOpportunitySubmissions')
      .where('organizationId', '==', orgId)
      .limit(100)
      .get(),
    db.collection('campaigns').where('organizationId', '==', orgId).limit(100).get(),
  ]);

  let activeMemberCount = 0;
  let activeOwnerCount = 0;
  if (memSnap.status === 'fulfilled') {
    for (const d of memSnap.value.docs) {
      const m = normalizeOrganizationMembership(d.id, d.data());
      if (m && m.status === 'active') {
        activeMemberCount++;
        if (m.role === 'organization_owner') activeOwnerCount++;
      }
    }
  }

  let publishedListingCount = 0;
  if (oppSnap.status === 'fulfilled') {
    for (const d of oppSnap.value.docs) {
      const data = d.data();
      if (data?.status === 'published' && data?.isDemoData !== true) {
        publishedListingCount++;
      }
    }
  }

  let pendingSubmissionCount = 0;
  if (subSnap.status === 'fulfilled') {
    for (const d of subSnap.value.docs) {
      const st = String(d.data()?.workflowState || '');
      if (st === 'pending_review' || st === 'needs_changes') {
        pendingSubmissionCount++;
      }
    }
  }

  let campaignCount = 0;
  let publishedCampaignCount = 0;
  if (campSnap.status === 'fulfilled') {
    campaignCount = campSnap.value.docs.length;
    for (const d of campSnap.value.docs) {
      if (String(d.data()?.status || '') === 'Published') {
        publishedCampaignCount++;
      }
    }
  }

  return {
    activeMemberCount,
    activeOwnerCount,
    publishedListingCount,
    pendingSubmissionCount,
    campaignCount,
    publishedCampaignCount,
  };
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_orgs');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_users_and_roles');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative organization storage is not configured.',
      { status: 503, requestId }
    );
  }

  const canManageLifecycle = hasAdminPermission(
    permCheck.identity.adminRole,
    'archive_expire_opportunity'
  );

  const searchParams = req.nextUrl.searchParams;
  const inspectOrgId = (searchParams.get('inspectOrgId') || '').trim();

  try {
    // 1. Single-organization inspector mode (authorized tenant-scoped read)
    if (inspectOrgId) {
      if (!isTenantId(inspectOrgId)) {
        return jsonError('VALIDATION_ERROR', 'Invalid organization ID.', { requestId });
      }
      const orgSnap = await db.collection('organizations').doc(inspectOrgId).get();
      if (!orgSnap.exists) {
        return jsonError('NOT_FOUND', `Organization "${inspectOrgId}" was not found.`, {
          requestId,
        });
      }
      const rawOrg = orgSnap.data() as Partial<OrganizationAccount>;

      const [memSnap, invSnap, oppSnap, subSnap, campSnap, evtSnap] = await Promise.allSettled([
        db
          .collection('organizationMemberships')
          .where('organizationId', '==', inspectOrgId)
          .limit(100)
          .get(),
        db
          .collection('organizationInvitations')
          .where('organizationId', '==', inspectOrgId)
          .limit(50)
          .get(),
        db.collection('opportunities').where('organizationId', '==', inspectOrgId).limit(50).get(),
        db
          .collection('organizationOpportunitySubmissions')
          .where('organizationId', '==', inspectOrgId)
          .limit(50)
          .get(),
        db.collection('campaigns').where('organizationId', '==', inspectOrgId).limit(50).get(),
        db
          .collection('organizationAuditEvents')
          .where('organizationId', '==', inspectOrgId)
          .limit(40)
          .get(),
      ]);

      const memberships: AuthorizedOrgInspectorDetail['memberships'] = [];
      if (memSnap.status === 'fulfilled') {
        for (const d of memSnap.value.docs) {
          const norm = normalizeOrganizationMembership(d.id, d.data());
          if (norm) {
            memberships.push({
              id: norm.id,
              uid: norm.uid,
              role: norm.role,
              status: norm.status,
              email: norm.email,
              displayName: norm.displayName,
              joinedAt: norm.joinedAt,
              updatedAt: norm.updatedAt,
              designation: norm.designation,
            });
          }
        }
      }

      const activeMembers = memberships.filter((m) => m.status === 'active');
      const activeOwners = activeMembers.filter((m) => m.role === 'organization_owner');

      const pendingInvitationCount =
        invSnap.status === 'fulfilled'
          ? invSnap.value.docs.filter((d) => d.data()?.status === 'pending').length
          : 0;

      const publishedListings: AuthorizedOrgInspectorDetail['publishedListings'] = [];
      if (oppSnap.status === 'fulfilled') {
        for (const d of oppSnap.value.docs) {
          const data = d.data();
          if (data?.status === 'published' && data?.isDemoData !== true) {
            publishedListings.push({
              id: d.id,
              title: String(data.title || d.id),
              category: String(data.category || ''),
              deadline: String(data.deadline || ''),
              status: String(data.status || 'published'),
            });
          }
        }
      }

      const pendingSubmissions: AuthorizedOrgInspectorDetail['pendingSubmissions'] = [];
      if (subSnap.status === 'fulfilled') {
        for (const d of subSnap.value.docs) {
          const sub = d.data() as Partial<OrganizationOpportunitySubmission>;
          const st = String(sub.workflowState || '');
          if (st === 'pending_review' || st === 'needs_changes' || st === 'draft') {
            pendingSubmissions.push({
              id: d.id,
              title: String(sub.title || d.id),
              category: String(sub.category || ''),
              workflowState: st,
              updatedAt: String(sub.updatedAt || sub.submittedAt || ''),
            });
          }
        }
      }

      const campaigns: AuthorizedOrgInspectorDetail['campaigns'] = [];
      if (campSnap.status === 'fulfilled') {
        for (const d of campSnap.value.docs) {
          const camp = d.data() as Partial<OrganizationCampaignRecord>;
          campaigns.push({
            id: d.id,
            title: String(camp.title || d.id),
            campaignType: String(camp.campaignType || ''),
            status: String(camp.status || 'Draft'),
            startDate: String(camp.startDate || ''),
            endDate: String(camp.endDate || ''),
          });
        }
      }

      const recentEvents: AuthorizedOrgInspectorDetail['recentEvents'] =
        evtSnap.status === 'fulfilled'
          ? evtSnap.value.docs
              .map((d) => {
                const raw = d.data();
                return {
                  id: d.id,
                  action: String(raw?.action || ''),
                  actorUid: String(raw?.actorUid || ''),
                  targetId: String(raw?.targetId || ''),
                  timestamp: String(raw?.timestamp || ''),
                };
              })
              .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
              .slice(0, 20)
          : [];

      const organization = projectOrgBase(inspectOrgId, rawOrg, {
        activeMemberCount: activeMembers.length,
        activeOwnerCount: activeOwners.length,
        publishedListingCount: publishedListings.length,
        pendingSubmissionCount: pendingSubmissions.filter(
          (s) => s.workflowState === 'pending_review' || s.workflowState === 'needs_changes'
        ).length,
        campaignCount: campaigns.length,
        publishedCampaignCount: campaigns.filter((c) => c.status === 'Published').length,
      });

      const detail: AuthorizedOrgInspectorDetail = {
        organization,
        memberships,
        lastOwnerProtected: activeOwners.length <= 1,
        pendingInvitationCount,
        publishedListings,
        pendingSubmissions,
        campaigns,
        recentEvents,
      };

      return jsonSuccess(
        {
          detail,
          capabilities: { canManageOrganizationLifecycle: canManageLifecycle },
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    // 2. Bounded paginated organization directory listing
    const pageSize = clampPageSize(searchParams.get('pageSize'));
    const cursor = (searchParams.get('cursor') || '').trim();
    const queryText = (searchParams.get('q') || '').trim().toLowerCase().slice(0, 120);
    const verificationStatus = (searchParams.get('verificationStatus') || 'all').trim();
    const organizationStatus = (searchParams.get('organizationStatus') || 'all').trim();

    const hasFilters =
      Boolean(queryText) || verificationStatus !== 'all' || organizationStatus !== 'all';

    const scanLimit = hasFilters ? MAX_FILTERED_SCAN : pageSize + 1;
    let queryRef = db.collection('organizations').orderBy(FieldPath.documentId()).limit(scanLimit);
    if (cursor && isTenantId(cursor)) {
      queryRef = queryRef.startAfter(cursor);
    }

    const snap = await queryRef.get();
    const matchedDocs = snap.docs.filter((docSnap) => {
      const data = docSnap.data() as Partial<OrganizationAccount>;
      if (
        verificationStatus !== 'all' &&
        String(data.verificationStatus || 'Not Submitted') !== verificationStatus
      ) {
        return false;
      }
      if (
        organizationStatus !== 'all' &&
        String(data.organizationStatus || 'Draft') !== organizationStatus
      ) {
        return false;
      }
      if (!queryText) return true;
      const hay = [
        docSnap.id,
        data.displayName,
        data.legalName,
        data.slug,
        getRecordedWebsiteHostname(data.officialWebsite),
        data.officialWebsite,
        data.organizationType,
        data.city,
        data.stateRegion,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(queryText);
    });

    const hasMore = hasFilters
      ? matchedDocs.length > pageSize || snap.docs.length >= MAX_FILTERED_SCAN
      : matchedDocs.length > pageSize;
    const pageDocs = matchedDocs.slice(0, pageSize);
    const nextCursor = hasMore ? pageDocs[pageDocs.length - 1]?.id || null : null;

    const organizations = await Promise.all(
      pageDocs.map(async (docSnap) => {
        const metrics = await computeOrgSummaryMetrics(db, docSnap.id);
        return projectOrgBase(docSnap.id, docSnap.data() as Partial<OrganizationAccount>, metrics);
      })
    );

    return jsonSuccess(
      {
        organizations,
        pagination: {
          pageSize,
          nextCursor,
          hasMore,
        },
        capabilities: {
          canManageOrganizationLifecycle: canManageLifecycle,
        },
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      err instanceof Error
        ? `Organization directory query failed: ${err.message}`
        : 'Organization directory query failed.',
      { status: 502, requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_org_mut');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const viewCheck = requireServerAdminPermission(authResult, 'view_users_and_roles');
  if (!viewCheck.allowed) {
    return jsonError(viewCheck.errorCode, viewCheck.message, { requestId });
  }
  const lifecyclePerm = requireServerAdminPermission(authResult, 'archive_expire_opportunity');
  if (!lifecyclePerm.allowed) {
    return jsonError(
      'FORBIDDEN',
      'Only authorized Super Admins and Admins can change organization lifecycle state.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{
    action?: string;
    organizationId?: string;
    reason?: string;
    confirmed?: boolean;
  }>(req, 16 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const action = String(parsed.data.action || '').trim();
  const organizationId = String(parsed.data.organizationId || '').trim();
  const reason = String(parsed.data.reason || '').trim();
  const confirmed = parsed.data.confirmed === true;

  if (!['suspend_organization', 'archive_organization', 'restore_to_review'].includes(action)) {
    return jsonError(
      'VALIDATION_ERROR',
      'Supported actions are suspend_organization, archive_organization, and restore_to_review.',
      { requestId }
    );
  }
  if (!isTenantId(organizationId)) {
    return jsonError('VALIDATION_ERROR', 'A valid organizationId is required.', { requestId });
  }
  if (!confirmed) {
    return jsonError(
      'VALIDATION_ERROR',
      'Explicit confirmation is required for organization lifecycle changes.',
      { requestId }
    );
  }
  if (reason.length < 10 || reason.length > 500) {
    return jsonError(
      'VALIDATION_ERROR',
      'Provide a recorded governance reason between 10 and 500 characters.',
      { requestId }
    );
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative organization storage is unavailable.',
      { status: 503, requestId }
    );
  }

  const actor = viewCheck.identity;
  const nowIso = new Date().toISOString();
  const auditEventId = `adm_org_${randomUUID()}`;
  const orgAuditId = randomUUID();

  try {
    const orgRef = db.collection('organizations').doc(organizationId);
    const snap = await orgRef.get();
    if (!snap.exists) {
      return jsonError('NOT_FOUND', `Organization "${organizationId}" was not found.`, {
        requestId,
      });
    }

    const existing = snap.data() as Partial<OrganizationAccount>;
    const previousStatus = String(existing.organizationStatus || 'Draft');

    let nextOrgStatus: OrganizationAccount['organizationStatus'];
    let nextVerificationStatus: OrganizationAccount['verificationStatus'];
    let auditAction: string;

    if (action === 'suspend_organization') {
      nextOrgStatus = 'Suspended';
      nextVerificationStatus = 'Suspended';
      auditAction = 'organization_suspended';
    } else if (action === 'archive_organization') {
      nextOrgStatus = 'Archived';
      nextVerificationStatus =
        existing.verificationStatus === 'Verified'
          ? 'Needs More Information'
          : (existing.verificationStatus || 'Not Submitted');
      auditAction = 'organization_archived';
    } else {
      // Restore always requires moderator re-verification in D06.05; never auto-verifies
      nextOrgStatus = 'Verification Needs Attention';
      nextVerificationStatus = 'Needs More Information';
      auditAction = 'organization_restored_for_reverification';
    }

    const batch = db.batch();
    batch.set(
      orgRef,
      {
        organizationStatus: nextOrgStatus,
        verificationStatus: nextVerificationStatus,
        verificationDecisionReason: reason,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    // Always remove public verified projection when suspending, archiving, or moving to re-verification
    batch.delete(db.collection('organizationPublicProfiles').doc(organizationId));

    batch.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      timestamp: nowIso,
      actorUid: actor.uid,
      actorEmail: actor.email || actor.uid,
      actorRole: actor.adminRole,
      action: auditAction,
      targetEntityType: 'organization',
      targetEntityId: organizationId,
      targetLabel: String(existing.displayName || organizationId),
      previousState: previousStatus,
      newState: nextOrgStatus,
      reason,
    });

    batch.create(db.collection('organizationAuditEvents').doc(orgAuditId), {
      organizationId,
      actorUid: actor.uid,
      action: auditAction.toUpperCase(),
      targetId: organizationId,
      timestamp: nowIso,
    });

    await batch.commit();
    invalidateAllPublicCaches();

    const metrics = await computeOrgSummaryMetrics(db, organizationId);
    const updatedSnap = await orgRef.get();
    const updatedItem = projectOrgBase(
      organizationId,
      (updatedSnap.data() as Partial<OrganizationAccount>) || existing,
      metrics
    );

    return jsonSuccess(
      {
        organization: updatedItem,
        auditEventId,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      err instanceof Error
        ? `Organization lifecycle update failed: ${err.message}`
        : 'Organization lifecycle update failed.',
      { status: 502, requestId }
    );
  }
}
