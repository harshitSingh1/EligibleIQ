import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type {
  OrganizationCampaignRecord,
  PublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import { isOpportunityPubliclyDiscoverable } from '@/lib/seo/public-discovery-engine';

export interface PublicCampaignPageResult {
  campaign: OrganizationCampaignRecord;
  organizationPublicView: PublicOrganizationProfileView | null;
  publishedOpportunities: OpportunityRecord[];
}

export interface PublicOrganizationsDirectoryResult {
  available: boolean;
  organizations: PublicOrganizationProfileView[];
  campaigns: OrganizationCampaignRecord[];
}

function safeString(raw: Record<string, unknown>, key: string, maxLen = 4000): string {
  const val = raw[key];
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function sanitizePublicOpportunity(opp: OpportunityRecord): OpportunityRecord {
  const copy = { ...opp };
  delete copy.verificationNotes;
  return copy;
}

function mapOrganizationProfileDoc(
  docId: string,
  raw: Record<string, unknown>,
  catalogue: OpportunityRecord[],
  campaigns: OrganizationCampaignRecord[] = []
): PublicOrganizationProfileView | null {
  const slug = safeString(raw, 'slug', 128);
  const displayName = safeString(raw, 'displayName', 240);
  const officialWebsite = safeString(raw, 'officialWebsite', 1000);

  if (
    !slug ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(slug) ||
    raw.status !== 'Verified' ||
    raw.verificationStatus !== 'Verified' ||
    !displayName ||
    !isSafePublicHttpUrl(officialWebsite)
  ) {
    return null;
  }

  const publicLocation = [
    safeString(raw, 'city', 120),
    safeString(raw, 'stateRegion', 120),
    safeString(raw, 'country', 120),
  ]
    .filter(Boolean)
    .join(', ');

  const logoCandidate = safeString(raw, 'logoUrl', 1000);
  const logoUrl = logoCandidate && isSafePublicHttpUrl(logoCandidate) ? logoCandidate : undefined;
  const foundedYearRaw = raw.foundedYear;
  const foundedYear =
    typeof foundedYearRaw === 'number' &&
    Number.isInteger(foundedYearRaw) &&
    foundedYearRaw >= 1800 &&
    foundedYearRaw <= new Date().getFullYear()
      ? foundedYearRaw
      : undefined;

  const organizationSize = safeString(raw, 'organizationSize', 120) || undefined;
  const verifiedDate = safeString(raw, 'verifiedDate', 64) || undefined;
  const normalizedDisplay = displayName.toLowerCase();

  const publishedOpportunities = catalogue
    .filter((opp) => {
      if (!isOpportunityPubliclyDiscoverable(opp)) return false;
      const extOpp = opp as OpportunityRecord & { organizationId?: string };
      if (extOpp.organizationId) {
        return extOpp.organizationId === docId;
      }
      if (opp.primarySourceId && opp.primarySourceId === docId) {
        return true;
      }
      return opp.organization.trim().toLowerCase() === normalizedDisplay;
    })
    .map(sanitizePublicOpportunity);

  const publishedCampaigns = campaigns.filter(
    (camp) =>
      camp.organizationId === docId &&
      camp.status === 'Published' &&
      camp.publicVisibility === true
  );

  return {
    id: docId,
    slug,
    displayName,
    organizationType: safeString(raw, 'organizationType', 80) as PublicOrganizationProfileView['organizationType'],
    description: safeString(raw, 'description', 4000),
    officialWebsite,
    ...(logoUrl ? { logoUrl } : {}),
    publicLocation,
    industryDomain: safeString(raw, 'industryDomain', 160),
    ...(organizationSize ? { organizationSize } : {}),
    ...(foundedYear ? { foundedYear } : {}),
    publicContactInfo: safeString(raw, 'publicContactInfo', 320),
    isVerified: true,
    ...(verifiedDate ? { verifiedDate } : {}),
    publishedOpportunities,
    ...(publishedCampaigns.length > 0 ? { publishedCampaigns } : {}),
  };
}

function mapPublicCampaignDoc(
  docId: string,
  raw: Record<string, unknown>
): OrganizationCampaignRecord | null {
  const slug = safeString(raw, 'slug', 128);
  const title = safeString(raw, 'title', 240);
  const officialCampaignUrl = safeString(raw, 'officialCampaignUrl', 1000);

  if (
    !slug ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(slug) ||
    !title ||
    raw.status !== 'Published' ||
    raw.publicVisibility !== true ||
    !isSafePublicHttpUrl(officialCampaignUrl)
  ) {
    return null;
  }

  const associatedOpportunityIds = Array.isArray(raw.associatedOpportunityIds)
    ? raw.associatedOpportunityIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .slice(0, 100)
    : [];

  const isRecurringProgram = raw.isRecurringProgram === true;
  const recurrenceCadenceRaw = safeString(raw, 'recurrenceCadence', 40);
  const allowedCadences = new Set([
    'One-time',
    'Annual',
    'Semi-annual',
    'Seasonal',
    'Rolling',
  ]);
  const recurrenceCadence =
    isRecurringProgram && allowedCadences.has(recurrenceCadenceRaw)
      ? (recurrenceCadenceRaw as OrganizationCampaignRecord['recurrenceCadence'])
      : undefined;

  const preparationInformation = safeString(raw, 'preparationInformation', 3000) || undefined;

  const programCycles = Array.isArray(raw.programCycles)
    ? raw.programCycles
        .slice(0, 12)
        .map((entry, idx) => {
          if (!entry || typeof entry !== 'object') return null;
          const obj = entry as Record<string, unknown>;
          const cycleLabel = safeString(obj, 'cycleLabel', 120);
          const openingDate = safeString(obj, 'openingDate', 20);
          const closingDate = safeString(obj, 'closingDate', 20);
          const preparationNotes = safeString(obj, 'preparationNotes', 1200) || undefined;
          if (
            cycleLabel.length < 2 ||
            !/^\d{4}-\d{2}-\d{2}$/.test(openingDate) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(closingDate) ||
            openingDate > closingDate
          ) {
            return null;
          }
          const rawId = safeString(obj, 'id', 64);
          const id =
            rawId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawId)
              ? rawId
              : `cycle-${idx + 1}`;
          return {
            id,
            cycleLabel,
            openingDate,
            closingDate,
            ...(preparationNotes ? { preparationNotes } : {}),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  return {
    id: docId,
    organizationId: safeString(raw, 'organizationId', 128),
    organizationName: safeString(raw, 'organizationName', 240),
    title,
    slug,
    campaignType: (safeString(raw, 'campaignType', 80) ||
      'Campus Drive') as OrganizationCampaignRecord['campaignType'],
    description: safeString(raw, 'description', 4000),
    officialCampaignUrl,
    startDate: safeString(raw, 'startDate', 40),
    endDate: safeString(raw, 'endDate', 40),
    associatedOpportunityIds,
    applicationInstructions: safeString(raw, 'applicationInstructions', 2000),
    ...(isRecurringProgram ? { isRecurringProgram: true } : {}),
    ...(recurrenceCadence ? { recurrenceCadence } : {}),
    ...(preparationInformation ? { preparationInformation } : {}),
    ...(programCycles.length > 0 ? { programCycles } : {}),
    status: 'Published',
    publicVisibility: true,
    createdByUid: '',
    updatedByUid: '',
    createdAt: safeString(raw, 'createdAt', 64),
    updatedAt: safeString(raw, 'updatedAt', 64),
  };
}

export async function loadPublicOrganizationProfile(
  slug: string
): Promise<PublicOrganizationProfileView | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(slug)) return null;
  const db = getFirebaseAdminFirestore();
  if (!db) throw new Error('Organization directory unavailable');

  const result = await db
    .collection('organizationPublicProfiles')
    .where('slug', '==', slug)
    .limit(2)
    .get();
  if (result.size !== 1) return null;

  const doc = result.docs[0];
  const raw = doc.data();
  if (raw.slug !== slug) return null;

  const [catalogue, campaignSnap] = await Promise.all([
    loadPublishedOpportunityCatalogue().catch(() => [] as OpportunityRecord[]),
    db
      .collection('campaigns')
      .where('organizationId', '==', doc.id)
      .limit(50)
      .get()
      .catch(() => null),
  ]);

  const publishedCampaigns = campaignSnap
    ? campaignSnap.docs
        .map((cDoc) => mapPublicCampaignDoc(cDoc.id, cDoc.data()))
        .filter((c): c is OrganizationCampaignRecord => c !== null)
    : [];

  return mapOrganizationProfileDoc(doc.id, raw, catalogue, publishedCampaigns);
}

export async function loadPublicOrganizationForOpportunity(
  opp: OpportunityRecord
): Promise<PublicOrganizationProfileView | null> {
  const db = getFirebaseAdminFirestore();
  if (!db) return null;

  const extOpp = opp as OpportunityRecord & { organizationId?: string };
  const candidateId = extOpp.organizationId || opp.primarySourceId;

  if (candidateId && /^[a-zA-Z0-9_-]{1,128}$/.test(candidateId)) {
    const snap = await db.collection('organizationPublicProfiles').doc(candidateId).get();
    if (snap.exists) {
      const mapped = mapOrganizationProfileDoc(snap.id, snap.data() || {}, [opp]);
      if (mapped) return mapped;
    }
  }

  const orgName = opp.organization.trim();
  if (!orgName) return null;
  const byName = await db
    .collection('organizationPublicProfiles')
    .where('displayName', '==', orgName)
    .where('status', '==', 'Verified')
    .limit(1)
    .get();
  if (byName.empty) return null;
  const doc = byName.docs[0];
  return mapOrganizationProfileDoc(doc.id, doc.data(), [opp]);
}

export async function loadPublicOrganizationsDirectory(sharedCatalogue?: Promise<OpportunityRecord[] | null>): Promise<PublicOrganizationsDirectoryResult> {
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return { available: false, organizations: [], campaigns: [] };
    const [orgSnap, campSnap, catalogue] = await Promise.all([
      db.collection('organizationPublicProfiles').where('status', '==', 'Verified').limit(200).get(),
      db.collection('campaigns').where('status', '==', 'Published').limit(200).get(),
      sharedCatalogue ? sharedCatalogue.then(rows => rows ?? []) : loadPublishedOpportunityCatalogue().catch(() => [] as OpportunityRecord[]),
    ]);

    const organizations = orgSnap.docs
      .map((doc) => mapOrganizationProfileDoc(doc.id, doc.data(), catalogue))
      .filter((item): item is PublicOrganizationProfileView => item !== null)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    const campaigns = campSnap.docs
      .map((doc) => mapPublicCampaignDoc(doc.id, doc.data()))
      .filter((item): item is OrganizationCampaignRecord => item !== null);

    return {
      available: true,
      organizations,
      campaigns,
    };
  } catch {
    return { available: false, organizations: [], campaigns: [] };
  }
}

export async function loadPublicCampaignPage(slug: string): Promise<{
  available: boolean;
  campaignView: PublicCampaignPageResult | null;
}> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(slug)) {
    return { available: true, campaignView: null };
  }

  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return { available: false, campaignView: null };
    const snap = await db.collection('campaigns').where('slug', '==', slug).limit(2).get();
    if (snap.size !== 1) {
      return { available: true, campaignView: null };
    }

    const doc = snap.docs[0];
    const campaign = mapPublicCampaignDoc(doc.id, doc.data());
    if (!campaign || campaign.slug !== slug) {
      return { available: true, campaignView: null };
    }

    const [catalogue, orgSnap] = await Promise.all([
      loadPublishedOpportunityCatalogue().catch(() => [] as OpportunityRecord[]),
      campaign.organizationId
        ? db.collection('organizationPublicProfiles').doc(campaign.organizationId).get()
        : Promise.resolve(null),
    ]);

    const oppSet = new Set(campaign.associatedOpportunityIds);
    const publishedOpportunities = catalogue
      .filter((opp) => oppSet.has(opp.id) && isOpportunityPubliclyDiscoverable(opp))
      .map(sanitizePublicOpportunity);

    const organizationPublicView =
      orgSnap && orgSnap.exists
        ? mapOrganizationProfileDoc(orgSnap.id, orgSnap.data() || {}, catalogue)
        : null;

    return {
      available: true,
      campaignView: {
        campaign,
        organizationPublicView,
        publishedOpportunities,
      },
    };
  } catch {
    return { available: false, campaignView: null };
  }
}
