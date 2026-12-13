import type { OpportunityRecord } from '@/lib/opportunities-data';
import type {
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
  OrganizationType,
  PublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';

export interface OrganizationProfileDraft {
  displayName: string;
  legalName: string;
  organizationType: OrganizationType;
  officialWebsite: string;
  logoUrl: string;
  description: string;
  country: string;
  stateRegion: string;
  city: string;
  publicContactInfo: string;
  industryDomain: string;
  organizationSize: string;
  registrationIdentifier: string;
}

export type VerificationSensitiveProfileField =
  | 'legalName'
  | 'organizationType'
  | 'officialWebsite'
  | 'registrationIdentifier';

export interface SensitiveFieldChange {
  field: VerificationSensitiveProfileField;
  label: string;
}

export interface ProfileVerificationImpact {
  hasAnyChanges: boolean;
  changedSensitiveFields: SensitiveFieldChange[];
  willTriggerReverification: boolean;
  isCurrentlyAuthoritativelyVerified: boolean;
}

export interface SanitizedLiveProfilePreview {
  displayName: string;
  slug: string;
  organizationType: OrganizationType;
  description: string;
  officialWebsite: string;
  websiteHost: string;
  logoUrl?: string;
  publicLocation: string;
  industryDomain: string;
  organizationSize?: string;
  foundedYear?: number;
  publicContactInfo: string;
  isVerifiedBadgeVisible: boolean;
  verificationBadgeLabel: string;
  verificationBadgeDetail: string;
  willTriggerReverification: boolean;
  verifiedDate?: string;
  publishedOpportunities: Array<{
    id: string;
    title: string;
    category: string;
    classification: string;
    deadline: string;
    workMode: string;
    location: string;
    compensation: string;
  }>;
  publishedCampaigns: Array<{
    id: string;
    slug: string;
    title: string;
    campaignType: string;
    startDate: string;
    endDate: string;
    associatedCount: number;
  }>;
}

export function createProfileDraftFromOrganization(
  org: OrganizationAccount
): OrganizationProfileDraft {
  return {
    displayName: org.displayName || '',
    legalName: org.legalName || '',
    organizationType: org.organizationType,
    officialWebsite: org.officialWebsite || '',
    logoUrl: org.logoUrl || '',
    description: org.description || '',
    country: org.country || '',
    stateRegion: org.stateRegion || '',
    city: org.city || '',
    publicContactInfo: org.publicContactInfo || '',
    industryDomain: org.industryDomain || '',
    organizationSize: org.organizationSize || '',
    registrationIdentifier: org.registrationIdentifier || '',
  };
}

/**
 * Validates that a logo or website URL uses http:// or https:// only.
 */
export function isSafeOrganizationHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatOfficialWebsiteHost(raw?: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return raw.trim();
  }
}

