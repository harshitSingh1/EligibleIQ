import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { setRequestAuthOverridesForTesting } from '@/lib/backend/auth/request-auth';
import {
  getPermissionsForAdminRole,
  createInMemoryAdminRoleRepositoryForTesting,
  setAdminRoleRegistryOverrideForTesting,
  type DurableAdminRoleRecord,
} from '@/lib/backend/auth/admin-role-registry';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';
import type { AdminActorIdentity } from '@/lib/admin/admin-engine';
import {
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  type DurableIngestionStagingItem,
  type DurableIngestionCheckpoint,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import { SecureExternalFetchError } from '@/lib/ingestion/secure-external-fetch';
import { resolveExperienceRequirement, type OpportunityRecord } from '@/lib/opportunities-data';
import {
  assessEvidence,
  auditMaterialEligibilityProposal,
  evaluateAssessmentFreshness,
  getCategoryMetadataPolicy,
  VERIFICATION_CRITERIA_ORDER,
  EVIDENCE_VERIFICATION_SCHEMA_VERSION,
  type PersistedVerificationAssessment,
} from '@/lib/ingestion/evidence-verification';
import {
  assessOpportunityOnServer,
  assessStagingItemOnServer,
  buildEvidenceAssessmentDocId,
  computeStagingInputRevision,
  computeOpportunityInputRevision,
  FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION,
  formatEvidenceAssessmentsAsCsv,
  listRecentEvidenceAssessments,
  loadEvidenceAssessmentsByTargets,
  runEvidenceAssessmentBatchServer,
  summarizeEvidenceAssessments,
} from '@/lib/ingestion/evidence-assessment-service';
import {
  analyzeAtsPosting,
  ATS_NOTICE_CAPTURE_MAX_CHARS,
  resolveAtsObservedWorkMode,
  resolveCapturedAtsWorkMode,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  normalizeCompensation,
  normalizeDeadline,
  normalizeEducationAndBatches,
} from '@/lib/ingestion/normalization';
import {
  parseStagingEligibilityRepairPreview,
  planStagingEligibilityRepair,
  runStagingEligibilityRepairServer,
} from '@/lib/ingestion/staging-eligibility-repair';
import {
  parseStaleProposalPreview,
  planStaleProposalSupersession,
  runStaleProposalSupersessionServer,
} from '@/lib/ingestion/stale-staging-supersession';
import {
  classifyAtsRecoveryCandidate, selectAtsRecoveryTargets, type AtsRecoveryTarget,
} from '@/lib/ingestion/ats-recovery-planner';
import { classifyPendingAtsEvidence, selectPendingAtsEvidence, runPendingAtsEvidenceRefresh, type AtsRefreshRow } from '@/lib/ingestion/ats-evidence-refresh';
import { hasElapsedKnownDeadline, selectPublishedAtsChecks } from '@/lib/ingestion/scheduled-catalogue-maintenance';
import { evaluateAtsPublicationGate } from '@/lib/ingestion/ats-publication-gate';
import { buildBulkReviewReport, formatBulkReviewReportAsCsv } from '@/lib/catalogue/bulk-import-and-review';
import {
  GET as getModerationRoute,
  POST as postModerationRoute,
} from '@/app/api/v1/admin/moderation/route';
import {
  GET as getIngestionRoute,
  POST as postIngestionRoute,
} from '@/app/api/v1/admin/ingestion/route';
import { buildSelectedStagingReviewPacket, parseCatalogueCliArgs } from '@/scripts/catalogue-operations';
import {
  buildUnifiedStagingQueryParams,
  formatEvidenceCriterionResultLabel,
  formatFreshnessStatusLabel,
  formatVerificationReadinessLabel,
} from '@/lib/admin/moderation-staging-ui';
import AdminSourceStagingQueue from '@/components/AdminSourceStagingQueue';
import { AdminModerationStagingInspector } from '@/components/AdminModerationEntityInspectors';

const ROOT = resolve(import.meta.dir, '../../..');

function createMockFirestore(initialEntries: Array<[string, Record<string, unknown>]> = []) {
  const store = new Map<string, Record<string, unknown>>(
    initialEntries.map(([k, v]) => [k, structuredClone(v)])
  );

  const makeDocRef = (path: string) => ({
    id: path.split('/').pop()!,
    path,
    collection: (subCol: string) => ({
      doc: (subId: string) => makeDocRef(`${path}/${subCol}/${subId}`),
    }),
    get: async () => {
      const val = store.get(path);
      return {
        id: path.split('/').pop()!,
        exists: val !== undefined,
        ref: { path },
        data: () => (val !== undefined ? structuredClone(val) : undefined),
      };
    },
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...structuredClone(store.get(path)!), ...structuredClone(data) });
      } else {
        store.set(path, structuredClone(data));
      }
    },
  });

  interface QueryFilter {
    field: string;
    op: string;
    value: unknown;
  }
  interface OrderClause {
    field: string;
    dir: 'asc' | 'desc';
  }

  const makeQuery = (
    colName: string,
    filters: QueryFilter[] = [],
    orders: OrderClause[] = [],
    limitCount?: number
  ) => {
    const evaluateRows = () => {
      let rows = Array.from(store.entries())
        .filter(([k]) => {
          if (!k.startsWith(`${colName}/`)) return false;
          const rest = k.slice(colName.length + 1);
          return !rest.includes('/');
        })
        .map(([k, v]) => ({ id: k.slice(colName.length + 1), path: k, data: structuredClone(v) }));

      for (const f of filters) {
        rows = rows.filter((row) => {
          const val = row.data[f.field];
          if (f.op === '==') return val === f.value;
          if (f.op === 'in' && Array.isArray(f.value)) return f.value.includes(val);
          return true;
        });
      }

      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const o of orders) {
            const av = String(a.data[o.field] ?? '');
            const bv = String(b.data[o.field] ?? '');
            if (av === bv) continue;
            const cmp = av < bv ? -1 : 1;
            return o.dir === 'desc' ? -cmp : cmp;
          }
          return 0;
        });
      }

      if (typeof limitCount === 'number') {
        rows = rows.slice(0, limitCount);
      }
      return rows;
    };

    const qObj: Record<string, unknown> = {
      where: (field: string, op: string, value: unknown) =>
        makeQuery(colName, [...filters, { field, op, value }], orders, limitCount),
      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') =>
        makeQuery(colName, filters, [...orders, { field, dir }], limitCount),
      limit: (n: number) => makeQuery(colName, filters, orders, n),
      select: () => makeQuery(colName, filters, orders, limitCount),
      count: () => ({
        get: async () => ({
          data: () => ({ count: evaluateRows().length }),
        }),
      }),
      get: async () => {
        const rows = evaluateRows();
        return {
          size: rows.length,
          docs: rows.map((r) => ({
            id: r.id,
            exists: true,
            ref: { path: r.path },
            data: () => r.data,
          })),
        };
      },
    };
    return qObj;
  };

  const db = {
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(`${colName}/${id}`),
      ...makeQuery(colName),
    }),
    getAll: async (...refs: Array<{ path: string; id: string }>) =>
      refs.map((r) => {
        const val = store.get(r.path);
        return {
          id: r.id,
          exists: val !== undefined,
          ref: { path: r.path },
          data: () => (val !== undefined ? structuredClone(val) : undefined),
        };
      }),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          ops.push(() => {
            if (opts?.merge && store.has(ref.path)) {
              store.set(ref.path, {
                ...structuredClone(store.get(ref.path)!),
                ...structuredClone(data),
              });
            } else {
              store.set(ref.path, structuredClone(data));
            }
          });
        },
        commit: async () => {
          for (const op of ops) op();
        },
      };
    },
    runTransaction: async <T>(fn: (tx: Record<string, unknown>) => Promise<T>): Promise<T> => {
      const staged: Array<{ path: string; val: Record<string, unknown> | null }> = [];
      const tx = {
        get: async (ref: { path: string; get?: () => Promise<unknown> }) => {
          if (typeof ref.get === 'function') return ref.get();
          const val = store.get(ref.path);
          return {
            id: ref.path.split('/').pop()!,
            exists: val !== undefined,
            ref: { path: ref.path },
            data: () => (val !== undefined ? structuredClone(val) : undefined),
          };
        },
        delete: (ref: { path: string }) => staged.push({ path: ref.path, val: null }),
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          if (!store.has(ref.path)) throw new Error('Missing document');
          staged.push({ path: ref.path, val: { ...structuredClone(store.get(ref.path)!), ...structuredClone(data) } });
        },
        create: (ref: { path: string }, data: Record<string, unknown>) => {
          if (store.has(ref.path)) throw new Error('Document already exists');
          staged.push({ path: ref.path, val: structuredClone(data) });
        },
        set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          staged.push({ path: ref.path, val: opts?.merge ? { ...structuredClone(store.get(ref.path) || {}), ...structuredClone(data) } : structuredClone(data) });
        },
      };
      const result = await fn(tx);
      for (const s of staged) {
        if (s.val === null) store.delete(s.path);
        else store.set(s.path, s.val);
      }
      return result;
    },
  };

  return {
    db: db as unknown as Firestore,
    store,
  };
}

function makeSource(id: string, overrides: Partial<SourceRegistryRecord> = {}): SourceRegistryRecord {
  const base: SourceRegistryRecord = {
    id,
    name: 'Sarvam AI Greenhouse Careers',
    slug: id,
    sourceType: 'official_corporate_foundation_csr',
    sourceCategory: 'official_corporate_foundation_csr',
    ingestionMethod: 'official_api',
    ownerOrganizationId: null,
    officialWebsiteUrl: 'https://job-boards.greenhouse.io/sarvam',
    sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/sarvam/jobs',
    canonicalDomain: 'job-boards.greenhouse.io',
    allowedDomains: ['job-boards.greenhouse.io', 'boards-api.greenhouse.io', 'sarvam.ai'],
    countryOrRegionScope: 'Pan-India',
    opportunityCategoriesSupported: ['Internships', 'Jobs'],
    educationLevelsSupported: [],
    permissionStatus: 'explicit_api_terms',
    permissionBasis: 'Approved public API access for isolated test fixture.',
    robotsTxtStatus: 'permitted',
    termsNotes: 'Mocked source, no external network access.',
    attributionRequirement: 'Link to source',
    evidenceUrls: ['https://job-boards.greenhouse.io/sarvam'],
    verificationStatus: 'verified',
    lifecycleState: 'Active',
    healthStatus: 'healthy',
    freshnessStatus: 'fresh',
    pollingIntervalMinutes: 360,
    rateLimitPerMinute: 12,
    timeoutMs: 10000,
    maxRecordsPerRun: 25,
    lastSyncAt: '2026-12-16T07:00:00.000Z',
    lastSuccessAt: '2026-12-16T07:00:00.000Z',
    lastErrorAt: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    createdBy: 'uid-super',
    verifiedBy: 'uid-super',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-16T07:00:00.000Z',
    ...overrides,
  };
  return base;
}

function makeRawRecord(
  id: string,
  sourceId: string,
  overrides: Partial<DurableRawRecordDocument> = {}
): DurableRawRecordDocument {
  return {
    id,
    ingestionIdentityId: `id_${id}`,
    sourceId,
    sourceName: 'Sarvam AI Greenhouse Careers',
    connectorType: 'greenhouse_board_api',
    runId: 'run_c02_test',
    externalRecordId: '4051001',
    canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
    sourceUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
    contentHashSha256: 'hash_abc_123',
    rawTitle: 'Software Engineer Intern - Applied AI',
    rawOrganization: 'Sarvam AI',
    rawCategoryHint: 'Internships',
    rawLocation: 'Bengaluru, India',
    rawDeadlineText: '2027-03-31',
    rawCompensationText: 'Rs 60,000 / month',
    rawEligibilityText:
      'Open to B.Tech / B.E. students graduating in 2027 with 0 to 12 months experience. Final year or third year undergraduates eligible.',
    rawDescription:
      'Join Sarvam AI in Bengaluru for a structured applied AI engineering internship building inference tooling, evaluation harnesses, and backend APIs in TypeScript and Python.',
    minimalSnippetText:
      'Software Engineer Intern at Sarvam AI, Bengaluru. B.Tech / B.E. 2027 batch, stipend Rs 60,000/month, apply before 2027-03-31.',
    fetchedAt: '2026-12-16T06:00:00.000Z',
    lastObservedAt: '2026-12-16T06:30:00.000Z',
    observationCount: 2,
    rawPayloadMeta: {},
    ...overrides,
  };
}

