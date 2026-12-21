/**
 * Owner-only migration of known obsolete ATS registry IDs. Only private
 * metadata changes; no publication, permission changes or live verification.
 */
import { randomUUID } from 'node:crypto';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { readCatalogueRecord } from '@/lib/catalogue/records';
import { resolveAtsApiEndpoint } from '@/lib/catalogue/evidence-revalidation';
import { isOpportunityDeadlineExpired, type OpportunityRecord } from '@/lib/opportunities-data';
import { assessPublishedOpportunitySourceGovernance, computeOpportunityInputRevision } from '@/lib/ingestion/evidence-assessment-service';
import { DurableIngestionStoreError } from '@/lib/ingestion/durable-firestore-store';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';

const LIMIT = 250;
const ALIASES: Readonly<Record<string, { target: string; provider: 'greenhouse_api' | 'lever_api'; board: string }>> = {
  'src-greenhouse-celonis': { target: 'src-ats-gh-celonis', provider: 'greenhouse_api', board: 'celonis' },
  'src-lever-fampay': { target: 'src-ats-lever-fampay', provider: 'lever_api', board: 'fampay' },
  'src-lever-hevodata': { target: 'src-ats-lever-hevodata', provider: 'lever_api', board: 'hevodata' },
  'src-greenhouse-rubrik': { target: 'src-ats-gh-rubrik', provider: 'greenhouse_api', board: 'rubrik' },
};
const knownAlias = (id: string) => Object.prototype.hasOwnProperty.call(ALIASES, id);

export interface PublishedAtsSourceRepairEntry {
  id: string;
  title: string;
  oldSourceId: string;
  newSourceId: string;
  inputRevision: string;
  exactApiUrl: string | null;
  action: 'repair' | 'hold';
  reason: string;
}

function exactPosting(officialUrl: string) {
  try {
    const url = new URL(officialUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const gh = ['job-boards.greenhouse.io', 'boards.greenhouse.io'].includes(url.hostname)
      && /^\/[A-Za-z0-9_-]+\/jobs\/(\d{1,20})\/?$/.exec(url.pathname);
    if (gh) {
      const ids = url.searchParams.getAll('gh_jid');
      if (ids.length && (ids.length !== 1 || ids[0] !== gh[1])) return null;
      return resolveAtsApiEndpoint({ officialUrl: url.origin + url.pathname });
    }
    if (url.hostname === 'jobs.lever.co' && /^\/[A-Za-z0-9._-]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/apply)?\/?$/i.test(url.pathname)) {
      return resolveAtsApiEndpoint({ officialUrl: url.origin + url.pathname });
    }
    if (['rubrik.com', 'www.rubrik.com'].includes(url.hostname)) {
      const match = /^\/company\/careers\/departments\/job\.(\d{1,20})\/?$/.exec(url.pathname);
      const ids = url.searchParams.getAll('gh_jid');
      if (match && ids.length === 1 && ids[0] === match[1]) {
        return resolveAtsApiEndpoint({ officialUrl: url.origin + url.pathname + '?gh_jid=' + ids[0] });
      }
    }
  } catch { /* malformed URL: hold */ }
  return null;
}

export function planPublishedAtsSourceRepair(
  opp: OpportunityRecord, oldSourceExists: boolean, target: SourceRegistryRecord | null, nowIso: string,
): PublishedAtsSourceRepairEntry | null {
  const oldSourceId = opp.primarySourceId || '';
  const alias = knownAlias(oldSourceId) ? ALIASES[oldSourceId] : undefined;
  if (!alias) return null;
  const direct = exactPosting(opp.officialUrl);
  const base = { id: opp.id, title: opp.title, oldSourceId, newSourceId: alias.target,
    inputRevision: computeOpportunityInputRevision(opp, null), exactApiUrl: direct?.apiUrl || null };
  const hold = (reason: string): PublishedAtsSourceRepairEntry => ({ ...base, action: 'hold', reason });
  if (opp.status !== 'published' || isOpportunityDeadlineExpired(opp, nowIso)) return hold('Not a current published listing.');
  if (oldSourceExists) return hold('Legacy source exists; never replace a registered source automatically.');
  const board = direct?.kind === 'greenhouse_api' ? direct.boardToken : direct?.kind === 'lever_api' ? direct.site : null;
  if (!direct || direct.kind !== alias.provider || board !== alias.board) return hold('Exact public posting does not identify the expected legacy ATS board.');
  const actual = resolveAtsApiEndpoint(opp);
  if (!actual || actual.apiUrl !== direct.apiUrl) return hold('Conflicting exact vacancy evidence.');
  if (!target || target.id !== alias.target || target.ingestionMethod !== 'official_api' ||
      !['explicit_api_terms', 'partner_agreement'].includes(target.permissionStatus)) {
    return hold('Replacement must be an existing explicitly authorized official ATS source.');
  }
  const gate = assessPublishedOpportunitySourceGovernance({ ...opp, primarySourceId: alias.target }, target);
  if (!gate.allowed || !gate.atsBoard) return hold(gate.reasons.join(' ') || 'Replacement failed exact board governance.');
  return { ...base, action: 'repair', reason: 'Known obsolete source ID; exact posting matches the existing approved ATS board.' };
}

function parseOpportunity(id: string, raw: Record<string, unknown> | undefined): OpportunityRecord | null {
  const parsed = raw ? readCatalogueRecord(id, raw, { allowDraftStatus: false }) : null;
  return parsed ? { ...raw, ...parsed, id } as OpportunityRecord : null;
}

