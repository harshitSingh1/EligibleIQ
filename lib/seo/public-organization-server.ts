import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import type { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';

export async function loadPublicOrganizationProfile(slug: string): Promise<PublicOrganizationProfileView | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(slug)) return null;
  const db = getFirebaseAdminFirestore();
  if (!db) throw new Error('Organization directory unavailable');
  const result = await db.collection('organizationPublicProfiles').where('slug', '==', slug).limit(2).get();
  if (result.size !== 1) return null;
  const doc = result.docs[0];
  const raw = doc.data();
  if (raw.status !== 'Verified' || raw.verificationStatus !== 'Verified' || raw.slug !== slug) return null;
  const str = (key: string) => typeof raw[key] === 'string' ? raw[key].slice(0, 4000) : '';
  if (!str('displayName') || !isSafePublicHttpUrl(raw.officialWebsite)) return null;
  return {
    id: doc.id, slug, displayName: str('displayName'),
    organizationType: str('organizationType') as PublicOrganizationProfileView['organizationType'],
    description: str('description'), officialWebsite: str('officialWebsite'),
    publicLocation: [str('city'), str('stateRegion'), str('country')].filter(Boolean).join(', '),
    industryDomain: str('industryDomain'), publicContactInfo: str('publicContactInfo'),
    isVerified: true, publishedOpportunities: [],
  };
}