function makeStagingItem(
  id: string,
  overrides: Partial<DurableIngestionStagingItem> = {}
): DurableIngestionStagingItem {
  const updatedAt = overrides.updatedAt || '2026-12-16T08:00:00.000Z';
  const sourceId = overrides.sourceId || 'src_greenhouse_sarvam';
  return {
    id,
    ingestionIdentityId: `id_${id}`,
    sourceId,
    sourceName: 'Sarvam AI Greenhouse Careers',
    connectorType: 'greenhouse_board_api',
    runId: 'run_c02_test',
    proposalKind: 'new_discovery',
    targetOpportunityId: null,
    status: 'pending_review',
    canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
    externalRecordId: '4051001',
    contentHashSha256: 'hash_abc_123',
    materialChangeHash: 'mc_hash_001',
    provenance: {
      sourceId,
      sourceName: 'Sarvam AI Greenhouse Careers',
      sourceCategory: 'private_company_official_careers',
      connectorType: 'greenhouse_board_api',
      sourceUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      externalRecordId: '4051001',
      firstDiscoveredAt: '2026-12-16T06:00:00.000Z',
      lastSeenAt: '2026-12-16T06:30:00.000Z',
      contentHashSha256: 'hash_abc_123',
      geminiAssisted: false,
      extractionConfidence: 0.94,
    },
    proposedOpportunity: {
      title: 'Software Engineer Intern - Applied AI',
      organization: 'Sarvam AI',
      category: 'Internships',
      classification: 'Internship',
      summary:
        'Work with engineering mentors at Sarvam AI in Bengaluru building inference tooling, evaluation pipelines, and backend services with TypeScript and Python.',
      location: 'Bengaluru, India',
      workMode: 'On-site',
      compensation: 'Rs 60,000 / month',
      compensationType: 'Stipend',
      deadline: '2027-03-31',
      deadlineType: 'Officially announced',
      deadlineExactAt: '2027-03-31T23:59:59+05:30',
      eligibleStages: ['Third Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      experienceRequirementStatus: 'explicit_range',
      requiredSkills: ['TypeScript', 'Python'],
      requiredExam: 'None',
      officialUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      applicationUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001#app',
      sourceType: 'Official source',
      sourceName: 'Sarvam AI Greenhouse Careers',
      status: 'pending_review',
      availabilityStatus: 'open_confirmed',
      enrichmentStatus: 'complete',
      applicationCycleType: 'rolling_requisition',
      lastVerifiedAt: '2026-12-16T06:30:00.000Z',
      eligibilitySummary:
        'Open to B.Tech / B.E. students graduating in 2027 with 0-12 months experience.',
    },
    qualityReport: {
      overallScore: 91,
      qualityTier: 'high',
      blockingIssues: [],
      warningIssues: [],
      checks: [],
    } as DurableIngestionStagingItem['qualityReport'],
    validation: {
      schemaValid: true,
      linkVerificationStatus: 'live_verified',
      duplicateMatchType: 'none',
      duplicateSimilarityScore: 0,
      matchedOpportunityId: null,
      issues: [],
    } as DurableIngestionStagingItem['validation'],
    materialChanges: [],
    enrichmentStatus: 'complete',
    audienceRelevance: {
      category: 'confirmed_fresher_or_intern',
      audienceRelevance: 'confirmed_fresher_or_intern',
      relevanceConfidence: 0.92,
      reasons: ['Explicit intern role'],
    } as DurableIngestionStagingItem['audienceRelevance'],
    createdAt: '2026-12-16T06:30:00.000Z',
    updatedAt,
    ...overrides,
  };
}

function makeSuperAdminIdentity(): VerifiedServerIdentity {
  return {
    uid: 'uid-owner',
    email: 'sharshitsingh007@gmail.com',
    displayName: 'Owner Super Admin',
    emailVerified: true,
    adminRole: 'super_admin',
    authSource: 'firebase_id_token',
    tokenClaims: {},
  };
}

function makeViewerIdentity(): VerifiedServerIdentity {
  return {
    uid: 'uid-viewer',
    email: 'viewer@maukaloop.org',
    displayName: 'Read Only Viewer',
    emailVerified: true,
    adminRole: 'viewer',
    authSource: 'firebase_id_token',
    tokenClaims: {},
  };
}

function makeActor(): AdminActorIdentity {
  return {
    uid: 'uid-owner',
    email: 'sharshitsingh007@gmail.com',
    displayName: 'Owner Super Admin',
    role: 'super_admin',
  };
}

afterEach(() => {
  setRequestAuthOverridesForTesting(null);
  setAdminRoleRegistryOverrideForTesting(null);
  setFirebaseAdminOverridesForTesting(null);
});

describe('C02.03C.02A.02: Automated Evidence-Based Verification Engine', () => {
  it('1. Normalization & ATS fixes prevent fabricated Rolling deadlines, Unpaid labels, and unsubstantiated B.Tech/preferred leakage', () => {
    const unspecified = normalizeDeadline('Unspecified', '2026-12-16T08:00:00.000Z');
    expect(unspecified.deadline).toBe('Unspecified');
    expect(unspecified.deadlineType).toBe('Deadline unspecified');
    expect(unspecified.deadlineExactAt).toBeUndefined();

    const omittedComp = normalizeCompensation('');
    expect(omittedComp.compensation).toBe('Not disclosed');
    expect(omittedComp.isDisclosed).toBe(false);
    expect(omittedComp.compensationType).not.toBe('Unpaid / Academic');

    const atsMeesho = analyzeAtsPosting({
      title: 'Trainee Recruitment Coordinator',
      provider: 'lever',
      descriptionText:
        'Hiring a Trainee Recruitment Coordinator in Bengaluru to manage interview scheduling and candidate coordination. Bachelor degree in any discipline required. B.Tech or MBA is preferred as a plus.',
      primaryLocation: 'Bengaluru, India',
    });
    expect(atsMeesho.eligibleDegrees).not.toContain('B.Tech / B.E.');
    expect(atsMeesho.preferredQualifications.length).toBeGreaterThan(0);

    const edu = normalizeEducationAndBatches(
      'Any graduate may apply. B.Tech / B.E. preferred.',
      ''
    );
    // 'Any graduate' explicitly allows every degree, regardless of preferred B.Tech.
    expect(edu.eligibleDegrees).toContain('B.Tech / B.E.');
    expect(edu.eligibleDegrees).toContain('B.Com / BBA / MBA');
    expect(edu.preferredQualifications.some((v) => /B\.Tech/i.test(v))).toBe(true);
  });

  it('recognizes heading-style early-career requirements without inventing degree or fresher restrictions', () => {
    for (const provider of ['greenhouse', 'lever', 'ashby'] as const) {
      const analyze = (text: string) => analyzeAtsPosting({
        provider,
        title: 'Operations Analyst',
        descriptionText: text,
        primaryLocation: 'Bengaluru, India',
      });
      const eligible = analyze('EXPERIENCE - 2 to 4 years. You will be responsible for coordinating operations.');
      expect(eligible.minExperienceMonths).toBe(24);
      expect(eligible.maxExperienceMonths).toBe(48);
      expect(eligible.audienceRelevance).toBe('early_career_experience_required');
      expect(eligible.eligibleForStudentStaging).toBe(true);
      expect(eligible.explicitlyAcceptsFreshers).toBe(false);
      expect(eligible.eligibleDegrees).not.toContain('B.Tech / B.E.');

      const experienced = analyze('EXPERIENCE - 3 to 12 years. Coordinate operations.');
      expect(experienced.minExperienceMonths).toBe(36);
      expect(experienced.maxExperienceMonths).toBe(144);
      expect(experienced.eligibleForStudentStaging).toBe(false);
      expect(analyze('EXPERIENCE - 2.5 to 4 years.').eligibleForStudentStaging).toBe(false);
      expect(analyze('Preferred experience: 2 years.').experienceRequirementStatus).toBe('unknown');
      expect(analyze('B.E. required.').eligibleDegrees).toContain('B.Tech / B.E.');
      expect(analyze('B.E. preferred.').eligibleDegrees).not.toContain('B.Tech / B.E.');
    }

    expect(normalizeEducationAndBatches('', 'You will be responsible for operations.').eligibleDegrees)
      .not.toContain('B.Tech / B.E.');
    expect(normalizeEducationAndBatches('', 'B.E. required.').eligibleDegrees)
      .toContain('B.Tech / B.E.');
    const audit = auditMaterialEligibilityProposal({
      proposalKind: 'new_discovery',
      proposedDegrees: ['B.Tech / B.E.'],
      proposedStages: [],
      proposedBatches: [],
      proposedMaxExperienceMonths: null,
      rawEvidenceText: 'You will be responsible for operations.',
    });
    expect(audit.hasUnsupportedRestriction).toBe(true);
  });


  it('keeps flattened preferred blocks, fresher permission and graduation cutoffs distinct from hard requirements', () => {
    const analyze = (descriptionText: string) => analyzeAtsPosting({
      provider: 'lever', title: 'Operations Associate', primaryLocation: 'Bengaluru, India', descriptionText,
    });
    const preferredDegree = analyze('What we are looking for - 2–4 years of experience in operations. Good to Have - Engineering undergraduate degree. - MBA or postgraduate qualification. Why join us: collaborative culture.');
    expect(preferredDegree.minExperienceMonths).toBe(24);
    expect(preferredDegree.maxExperienceMonths).toBe(48);
    expect(preferredDegree.eligibleDegrees).not.toContain('MBA / PGDM');
    expect(preferredDegree.preferredQualifications.some((value) => /MBA/.test(value))).toBe(true);
    expect(analyze('Responsibilities include coordination. Preferred Skills &amp; Experience ● Graduate/Postgraduate ● 2–4 years of experience in CSR.').experienceRequirementStatus).toBe('unknown');
    expect(analyze('Responsibilities include coordination. Preferred Skills &amp; Experience ● 2–4 years of experience in CSR.').experienceRequirementLevel).toBe('preferred');
    const fresher = analyze('0-1 years of similar experience(s) are preferred; Freshers can apply. Graduate/Post-Graduation required.');
    expect(fresher.minExperienceMonths).toBe(0);
    expect(fresher.maxExperienceMonths).toBeNull();
    expect(fresher.experienceRequirementStatus).toBe('zero_experience_explicit');
    expect(resolveExperienceRequirement({ minExperienceMonths: 0, maxExperienceMonths: null, experienceRequirementStatus: 'zero_experience_explicit', unknownEligibilityFields: [] }).maxMonths).toBeNull();
    expect(fresher.graduationRequirementsSummary).toMatch(/Graduate\/Post-Graduation required/i);
    expect(analyze('Required: 0-2 years of experience. Freshers can apply.').maxExperienceMonths).toBe(24);
    const cutoffText = 'A Bachelor’s or Master’s degree in computer science or a directly related field, obtained by summer 2027, or equivalent work experience; no more than 18 months of professional experience.';
    expect(analyze(cutoffText).eligibleBatches).toEqual([]);
    expect(analyze('Students from the class of 2027 with no prior experience required.').eligibleBatches).toEqual([2027]);
    const cutoffAudit = auditMaterialEligibilityProposal({
      proposalKind: 'material_change_proposal', canonicalDegrees: ['B.Tech / B.E.'], canonicalBatches: [2027],
      proposedDegrees: ['B.Tech / B.E.'], proposedStages: ['Recent Graduate'], proposedBatches: [2027], proposedMaxExperienceMonths: 18,
      rawEvidenceText: cutoffText, extractedMandatoryDegrees: [],
    });
    expect(cutoffAudit.addedDegrees).toEqual(['B.Tech / B.E.']);
    expect(cutoffAudit.addedBatches).toEqual([2027]);
    expect(cutoffAudit.addedStages).toEqual(['Recent Graduate']);
    const preferredAudit = auditMaterialEligibilityProposal({
      proposalKind: 'new_discovery', proposedDegrees: ['MBA / PGDM'], proposedStages: [], proposedBatches: [],
      proposedMaxExperienceMonths: 48, rawEvidenceText: 'Required: 2–4 years of experience. Good to Have - MBA.',
      extractedMandatoryDegrees: preferredDegree.eligibleDegrees, extractedPreferredQualifications: preferredDegree.preferredQualifications,
    });
    expect(preferredAudit.addedDegrees).toEqual(['MBA / PGDM']);
  });

  it('checks the captured experience range and permits a verified 24-month minimum through bulk review', () => {
    const base = makeStagingItem('stg_early_career_scope');
    const item = makeStagingItem(base.id, {
      proposedOpportunity: {
        ...base.proposedOpportunity,
        title: 'Operations Analyst',
        category: 'Jobs',
        classification: 'Job',
        eligibleDegrees: [],
        eligibleStages: [],
        eligibleBatches: [],
        minExperienceMonths: 24,
        maxExperienceMonths: 48,
        experienceRequirementStatus: 'explicit_range',
        unknownEligibilityFields: [],
        summary: 'Coordinate business operations and reporting, collaborate across teams and improve workflows. EXPERIENCE - 2 to 4 years.',
        eligibilitySummary: 'EXPERIENCE - 2 to 4 years.',
      },
      audienceRelevance: {
        ...base.audienceRelevance!,
        audienceRelevance: 'early_career_experience_required',
        category: 'early_career_experience_required',
        reasons: ['Requires two to four years of experience.'],
      } as DurableIngestionStagingItem['audienceRelevance'],
    });
    const raw = makeRawRecord(item.id, item.sourceId, {
      rawTitle: item.proposedOpportunity.title,
      rawCategoryHint: 'Jobs',
      rawDescription: item.proposedOpportunity.summary,
      rawEligibilityText: '',
      minimalSnippetText: 'Operations Analyst, Bengaluru',
    });
    const assess = (candidate: DurableIngestionStagingItem, captured: DurableRawRecordDocument) =>
      assessStagingItemOnServer({
        stagingItem: candidate,
        rawRecord: captured,
        canonicalOpportunity: null,
        sourceRecord: makeSource(item.sourceId),
        publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      }, { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' })
        .checks.find((check) => check.id === 'eligibility');
    expect(assess(item, raw)?.result).toBe('passed');
    expect(assess(item, raw)?.reason).toContain('not fresher-eligible');
    expect(assess(item, { ...raw, rawDescription: 'EXPERIENCE - 3 to 12 years.' })?.result).toBe('failed');
    const misclassified = {
      ...item,
      proposedOpportunity: { ...item.proposedOpportunity, minExperienceMonths: 0 },
    };
    expect(assess(misclassified, raw)?.result).toBe('conflict');
    const report = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: [item],
      publishedOpportunities: [],
      referenceNowIso: '2026-12-16T10:00:00.000Z',
    });
    expect(report.items[0].reviewStatus).toBe('ready_for_approval');
  });

  it('distinguishes official workplace evidence from a city, interview logistics and fallback', () => {
    expect(resolveAtsObservedWorkMode({ primaryLocation: 'Bengaluru', descriptionText: 'Ensure on-site interviews run smoothly.' })).toBeNull();
    expect(resolveAtsObservedWorkMode({ primaryLocation: 'Bengaluru', descriptionText: 'Maintain hybrid cloud infrastructure.' })).toBeNull();
    expect(resolveAtsObservedWorkMode({ workplaceTypeHint: 'Hybrid' })).toBe('Hybrid');
    expect(resolveAtsObservedWorkMode({ primaryLocation: 'Remote, India' })).toBe('Remote');
    expect(resolveAtsObservedWorkMode({ descriptionText: 'Work mode: On-site.' })).toBe('On-site');
    expect(resolveAtsObservedWorkMode({ descriptionText: 'Working days: 5 days work from office.' })).toBe('On-site');
    expect(resolveAtsObservedWorkMode({ workplaceTypeHint: 'Hybrid', descriptionText: 'This role is fully remote.' })).toBeNull();
    expect(resolveCapturedAtsWorkMode({ observedWorkMode: null, rawLocationText: 'Remote, India' })).toBeNull();
    expect(analyzeAtsPosting({ provider: 'greenhouse', title: 'Engineer', primaryLocation: 'Bengaluru' }).observedWorkMode).toBeNull();
  });

  it('extracts separate BCA/MCA qualifications and safely repairs a legacy grouped staging proposal', () => {
    const base = makeStagingItem('stg_exact_degrees');
    const notice = 'Coordinate service operations and resolve database issues. B.Tech, BCA & MCA freshers can apply.';
    const analysis = analyzeAtsPosting({
      provider: 'lever', title: 'Service Operation - Associate', descriptionText: notice, primaryLocation: 'Noida, India',
    });
    expect(analysis.ambiguousDegreeGroups).toEqual([]);
    expect(analysis.eligibleDegrees).toEqual(['B.Tech / B.E.', 'BCA', 'MCA']);
    expect(analysis.eligibilityEvidenceExcerpts.join(' ')).toContain('MCA');
    expect(analyzeAtsPosting({ provider: 'lever', title: 'Analyst',
      descriptionText: 'B.Sc or BCA required. 1 to 2 years of experience.', primaryLocation: 'Noida' }).eligibleDegrees)
      .toEqual(['B.Sc', 'BCA']);
    const item = makeStagingItem(base.id, {
      proposedOpportunity: {
        ...base.proposedOpportunity, title: 'Service Operation - Associate', category: 'Jobs',
        classification: 'Job', eligibleDegrees: ['B.Tech / B.E.', 'B.Sc / BCA', 'M.Tech / M.E. / MCA'], eligibleStages: [],
        eligibleBatches: [], minExperienceMonths: 0, maxExperienceMonths: null,
        experienceRequirementStatus: 'zero_experience_explicit', summary: notice,
      },
    });
    const raw = makeRawRecord(item.id, item.sourceId, {
      rawTitle: item.proposedOpportunity.title, rawCategoryHint: 'Jobs',
      rawDescription: notice, rawEligibilityText: '', rawLocationText: 'Noida, India', noticeCaptureComplete: true,
      extractionValidationStatus: 'valid', lastSeenAt: '2026-12-16T06:30:00.000Z',
    });
    const source = makeSource(item.sourceId);
    const actor = { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' };
    const nowIso = '2026-12-16T11:00:00.000Z';
    const result = assessStagingItemOnServer({
      stagingItem: item, rawRecord: raw, sourceRecord: source, canonicalOpportunity: null,
      publishedOpportunities: [], nowIso,
    }, actor);
    expect(result.checks.find((c) => c.id === 'eligibility')?.reason).toContain('Exact degree review');
    const plan = planStagingEligibilityRepair({
      item, raw, source, canonical: null, published: [], previous: null, nowIso, actor,
    });
    expect(plan.entry.action).toBe('repair');
    expect(plan.entry.nextEligibility?.eligibleDegrees).toEqual(analysis.eligibleDegrees);
    expect(plan.assessment?.checks.find((c) => c.id === 'eligibility')?.result).toBe('passed');
  });

  it('holds unsupported ATS work-mode changes and repairs only the private proposal without changing the canonical arrangement', () => {
    const base = makeStagingItem('stg_work_mode_scope');
    const item = makeStagingItem(base.id, {
      proposalKind: 'material_change_proposal', targetOpportunityId: 'opp_work_mode',
      proposedOpportunity: {
        ...base.proposedOpportunity, title: 'Operations Analyst', category: 'Jobs',
        classification: 'Job', eligibleDegrees: [], eligibleStages: [], eligibleBatches: [],
        minExperienceMonths: 24, maxExperienceMonths: 48, experienceRequirementStatus: 'explicit_range',
        summary: 'Coordinate business operations and reporting. Ensure on-site interviews run smoothly. EXPERIENCE - 2 to 4 years.',
      },
    });
    const raw = makeRawRecord(item.id, item.sourceId, {
      rawTitle: item.proposedOpportunity.title, rawCategoryHint: 'Jobs',
      rawDescription: item.proposedOpportunity.summary, rawEligibilityText: '',
      rawLocationText: 'Bengaluru, India', extractionValidationStatus: 'valid',
      lastSeenAt: '2026-12-16T06:30:00.000Z',
    });
    const canonical = { ...item.proposedOpportunity, id: 'opp_work_mode',
      status: 'published', workMode: 'Hybrid', minExperienceMonths: 12 } as OpportunityRecord;
    const source = makeSource(item.sourceId);
    const actor = { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' };
    const nowIso = '2026-12-16T11:00:00.000Z';
    const assess = (captured: DurableRawRecordDocument) => assessStagingItemOnServer({
      stagingItem: item, rawRecord: captured, sourceRecord: source, canonicalOpportunity: canonical,
      publishedOpportunities: [canonical], nowIso,
    }, actor).checks.find((c) => c.id === 'eligibility');
    expect(assess(raw)?.result).toBe('conflict');
    expect(assess(raw)?.reason).toContain('Work-mode change');
    expect(assess({ ...raw, observedWorkMode: 'On-site' })?.result).toBe('passed');
    const plan = planStagingEligibilityRepair({
      item, raw, source, canonical, published: [canonical], previous: null, nowIso, actor,
    });
    expect(plan.entry.action).toBe('replace_material_proposal');
    expect(plan.next?.proposedOpportunity.workMode).toBe('Hybrid');
    expect(plan.next?.materialChanges.some((c) => c.field === 'workMode')).toBe(false);
    expect(canonical.workMode).toBe('Hybrid');
    expect(item.proposedOpportunity.workMode).toBe('On-site');
  });

  it('repairs unsupported ATS degrees offline, preserves only matching fresh observations, and skips unsafe captures', () => {
    const base = makeStagingItem('stg_repair_scope');
    const item = makeStagingItem(base.id, {
      proposedOpportunity: {
        ...base.proposedOpportunity,
        title: 'Operations Analyst',
        category: 'Jobs',
        classification: 'Job',
        eligibleDegrees: ['B.Tech / B.E.'],
        eligibleStages: [],
        eligibleBatches: [],
        minExperienceMonths: 24,
        maxExperienceMonths: 48,
        experienceRequirementStatus: 'explicit_range',
        summary: 'You will be responsible for business operations and reporting, coordinating workflows and improving service. EXPERIENCE - 2 to 4 years.',
      },
    });
    const raw = makeRawRecord(item.id, item.sourceId, {
      rawTitle: item.proposedOpportunity.title,
      rawDescription: item.proposedOpportunity.summary,
      rawEligibilityText: '',
      rawCategoryHint: 'Jobs',
      rawLocationText: 'Bengaluru, India',
      extractionValidationStatus: 'valid',
      lastSeenAt: '2026-12-16T06:30:00.000Z',
    });
    const source = makeSource(item.sourceId);
    const actor = { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' };
    const observedAt = '2026-12-16T09:00:00.000Z';
    const previous = assessStagingItemOnServer({
      stagingItem: item, rawRecord: raw, sourceRecord: source, canonicalOpportunity: null,
      publishedOpportunities: [], nowIso: '2026-12-16T10:00:00.000Z',
      liveEvaluation: {
        observation: { sourceId: item.sourceId, externalId: item.externalRecordId!, observedAt,
          evidenceRef: 'live:https://boards-api.greenhouse.io/v1/boards/sarvam/jobs', state: 'open' },
        httpStatus: 200, finalUrl: item.canonicalUrl, redirectedToGeneric: false,
        atsPostingAlive: true, softClosedDetected: false, closedReason: null,
        employerNameMatched: true, titleMatched: true, extractedDeadline: null,
        warnings: [], materialDifferences: [], checkedUrl: item.canonicalUrl,
      },
    }, actor);
    expect(previous.readiness).toBe('blocked');
    const input = {
      item, raw, source, canonical: null, published: [], previous, actor,
      nowIso: '2026-12-16T11:00:00.000Z',
    };
    const plan = planStagingEligibilityRepair(input);
    expect(plan.entry.action).toBe('repair');
    expect(plan.next?.proposedOpportunity.eligibleDegrees).toEqual([]);
    expect(plan.next?.proposedOpportunity.minExperienceMonths).toBe(24);
    expect(plan.next?.proposedOpportunity.maxExperienceMonths).toBe(48);
    expect(plan.next?.proposedOpportunity.unknownEligibilityFields).toContain('degrees');
    expect(plan.next?.audienceRelevance?.explicitlyAcceptsFreshers).toBe(false);
    expect(plan.assessment?.verifiedAt).toBe(observedAt);
    expect(plan.assessment?.version).toBe(previous.version + 1);
    expect(plan.assessment?.observationFresh).toBe(true);
    expect(plan.assessment?.checks.find((c) => c.id === 'eligibility')?.result).toBe('passed');
    expect(plan.assessment?.requiresHumanApproval).toBe(true);
    expect(planStagingEligibilityRepair({ ...input, nowIso: '2026-12-18T11:00:00.000Z' }).assessment?.observationFresh).toBe(false);
    expect(planStagingEligibilityRepair({ ...input, raw: { ...raw, contentHashSha256: 'different' } }).entry.action).toBe('skipped');
    expect(planStagingEligibilityRepair({ ...input, raw: { ...raw, rawDescription: 'a'.repeat(6000) } }).entry.reason).toContain('truncated');
    expect(planStagingEligibilityRepair({ ...input, source: null }).entry.action).toBe('skipped');

    // Legacy durable records may predate the enrichment-status field entirely.
    // Full, exact raw detail must be repairable without inventing a complete marker.
    const legacy = { ...item, enrichmentStatus: undefined,
      proposedOpportunity: { ...item.proposedOpportunity, enrichmentStatus: undefined } };
    const legacyPlan = planStagingEligibilityRepair({ ...input, item: legacy, previous: null });
    expect(legacyPlan.entry.action).toBe('repair');
    expect(legacyPlan.next?.proposedOpportunity.eligibleDegrees).toEqual([]);
    expect(legacyPlan.next?.enrichmentStatus).toBeUndefined();
    expect(legacyPlan.next?.proposedOpportunity.enrichmentStatus).toBeUndefined();
    expect(legacyPlan.assessment?.checks.find((c) => c.id === 'availability')?.result).toBe('unknown');
    const explicitStub = { ...legacy, enrichmentStatus: 'incomplete_title_summary_only' as const,
      proposedOpportunity: { ...legacy.proposedOpportunity, enrichmentStatus: 'complete' as const } };
    expect(planStagingEligibilityRepair({ ...input, item: explicitStub }).entry.reason).toContain('Title-only');
    const shortLegacy = planStagingEligibilityRepair({ ...input, item: legacy,
      raw: { ...raw, rawDescription: 'Operations Analyst - 2 to 4 years.' } });
    expect(shortLegacy.entry.reason).toContain('insufficient raw detail');
    expect(planStagingEligibilityRepair({ ...input, item: legacy,
      raw: { ...raw, minimalSnippetText: raw.rawDescription } }).entry.reason).toContain('insufficient raw detail');
    expect(planStagingEligibilityRepair({ ...input, item: { ...legacy,
      proposedOpportunity: { ...legacy.proposedOpportunity, summary: 'Description requires curator extraction. Please see the official page.' } } }).entry.reason).toContain('enrichment');
    expect(planStagingEligibilityRepair({ ...input, item: legacy,
      raw: { ...raw, rawDescription: 'a'.repeat(6000) } }).entry.reason).toContain('truncated');
    const longComplete = { ...raw, rawDescription: 'Responsibilities include processing operational reports. '.repeat(140) +
      raw.rawDescription, noticeCaptureComplete: true };
    expect(planStagingEligibilityRepair({ ...input, item: legacy, raw: longComplete, previous: null }).entry.action).toBe('repair');
    const truncated = { ...longComplete, noticeCaptureComplete: false };
    expect(planStagingEligibilityRepair({ ...input, item: legacy, raw: truncated, previous: null }).entry.reason).toContain('truncated');
    const incompleteAssessment = assessStagingItemOnServer({
      stagingItem: legacy, rawRecord: truncated, sourceRecord: source,
      canonicalOpportunity: null, publishedOpportunities: [], nowIso: input.nowIso,
    }, actor);
    expect(incompleteAssessment.checks.find((c) => c.id === 'summary')?.result).toBe('failed');
    const closed = { ...previous, checks: previous.checks.map((c) => c.id === 'availability'
      ? { ...c, result: 'failed' as const, reason: 'Observed availability: closed' } : c) };
    expect(planStagingEligibilityRepair({ ...input, previous: closed }).entry.reason).toContain('Closed');

    const material = { ...item, proposalKind: 'material_change_proposal' as const, targetOpportunityId: 'opp_existing' };
    const canonical = { ...item.proposedOpportunity, id: 'opp_existing', status: 'published',
      eligibleDegrees: [], minExperienceMonths: 12 } as OpportunityRecord;
    const materialPlan = planStagingEligibilityRepair({ ...input, item: material, canonical, previous: null });
    expect(materialPlan.entry.action).toBe('replace_material_proposal');
    expect(materialPlan.next?.id).not.toBe(material.id);
    expect(materialPlan.next?.materialChanges.some((change) => change.field === 'experience')).toBe(true);
    const unchanged = planStagingEligibilityRepair({ ...input, item: material,
      canonical: { ...canonical, minExperienceMonths: 24 }, previous: null });
    expect(unchanged.entry.action).toBe('supersede_no_changes');
    expect(unchanged.next).toBeNull();
  });

  it('repair preview and apply use the authoritative raw record and an optimistic fingerprint, with no public or canonical writes', async () => {
    const base = makeStagingItem('stg_repair_transaction');
    const item = makeStagingItem(base.id, {
      proposedOpportunity: {
        ...base.proposedOpportunity, title: 'Operations Analyst', category: 'Jobs',
        classification: 'Job', eligibleDegrees: ['B.Tech / B.E.'], eligibleStages: [], eligibleBatches: [],
        minExperienceMonths: 24, maxExperienceMonths: 48,
        experienceRequirementStatus: 'explicit_range',
        summary: 'You will be responsible for business operations and reporting, coordinating workflows and improving service. EXPERIENCE - 2 to 4 years.',
      },
    });
    const raw = makeRawRecord(item.id, item.sourceId, {
      rawTitle: item.proposedOpportunity.title, rawCategoryHint: 'Jobs',
      rawDescription: item.proposedOpportunity.summary, rawEligibilityText: '',
      rawLocationText: 'Bengaluru, India', extractionValidationStatus: 'valid',
      lastSeenAt: '2026-12-16T06:30:00.000Z',
    });
    const source = makeSource(item.sourceId);
    const stPath = FIRESTORE_INGESTION_STAGING_COLLECTION + '/' + item.id;
    const rawPath = FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION + '/' + raw.ingestionIdentityId;
    const { db, store } = createMockFirestore([
      [stPath, item as unknown as Record<string, unknown>],
      [rawPath, raw as unknown as Record<string, unknown>],
      [FIRESTORE_SOURCES_COLLECTION + '/' + source.id, source as unknown as Record<string, unknown>],
    ]);
    const opts = { db, ids: [item.id], nowIso: '2026-12-16T11:00:00.000Z' };
    const snapshot = structuredClone(store);
    const preview = await runStagingEligibilityRepairServer(makeSuperAdminIdentity(), { ...opts, mode: 'dry_run' });
    expect(preview.entries[0].action).toBe('repair');
    expect(store).toEqual(snapshot);
    const expectedPlans = parseStagingEligibilityRepairPreview(preview);
    const bad = await runStagingEligibilityRepairServer(makeSuperAdminIdentity(), { ...opts, mode: 'apply',
      expectedPlans: new Map([[item.id, 'invalid']]) });
    expect(bad.entries[0].action).toBe('skipped');
    expect(store).toEqual(snapshot);
    const result = await runStagingEligibilityRepairServer(makeSuperAdminIdentity(), { ...opts, mode: 'apply', expectedPlans });
    expect(result.entries[0].applied).toBe(true);
    expect(result.externalHttpRequests).toBe(0);
    expect(result.autoPublishedCount).toBe(0);
    const next = store.get(stPath) as unknown as DurableIngestionStagingItem;
    expect(next.status).toBe('pending_review');
    expect(next.proposedOpportunity.eligibleDegrees).toEqual([]);
    expect(store.get(rawPath)).toEqual(snapshot.get(rawPath));
    expect([...store.keys()].filter((k) => k.startsWith('adminAuditLogs/'))).toHaveLength(1);
    expect([...store.keys()].filter((k) => k.startsWith('opportunities/') || k.startsWith('publicOpportunities/'))).toHaveLength(0);
    expect([...store.keys()].filter((k) => k.includes('/revisions/v'))).toHaveLength(1);
    expect(parseCatalogueCliArgs(['repair-staging-eligibility', '--ids=' + item.id]).operation).toBe('repair-staging-eligibility');
  });

  it('2. Category policy & material change audit protect Virtual experiences, programs, and block unsupported material eligibility restrictions', () => {
    const virtualPolicy = getCategoryMetadataPolicy('Virtual experiences', {
      hasExplicitUnspecifiedOpenPolicy: true,
      hasUndisclosedCompensation: true,
    });
    expect(virtualPolicy.isNonEmploymentTrack).toBe(true);
    expect(virtualPolicy.optionalCriteria).toContain('compensation');
    expect(virtualPolicy.optionalCriteria).toContain('deadline');

    const meeshoMaterialAudit = auditMaterialEligibilityProposal({
      proposalKind: 'material_change_proposal',
      canonicalDegrees: [],
      canonicalStages: [],
      canonicalBatches: [],
      canonicalMaxExperienceMonths: null,
      proposedDegrees: ['B.Tech / B.E.'],
      proposedStages: ['Final Year'],
      proposedBatches: [2026],
      proposedMaxExperienceMonths: 12,
      rawEvidenceText:
        'Trainee Recruitment Coordinator open to graduates with strong communication skills.',
    });
    expect(meeshoMaterialAudit.hasUnsupportedRestriction).toBe(true);
    expect(meeshoMaterialAudit.addedDegrees).toContain('B.Tech / B.E.');
    expect(meeshoMaterialAudit.conflictReasons.length).toBeGreaterThan(0);

    const offlineCoreCheck = assessEvidence({
      sourceId: 'src_1',
      externalId: 'job_1',
      revision: 'rev-1',
      sourceApproved: true,
      nowMs: Date.parse('2026-12-16T10:00:00.000Z'),
      maxAgeMs: 24 * 60 * 60 * 1000,
      optionalCriteria: ['compensation', 'deadline'],
      findings: {
        identity: { result: 'passed', reason: 'Exact job ID matches', evidenceRefs: ['https://example.com/1'] },
        source: { result: 'passed', reason: 'Approved source', evidenceRefs: ['source:src_1'] },
        application_url: { result: 'passed', reason: 'Direct job page', evidenceRefs: ['https://example.com/1'] },
        deadline: { result: 'not_applicable', reason: 'Category optional deadline policy', evidenceRefs: ['policy'] },
        eligibility: { result: 'passed', reason: 'Matches text', evidenceRefs: ['snippet'] },
        summary: { result: 'passed', reason: 'Complete JD', evidenceRefs: ['snippet'] },
        compensation: { result: 'not_applicable', reason: 'Undisclosed compensation policy', evidenceRefs: ['policy'] },
        duplicate: { result: 'passed', reason: 'Unique posting', evidenceRefs: ['index'] },
        metadata: { result: 'passed', reason: 'Valid metadata', evidenceRefs: ['hash'] },
      },
      observation: {
        sourceId: 'src_1',
        externalId: 'job_1',
        observedAt: '2026-12-16T09:00:00.000Z',
        evidenceRef: 'https://example.com/1',
        state: 'open',
      },
    });
    expect(offlineCoreCheck.readiness).toBe('ready_for_human_review');
    expect(offlineCoreCheck.requiresHumanApproval).toBe(true);
  });

  it('3. Server adapter separates captured vs live timestamps, works 100% offline with 0 HTTP fetches, and blocks unapproved sources', () => {
    const item = makeStagingItem('stg_offline_01');
    const raw = makeRawRecord('stg_offline_01', item.sourceId);
    const source = makeSource(item.sourceId);

    const offline = assessStagingItemOnServer(
      {
        stagingItem: item,
        rawRecord: raw,
        canonicalOpportunity: null,
        sourceRecord: source,
        publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      },
      { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' }
    );
    expect(offline.checks).toHaveLength(VERIFICATION_CRITERIA_ORDER.length);
    expect(offline.verificationMode).toBe('offline_cached');
    expect(offline.evidenceCapturedAt).toBe('2026-12-16T06:30:00.000Z');
    expect(offline.verifiedAt).toBeNull();
    expect(offline.freshnessStatus).toBe('captured_only');
    expect(offline.readiness).toBe('needs_evidence');
    expect(offline.requiresHumanApproval).toBe(true);

    const unapprovedSource = makeSource(item.sourceId, {
      permissionStatus: 'prohibited_or_unverified',
      lifecycleState: 'Draft',
      verificationStatus: 'pending_verification',
    });
    const blocked = assessStagingItemOnServer(
      {
        stagingItem: item,
        rawRecord: raw,
        canonicalOpportunity: null,
        sourceRecord: unapprovedSource,
        publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      },
      { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' }
    );
    expect(blocked.readiness).toBe('blocked');
    expect(blocked.blockingConflicts.some((c) => /Source authority/i.test(c))).toBe(true);
    const sourceCheck = blocked.checks.find((c) => c.id === 'source');
    expect(sourceCheck?.reason).toContain('pending_verification');
    expect(sourceCheck?.reason).toContain('Draft');
    expect(sourceCheck?.reason).toContain('prohibited_or_unverified');
    expect(sourceCheck?.evidenceRefs).toContain(`source:${item.sourceId}`);

    const opp: OpportunityRecord = {
      id: 'opp_pub_01',
      slug: 'sarvam-intern-01',
      title: 'Software Engineer Intern - Applied AI',
      organization: 'Sarvam AI',
      category: 'Internships',
      classification: 'Internship',
      summary: item.proposedOpportunity.summary,
      location: 'Bengaluru, India',
      workMode: 'On-site',
      compensation: 'Rs 60,000 / month',
      compensationType: 'Stipend',
      deadline: '2027-03-31',
      deadlineType: 'Officially announced',
      deadlineExactAt: '2027-03-31T23:59:59+05:30',
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      sourceType: 'Official source',
      sourceName: 'Sarvam AI Greenhouse Careers',
      lastChecked: '2026-12-16',
      lastVerifiedAt: '2026-12-16T09:00:00.000Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: 'uid-owner',
      lifecycleState: 'published',
    };

    const oppCheck = assessOpportunityOnServer(
      {
        opportunity: opp,
        sourceRecord: source,
        publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      },
      { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' }
    );
    expect(oppCheck.targetKind).toBe('opportunity');
    // A past verification timestamp alone cannot prove current eligibility without
    // primary supporting text. The canonical record must fail closed.
    expect(oppCheck.readiness).toBe('needs_evidence');
    expect(oppCheck.checks.find((c) => c.id === 'eligibility')?.result).toBe('unknown');
    // Cached canonical lastVerifiedAt is not an exact live observation.
    expect(oppCheck.observationFresh).toBe(false);
  });

  it('4. Live ATS batch groups Greenhouse/Lever/Ashby boards (<= 1 fetch per board), detects soft closures, handles 429/timeouts without closing, and updates /evidenceVerificationAssessments revisions cleanly without touching /opportunities', async () => {
    const src = makeSource('src_gh_sarvam', { allowedPaths: ['/v1/boards/sarvam/jobs'] });
    const stg1 = makeStagingItem('stg_gh_1', {
      connectorType: 'greenhouse_job_board',
      sourceId: src.id,
      externalRecordId: '4051001',
      canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      proposedOpportunity: {
        ...makeStagingItem('stg_gh_1').proposedOpportunity,
        officialUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
        applicationUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
      },
    });
    const stg2 = makeStagingItem('stg_gh_2', {
      sourceId: src.id,
      externalRecordId: '4051002',
      canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051002',
      proposedOpportunity: {
        ...makeStagingItem('stg_gh_2').proposedOpportunity,
        title: 'Closed Legacy Intern Posting',
        officialUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051002',
        applicationUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051002',
      },
    });
    const raw1 = makeRawRecord('stg_gh_1', src.id, {
      extractionValidationStatus: 'valid',
      externalRecordId: '4051001',
      canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
    });
    const raw2 = makeRawRecord('stg_gh_2', src.id, {
      externalRecordId: '4051002',
      canonicalUrl: 'https://job-boards.greenhouse.io/sarvam/jobs/4051002',
      rawTitle: 'Closed Legacy Intern Posting',
    });

    const { db, store } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${src.id}`, src as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg1.id}`, stg1 as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg2.id}`, stg2 as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw1.ingestionIdentityId}`, raw1 as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw2.ingestionIdentityId}`, raw2 as unknown as Record<string, unknown>],
    ]);

    let boardFetchCount = 0;
    const mockFetcher = async (url: string) => {
      if (url.includes('boards-api.greenhouse.io')) {
        boardFetchCount += 1;
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: url,
          bodyText: JSON.stringify({
            jobs: [
              {
                id: 4051001,
                title: 'Software Engineer Intern - Applied AI',
                absolute_url: 'https://job-boards.greenhouse.io/sarvam/jobs/4051001',
                content: '<p>Apply by 2027-03-31. Open to B.Tech / B.E. 2027 batch.</p>',
                location: { name: 'Bengaluru, India' },
                updated_at: '2026-12-16T09:00:00Z',
              },
              {
                id: 4051002,
                title: 'Closed Legacy Intern Posting',
                absolute_url: 'https://job-boards.greenhouse.io/sarvam/jobs/4051002',
                content: '<p>This role is no longer accepting applications.</p>',
                location: { name: 'Bengaluru, India' },
                updated_at: '2026-12-16T09:00:00Z',
              },
            ],
          }),
          headers: {},
          accessRestrictionDetected: false,
        };
      }
      return {
        ok: false,
        statusCode: 429,
        initialUrl: url,
        finalUrl: url,
        bodyText: '',
        headers: {},
        accessRestrictionDetected: true,
        accessRestrictionReason: 'Rate limited',
      };
    };

    const identity = makeSuperAdminIdentity();
    const firstBatch = await runEvidenceAssessmentBatchServer(identity, {
      db,
      stagingIds: [stg1.id, stg2.id],
      verifyLive: true,
      authorizeLiveVerification: true,
      mode: 'apply',
      persist: true,
      nowIso: '2026-12-16T10:30:00.000Z',
      fetcher: mockFetcher,
    });

    expect(boardFetchCount).toBe(1);
    expect(firstBatch.persistedCount).toBe(2);

    const a1 = firstBatch.assessments.find((a) => a.targetId === stg1.id)!;
    const a2 = firstBatch.assessments.find((a) => a.targetId === stg2.id)!;
    expect(a1.readiness).toBe('ready_for_human_review');
    expect(a1.freshnessStatus).toBe('fresh');
    expect(a1.version).toBe(1);
    expect(a1.evidenceCapturedAt).toBe('2026-12-16T06:30:00.000Z');
    expect(a1.verifiedAt).toBe('2026-12-16T10:30:00.000Z');

    const gateActor = { uid: identity.uid, email: identity.email! };
    const gateInput = {
      stagingItem: stg1, rawRecord: raw1, sourceRecord: src, canonicalOpportunity: null,
      publishedOpportunities: [], previousAssessment: a1, nowIso: '2026-12-16T10:31:00.000Z',
    };
    const gate = evaluateAtsPublicationGate(gateInput, gateActor);
    expect(gate.allowed).toBe(true);
    expect(gate.token).toMatch(/^[a-f0-9]{64}$/);
    expect(evaluateAtsPublicationGate({ ...gateInput, nowIso: '2026-12-17T10:31:00.000Z' }, gateActor).allowed).toBe(false);
    expect(evaluateAtsPublicationGate({ ...gateInput, previousAssessment: null }, gateActor).allowed).toBe(false);
    expect(evaluateAtsPublicationGate({ ...gateInput, previousAssessment: a2 }, gateActor).allowed).toBe(false);
    expect(evaluateAtsPublicationGate({ ...gateInput, rawRecord: { ...raw1, contentHashSha256: 'changed' } }, gateActor).allowed).toBe(false);
    expect(evaluateAtsPublicationGate({ ...gateInput, stagingItem: { ...stg1, updatedAt: '2026-12-16T10:31:00.000Z' } }, gateActor).allowed).toBe(false);
    expect(evaluateAtsPublicationGate({ ...gateInput, sourceRecord: { ...src, permissionStatus: 'prohibited_or_unverified' } }, gateActor).allowed).toBe(false);
    const reportArgs = {
      pendingOpportunities: [], pendingStagingItems: [stg1], publishedOpportunities: [],
      referenceNowIso: gateInput.nowIso,
    };
    const readyReport = buildBulkReviewReport({ ...reportArgs, atsPublicationGatesById: { [stg1.id]: gate } });
    expect(readyReport.items[0].atsPublicationGate).toBe('passed');
    expect(readyReport.approvalManifestTemplate.entries[0].atsEvidenceToken).toBe(gate.token);
    expect(readyReport.approvalManifestTemplate.entries[0].approved).toBe(false);
    expect(readyReport.approvalManifestTemplate.entries[0].verificationNotes).toBe('');
    const heldReport = buildBulkReviewReport({ ...reportArgs, atsPublicationGatesById: {} });
    expect(heldReport.items[0].atsPublicationGate).toBe('held');
    expect(heldReport.items[0].reviewStatus).not.toBe('ready_for_approval');


    expect(a2.readiness).toBe('blocked');
    const availCheck2 = a2.checks.find((c) => c.id === 'availability');
    expect(availCheck2?.result).toBe('failed');

    // Run v2 to confirm versioned revisions & zero mutation of /opportunities
    const secondBatch = await runEvidenceAssessmentBatchServer(identity, {
      db,
      stagingIds: [stg1.id],
      verifyLive: true,
      authorizeLiveVerification: true,
      mode: 'apply',
      persist: true,
      nowIso: '2026-12-16T11:00:00.000Z',
      fetcher: mockFetcher,
    });
    expect(secondBatch.assessments[0].version).toBe(2);

    const rev1Snap = store.get(
      `${FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION}/${buildEvidenceAssessmentDocId('staging_item', stg1.id)}/revisions/v1`
    );
    expect(rev1Snap).toBeDefined();
    expect(Array.from(store.keys()).some((k) => k.startsWith('opportunities/'))).toBe(false);

    // Rate-limit / timeout resilience: must resolve to unavailable/unknown, never failed/closed
    const resilientBatch = await runEvidenceAssessmentBatchServer(identity, {
      db,
      stagingIds: [stg1.id],
      verifyLive: true,
      authorizeLiveVerification: true,
      mode: 'dry_run',
      persist: false,
      nowIso: '2026-12-16T11:05:00.000Z',
      fetcher: async () => ({
        ok: false,
        statusCode: 429,
        initialUrl: stg1.canonicalUrl,
        finalUrl: stg1.canonicalUrl,
        bodyText: '',
        headers: {},
        accessRestrictionDetected: true,
        accessRestrictionReason: 'HTTP 429 Too Many Requests',
      }),
    });
    const availResilient = resilientBatch.assessments[0].checks.find((c) => c.id === 'availability');
    expect(['unavailable', 'unknown']).toContain(availResilient?.result);
    expect(availResilient?.reason).toContain('HTTP 429 Too Many Requests');
    expect(resilientBatch.assessments[0].readiness).toBe('needs_evidence');

    // Boards between 2 and 4 MiB fit the existing secure transport cap and
    // should be parsed once, not retried or treated as empty/closed.
    let largeBoardFetchCount = 0;
    const largeBoardBatch = await runEvidenceAssessmentBatchServer(identity, {
      db, stagingIds: [stg1.id, stg2.id], verifyLive: true, authorizeLiveVerification: true,
      mode: 'dry_run', persist: false, nowIso: '2026-12-16T11:05:00.000Z',
      fetcher: async (url) => {
        largeBoardFetchCount += 1;
        const response = await mockFetcher(url);
        const board = JSON.parse(response.bodyText);
        return { ...response, bodyText: JSON.stringify({ ...board, extra: 'x'.repeat(3 * 1024 * 1024) }) };
      },
    });
    expect(largeBoardFetchCount).toBe(1);
    expect(largeBoardBatch.assessments.find((a) => a.targetId === stg1.id)?.checks.find((c) => c.id === 'availability')?.result).toBe('passed');
    expect(largeBoardBatch.assessments.find((a) => a.targetId === stg2.id)?.checks.find((c) => c.id === 'availability')?.result).toBe('failed');

    // A decompression-capped shared board falls back once per exact ID, using
    // the same approved source and global request budget. Wrong IDs cannot
    // produce fresh observations merely because the response is HTTP 200.
    const fallbackUrls: string[] = [];
    const overflowBatch = await runEvidenceAssessmentBatchServer(identity, {
      db, stagingIds: [stg1.id, stg2.id], verifyLive: true, authorizeLiveVerification: true,
      mode: 'dry_run', persist: false, nowIso: '2026-12-16T11:05:00.000Z', maxHttpRequests: 3,
      fetcher: async (url, opts) => {
        fallbackUrls.push(url);
        expect(opts?.approvedSource?.id).toBe(src.id);
        if (url.includes('?content=true')) {
          throw new SecureExternalFetchError('DECOMPRESSION_LIMIT_EXCEEDED', 'Board exceeded cap', url);
        }
        expect(opts?.maxResponseBytes).toBe(512 * 1024);
        return {
          ok: true, statusCode: 200, initialUrl: url, finalUrl: url, headers: {},
          bodyText: JSON.stringify({ id: url.endsWith('/4051001') ? 4051001 : 9999999,
            title: 'Software Engineer Intern - Applied AI', content: '<p>We are accepting applications.</p>' }),
        };
      },
    });
    expect(fallbackUrls.filter((url) => url.includes('?content=true'))).toHaveLength(1);
    expect(fallbackUrls).toHaveLength(3);
    const recovered = overflowBatch.assessments.find((a) => a.targetId === stg1.id)!;
    expect(recovered.checks.find((c) => c.id === 'availability')?.result).toBe('passed');
    expect(recovered.checks.find((c) => c.id === 'availability')?.evidenceRefs[0]).toContain('/jobs/4051001');
    expect(recovered.observationFresh).toBe(true);
    const wrong = overflowBatch.assessments.find((a) => a.targetId === stg2.id)!;
    expect(wrong.checks.find((c) => c.id === 'availability')?.result).toBe('unavailable');
    expect(wrong.checks.find((c) => c.id === 'availability')?.reason).toContain('missing the requested posting identity');
    expect(wrong.observationFresh).toBe(false);

    const loaded = await loadEvidenceAssessmentsByTargets(
      [{ targetKind: 'staging_item', targetId: stg1.id }],
      { db }
    );
    expect(loaded[stg1.id]?.version).toBe(2);
    const recent = await listRecentEvidenceAssessments({ db, limit: 10 });
    expect(recent.length).toBeGreaterThanOrEqual(2);
  });

  it('ATS governance validates the exact approved API board, not the outbound listing path', async () => {
    const id = '8b4517b2-b038-4f57-b7ef-d2cc8ee588f7';
    const listing = `https://jobs.lever.co/fampay/${id}`;
    const src = makeSource('src-ats-lever-fampay', {
      name: 'FamPay Official Careers',
      officialWebsiteUrl: 'https://fampay.in/careers',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/fampay?mode=json',
      canonicalDomain: 'api.lever.co',
      allowedDomains: ['fampay.in', 'api.lever.co', 'jobs.lever.co'],
      allowedPaths: ['/v0/postings/fampay'],
    });
    const original = makeStagingItem('fam-qa', { sourceId: src.id });
    const item = {
      ...original,
      canonicalUrl: listing,
      externalRecordId: `lever:fampay:${id}`,
      proposedOpportunity: {
        ...original.proposedOpportunity,
        officialUrl: listing,
        applicationUrl: `${listing}/apply`,
        sourceName: src.name,
      },
    };
    const raw = makeRawRecord(item.id, src.id);
    const build = (sourceRecord: SourceRegistryRecord | null, stagingItem = item, rawRecord = raw) =>
      assessStagingItemOnServer({
        stagingItem, rawRecord, sourceRecord, canonicalOpportunity: null, publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      }, { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' });
    expect(build(src).checks.find((check) => check.id === 'source')?.result).toBe('passed');
    expect(build(null).checks.find((check) => check.id === 'source')?.reason).toContain('missing from /sources');
    expect(build({ ...src, allowedDomains: ['fampay.in', 'api.lever.co'] }).checks.find((check) => check.id === 'source')?.result).toBe('failed');
    const wrongBoard = {
      ...item,
      canonicalUrl: listing.replace('/fampay/', '/another-company/'),
      proposedOpportunity: {
        ...item.proposedOpportunity,
        officialUrl: listing.replace('/fampay/', '/another-company/'),
        applicationUrl: listing.replace('/fampay/', '/another-company/'),
      },
    };
    expect(build(src, wrongBoard).checks.find((check) => check.id === 'source')?.reason).toContain('does not match registered source endpoint');
    expect(build(src, { ...item, sourcePermissionStatus: 'prohibited_or_unverified' }).checks.find((check) => check.id === 'source')?.reason).toContain('recapture');
    const { db } = createMockFirestore([]);
    let fetchCount = 0;
    const run = (source: SourceRegistryRecord) => runEvidenceAssessmentBatchServer(makeSuperAdminIdentity(), {
      db,
      preloadedStagingItems: [item],
      preloadedRawRecords: [raw],
      preloadedSources: [source],
      preloadedOpportunities: [],
      verifyLive: true,
      authorizeLiveVerification: true,
      mode: 'dry_run',
      persist: false,
      nowIso: '2026-12-16T10:30:00.000Z',
      fetcher: async (url, opts) => {
        fetchCount += 1;
        expect(url).toBe('https://api.lever.co/v0/postings/fampay?mode=json');
        expect(opts?.approvedSource?.id).toBe(src.id);
        return { ok: true, statusCode: 200, initialUrl: url, finalUrl: url, bodyText: '{"error":"partial response"}', headers: {} };
      },
    });
    const denied = await run({ ...src, lifecycleState: 'Draft', verificationStatus: 'pending_verification' });
    expect(fetchCount).toBe(0);
    expect(denied.assessments[0].readiness).toBe('blocked');
    expect(denied.assessments[0].verifiedAt).toBeNull();
    expect(denied.assessments[0].observationFresh).toBe(false);
    const allowed = await run(src);
    expect(fetchCount).toBe(1);
    expect(allowed.assessments[0].checks.find((check) => check.id === 'source')?.result).toBe('passed');
    const unavailable = allowed.assessments[0].checks.find((check) => check.id === 'availability');
    expect(['unavailable', 'unknown']).toContain(unavailable?.result);
    expect(unavailable?.reason).toContain('malformed or incomplete');
    expect(allowed.assessments[0].verifiedAt).toBeNull();
    expect(allowed.assessments[0].observationFresh).toBe(false);
  });

  it('looks up all requested sources by exact ID even when the registry is larger than a list page', async () => {
    const sources = Array.from({ length: 16 }, (_, index) => makeSource(`src_exact_${index}`));
    const items = sources.map((source, index) => makeStagingItem(`stg_exact_${index}`, { sourceId: source.id }));
    const rawRecords = items.map((item) => makeRawRecord(item.id, item.sourceId));
    const unrelated = Array.from({ length: 351 }, (_, index) => makeSource(`unused_${index}`));
    const { db } = createMockFirestore([...unrelated, ...sources].map((source): [string, Record<string, unknown>] =>
      [`${FIRESTORE_SOURCES_COLLECTION}/${source.id}`, source as unknown as Record<string, unknown>]));
    const batch = await runEvidenceAssessmentBatchServer(makeSuperAdminIdentity(), {
      db, preloadedStagingItems: items, preloadedRawRecords: rawRecords, preloadedOpportunities: [],
      verifyLive: false, mode: 'dry_run', persist: false, maxRecords: 16, nowIso: '2026-12-16T10:00:00.000Z',
    });
    expect(batch.assessments).toHaveLength(16);
    expect(batch.assessments.every((assessment) => assessment.checks.find((check) => check.id === 'source')?.result === 'passed')).toBe(true);
  });

  it('does not treat a legacy Greenhouse placeholder as full employer notice evidence', () => {
    const item = makeStagingItem('stub');
    item.proposedOpportunity.summary = 'Software Engineer at Sarvam AI. Official Greenhouse job board listing; review full role requirements on the employer application page.';
    const raw = makeRawRecord(item.id, item.sourceId, { rawDescription: '' });
    const assessed = assessStagingItemOnServer({
      stagingItem: item, rawRecord: raw, sourceRecord: makeSource(item.sourceId),
      canonicalOpportunity: null, publishedOpportunities: [], nowIso: '2026-12-16T10:00:00.000Z',
    }, { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' });
    expect(assessed.checks.find((check) => check.id === 'summary')?.result).toBe('failed');
    expect(assessed.readiness).toBe('blocked');
  });

  it('5. Enforces RBAC, rejects client-injected payloads & unconfirmed live verify, handles optimistic concurrency 409, and powers Moderation/Ingestion GET+POST + CSV + CLI', async () => {
    const src = makeSource('src_gh_sarvam');
    const stg = makeStagingItem('stg_api_01', { sourceId: src.id });
    const raw = makeRawRecord('stg_api_01', src.id);
    const { db } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${src.id}`, src as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg.id}`, stg as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw.ingestionIdentityId}`, raw as unknown as Record<string, unknown>],
    ]);

    setFirebaseAdminOverridesForTesting({ firestore: db });

    const roleRecord = (uid: string, role: 'viewer' | 'super_admin'): DurableAdminRoleRecord => ({
      uid,
      email: role === 'viewer' ? 'viewer@maukaloop.org' : 'sharshitsingh007@gmail.com',
      displayName: role === 'viewer' ? 'Viewer' : 'Owner',
      role,
      status: 'active',
      permissions: getPermissionsForAdminRole(role),
      source: 'in_memory_test',
      provisionedVia: 'legacy_migration',
      assignedByUid: 'uid-owner',
      assignedByEmail: 'sharshitsingh007@gmail.com',
      assignedAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    const roleRepo = createInMemoryAdminRoleRepositoryForTesting([
      roleRecord('uid-viewer', 'viewer'),
      roleRecord('uid-owner', 'super_admin'),
    ]);
    setAdminRoleRegistryOverrideForTesting(roleRepo);

    const makeProviderTestJwt = (uid: string) => {
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({
        sub: uid, iss: 'https://securetoken.google.com/maukaloop',
        iat: 1760000000, exp: 1890000000,
      })).toString('base64url');
      // The signature is intentionally not cryptographically valid. Authentication
      // must come exclusively from the mock Firebase Admin SDK verifier below.
      return `${header}.${payload}.isolated_test_provider_signature`;
    };
    const testViewerToken = makeProviderTestJwt('uid-viewer');
    const testAdminToken = makeProviderTestJwt('uid-owner');
    // Non-moderator viewer denied (403)
    setRequestAuthOverridesForTesting({
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-viewer',
          email: 'viewer@maukaloop.org',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_890_000_000,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });
    const viewerPostRes = await postModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testViewerToken}` },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          stagingId: stg.id,
          verifyLive: false,
        }),
      })
    );
    expect(viewerPostRes.status).toBe(403);

    // Super Admin requests: reject injectedPayload (400), reject unconfirmed live verify (403), reject stale lock (409)
    setRequestAuthOverridesForTesting({
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-owner',
          email: 'sharshitsingh007@gmail.com',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_890_000_000,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });

    const injectedRes = await postModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testAdminToken}` },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          stagingId: stg.id,
          injectedPayload: { readiness: 'ready_for_human_review' },
        }),
      })
    );
    expect(injectedRes.status).toBe(400);

    const unconfirmedLiveRes = await postIngestionRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/ingestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testAdminToken}` },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          stagingId: stg.id,
          verifyLive: true,
          authorizeLiveVerification: false,
        }),
      })
    );
    expect(unconfirmedLiveRes.status).toBe(403);

    const conflictRes = await postModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testAdminToken}` },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          stagingId: stg.id,
          verifyLive: false,
          persist: true,
          expectedUpdatedAt: '1999-01-01T00:00:00.000Z',
        }),
      })
    );
    expect(conflictRes.status).toBe(409);

    // Valid server-authoritative offline persist (ignores untrusted client readiness/findings)
    const okPostRes = await postModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testAdminToken}` },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          stagingId: stg.id,
          verifyLive: false,
          persist: true,
          expectedUpdatedAt: stg.updatedAt,
          readiness: 'ready_for_human_review',
        }),
      })
    );
    expect(okPostRes.status).toBe(200);
    const okJson = await okPostRes.json();
    expect(okJson.data.assessments[0].readiness).toBe('needs_evidence');
    expect(okJson.data.persistedCount).toBe(1);

    // GET moderation inbox hydrates evidenceAssessmentByStagingId + verificationSummary
    const inboxRes = await getModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation?include=inbox', {
        headers: { Authorization: `Bearer ${testAdminToken}` },
      })
    );
    expect(inboxRes.status).toBe(200);
    const inboxJson = await inboxRes.json();
    expect(inboxJson.data.inbox.evidenceAssessmentByStagingId[stg.id].targetId).toBe(stg.id);
    expect(inboxJson.data.inbox.verificationSummary.needsEvidence).toBeGreaterThanOrEqual(1);

    // GET ingestion mode=durable also hydrates assessments
    const durableRes = await getIngestionRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/ingestion?mode=durable', {
        headers: { Authorization: `Bearer ${testAdminToken}` },
      })
    );
    expect(durableRes.status).toBe(200);
    const durableJson = await durableRes.json();
    expect(durableJson.data.evidenceAssessmentByStagingId[stg.id]).toBeDefined();

    // CSV export includes new evidence columns
    const assessment = okJson.data.assessments[0];
    const bulkReport = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: [stg],
      publishedOpportunities: [],
      evidenceAssessmentsByTargetId: { [stg.id]: assessment },
      referenceNowIso: '2026-12-16T10:00:00.000Z',
    });
    const csv = formatBulkReviewReportAsCsv(bulkReport);
    expect(csv).toContain('verificationReadiness');
    expect(csv).toContain('needs_evidence');

    const assessmentCsv = formatEvidenceAssessmentsAsCsv([assessment]);
    expect(assessmentCsv).toContain('evidenceCapturedAt');
    expect(assessmentCsv).toContain(stg.id);

    // CLI argument parsing for assess-evidence
    const cliArgs = parseCatalogueCliArgs([
      'assess-evidence',
      '--scope=pending',
      '--batch-size=10',
      '--max-requests=20',
      '--out=reports/ev.json',
      '--csv-out=reports/ev.csv',
    ]);
    expect(cliArgs.operation).toBe('assess-evidence');
    expect(cliArgs.batchSize).toBe(10);
    expect(cliArgs.maxRequests).toBe(20);
    expect(cliArgs.apply).toBe(false);
    expect(cliArgs.verifyLive).toBe(false);

    // Freshness check helper
    const freshness = evaluateAssessmentFreshness({
      assessedAt: assessment.assessedAt,
      verifiedAt: '2026-12-15T00:00:00.000Z',
      nowMs: Date.parse('2026-12-16T10:00:00.000Z'),
    });
    expect(freshness.status).toBe('stale');

    const summary = summarizeEvidenceAssessments([assessment]);
    expect(summary.needsEvidence).toBe(1);

    const qp = buildUnifiedStagingQueryParams({
      status: 'pending_review',
      verificationReadiness: 'needs_evidence',
    });
    expect(qp.get('verificationReadiness')).toBe('needs_evidence');
  });

  it('6. UI renders 10-point automated evidence verification separately from quality score and never pre-fills manual verification inputs', () => {
    const src = makeSource('src_gh_sarvam');
    const stg = makeStagingItem('stg_ui_01', { sourceId: src.id });
    const raw = makeRawRecord('stg_ui_01', src.id);
    const assessment = assessStagingItemOnServer(
      {
        stagingItem: stg,
        rawRecord: raw,
        canonicalOpportunity: null,
        sourceRecord: src,
        publishedOpportunities: [],
        nowIso: '2026-12-16T10:00:00.000Z',
      },
      { uid: 'uid-owner', email: 'sharshitsingh007@gmail.com' }
    );

    const queueHtml = renderToStaticMarkup(
      React.createElement(AdminSourceStagingQueue, {
        stagingItems: [stg],
        rawRecordsByIdentity: { [raw.ingestionIdentityId]: raw },
        rawRecordsAvailable: true,
        assessmentsByStagingId: { [stg.id]: assessment },
        canModerate: true,
        canPublish: true,
        busyStagingId: null,
        onAssessEvidence: async () => true,
        onResolveStagingItem: async () => true,
      })
    );

    expect(queueHtml).toContain('Automated Evidence Verification (10-Point Audit, Human Approval Required)');
    expect(queueHtml).toContain(formatVerificationReadinessLabel(assessment.readiness));
    expect(queueHtml).toContain(formatFreshnessStatusLabel(assessment.freshnessStatus));
    expect(queueHtml).toContain('91/100');
    expect(queueHtml).toContain('Assess offline');
    expect(queueHtml).toContain('Verify live source');

    const inspectorHtml = renderToStaticMarkup(
      React.createElement(AdminModerationStagingInspector, {
        actor: makeActor(),
        item: stg,
        rawRecord: raw,
        rawRecordsAvailable: true,
        evidenceAssessment: assessment,
        isSubmitting: false,
        onSubmitDecision: async () => {},
      })
    );

    expect(inspectorHtml).toContain('Automated Evidence Verification (10-Point Audit)');
    expect(inspectorHtml).toContain('Assessed separately from quality score (91)');
    expect(inspectorHtml).toContain(formatEvidenceCriterionResultLabel('unknown'));

    // Ensure manual human verification inputs start blank inside source components
    const queueSrc = readFileSync(resolve(ROOT, 'components/AdminSourceStagingQueue.tsx'), 'utf8');
    expect(queueSrc).toContain("verificationStatus: ''");
    expect(queueSrc).toContain("verificationMethod: ''");
    expect(queueSrc).toContain("verificationNotes: ''");

    // Verify no em dash / en dash in new UI strings of edited panels
    const uiHelperSrc = readFileSync(resolve(ROOT, 'lib/admin/moderation-staging-ui.ts'), 'utf8');
    const panelSrc = readFileSync(resolve(ROOT, 'components/AdminUnifiedStagingPanel.tsx'), 'utf8');
    const inspSrc = readFileSync(
      resolve(ROOT, 'components/AdminModerationEntityInspectors.tsx'),
      'utf8'
    );
    expect(uiHelperSrc).not.toMatch(/[—–]/);
    expect(panelSrc).not.toMatch(/[—–]/);
    expect(inspSrc).not.toMatch(/[—–]/);
  });
});

