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
  SourceAcquisitionMethod,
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
  getSourceFromFirestore,
  listSourcesFromFirestore,
  upsertSourceInFirestore,
} from '@/lib/ingestion/durable-firestore-store';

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
      const firestoreSources = await listSourcesFromFirestore({
        lifecycleState: lifecycleState || undefined,
        limit: 200,
      });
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
      | 'verify_and_activate_source'
      | 'transition_source_lifecycle'
      | 'update_connector_config'
      | 'upsert_durable_source';
    persistToFirestore?: boolean;
    durableSource?: DurableSourceDocument;
    sourceId?: string;
    name?: string;
    sourceCategory?: SourceTaxonomyCategorySlug;
    ingestionMethod?: SourceAcquisitionMethod;
    officialWebsiteUrl?: string;
    sourceEndpointUrl?: string;
    ownerOrganizationId?: string | null;
    allowedDomains?: string[];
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

  if (parsed.data.action === 'register_source') {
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

    if (parsed.data.persistToFirestore) {
      try {
        await upsertSourceInFirestore(res.source);
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError('INTERNAL_SERVER_ERROR', 'Failed to persist registered source.', {
          requestId,
        });
      }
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

    if (parsed.data.persistToFirestore) {
      try {
        const existingDurable = await getSourceFromFirestore(res.source.id);
        await upsertSourceInFirestore({
          ...res.source,
          connectorConfig: existingDurable?.connectorConfig,
        });
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError('INTERNAL_SERVER_ERROR', 'Failed to persist activated source.', {
          requestId,
        });
      }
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

    if (parsed.data.persistToFirestore) {
      try {
        const existingDurable = await getSourceFromFirestore(res.source.id);
        await upsertSourceInFirestore({
          ...res.source,
          connectorConfig: existingDurable?.connectorConfig,
        });
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError('INTERNAL_SERVER_ERROR', 'Failed to persist source lifecycle change.', {
          requestId,
        });
      }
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

    globalIngestionPipeline.upsertConnectorConfig(parsed.data.connectorConfig);

    if (parsed.data.persistToFirestore) {
      try {
        const existingDurable = await getSourceFromFirestore(
          parsed.data.connectorConfig.sourceId
        );
        if (existingDurable) {
          await upsertSourceInFirestore({
            ...existingDurable,
            connectorConfig: parsed.data.connectorConfig,
          });
        }
      } catch (err) {
        if (err instanceof DurableIngestionStoreError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError('INTERNAL_SERVER_ERROR', 'Failed to persist connector config.', {
          requestId,
        });
      }
    }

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