export async function repairPublishedAtsSourceLinks(
  actor: VerifiedServerIdentity | null | undefined,
  options: { db: Firestore; mode: 'dry_run' | 'apply'; preview?: unknown; nowIso?: string },
) {
  if (!actor?.uid || !actor.email || !actor.emailVerified || actor.adminRole !== 'super_admin' || !actor.roleStorageAvailable) {
    throw new DurableIngestionStoreError('FORBIDDEN', 'Verified active owner required.', 403);
  }
  const { db, mode } = options;
  const nowIso = options.nowIso || new Date().toISOString();
  let entries: PublishedAtsSourceRepairEntry[] = [];
  let scanned = 0;
  let scanMayBeTruncated = false;
  const appliedIds: string[] = [];
  const conflicts: Array<{ id: string; reason: string }> = [];
  if (mode === 'dry_run') {
    const snapshot = await db.collection('opportunities').where('status', '==', 'published')
      .orderBy(FieldPath.documentId()).limit(LIMIT + 1).get();
    scanned = Math.min(LIMIT, snapshot.docs.length);
    scanMayBeTruncated = snapshot.docs.length > LIMIT;
    const sourceIds = [...Object.keys(ALIASES), ...Object.values(ALIASES).map(alias => alias.target)];
    const docs = await db.getAll(...sourceIds.map(id => db.collection('sources').doc(id)));
    const sources = new Map(docs.filter(doc => doc.exists).map(doc => [doc.id, {
      ...doc.data(), id: doc.data()?.id || doc.id,
    } as SourceRegistryRecord]));
    for (const doc of snapshot.docs.slice(0, LIMIT)) {
      const opp = parseOpportunity(doc.id, doc.data());
      if (!opp || !opp.primarySourceId || !knownAlias(opp.primarySourceId)) continue;
      const alias = ALIASES[opp.primarySourceId];
      const entry = planPublishedAtsSourceRepair(opp, sources.has(opp.primarySourceId), sources.get(alias.target) || null, nowIso);
      if (entry) entries.push(entry);
    }
  } else {
    const preview = options.preview as { operation?: unknown; mode?: unknown; version?: unknown; entries?: unknown } | null;
    if (!preview || preview.operation !== 'repair-published-ats-sources' || preview.mode !== 'dry_run' ||
        preview.version !== 1 || !Array.isArray(preview.entries) || preview.entries.length > LIMIT) {
      throw new Error('Apply requires a valid bounded dry-run report.');
    }
    entries = preview.entries.filter((entry): entry is PublishedAtsSourceRepairEntry => Boolean(entry && entry.action === 'repair'));
    const seen = new Set<string>();
    for (const entry of entries) {
      if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id) || seen.has(entry.id) ||
          typeof entry.oldSourceId !== 'string' || !knownAlias(entry.oldSourceId) ||
          entry.newSourceId !== ALIASES[entry.oldSourceId].target || typeof entry.inputRevision !== 'string' ||
          typeof entry.exactApiUrl !== 'string') {
        throw new Error('Malformed or duplicate repair entry.');
      }
      seen.add(entry.id);
    }
    scanned = entries.length;
    for (const entry of entries) {
      const auditId = 'aud-' + randomUUID();
      const conflict = await db.runTransaction(async tx => {
        const ref = db.collection('opportunities').doc(entry.id);
        const [canonical, old, target] = await Promise.all([
          tx.get(ref), tx.get(db.collection('sources').doc(entry.oldSourceId)),
          tx.get(db.collection('sources').doc(entry.newSourceId)),
        ]);
        const opp = parseOpportunity(entry.id, canonical.data());
        const targetSource = target.exists ? { ...target.data(), id: target.data()?.id || target.id } as SourceRegistryRecord : null;
        const fresh = opp ? planPublishedAtsSourceRepair(opp, old.exists, targetSource, nowIso) : null;
        if (!opp || !fresh || fresh.action !== 'repair' || fresh.oldSourceId !== entry.oldSourceId ||
            fresh.newSourceId !== entry.newSourceId || fresh.inputRevision !== entry.inputRevision ||
            fresh.exactApiUrl !== entry.exactApiUrl) {
          return fresh?.action === 'hold' ? fresh.reason : 'Record or source changed since preview. Re-plan before repair.';
        }
        // No public projection writes: these three fields are private metadata.
        tx.update(ref, { primarySourceId: entry.newSourceId, updatedAt: nowIso,
          revisionCount: (opp.revisionCount || 0) + 1 });
        tx.create(db.collection('adminAuditLogs').doc(auditId), {
          id: auditId, actorUid: actor.uid, actorEmail: actor.email, actorRole: 'super_admin',
          action: 'published_opportunity_reconciled', targetEntityType: 'opportunity',
          targetEntityId: entry.id, targetLabel: opp.title, previousState: 'published', newState: 'published',
          reason: 'Private ATS source association repaired: ' + entry.oldSourceId + ' -> ' + entry.newSourceId +
            '. Approved exact board matched; no live verification performed.',
          timestamp: nowIso,
        });
        return null;
      });
      if (conflict) conflicts.push({ id: entry.id, reason: conflict });
      else appliedIds.push(entry.id);
    }
  }
  return { operation: 'repair-published-ats-sources', version: 1, mode, scanned, scanMayBeTruncated,
    planned: entries.filter(entry => entry.action === 'repair').length,
    held: entries.filter(entry => entry.action === 'hold').length, applied: appliedIds.length,
    entries, appliedIds, conflicts, autoPublishedCount: 0, externalHttpRequests: 0, publicProjectionWrites: 0 };
}