describe('Offline stale material proposal supersession', () => {
  const fixtures = () => {
    const old = makeStagingItem('chg_old', {
      proposalKind: 'material_change_proposal', targetOpportunityId: 'opp_canonical',
      contentHashSha256: 'a'.repeat(64),
    });
    const raw = makeRawRecord(old.id, old.sourceId, {
      extractionValidationStatus: 'valid', contentHashSha256: 'b'.repeat(64),
    });
    const replacement = { ...old, id: 'chg_current', contentHashSha256: raw.contentHashSha256 };
    return { old, raw, replacement };
  };

  it('only plans a unique exact pending material replacement with valid current raw', () => {
    const { old, raw, replacement } = fixtures();
    const plan = (siblings: DurableIngestionStagingItem[]) => planStaleProposalSupersession(old, raw, siblings);
    expect(plan([old, replacement]).replacementId).toBe(replacement.id);
    expect(plan([old]).action).toBe('skipped');
    expect(plan([replacement, { ...replacement, id: 'chg_second' }]).action).toBe('skipped');
    for (const changed of [
      { ...replacement, status: 'superseded' as const },
      { ...replacement, sourceId: 'other' },
      { ...replacement, externalRecordId: 'other' },
      { ...replacement, targetOpportunityId: 'other' },
      { ...replacement, ingestionIdentityId: 'other' },
      { ...replacement, proposalKind: 'closure_detected_proposal' as const },
      { ...replacement, contentHashSha256: 'c'.repeat(64) },
      { ...replacement, validation: { ...replacement.validation, schemaValid: false } },
    ]) expect(plan([changed]).action).toBe('skipped');
    expect(planStaleProposalSupersession(old, null, [replacement]).action).toBe('skipped');
    expect(planStaleProposalSupersession(old, { ...raw, sourceId: 'other' }, [replacement]).action).toBe('skipped');
    expect(planStaleProposalSupersession(replacement, raw, [replacement]).action).toBe('skipped');
    expect(planStaleProposalSupersession({ ...old, proposalKind: 'new_discovery' }, raw, [replacement]).action).toBe('skipped');
    expect(planStaleProposalSupersession({ ...old, proposalKind: 'closure_detected_proposal' }, raw, [replacement]).action).toBe('skipped');
  });

  it('dry-runs, rejects a stale lease, and writes only superseded status and audit with exact preview', async () => {
    const { old, raw, replacement } = fixtures();
    const oldPath = FIRESTORE_INGESTION_STAGING_COLLECTION + '/' + old.id;
    const nextPath = FIRESTORE_INGESTION_STAGING_COLLECTION + '/' + replacement.id;
    const rawPath = FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION + '/' + raw.ingestionIdentityId;
    const evidencePath = FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION + '/test-stale-evidence';
    const { db, store } = createMockFirestore([
      [oldPath, old as unknown as Record<string, unknown>],
      [nextPath, replacement as unknown as Record<string, unknown>],
      [rawPath, raw as unknown as Record<string, unknown>],
      [evidencePath, { version: 4 }],
      ['opportunities/opp_canonical', { status: 'published' }],
      ['publicOpportunities/opp_canonical', { status: 'published' }],
    ]);
    const before = structuredClone(store);
    const opts = { db, ids: [old.id], nowIso: '2026-12-18T18:00:00.000Z' };
    const actor = makeSuperAdminIdentity();
    const preview = await runStaleProposalSupersessionServer(actor, { ...opts, mode: 'dry_run' });
    expect(preview.entries[0].action).toBe('supersede');
    expect(store).toEqual(before);
    const expectedPlans = parseStaleProposalPreview(preview);
    store.set(nextPath, { ...before.get(nextPath)!, updatedAt: '2026-12-18T18:01:00.000Z' });
    const changed = structuredClone(store);
    const rejected = await runStaleProposalSupersessionServer(actor, { ...opts, mode: 'apply', expectedPlans });
    expect(rejected.entries[0].applied).toBe(false);
    expect(store).toEqual(changed);
    store.set(nextPath, before.get(nextPath)!);
    const result = await runStaleProposalSupersessionServer(actor, { ...opts, mode: 'apply', expectedPlans });
    expect(result.entries[0].applied).toBe(true);
    expect(store.get(oldPath)?.status).toBe('superseded');
    expect(store.get(oldPath)?.contentHashSha256).toBe(old.contentHashSha256);
    expect(store.get(oldPath)?.proposedOpportunity).toEqual(old.proposedOpportunity);
    for (const [key, value] of before) if (key !== oldPath) expect(store.get(key)).toEqual(value);
    expect([...store.keys()].filter((key) => key.startsWith('adminAuditLogs/'))).toHaveLength(1);
    expect(result.autoPublishedCount).toBe(0);
    expect(result.externalHttpRequests).toBe(0);
    const repeated = await runStaleProposalSupersessionServer(actor, { ...opts, mode: 'apply', expectedPlans });
    expect(repeated.entries[0].applied).toBe(false);
    expect(parseCatalogueCliArgs(['supersede-stale-proposals', '--ids=' + old.id]).operation).toBe('supersede-stale-proposals');
  });
});

