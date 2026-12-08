import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { readCatalogueRecord, isLivePublicRecord, publicCatalogueRecord } from './records';
import type { OpportunityRecord } from '@/lib/opportunities-data';

/** Firestore is the currently evidenced live catalogue. Never substitute static fixtures. */
export async function loadPublishedOpportunityCatalogue(): Promise<OpportunityRecord[]> {
  const db = getFirebaseAdminFirestore();
  if (!db) throw new Error('Catalogue provider unavailable');
  const snapshot = await db.collection('opportunities').where('status', '==', 'published').get();
  const results: OpportunityRecord[] = [];
  for (const doc of snapshot.docs) {
    const record = readCatalogueRecord(doc.id, doc.data());
    if (record && isLivePublicRecord(record)) results.push(publicCatalogueRecord(record));
  }
  return results;
}
