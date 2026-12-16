import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import {
  globalSourceRegistry,
  SourceAcquisitionClassification,
  SourceAcquisitionMethod,
  SourceEndpointConfidence,
  SourceLifecycleState,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import {
  globalIngestionPipeline,
} from '@/lib/ingestion/ingestion-pipeline';
import { OpportunityCategory } from '@/lib/opportunities-data';
import { SourceConnectorConfig } from '@/lib/ingestion/connectors/connector-registry';
import {
  DurableIngestionStoreError,
  DurableSourceDocument,
  listIngestionCheckpointsFromFirestore,
  listSourcesFromFirestore,
  upsertSourceInFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import {
  onboardMasterCandidateDurableServer,
  onboardMasterCandidatesBatchDurableServer,
  previewMasterSourceBatchOnboardingServer,
  registerDurableSourceServer,
  transitionDurableSourceLifecycleServer,
  updateDurableSourceServer,
  verifyAndActivateDurableSourceServer,
} from '@/lib/ingestion/durable-source-governance';
import type { MasterSourceCandidateGroup } from '@/lib/ingestion/master-source-library';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_src');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const url = new URL(req.url);
  const mode = url.searchParams.get('mode');
  const lifecycleState = url.searchParams.get('lifecycleState') as SourceLifecycleState | null;
  const sourceCategory = url.searchParams.get('sourceCategory') as SourceTaxonomyCategorySlug | null;
  const ingestionMethod = url.searchParams.get('ingestionMethod') as SourceAcquisitionMethod | null;

  if (mode === 'durable') {
    try {
      const [firestoreSources, checkpoints] = await Promise.all([
        listSourcesFromFirestore({
          lifecycleState: lifecycleState || undefined,
          limit: 1000,
        }),
        listIngestionCheckpointsFromFirestore({ limit: 500 }),
      ]);
      const filtered = firestoreSources.filter((s) => {
        if (sourceCategory && s.sourceCategory !== sourceCategory) return false;
        if (ingestionMethod && s.ingestionMethod !== ingestionMethod) return false;
        return true;
      });
      return jsonSuccess(
        {
          mode: 'durable',
          taxonomyDefinitions: globalSourceRegistry.getTaxonomyDefinitions(),
          sources: filtered,
          checkpoints,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to load authoritative sources from Firestore.',
        { requestId }
      );
    }
  }

  const sources = globalSourceRegistry.listSources({
    lifecycleState: lifecycleState || undefined,
    sourceCategory: sourceCategory || undefined,
    ingestionMethod: ingestionMethod || undefined,
  });

  return jsonSuccess(
    {
      taxonomyDefinitions: globalSourceRegistry.getTaxonomyDefinitions(),
      sources,
      auditHistory: globalSourceRegistry.getAuditHistory(),
      operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_src_mut');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const parsed = await parseBoundedJsonBody<{
    action?:
      | 'register_source'
      | 'onboard_master_candidate'
      | 'preview_master_batch'
      | 'onboard_master_batch'
      | 'update_durable_source'
      | 'verify_and_activate_source'
      | 'transition_source_lifecycle'
      | 'update_connector_config'
      | 'upsert_durable_source';
    mode?: 'durable' | 'legacy';
    persistToFirestore?: boolean;
    candidateId?: string;
    candidateIds?: string[];
    onboardAllEligible?: boolean;
    deterministicSourceId?: string;
    masterCandidateId?: string | null;
    candidateGroup?: string | null;
    acquisitionClassification?: SourceAcquisitionClassification | null;
    endpointConfidence?: SourceEndpointConfidence | null;
    accessRestrictions?: string | null;
    durableSource?: DurableSourceDocument;
    sourceId?: string;
    name?: string;
    sourceCategory?: SourceTaxonomyCategorySlug;
    ingestionMethod?: SourceAcquisitionMethod;
    officialWebsiteUrl?: string;
    sourceEndpointUrl?: string;
    ownerOrganizationId?: string | null;
    allowedDomains?: string[];
    allowedPaths?: string[];
    countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
    opportunityCategoriesSupported?: OpportunityCategory[];
    educationLevelsSupported?: string[];
    permissionStatus?: SourcePermissionStatus;
    permissionBasis?: string;
    robotsTxtStatus?: SourceRegistryRecord['robotsTxtStatus'];
    termsNotes?: string;
    attributionRequirement?: string;
    evidenceUrls?: string[];
    pollingIntervalMinutes?: number;
    rateLimitPerMinute?: number;
    timeoutMs?: number;
    maxRecordsPerRun?: number;
    submitForVerificationImmediately?: boolean;
    verificationNotes?: string;
    targetState?: SourceLifecycleState;
    reason?: string;
    connectorConfig?: SourceConnectorConfig;
  }>(req, 64 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const actor = permCheck.identity;
  const actorEmail = actor.email || 'admin@eligibleiq.in';
  const governanceActor = {
    uid: actor.uid,
    email: actorEmail,
    adminRole: actor.adminRole,
  };
  const useDurable =
    parsed.data.mode === 'durable' || parsed.data.persistToFirestore === true;

  if (parsed.data.action === 'upsert_durable_source') {
    const src = parsed.data.durableSource;
    if (!src || !src.id || !src.name || !src.sourceEndpointUrl) {
      return jsonError(
        'VALIDATION_ERROR',
        'durableSource with id, name, and sourceEndpointUrl is required.',
        { requestId }
      );
    }
    if (src.lifecycleState === 'Active') {
      const gov = validateApprovedSourceForFetch(src, src.sourceEndpointUrl, {
        allowDegraded: false,
      });
      if (!gov.allowed) {
        return jsonError(
          'VALIDATION_ERROR',
          `Active source failed governance check: ${gov.reasons.join('; ')}`,
          { requestId }
        );
      }
    }
    try {
      const saved = await upsertSourceInFirestore(src);
      return jsonSuccess({ source: saved }, { requestId, cacheStatus: 'BYPASS' });
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to persist source in authoritative Firestore registry.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'update_durable_source') {
    const sourceId = String(parsed.data.sourceId || '').trim();
    if (!sourceId) {
      return jsonError('VALIDATION_ERROR', 'sourceId is required.', { requestId });
    }
    try {
      const result = await updateDurableSourceServer(governanceActor, {
        sourceId,
        name: parsed.data.name,
        sourceCategory: parsed.data.sourceCategory,
        ingestionMethod: parsed.data.ingestionMethod,
        officialWebsiteUrl: parsed.data.officialWebsiteUrl,
        sourceEndpointUrl: parsed.data.sourceEndpointUrl,
        ownerOrganizationId: parsed.data.ownerOrganizationId,
        allowedDomains: parsed.data.allowedDomains,
        allowedPaths: parsed.data.allowedPaths,
        countryOrRegionScope: parsed.data.countryOrRegionScope,
        opportunityCategoriesSupported: parsed.data.opportunityCategoriesSupported,
        educationLevelsSupported: parsed.data.educationLevelsSupported,
        permissionStatus: parsed.data.permissionStatus,
        permissionBasis: parsed.data.permissionBasis,
        robotsTxtStatus: parsed.data.robotsTxtStatus,
        termsNotes: parsed.data.termsNotes,
        attributionRequirement: parsed.data.attributionRequirement,
        evidenceUrls: parsed.data.evidenceUrls,
        pollingIntervalMinutes: parsed.data.pollingIntervalMinutes,
        rateLimitPerMinute: parsed.data.rateLimitPerMinute,
        timeoutMs: parsed.data.timeoutMs,
        maxRecordsPerRun: parsed.data.maxRecordsPerRun,
        connectorConfig: parsed.data.connectorConfig,
        reason: parsed.data.reason,
      });
      return jsonSuccess(
        {
          mode: 'durable',
          source: result.source,
          reverificationTriggered: result.reverificationTriggered,
          auditEventId: result.auditEventId,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to update authoritative source in Firestore.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'onboard_master_candidate') {
    const candidateId = String(parsed.data.candidateId || '').trim();
    if (!candidateId) {
      return jsonError('VALIDATION_ERROR', 'candidateId is required.', { requestId });
    }
    try {
      const result = await onboardMasterCandidateDurableServer(governanceActor, {
        candidateId,
        submitForVerificationImmediately: parsed.data.submitForVerificationImmediately,
      });
      return jsonSuccess(
        {
          mode: 'durable',
          created: result.created,
          alreadyRegistered: result.alreadyRegistered,
          preservedExisting: result.preservedExisting,
          matchBasis: result.matchBasis,
          source: result.source,
          auditEventId: result.auditEventId,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to onboard Master Library candidate into Firestore.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'preview_master_batch') {
    try {
      const preview = await previewMasterSourceBatchOnboardingServer({
        candidateIds: parsed.data.candidateIds,
        candidateGroup: (parsed.data.candidateGroup || undefined) as
          | MasterSourceCandidateGroup
          | 'all'
          | undefined,
        onboardAllEligible: parsed.data.onboardAllEligible,
        submitForVerificationImmediately: parsed.data.submitForVerificationImmediately,
      });
      return jsonSuccess(
        { mode: 'durable', preview },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to preview Master Library batch onboarding.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'onboard_master_batch') {
    try {
      const result = await onboardMasterCandidatesBatchDurableServer(governanceActor, {
        candidateIds: parsed.data.candidateIds,
        candidateGroup: (parsed.data.candidateGroup || undefined) as
          | MasterSourceCandidateGroup
          | 'all'
          | undefined,
        onboardAllEligible: parsed.data.onboardAllEligible,
        submitForVerificationImmediately: parsed.data.submitForVerificationImmediately,
      });
      return jsonSuccess(
        { mode: 'durable', ...result },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to batch onboard Master Library candidates into Firestore.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'register_source') {
    if (useDurable) {
      try {
        const result = await registerDurableSourceServer(governanceActor, {
          name: String(parsed.data.name || ''),
          sourceCategory:
            parsed.data.sourceCategory || 'official_government_ministry',
          ingestionMethod:
            parsed.data.ingestionMethod || 'permitted_public_web_crawler',
          officialWebsiteUrl: String(parsed.data.officialWebsiteUrl || ''),
          sourceEndpointUrl: String(parsed.data.sourceEndpointUrl || ''),
          ownerOrganizationId: parsed.data.ownerOrganizationId || null,
          allowedDomains: parsed.data.allowedDomains,
          allowedPaths: parsed.data.allowedPaths,
          countryOrRegionScope: parsed.data.countryOrRegionScope,
          opportunityCategoriesSupported:
            parsed.data.opportunityCategoriesSupported || ['Internships'],
          educationLevelsSupported: parsed.data.educationLevelsSupported,
          permissionStatus:
            parsed.data.permissionStatus || 'robots_txt_permitted',
          permissionBasis: String(parsed.data.permissionBasis || ''),
          robotsTxtStatus: parsed.data.robotsTxtStatus,
          termsNotes: parsed.data.termsNotes,
          attributionRequirement: parsed.data.attributionRequirement,
          evidenceUrls: parsed.data.evidenceUrls,
          pollingIntervalMinutes: parsed.data.pollingIntervalMinutes,
          rateLimitPerMinute: parsed.data.rateLimitPerMinute,
          timeoutMs: parsed.data.timeoutMs,
          maxRecordsPerRun: parsed.data.maxRecordsPerRun,
          submitForVerificationImmediately:
            parsed.data.submitForVerificationImmediately,
          deterministicSourceId: parsed.data.deterministicSourceId,
          masterCandidateId: parsed.data.masterCandidateId,
          candidateGroup: parsed.data.candidateGroup,
          acquisitionClassification: parsed.data.acquisitionClassification,
          endpointConfidence: parsed.data.endpointConfidence,
          accessRestrictions: parsed.data.accessRestrictions,
          connectorConfig: parsed.data.connectorConfig,
        });
        return jsonSuccess(
          {
            mode: 'durable',
            source: result.source,
            auditEventId: result.auditEventId,
          },
          { requestId, cacheStatus: 'BYPASS' }
        );
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError(
          'INTERNAL_SERVER_ERROR',
          'Failed to register authoritative source in Firestore.',
          { requestId }
        );
      }
    }

    const res = globalSourceRegistry.registerSource({
      name: String(parsed.data.name || ''),
      sourceCategory:
        parsed.data.sourceCategory || 'official_government_ministry',
      ingestionMethod:
        parsed.data.ingestionMethod || 'permitted_public_web_crawler',
      officialWebsiteUrl: String(parsed.data.officialWebsiteUrl || ''),
      sourceEndpointUrl: String(parsed.data.sourceEndpointUrl || ''),
      ownerOrganizationId: parsed.data.ownerOrganizationId || null,
      allowedDomains: parsed.data.allowedDomains,
      countryOrRegionScope: parsed.data.countryOrRegionScope,
      opportunityCategoriesSupported:
        parsed.data.opportunityCategoriesSupported || ['Internships'],
      educationLevelsSupported: parsed.data.educationLevelsSupported,
      permissionStatus:
        parsed.data.permissionStatus || 'robots_txt_permitted',
      permissionBasis: String(parsed.data.permissionBasis || ''),
      robotsTxtStatus: parsed.data.robotsTxtStatus,
      termsNotes: parsed.data.termsNotes,
      attributionRequirement: parsed.data.attributionRequirement,
      evidenceUrls: parsed.data.evidenceUrls,
      pollingIntervalMinutes: parsed.data.pollingIntervalMinutes,
      rateLimitPerMinute: parsed.data.rateLimitPerMinute,
      timeoutMs: parsed.data.timeoutMs,
      maxRecordsPerRun: parsed.data.maxRecordsPerRun,
      actorUid: actor.uid,
      actorEmail,
      submitForVerificationImmediately:
        parsed.data.submitForVerificationImmediately,
    });

    if (!res.success || !res.source) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    return jsonSuccess(
      {
        source: res.source,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'verify_and_activate_source') {
    if (useDurable) {
      const sourceId = String(parsed.data.sourceId || '').trim();
      if (!sourceId) {
        return jsonError('VALIDATION_ERROR', 'sourceId is required.', { requestId });
      }
      try {
        const result = await verifyAndActivateDurableSourceServer(governanceActor, {
          sourceId,
          verificationNotes: String(parsed.data.verificationNotes || ''),
          robotsTxtStatus: parsed.data.robotsTxtStatus,
          evidenceUrls: parsed.data.evidenceUrls,
          termsNotes: parsed.data.termsNotes,
        });
        return jsonSuccess(
          {
            mode: 'durable',
            source: result.source,
            auditEventId: result.auditEventId,
          },
          { requestId, cacheStatus: 'BYPASS' }
        );
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError(
          'INTERNAL_SERVER_ERROR',
          'Failed to verify and activate authoritative source in Firestore.',
          { requestId }
        );
      }
    }

    const res = globalSourceRegistry.verifyAndActivateSource({
      sourceId: String(parsed.data.sourceId || ''),
      reviewerUid: actor.uid,
      reviewerEmail: actorEmail,
      verificationNotes: String(parsed.data.verificationNotes || ''),
      robotsTxtStatus: parsed.data.robotsTxtStatus,
      evidenceUrls: parsed.data.evidenceUrls,
    });

    if (!res.success || !res.source) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    return jsonSuccess(
      {
        source: res.source,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'transition_source_lifecycle') {
    if (!parsed.data.targetState) {
      return jsonError('VALIDATION_ERROR', 'targetState is required.', {
        requestId,
      });
    }

    if (useDurable) {
      const sourceId = String(parsed.data.sourceId || '').trim();
      if (!sourceId) {
        return jsonError('VALIDATION_ERROR', 'sourceId is required.', { requestId });
      }
      try {
        const result = await transitionDurableSourceLifecycleServer(governanceActor, {
          sourceId,
          targetState: parsed.data.targetState,
          reason: String(parsed.data.reason || ''),
        });
        return jsonSuccess(
          {
            mode: 'durable',
            source: result.source,
            auditEventId: result.auditEventId,
          },
          { requestId, cacheStatus: 'BYPASS' }
        );
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError(
          'INTERNAL_SERVER_ERROR',
          'Failed to transition authoritative source lifecycle in Firestore.',
          { requestId }
        );
      }
    }

    const res = globalSourceRegistry.transitionSourceLifecycle({
      sourceId: String(parsed.data.sourceId || ''),
      targetState: parsed.data.targetState,
      actorUid: actor.uid,
      actorEmail,
      reason: String(parsed.data.reason || ''),
    });

    if (!res.success || !res.source) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    return jsonSuccess(
      {
        source: res.source,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'update_connector_config') {
    if (!parsed.data.connectorConfig || !parsed.data.connectorConfig.sourceId) {
      return jsonError(
        'VALIDATION_ERROR',
        'connectorConfig with sourceId is required.',
        { requestId }
      );
    }

    if (useDurable) {
      try {
        const result = await updateDurableSourceServer(governanceActor, {
          sourceId: parsed.data.connectorConfig.sourceId,
          connectorConfig: parsed.data.connectorConfig,
          reason: parsed.data.reason || 'Updated connector configuration.',
        });
        return jsonSuccess(
          {
            mode: 'durable',
            source: result.source,
            connectorConfig: result.source.connectorConfig,
            reverificationTriggered: result.reverificationTriggered,
            auditEventId: result.auditEventId,
          },
          { requestId, cacheStatus: 'BYPASS' }
        );
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError(
          'INTERNAL_SERVER_ERROR',
          'Failed to persist connector config in Firestore.',
          { requestId }
        );
      }
    }

    globalIngestionPipeline.upsertConnectorConfig(parsed.data.connectorConfig);

    return jsonSuccess(
      {
        connectorConfig: globalIngestionPipeline.getConnectorConfig(
          parsed.data.connectorConfig.sourceId
        ),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  return jsonError(
    'VALIDATION_ERROR',
    'Unsupported source registry action.',
    { requestId }
  );
}