describe('Selected staging owner-review evidence export', () => {
  it('includes only explicit pending IDs, full raw notice and staged metadata, fails closed on raw revision mismatch', () => {
    const item = makeStagingItem('selected_packet');
    const other = makeStagingItem('other_packet');
    const raw = makeRawRecord(item.id, item.sourceId, {
      ingestionIdentityId: item.ingestionIdentityId,
      externalRecordId: item.externalRecordId,
      contentHashSha256: item.contentHashSha256,
      rawDescription: 'Full role description with hybrid work, degree requirements and experience.',
      extractionValidationStatus: 'valid',
    });
    const params = { ids: [item.id], staging: [item, other], rawRecords: [raw],
      canonical: [], nowIso: '2026-12-19T12:00:00.000Z' };
    const packet = buildSelectedStagingReviewPacket(params);
    expect(packet.readOnly).toBe(true);
    expect(packet.total).toBe(1);
    expect(packet.entries[0].id).toBe(item.id);
    expect(packet.entries[0].proposedOpportunity.workMode).toBe(item.proposedOpportunity.workMode);
    expect(packet.entries[0].capturedNotice?.description).toBe(raw.rawDescription);
    expect(packet.entries[0].rawRevisionStatus).toBe('matches_current_raw');
    const stale = buildSelectedStagingReviewPacket({ ...params, rawRecords: [{ ...raw, contentHashSha256: 'new_hash' }] });
    expect(stale.entries[0].rawRevisionStatus).toBe('stale_raw_revision');
    expect(stale.entries[0].capturedNotice).toBeNull();
    expect(() => buildSelectedStagingReviewPacket({ ...params, ids: ['missing'] })).toThrow();
    expect(() => buildSelectedStagingReviewPacket({ ...params, staging: [{ ...item, status: 'superseded' }] })).toThrow();
    expect(() => buildSelectedStagingReviewPacket({ ...params, ids: [] })).toThrow();
    expect(() => buildSelectedStagingReviewPacket({ ...params, ids: Array.from({ length: 26 }, (_, i) => 'id_' + i) })).toThrow();
    const cli = parseCatalogueCliArgs(['inspect-staging', '--ids=' + item.id, '--out=packet.json']);
    expect(cli.ids).toEqual([item.id]);
    expect(cli.out).toBe('packet.json');
    expect(cli.apply).toBe(false);
  });
});