export function getOrganizationInitials(displayName?: string): string {
  const cleaned = (displayName || '').trim();
  if (!cleaned) return 'OR';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

/**
 * Mirrors `updateOrganizationProfileByMember` re-verification rules exactly:
 * - Safe public edits preserve verification status.
 * - Editing `legalName`, `officialWebsite`, `organizationType`, or `registrationIdentifier`
 *   on a `Verified` organization triggers mandatory moderator re-verification.
 */
export function detectProfileVerificationImpact(
  organization: OrganizationAccount,
  draft: OrganizationProfileDraft
): ProfileVerificationImpact {
  const isCurrentlyAuthoritativelyVerified =
    organization.verificationStatus === 'Verified' &&
    organization.organizationStatus === 'Verified';

  const changedSensitiveFields: SensitiveFieldChange[] = [];

  if (draft.legalName.trim() !== (organization.legalName || '').trim()) {
    changedSensitiveFields.push({ field: 'legalName', label: 'Legal Name' });
  }
  if (draft.organizationType !== organization.organizationType) {
    changedSensitiveFields.push({
      field: 'organizationType',
      label: 'Organization Type',
    });
  }
  if (
    draft.officialWebsite.trim().toLowerCase() !==
    (organization.officialWebsite || '').trim().toLowerCase()
  ) {
    changedSensitiveFields.push({
      field: 'officialWebsite',
      label: 'Official Website',
    });
  }
  if (
    draft.registrationIdentifier.trim() !==
    (organization.registrationIdentifier || '').trim()
  ) {
    changedSensitiveFields.push({
      field: 'registrationIdentifier',
      label: 'Registration Identifier',
    });
  }

  const hasSafeChanges =
    draft.displayName.trim() !== (organization.displayName || '').trim() ||
    draft.logoUrl.trim() !== (organization.logoUrl || '').trim() ||
    draft.description.trim() !== (organization.description || '').trim() ||
    draft.country.trim() !== (organization.country || '').trim() ||
    draft.stateRegion.trim() !== (organization.stateRegion || '').trim() ||
    draft.city.trim() !== (organization.city || '').trim() ||
    draft.publicContactInfo.trim() !==
      (organization.publicContactInfo || '').trim() ||
    draft.industryDomain.trim() !==
      (organization.industryDomain || '').trim() ||
    draft.organizationSize.trim() !==
      (organization.organizationSize || '').trim();

  const hasAnyChanges = hasSafeChanges || changedSensitiveFields.length > 0;
  const willTriggerReverification = Boolean(
    organization.verificationStatus === 'Verified' &&
      changedSensitiveFields.length > 0
  );

  return {
    hasAnyChanges,
    changedSensitiveFields,
    willTriggerReverification,
    isCurrentlyAuthoritativelyVerified,
  };
}

/**
 * Builds a strictly sanitized live public preview for the D05.06 Profile Editor.
 * PRIVACY & INTEGRITY GUARANTEE:
 * - Never exposes registration identifiers, representative emails/phones, verification
 *   documents, internal reviewer notes, or unpublished drafts/pending listings.
 * - Shows a Verified badge ONLY when supported by authoritative verification AND
 *   organization status (and not pending re-verification from unsaved legal edits).
 */
export function buildSanitizedLiveProfilePreview(params: {
  organization: OrganizationAccount;
  draft: OrganizationProfileDraft;
  orgSubmissions: OrganizationOpportunitySubmission[];
  orgCampaigns: OrganizationCampaignRecord[];
}): SanitizedLiveProfilePreview {
  const { organization, draft, orgSubmissions, orgCampaigns } = params;
  const impact = detectProfileVerificationImpact(organization, draft);

  const isVerifiedBadgeVisible =
    impact.isCurrentlyAuthoritativelyVerified &&
    !impact.willTriggerReverification;

  const verificationBadgeLabel = isVerifiedBadgeVisible
    ? 'Verified Organization'
    : impact.willTriggerReverification
      ? 'Re-verification Required on Save'
      : `Not Verified (${organization.verificationStatus})`;

  const verificationBadgeDetail = isVerifiedBadgeVisible
    ? organization.verificationDate
      ? `Authoritatively verified by EligibleIQ moderators (${organization.verificationDate}).`
      : 'Authoritatively verified by EligibleIQ moderators.'
    : impact.willTriggerReverification
      ? 'Legal identity or official website changed. Saving transitions verification to Pending Verification and hides the verified badge until re-approved.'
      : 'Verified badge stays hidden until moderator verification is approved.';

  const publicLocation = [draft.city, draft.stateRegion, draft.country]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');

  const safeLogoUrl = isSafeOrganizationHttpUrl(draft.logoUrl)
    ? draft.logoUrl.trim()
    : undefined;

  const publishedOpportunities = orgSubmissions
    .filter(
      (sub) =>
        sub.organizationId === organization.id &&
        sub.workflowState === 'published'
    )
    .map((sub) => ({
      id: sub.id,
      title: sub.title,
      category: sub.category,
      classification: sub.classification,
      deadline: sub.deadline,
      workMode: sub.workMode,
      location: sub.location,
      compensation: sub.compensation,
    }));

  const publishedCampaigns = orgCampaigns
    .filter(
      (camp) =>
        camp.organizationId === organization.id &&
        camp.status === 'Published' &&
        camp.publicVisibility === true
    )
    .map((camp) => ({
      id: camp.id,
      slug: camp.slug,
      title: camp.title,
      campaignType: camp.campaignType,
      startDate: camp.startDate,
      endDate: camp.endDate,
      associatedCount: camp.associatedOpportunityIds.length,
    }));

  return {
    displayName: draft.displayName.trim() || organization.displayName,
    slug: organization.slug,
    organizationType: draft.organizationType,
    description: draft.description.trim(),
    officialWebsite: draft.officialWebsite.trim(),
    websiteHost: formatOfficialWebsiteHost(draft.officialWebsite),
    ...(safeLogoUrl ? { logoUrl: safeLogoUrl } : {}),
    publicLocation,
    industryDomain: draft.industryDomain.trim(),
    ...(draft.organizationSize.trim()
      ? { organizationSize: draft.organizationSize.trim() }
      : {}),
    ...(organization.foundedYear ? { foundedYear: organization.foundedYear } : {}),
    publicContactInfo: draft.publicContactInfo.trim(),
    isVerifiedBadgeVisible,
    verificationBadgeLabel,
    verificationBadgeDetail,
    willTriggerReverification: impact.willTriggerReverification,
    ...(isVerifiedBadgeVisible && organization.verificationDate
      ? { verifiedDate: organization.verificationDate }
      : {}),
    publishedOpportunities,
    publishedCampaigns,
  };
}

/**
 * Helper for safe public profile rendering on `/organizations/[slug]`.
 */
export function getPublicProfileApprovedCampaigns(
  profile: PublicOrganizationProfileView
): OrganizationCampaignRecord[] {
  return (profile.publishedCampaigns || []).filter(
    (camp) => camp.status === 'Published' && camp.publicVisibility === true
  );
}

export function getPublicProfilePublishedOpportunities(
  profile: PublicOrganizationProfileView
): OpportunityRecord[] {
  return (profile.publishedOpportunities || []).filter((opp) => !opp.isDemoData);
}
