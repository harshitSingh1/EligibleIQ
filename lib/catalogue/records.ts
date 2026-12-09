import { INITIAL_OPPORTUNITIES, OPPORTUNITY_CATEGORIES, type OpportunityRecord } from '@/lib/opportunities-data';

const fixtureIds = new Set(INITIAL_OPPORTUNITIES.map(o => o.id));
const requiredStrings = ['title','organization','category','classification','summary','location','workMode','compensation','compensationType','deadline','deadlineType','requiredExam','officialUrl','sourceType','sourceName','lastChecked','status'] as const;
const stringArrays = ['eligibleStages','eligibleDegrees','requiredSkills'] as const;

/** Reject malformed catalogue records rather than filling gaps with sample data. */
export function readCatalogueRecord(id: string, raw: Record<string, unknown>): OpportunityRecord | null {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !requiredStrings.every(k => typeof raw[k] === 'string' && (raw[k] as string).trim().length > 0)) return null;
  if (!stringArrays.every(k => Array.isArray(raw[k]) && (raw[k] as unknown[]).every(v => typeof v === 'string'))) return null;
  if (!Array.isArray(raw.eligibleBatches) || !raw.eligibleBatches.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
  if (typeof raw.maxExperienceMonths !== 'number' || !Number.isFinite(raw.maxExperienceMonths)) return null;
  if (!OPPORTUNITY_CATEGORIES.includes(raw.category as OpportunityRecord['category'])) return null;
  if (!['published','pending_review','expired'].includes(String(raw.status))) return null;
  try {
    const url = new URL(String(raw.officialUrl));
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    for (const field of ['canonicalUrl', 'applicationUrl'] as const) {
      if (raw[field] === undefined) continue;
      if (typeof raw[field] !== 'string') return null;
      const link = new URL(raw[field]);
      if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) return null;
    }
  } catch { return null; }
  return { ...raw, id, createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : '' } as unknown as OpportunityRecord;
}

/** Previously auto-seeded IDs require recorded verification evidence to re-enter public discovery. */
export function isLivePublicRecord(opp: OpportunityRecord): boolean {
  if (opp.status !== 'published' || opp.isDemoData || ['rejected', 'needs_review', 'community_unverified'].includes(opp.verificationStatus ?? '')) return false;
  if (opp.lifecycleState && !['published','verified'].includes(opp.lifecycleState)) return false;
  if (fixtureIds.has(opp.id) && (!opp.lastVerifiedAt || !['officially_verified','verified_third_party'].includes(opp.verificationStatus ?? ''))) return false;
  return true;
}

export function publicCatalogueRecord(opp: OpportunityRecord): OpportunityRecord {
  // Explicit allowlist: admin metadata and submitter identities are not public API fields.
  const publicFields = [...requiredStrings, ...stringArrays, 'eligibleBatches','maxExperienceMonths','slug','canonicalUrl','applicationUrl','openingDate','firstDiscoveredAt','lastContentChangeAt','lastVerifiedAt','verificationStatus','lifecycleState','selectionProcess','requiredDocuments','ppoAvailable','firstYearFriendly','minCgpa','minPercentage','eligibleBranches','graduationYearRange','minExperienceMonths','preferredSkills','skillsAreMandatory','scoreConversionRule','noActiveBacklogsRequired','maxAllowedBacklogs','minAge','maxAge','nationalityRestrictions','compositeEligibilityRules','ambiguousEligibilityNote'] as const;
  const result: Record<string, unknown> = { id: opp.id, createdBy: '' };
  for (const key of publicFields) if (opp[key] !== undefined) result[key] = opp[key];
  return result as unknown as OpportunityRecord;
}