describe('Bounded exact-vacancy ATS recovery', () => {
  const item = makeStagingItem('stg_recovery', {
    connectorType: 'greenhouse_job_board', externalRecordId: 'greenhouse:sarvam:4051001',
  });
  const raw = makeRawRecord(item.id, item.sourceId, {
    externalRecordId: item.externalRecordId,
    noticeCaptureComplete: false,
  });

  it('selects incomplete current notices but not stale, closed or unrelated records', () => {
    expect(classifyAtsRecoveryCandidate(item, raw)).toBe('Explicit incomplete notice capture');
    expect(classifyAtsRecoveryCandidate(item, { ...raw, contentHashSha256: 'other' })).toBeNull();
    expect(classifyAtsRecoveryCandidate(item, { ...raw, sourceId: 'another_source' })).toBeNull();
    expect(classifyAtsRecoveryCandidate({ ...item, proposalKind: 'closure_detected_proposal' }, raw)).toBeNull();
    expect(classifyAtsRecoveryCandidate({ ...item, status: 'approved_published' }, raw)).toBeNull();
    expect(classifyAtsRecoveryCandidate({ ...item, proposedOpportunity: { ...item.proposedOpportunity, availabilityStatus: 'closed_window' } }, raw)).toBeNull();
    expect(classifyAtsRecoveryCandidate(item, { ...raw, noticeCaptureComplete: true })).toBeNull();
    expect(classifyAtsRecoveryCandidate(item, { ...raw, noticeCaptureComplete: undefined, rawDescription: 'a'.repeat(6000) })).toContain('Legacy');
    expect(classifyAtsRecoveryCandidate(item, { ...raw, rawDescription: 'a'.repeat(ATS_NOTICE_CAPTURE_MAX_CHARS) })).toBeNull();
  });

  const row = (sourceId: string, id: number): AtsRecoveryTarget => ({
    id: sourceId + '-' + id, sourceId, externalRecordId: 'greenhouse:' + sourceId + ':' + id,
    title: 'Engineer', reason: 'Incomplete',
  });
  const nowMs = Date.parse('2026-12-19T15:00:00Z');
  const checkpoint = (sourceId: string, overrides: Partial<DurableIngestionCheckpoint> = {}): DurableIngestionCheckpoint => ({
    sourceId, lastRunId: null, lastCursor: null, lastEtag: null, lastModifiedHeader: null,
    lastPublishedMarker: null, lastRecordHash: null, consecutiveFailures: 0,
    retryAfterIso: null, lastErrorCode: null, lastErrorSummary: null,
    lastSuccessAt: null, updatedAt: new Date(nowMs).toISOString(), ...overrides,
  });

  it('caps target and source counts, deduplicates exact postings, rotates deferred keys', () => {
    const candidates = ['a', 'b', 'c', 'd', 'e'].flatMap(source => [1, 2, 3, 4, 5].map(id => row(source, id)));
    const result = selectAtsRecoveryTargets([candidates[0], ...candidates], new Map(), { nowMs, maxTargets: 200, maxSources: 200 });
    expect(result.length).toBe(12);
    expect(new Set(result.map(target => target.id)).size).toBe(12);
    expect(new Set(result.map(target => target.sourceId)).size).toBe(4);
    const rotated = selectAtsRecoveryTargets(candidates, new Map([
      ['a', checkpoint('a', { atsRecovery: { lastAttemptAt: new Date(nowMs - 600000).toISOString(), afterExternalId: 'greenhouse:a:3' } })],
    ]), { nowMs, maxSources: 4 });
    expect(rotated.some(target => target.sourceId === 'a')).toBe(false);
    const aOnly = selectAtsRecoveryTargets(candidates.filter(target => target.sourceId === 'a'), new Map([
      ['a', checkpoint('a', { atsRecovery: { lastAttemptAt: new Date(nowMs - 600000).toISOString(), afterExternalId: 'greenhouse:a:3' } })],
    ]), { nowMs });
    expect(aOnly.map(target => target.id)).toEqual(['a-4', 'a-5', 'a-1']);
  });

  it('honors source cooldown, backoff, daily budget and per-source cap', () => {
    const candidates = ['a', 'b', 'c', 'd', 'e'].flatMap(source => [1, 2, 3].map(id => row(source, id)));
    const result = selectAtsRecoveryTargets(candidates, new Map([
      ['a', checkpoint('a', { retryAfterIso: new Date(nowMs + 60000).toISOString() })],
      ['b', checkpoint('b', { atsRecovery: { lastAttemptAt: new Date(nowMs - 60000).toISOString(), afterExternalId: 'greenhouse:b:1' } })],
      ['c', checkpoint('c', { dailyRequestDateUtc: '2026-12-19', dailyRequestCount: 60 })],
      ['d', checkpoint('d', { circuitBreakerOpenUntilIso: new Date(nowMs + 60000).toISOString() })],
    ]), { nowMs, sourceRecordCaps: new Map([['e', 1]]) });
    expect(result.map(target => target.id)).toEqual(['e-1']);
    expect(parseCatalogueCliArgs(['recover-incomplete-ats', '--max-records=3']).operation).toBe('recover-incomplete-ats');
  });
});


