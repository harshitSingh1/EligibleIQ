export type DiagnosticsAvailability = 'available' | 'unavailable';

export interface CollectionCountSummary {
  status: DiagnosticsAvailability;
  total: number | null;
  breakdownComplete?: boolean;
  error?: string;
}

export interface OpportunitiesDiagnosticsSummary extends CollectionCountSummary {
  breakdown: {
    published: number;
    pending_review: number;
    draft: number;
    expired: number;
    rejected: number;
    archived: number;
    quarantined: number;
    demo: number;
    verifiedWithEvidence: number;
    missingVerificationEvidence: number;
    pastDeadlinePublished: number;
    actionableVerified: number;
    livePublicEligible: number;
    schemaInvalid: number;
  } | null;
}

export interface SourcesDiagnosticsSummary extends CollectionCountSummary {
  breakdown: {
    active: number;
    approved: number;
    verified: number;
    pending_verification: number;
    draft: number;
    manual_only: number;
    approved_inactive?: number;
    active_awaiting_first_run?: number;
    active_healthy?: number;
    active_stale?: number;
    degraded?: number;
    failing?: number;
  } | null;
}

export interface StagingDiagnosticsSummary extends CollectionCountSummary {
  breakdown: {
    pending_review: number;
    approved_published: number;
    rejected: number;
    superseded: number;
  } | null;
}

export interface CatalogueDiagnosticsFinding {
  code: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface CatalogueDiagnosticsPayload {
  generatedAt: string;
  firebaseTarget: {
    projectId: string;
    firestoreDatabaseId: string;
  };
  collections: {
    opportunities: OpportunitiesDiagnosticsSummary;
    publicOpportunities: CollectionCountSummary;
    sources: SourcesDiagnosticsSummary;
    recurringPrograms: CollectionCountSummary;
    examDefinitions: CollectionCountSummary;
    ingestionRuns: CollectionCountSummary;
    ingestionRawRecords: CollectionCountSummary;
    ingestionStagingItems: StagingDiagnosticsSummary;
    ingestionCheckpoints: CollectionCountSummary;
  };
  diagnosis: {
    emptyOpportunitiesCollection: boolean | null;
    noPublishedOpportunities: boolean | null;
    publishedFailingPublicGate: boolean | null;
    publicProjectionOutOfSync: boolean | null;
    emptySourcesCollection: boolean | null;
    noApprovedAutomatedSources: boolean | null;
    pendingModerationQueueCount: number | null;
    findings: CatalogueDiagnosticsFinding[];
  };
}