describe('Automatic pending ATS evidence refresh', () => {
  const nowMs = Date.parse('2026-12-19T15:00:00Z');
  const stage = makeStagingItem('stg_refresh', {
    connectorType: 'greenhouse_job_board', externalRecordId: 'greenhouse:sarvam:4051001',
  });
  const raw = makeRawRecord(stage.id, stage.sourceId, {
    externalRecordId: stage.externalRecordId, noticeCaptureComplete: true,
  });
  const prior = (overrides: Partial<PersistedVerificationAssessment> = {}) => ({
    targetKind: 'staging_item', targetId: stage.id, sourceId: stage.sourceId,
    inputRevision: computeStagingInputRevision(stage, raw), schemaVersion: EVIDENCE_VERIFICATION_SCHEMA_VERSION,
    assessedAt: new Date(nowMs - 3600000).toISOString(), verifiedAt: null, freshnessStatus: 'captured_only',
    observationFresh: false, verificationMode: 'offline_cached',
    checks: VERIFICATION_CRITERIA_ORDER.map(id => ({
      id, mandatory: true, result: id === 'availability' ? 'unknown' : 'passed', evidenceRefs: ['raw'],
    })), blockingConflicts: [], ...overrides,
  }) as PersistedVerificationAssessment;

  it('requires current raw identity and a current offline pass before spending live HTTP', () => {
    expect(classifyPendingAtsEvidence(stage, raw, undefined, nowMs)).toBe('offline_due');
    expect(classifyPendingAtsEvidence(stage, { ...raw, contentHashSha256: 'changed' }, prior(), nowMs)).toBe('raw_revision_hold');
    expect(classifyPendingAtsEvidence(stage, raw, prior({ inputRevision: 'old' }), nowMs)).toBe('offline_due');
    expect(classifyPendingAtsEvidence(stage, raw, prior(), nowMs)).toBe('live_due');
    const blocked = prior();
    blocked.checks = blocked.checks.map(check => check.id === 'eligibility' ? { ...check, result: 'unknown' } : check);
    expect(classifyPendingAtsEvidence(stage, raw, blocked, nowMs)).toBe('non_availability_hold');
    const closed = prior();
    closed.checks = closed.checks.map(check => check.id === 'availability' ? { ...check, result: 'failed' } : check);
    expect(classifyPendingAtsEvidence(stage, raw, closed, nowMs)).toBe('availability_or_deadline_hold');
    expect(classifyPendingAtsEvidence(stage, raw, prior({ assessedAt: '2026-12-17T15:00:00Z' }), nowMs)).toBe('offline_due');
    expect(classifyPendingAtsEvidence(stage, raw, prior({ checks: [] }), nowMs)).toBe('offline_due');
  });

  it('preserves fresh passes and cools down recently attempted unavailable evidence', () => {
    const passed = prior({ observationFresh: true, freshnessStatus: 'fresh', expiresAt: '2026-12-20T15:00:00Z' });
    passed.checks = passed.checks.map(check => check.id === 'availability' ? { ...check, result: 'passed' } : check);
    expect(classifyPendingAtsEvidence(stage, raw, passed, nowMs)).toBe('fresh');
    expect(classifyPendingAtsEvidence(stage, raw, { ...passed, expiresAt: '2026-12-19T14:00:00Z' }, nowMs)).toBe('live_due');
    const unavailable = prior({ verificationMode: 'live_revalidated' });
    unavailable.checks = unavailable.checks.map(check => check.id === 'availability' ? { ...check, result: 'unavailable' } : check);
    expect(classifyPendingAtsEvidence(stage, raw, unavailable, nowMs)).toBe('live_retry_cooldown');
  });

  it('bounds and fairly distributes live work while avoiding recently accessed sources and duplicate vacancies', () => {
    const rows: AtsRefreshRow[] = ['a', 'b', 'c', 'd', 'e'].flatMap(sourceId =>
      [1, 2, 3, 4, 5].map(id => ({
        id: sourceId + id, title: 'Engineer', sourceId, externalRecordId: 'greenhouse:' + sourceId + ':' + id,
        disposition: 'live_due' as const, lastAssessedAt: null, lastLiveAt: null,
      })));
    const selected = selectPendingAtsEvidence([rows[0], ...rows], { verifyLive: true, nowMs, maxTargets: 100, maxSources: 100 });
    expect(selected).toHaveLength(12);
    expect(new Set(selected.map(row => row.id)).size).toBe(12);
    expect(new Set(selected.map(row => row.sourceId)).size).toBe(4);
    const cooled = selectPendingAtsEvidence(rows.map(row => row.id === 'a1'
      ? { ...row, disposition: 'fresh', lastLiveAt: new Date(nowMs - 1000).toISOString() } : row),
      { verifyLive: true, nowMs });
    expect(cooled.some(row => row.sourceId === 'a')).toBe(false);
    expect(selectPendingAtsEvidence(rows, { verifyLive: false, nowMs })).toHaveLength(0);
  });

  it('fails closed before network when a planned revision changed', async () => {
    let requests = 0;
    await expect(runEvidenceAssessmentBatchServer(makeSuperAdminIdentity(), {
      preloadedStagingItems: [stage], preloadedRawRecords: [raw], preloadedSources: [], preloadedOpportunities: [],
      db: null, stagingIds: [stage.id], maxRecords: 1,
      expectedPendingStagingRevisions: { [stage.id]: 'stale-revision' },
      verifyLive: true, authorizeLiveVerification: true, mode: 'dry_run', nowIso: new Date(nowMs).toISOString(),
      fetcher: async () => { requests += 1; throw new Error('Unexpected network'); },
    })).rejects.toThrow('A planned pending staging revision changed');
    expect(requests).toBe(0);
  });

  it('is read-only even for live preview and never approves or publishes', async () => {
    const { db, store } = createMockFirestore([
      [FIRESTORE_INGESTION_STAGING_COLLECTION + '/' + stage.id, stage as unknown as Record<string, unknown>],
      [FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION + '/' + raw.ingestionIdentityId, raw as unknown as Record<string, unknown>],
      [FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION + '/' + buildEvidenceAssessmentDocId('staging_item', stage.id), prior() as unknown as Record<string, unknown>],
    ]);
    const before = JSON.stringify([...store]);
    const preview = await runPendingAtsEvidenceRefresh(makeSuperAdminIdentity(), { db, nowMs, verifyLive: true, mode: 'dry_run' });
    expect(preview.selectedCount).toBe(1);
    expect(preview.httpRequestsExecuted).toBe(0);
    expect(preview.persistedCount).toBe(0);
    expect(preview.autoPublishedCount).toBe(0);
    expect(JSON.stringify([...store])).toBe(before);
    expect(parseCatalogueCliArgs(['refresh-pending-ats', '--verify-live']).operation).toBe('refresh-pending-ats');
  });

  it('previews local maintenance from current evidence without scheduler secret, writes or external requests', async () => {
    const { runOwnerCatalogueMaintenance } = await import('@/lib/ingestion/scheduled-catalogue-maintenance');
    const { db, store } = createMockFirestore([
      [FIRESTORE_INGESTION_STAGING_COLLECTION + '/' + stage.id, stage as unknown as Record<string, unknown>],
      [FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION + '/' + raw.ingestionIdentityId, raw as unknown as Record<string, unknown>],
      [FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION + '/' + buildEvidenceAssessmentDocId('staging_item', stage.id), prior() as unknown as Record<string, unknown>],
    ]);
    const actor = { ...makeSuperAdminIdentity(), roleStorageAvailable: true };
    const options = { db, nowMs, phase: 'live' as const, windowKey: '2026-12-19T15' };
    const before = JSON.stringify([...store]);
    const result = await runOwnerCatalogueMaintenance(actor, options);
    expect(result.mode).toBe('dry_run');
    expect(result.selectedIds).toEqual([stage.id]);
    expect(result.httpRequests).toBe(0);
    expect(result.persisted).toBe(0);
    expect(result.autoPublishedCount).toBe(0);
    expect(JSON.stringify([...store])).toBe(before);
    await expect(runOwnerCatalogueMaintenance(makeViewerIdentity(), options)).rejects.toThrow('Verified active owner required');
    await expect(runOwnerCatalogueMaintenance(makeSuperAdminIdentity(), options)).rejects.toThrow('Verified active owner required');
    await expect(runOwnerCatalogueMaintenance(actor, { ...options, mode: 'apply' })).rejects.toThrow('Explicit live verification authorization required');
    expect(JSON.stringify([...store])).toBe(before);
  });

  it('keeps all preview phases read-only and shares the hourly lease for an explicit owner apply', async () => {
    const { CATALOGUE_MAINTENANCE_PHASES, runOwnerCatalogueMaintenance } = await import('@/lib/ingestion/scheduled-catalogue-maintenance');
    const { db, store } = createMockFirestore();
    const actor = { ...makeSuperAdminIdentity(), roleStorageAvailable: true };
    for (const phase of CATALOGUE_MAINTENANCE_PHASES) {
      const preview = await runOwnerCatalogueMaintenance(actor, { db, nowMs, phase, windowKey: '2026-12-19T15' });
      expect(preview.httpRequests).toBe(0);
      expect(preview.selected).toBe(0);
      expect(preview.expired).toBe(0);
      expect(preview.persisted).toBe(0);
    }
    expect(store.size).toBe(0);
    const options = { db, nowMs, phase: 'offline' as const, windowKey: '2026-12-19T15', mode: 'apply' as const };
    const applied = await runOwnerCatalogueMaintenance(actor, options);
    expect(applied.alreadyCompleted).toBe(false);
    expect(applied.httpRequests).toBe(0);
    expect(applied.autoPublishedCount).toBe(0);
    const completed = JSON.stringify([...store]);
    expect(await runOwnerCatalogueMaintenance(actor, options)).toMatchObject({ alreadyCompleted: true, selected: 0 });
    expect(JSON.stringify([...store])).toBe(completed);
  });

  it('parses only supported local maintenance phases', () => {
    expect(parseCatalogueCliArgs(['maintain-local-catalogue']).maintenancePhase).toBe('all');
    expect(parseCatalogueCliArgs(['maintain-local-catalogue', '--phase=published_web']).maintenancePhase).toBe('published_web');
    expect(() => parseCatalogueCliArgs(['maintain-local-catalogue', '--phase=invalid'])).toThrow('Invalid maintenance phase');
  });
});


describe('hosted catalogue maintenance planning', () => {
  const opp = (overrides: Partial<OpportunityRecord> = {}) => ({
    id: 'opp-a', title: 'Junior Engineer', organization: 'Employer', status: 'published',
    primarySourceId: 'src-ats-gh-employer', officialUrl: 'https://job-boards.greenhouse.io/employer/jobs/123',
    deadline: 'Unspecified', deadlineType: 'Deadline unspecified', ...overrides,
  } as OpportunityRecord);

  it('creates recurring manual review tasks for unmonitored published notices without fetching or changing publication', async () => {
    const { runOwnerCatalogueMaintenance } = await import('@/lib/ingestion/scheduled-catalogue-maintenance');
    const { publishedManualReviewReason, publishedManualReviewTaskId, publishedManualReviewDue, publishedManualReviewUrl } =
      await import('@/lib/ingestion/published-official-availability');
    const nowIso = '2026-12-21T02:00:00Z';
    const nowMs = Date.parse(nowIso);
    const scholarship = opp({
      id: 'opp-nsp-example', title: 'Scholarship 2026-27', category: 'Scholarships',
      primarySourceId: 'src-nsp-gov-in',
      officialUrl: 'https://scholarships.gov.in/public/schemeGuidelines/example.pdf',
      deadline: '2026-12-31', deadlineType: 'Officially announced',
    });
    const research = opp({ id: 'opp-research', title: 'Research fellowship', category: 'Research',
      primarySourceId: undefined, officialUrl: 'https://www.jncasr.ac.in/announcements/applications-srfp-2027-opened' });
    expect(publishedManualReviewReason(scholarship, null, nowIso)).toContain('Registered source missing');
    expect(publishedManualReviewReason(research, null, nowIso)).toContain('No registered primary source');
    expect(publishedManualReviewReason(opp(), null, nowIso)).toBeNull();
    expect(publishedManualReviewReason({ ...scholarship, deadline: '2026-12-19' }, null, nowIso)).toBeNull();
    expect(publishedManualReviewUrl(scholarship)).toBe('https://scholarships.gov.in/All-Scholarships');
    expect(publishedManualReviewUrl(research)).toBe(research.officialUrl);
    expect(publishedManualReviewDue({ status: 'open_for_human_review' }, nowMs)).toBe(false);
    expect(publishedManualReviewDue({ status: 'resolved', resolvedAtIso: nowIso }, nowMs)).toBe(false);
    expect(publishedManualReviewDue({ status: 'resolved', resolvedAtIso: nowIso }, nowMs + 7 * 86400000)).toBe(true);
    const canonical = (listing: OpportunityRecord) => ({
      ...makeStagingItem('test').proposedOpportunity, ...listing,
      applicationUrl: listing.officialUrl, lastChecked: '2026-12-16T06:30:00Z',
      lastVerifiedAt: '2026-12-16T06:30:00Z', verificationStatus: 'officially_verified',
      deadlineExactAt: undefined, availabilityStatus: listing.deadlineType === 'Officially announced' ? 'official_fixed_deadline' : 'open_deadline_unspecified',
      applicationCycleType: 'unknown', revisionCount: 2,
    });
    const { db, store } = createMockFirestore([
      ['opportunities/' + scholarship.id, canonical(scholarship)],
      ['opportunities/' + research.id, canonical(research)],
      ['publicOpportunities/' + scholarship.id, { title: scholarship.title }],
    ]);
    const before = structuredClone(store.get('opportunities/' + scholarship.id));
    const actor = { ...makeSuperAdminIdentity(), roleStorageAvailable: true };
    const opts = { db, phase: 'published_web' as const, windowKey: '2026-12-21T02', nowMs, verifyLive: true };
    const preview = await runOwnerCatalogueMaintenance(actor, opts);
    expect(preview.manualReviewSelected).toBe(2);
    expect(preview.httpRequests).toBe(0);
    expect(store.size).toBe(3);
    const result = await runOwnerCatalogueMaintenance(actor, { ...opts, mode: 'apply' });
    expect(result.manualReviewTasks).toBe(2);
    expect(result.httpRequests).toBe(0);
    expect(result.autoPublishedCount).toBe(0);
    expect(store.get('opportunities/' + scholarship.id)).toEqual(before);
    expect(store.get('publicOpportunities/' + scholarship.id)).toEqual({ title: scholarship.title });
    const keys = [...store.keys()].filter(key => key.startsWith('moderationEscalationTasks/mod_manual_'));
    expect(keys).toHaveLength(2);
    const taskKey = keys.find(key => store.get(key)?.opportunityId === scholarship.id)!;
    expect(store.get(taskKey)?.reviewUrl).toBe('https://scholarships.gov.in/All-Scholarships');
    expect(store.get(taskKey)?.triggerType).toBe('SOURCE_POLICY_REVIEW_REQUIRED');
    expect(publishedManualReviewTaskId(scholarship)).toMatch(/^mod_manual_/);
    const next = await runOwnerCatalogueMaintenance(actor, { ...opts, windowKey: '2026-12-21T03', mode: 'apply' });
    expect(next.manualReviewTasks).toBe(0);
    store.set(taskKey, { ...store.get(taskKey)!, status: 'resolved', resolvedAtIso: nowIso });
    const recurring = await runOwnerCatalogueMaintenance(actor, { ...opts, windowKey: '2026-12-28T02', nowMs: nowMs + 7 * 86400000, mode: 'apply' });
    expect(recurring.manualReviewTasks).toBe(1);
    expect(store.get(taskKey)?.status).toBe('open_for_human_review');
    expect([...store.keys()].filter(key => key.startsWith('moderationEscalationTasks/mod_manual_'))).toHaveLength(2);
  });
  it('routes only exact known branded employer URLs to the registered Greenhouse API', async () => {
    const { resolveAtsApiEndpoint } = await import('@/lib/catalogue/evidence-revalidation');
    const { assessPublishedOpportunitySourceGovernance } = await import('@/lib/ingestion/evidence-assessment-service');
    const stripe = 'https://stripe.com/jobs/search?gh_jid=8447237';
    const rubrik = 'https://www.rubrik.com/company/careers/departments/job.8345283?gh_jid=8345283';
    expect(resolveAtsApiEndpoint({ officialUrl: stripe })?.apiUrl).toBe('https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8447237');
    expect(resolveAtsApiEndpoint({ officialUrl: rubrik })?.apiUrl).toBe('https://boards-api.greenhouse.io/v1/boards/rubrik/jobs/8345283');
    for (const officialUrl of [
      'https://other.example/jobs/search?gh_jid=8447237',
      'https://stripe.com/jobs/search',
      'https://stripe.com/jobs/search?gh_jid=8447237&gh_jid=123',
      'https://rubrik.com/company/careers/departments/job.8345283?gh_jid=123',
      'https://stripe.com.evil.example/jobs/search?gh_jid=8447237',
      'https://stripe.com/news?gh_jid=8447237',
    ]) expect(resolveAtsApiEndpoint({ officialUrl })).toBeNull();
    const source = makeSource('src-ats-gh-stripe', {
      officialWebsiteUrl: 'https://stripe.com/',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      allowedDomains: ['stripe.com', 'boards-api.greenhouse.io'],
      allowedPaths: ['/v1/boards/stripe/jobs'],
    });
    const listing = opp({ primarySourceId: source.id, officialUrl: stripe });
    expect(assessPublishedOpportunitySourceGovernance(listing, source).allowed).toBe(true);
    const mismatch = { ...listing, externalRecordId: 'greenhouse:stripe:123' };
    expect(assessPublishedOpportunitySourceGovernance(mismatch, source).allowed).toBe(false);
    expect(assessPublishedOpportunitySourceGovernance(listing, null).allowed).toBe(false);
    expect(assessPublishedOpportunitySourceGovernance(listing, { ...source, sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/other/jobs' }).allowed).toBe(false);
  });
  it('plans only missing known aliases with exact posting identity and approved replacement', async () => {
    const { planPublishedAtsSourceRepair, repairPublishedAtsSourceLinks } = await import('@/lib/ingestion/published-ats-source-repair');
    const now = '2026-12-20T15:00:00Z';
    const source = makeSource('src-ats-gh-celonis', {
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/celonis/jobs',
      allowedPaths: ['/v1/boards/celonis/jobs'],
    });
    const listing = opp({ primarySourceId: 'src-greenhouse-celonis', officialUrl: 'https://job-boards.greenhouse.io/celonis/jobs/7784391003?gh_jid=7784391003' });
    const plan = planPublishedAtsSourceRepair(listing, false, source, now);
    expect(plan?.action).toBe('repair');
    expect(plan?.newSourceId).toBe('src-ats-gh-celonis');
    expect(planPublishedAtsSourceRepair(listing, true, source, now)?.action).toBe('hold');
    expect(planPublishedAtsSourceRepair(listing, false, null, now)?.action).toBe('hold');
    expect(planPublishedAtsSourceRepair({ ...listing, officialUrl: 'https://job-boards.greenhouse.io/other/jobs/123' }, false, source, now)?.action).toBe('hold');
    expect(planPublishedAtsSourceRepair({ ...listing, officialUrl: 'https://job-boards.greenhouse.io/celonis/jobs/7784391003?gh_jid=123' }, false, source, now)?.action).toBe('hold');
    expect(planPublishedAtsSourceRepair({ ...listing, deadline: '2026-12-19' }, false, source, now)?.action).toBe('hold');
    expect(planPublishedAtsSourceRepair({ ...listing, primarySourceId: 'src-nsp-gov-in' }, false, source, now)).toBeNull();
    const { db, store } = createMockFirestore();
    const actor = { ...makeSuperAdminIdentity(), roleStorageAvailable: true };
    await expect(repairPublishedAtsSourceLinks(makeViewerIdentity(), { db, mode: 'dry_run' })).rejects.toThrow('Verified active owner required');
    await expect(repairPublishedAtsSourceLinks(actor, { db, mode: 'apply' })).rejects.toThrow('valid bounded dry-run');
    const report = await repairPublishedAtsSourceLinks(actor, { db, mode: 'dry_run', nowIso: now });
    expect(report.scanned).toBe(0);
    expect(report.externalHttpRequests).toBe(0);
    expect(report.publicProjectionWrites).toBe(0);
    expect(store.size).toBe(0);
    expect(parseCatalogueCliArgs(['repair-published-ats-sources']).operation).toBe('repair-published-ats-sources');
    const canonical = {
      ...makeStagingItem('test').proposedOpportunity,
      ...listing,
      applicationUrl: listing.officialUrl,
      lastChecked: '2026-12-16T06:30:00.000Z',
      lastVerifiedAt: '2026-12-16T06:30:00.000Z',
      verificationStatus: 'officially_verified',
      deadlineExactAt: undefined,
      availabilityStatus: 'open_deadline_unspecified',
      applicationCycleType: 'unknown',
      revisionCount: 2,
    };
    const project = createMockFirestore([
      ['opportunities/opp-a', canonical],
      ['sources/' + source.id, { ...source }],
      ['publicOpportunities/opp-a', { title: canonical.title }],
    ]);
    const preview = await repairPublishedAtsSourceLinks(actor, { db: project.db, mode: 'dry_run', nowIso: now });
    expect(preview.planned).toBe(1);
    expect(project.store.get('opportunities/opp-a')?.primarySourceId).toBe('src-greenhouse-celonis');
    const result = await repairPublishedAtsSourceLinks(actor, { db: project.db, mode: 'apply', preview, nowIso: now });
    expect(result.applied).toBe(1);
    expect(project.store.get('opportunities/opp-a')?.primarySourceId).toBe(source.id);
    expect(project.store.get('opportunities/opp-a')?.lastVerifiedAt).toBe(canonical.lastVerifiedAt);
    expect(project.store.get('opportunities/opp-a')?.revisionCount).toBe(3);
    expect(project.store.get('publicOpportunities/opp-a')).toEqual({ title: canonical.title });
    expect([...project.store.keys()].filter(key => key.startsWith('adminAuditLogs/'))).toHaveLength(1);
    const replay = await repairPublishedAtsSourceLinks(actor, { db: project.db, mode: 'apply', preview, nowIso: now });
    expect(replay.applied).toBe(0);
    expect(replay.conflicts).toHaveLength(1);

  });
  it('auto-expires only concrete announced closing dates, with the IST midnight boundary', () => {
    const fixed = opp({ deadline: '2026-12-20', deadlineType: 'Officially announced' });
    expect(hasElapsedKnownDeadline(fixed, '2026-12-20T18:29:59Z')).toBe(false);
    expect(hasElapsedKnownDeadline(fixed, '2026-12-20T18:30:00Z')).toBe(true);
    expect(hasElapsedKnownDeadline({ ...fixed, deadlineExactAt: '2026-12-20T17:00:00+05:30' }, '2026-12-20T11:30:00Z')).toBe(true);
    expect(hasElapsedKnownDeadline(opp(), '2026-12-21T00:00:00Z')).toBe(false);
    expect(hasElapsedKnownDeadline({ ...fixed, deadlineType: 'Rolling applications' }, '2026-12-21T00:00:00Z')).toBe(false);
    expect(hasElapsedKnownDeadline({ ...fixed, deadlineType: 'Historically estimated' }, '2026-12-21T00:00:00Z')).toBe(false);
    expect(hasElapsedKnownDeadline({ ...fixed, status: 'pending_review' }, '2026-12-21T00:00:00Z')).toBe(false);
  });
  it('prioritizes distinct reports without checking unregistered sources or repeatedly probing recent records', () => {
    const now = Date.parse('2026-12-20T15:00:00Z');
    const a = opp();
    const b = opp({ id: 'opp-b' });
    const c = opp({ id: 'opp-c', primarySourceId: undefined });
    const prior = { inputRevision: computeOpportunityInputRevision(b, null),
      verificationMode: 'live_revalidated', assessedAt: '2026-12-20T14:00:00Z' } as PersistedVerificationAssessment;
    const reports = new Map([['opp-b', { distinctReporters: 5 }]]);
    expect(selectPublishedAtsChecks([a,b,c], { 'opp-b': prior }, reports, now).map(row=>row.id)).toEqual(['opp-a']);
    expect(selectPublishedAtsChecks([a,b,c], {}, reports, now).map(row=>row.id)).toEqual(['opp-b','opp-a']);
  });
  it('explains unresolved canonical source linkage without assuming a vacancy is live', async () => {
    const { describePublishedMonitoring, auditPublishedMonitoring } = await import('@/lib/ingestion/scheduled-catalogue-maintenance');
    const nowIso = '2026-12-20T15:00:00Z';
    const missing = describePublishedMonitoring(opp(), null, undefined, undefined, nowIso);
    expect(missing.route).toBe('ats_api');
    expect(missing.policyAllowed).toBe(false);
    expect(missing.policyReasons.join(' ')).toContain('missing from /sources');
    expect(missing.lastAssessment).toBeNull();
    const unlinked = describePublishedMonitoring(opp({ primarySourceId: undefined }), null, undefined, undefined, nowIso);
    expect(unlinked.policyReasons.join(' ')).toContain('No registered primary source');
    const { db, store } = createMockFirestore();
    await expect(auditPublishedMonitoring(makeViewerIdentity(), db)).rejects.toThrow('Verified active owner required');
    const result = await auditPublishedMonitoring({ ...makeSuperAdminIdentity(), roleStorageAvailable: true }, db);
    expect(result.readOnly).toBe(true);
    expect(result.externalHttpRequests).toBe(0);
    expect(result.parsed).toBe(0);
    expect(store.size).toBe(0);
    expect(parseCatalogueCliArgs(['audit-published-monitoring']).operation).toBe('audit-published-monitoring');
  });
  it('does not let an unauthenticated caller use the scheduler action', async () => {
    const response = await postIngestionRoute(new NextRequest('https://example.com/api/v1/admin/ingestion', {
      method: 'POST', body: JSON.stringify({ action:'maintain_catalogue', maintenancePhase:'expiry', windowKey:'test' }),
      headers: { 'content-type':'application/json' },
    }));
    expect(response.status).toBe(403);
  });
});

describe('published official public notice monitoring', () => {
  const nowIso = '2026-12-20T15:00:00.000Z';
  const opp = {
    id: 'opp-web', title: 'Research Fellowship', organization: 'Institute', category: 'Fellowships',
    primarySourceId: 'src-web', officialUrl: 'https://example.org/notices/fellowship-2027',
    status: 'published', deadline: 'Unspecified', deadlineType: 'Deadline unspecified',
  } as OpportunityRecord;
  const source = makeSource('src-web', {
    name: 'Institute notices', canonicalDomain: 'example.org', officialWebsiteUrl: 'https://example.org/',
    sourceEndpointUrl: 'https://example.org/notices/fellowship-2027', allowedDomains: ['example.org'],
    allowedPaths: ['/notices/'], ingestionMethod: 'permitted_public_web_crawler',
    permissionStatus: 'robots_txt_permitted', robotsTxtStatus: 'permitted',
  });
  const response = (url: string, statusCode: number, bodyText = '', accessRestrictionDetected = false) =>
    ({ statusCode, bodyText, finalUrl: url, accessRestrictionDetected });

  it('never checks unapproved, generic, ATS, or out-of-scope notices', async () => {
    const { observePublishedOfficialWebNotice } = await import('@/lib/ingestion/published-official-availability');
    let requests = 0;
    for (const [row, src] of [
      [opp, null],
      [opp, { ...source, verificationStatus: 'pending_verification' }],
      [opp, { ...source, robotsTxtStatus: 'unverified' }],
      [{ ...opp, officialUrl: 'https://example.org/' }, source],
      [{ ...opp, officialUrl: 'https://example.org/other' }, source],
      [{ ...opp, officialUrl: 'https://job-boards.greenhouse.io/employer/jobs/12' }, source],
    ] as Array<[OpportunityRecord, SourceRegistryRecord | null]>) {
      const result = await observePublishedOfficialWebNotice(row, src, nowIso, async () => {
        requests++; throw new Error('Unexpected network');
      });
      expect(result.status).toBe('policy_hold');
    }
    expect(requests).toBe(0);
  });

  it('reports the actual policy hold reason, without weakening crawler permission checks', async () => {
    const { assessPublishedOfficialWebPolicy, observePublishedOfficialWebNotice } = await import('@/lib/ingestion/published-official-availability');
    expect(assessPublishedOfficialWebPolicy(opp, source, nowIso).allowed).toBe(true);
    const held = { ...source, ingestionMethod: 'official_api' as const };
    const policy = assessPublishedOfficialWebPolicy(opp, held, nowIso);
    expect(policy.allowed).toBe(false);
    expect(policy.reasons.join(' ')).toContain('official_api');
    const observed = await observePublishedOfficialWebNotice(opp, held, nowIso, async () => { throw new Error('Unexpected network'); });
    expect(observed.requests).toBe(0);
    expect(observed.reason).toContain('official_api');
  });

  it('requires current robots permission and refuses failed or disallowing policy', async () => {
    const { observePublishedOfficialWebNotice } = await import('@/lib/ingestion/published-official-availability');
    for (const [code, body] of [[200, 'User-agent: *\nDisallow: /notices/'], [403, ''], [404, ''], [200, '<html>error</html>']] as const) {
      const result = await observePublishedOfficialWebNotice(opp, source, nowIso, async (url, options) => {
        expect(url).toBe('https://example.org/robots.txt');
        expect(options.maxRedirects).toBe(0);
        return response(url, code, body);
      });
      expect(result.status).toBe('policy_hold');
      expect(result.requests).toBe(1);
    }
  });

  it('distinguishes missing notices from mere reachability and inconclusive errors', async () => {
    const { observePublishedOfficialWebNotice } = await import('@/lib/ingestion/published-official-availability');
    for (const [code, expected] of [[200, 'reachable_not_verified_open'], [404, 'missing_notice'], [410, 'missing_notice'], [403, 'unavailable'], [429, 'unavailable'], [503, 'unavailable']] as const) {
      const result = await observePublishedOfficialWebNotice(opp, source, nowIso, async (url, options) => {
        if (url.endsWith('/robots.txt')) return response(url, 200, 'User-agent: *\nAllow: /');
        expect(url).toBe(opp.officialUrl);
        expect(options.approvedSource).toEqual(source);
        expect(options.maxRedirects).toBe(0);
        return response(url, code);
      });
      expect(result.status).toBe(expected);
      expect(result.requests).toBe(2);
    }
    const protectedResult = await observePublishedOfficialWebNotice(opp, source, nowIso, async (url) =>
      url.endsWith('/robots.txt') ? response(url, 200, 'User-agent: *\nAllow: /') : response(url, 404, '', true));
    expect(protectedResult.status).toBe('unavailable');
  });

  it('prioritizes reports and current revisions without treating reports as closure', async () => {
    const { selectPublishedOfficialWebChecks, observePublishedOfficialWebNotice } = await import('@/lib/ingestion/published-official-availability');
    const b = { ...opp, id: 'opp-b' };
    const prior = await observePublishedOfficialWebNotice(b, null, nowIso);
    const reports = new Map([[b.id, { distinctReporters: 3 }]]);
    expect(selectPublishedOfficialWebChecks([opp, b], new Map(), reports, Date.parse(nowIso)).map(row => row.id)).toEqual([b.id, opp.id]);
    expect(selectPublishedOfficialWebChecks([opp, b], new Map([[b.id, prior]]), reports, Date.parse(nowIso)).map(row => row.id)).toEqual([opp.id]);
  });

  it('keeps all new scholarship and fellowship seeds unapproved and multi-notice indexes manual', async () => {
    const { MASTER_SOURCE_CANDIDATES } = await import('@/lib/ingestion/master-source-library');
    const ids = ['sch-inspire-dst', 'sch-reliance-ug', 'sch-inlaks-main', 'sch-inlaks-weidenfeld', 'research-anrf-calls', 'research-anrf-npdf', 'research-pmrf-guidelines', 'research-icssr-doctoral'];
    const candidates = MASTER_SOURCE_CANDIDATES.filter(candidate => ids.includes(candidate.id));
    expect(candidates).toHaveLength(ids.length);
    expect(candidates.every(candidate => candidate.permissionStatus === 'prohibited_or_unverified' && candidate.requiresEditorialReview)).toBe(true);
    expect(candidates.find(candidate => candidate.id === 'research-anrf-calls')?.automationEligible).toBe(false);
    expect(candidates.find(candidate => candidate.id === 'sch-inspire-dst')?.automationEligible).toBe(false);
  });
});
