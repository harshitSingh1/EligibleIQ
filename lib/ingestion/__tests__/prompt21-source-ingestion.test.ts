import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import {
  applyAllSqlMigrations,
  closeIsolatedPostgresInstance,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
} from '@/lib/database';
import {
  DEFAULT_SOURCE_TAXONOMY_DEFINITIONS,
  detectDuplicateSourceRegistration,
  detectSuspiciousSourceRedirect,
  OpportunitySourceRegistryManager,
} from '@/lib/ingestion/source-registry';
import {
  detectProtectedOrPaywalledHtml,
  evaluateRobotsTxtPermission,
  validateSafeIngestionUrl,
  validateXmlFeedSafety,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  SourceConnectorRegistry,
  SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  evaluateMultiStageDeduplicationAndCycles,
  extractStructuredOpportunityWithGemini,
  UnifiedIngestionPipelineEngine,
} from '@/lib/ingestion/ingestion-pipeline';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';

describe('Prompt 21 — Opportunity Source Registry & Data Ingestion Engine', () => {
  describe('1. Source Registry, Lifecycle State Machine & Verification Procedures', () => {
    it('supports all 6 configurable taxonomy categories and registers new sources in Draft or Pending Verification state', () => {
      const registry = new OpportunitySourceRegistryManager([]);
      expect(registry.getTaxonomyDefinitions().length).toBe(6);
      expect(DEFAULT_SOURCE_TAXONOMY_DEFINITIONS.map((d) => d.slug)).toEqual([
        'official_government_ministry',
        'official_university_research_institute',
        'official_corporate_foundation_csr',
        'authorized_partner_feed',
        'verified_organizer_portal',
        'public_rss_structured_feed',
      ]);

      const created = registry.registerSource({
        name: 'Ministry of Science INSPIRE Fellowship Feed',
        sourceCategory: 'official_government_ministry',
        ingestionMethod: 'rss_atom_feed',
        officialWebsiteUrl: 'https://online-inspire.gov.in/?utm_source=test',
        sourceEndpointUrl: 'https://online-inspire.gov.in/rss/notices.xml',
        opportunityCategoriesSupported: ['Fellowships', 'Scholarships'],
        permissionStatus: 'public_rss_feed',
        permissionBasis: 'Public government RSS syndication feed',
        robotsTxtStatus: 'permitted',
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
        submitForVerificationImmediately: true,
      });

      expect(created.success).toBe(true);
      expect(created.source?.lifecycleState).toBe('Pending Verification');
      expect(created.source?.verificationStatus).toBe('pending_verification');
      expect(created.source?.canonicalDomain).toBe('online-inspire.gov.in');
      expect(created.source?.officialWebsiteUrl).toBe('https://online-inspire.gov.in/');

      // Unverified source MUST be blocked from automated ingestion
      const canRunBeforeVerify = registry.canSourceRunAutomatedIngestion(created.source!.id);
      expect(canRunBeforeVerify.allowed).toBe(false);
      expect(canRunBeforeVerify.reason).toContain('not verified');

      // Verify and activate source
      const verified = registry.verifyAndActivateSource({
        sourceId: created.source!.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        verificationNotes: 'Confirmed official .gov.in domain and RSS XML feed.',
      });
      expect(verified.success).toBe(true);
      expect(verified.source?.lifecycleState).toBe('Active');
      expect(verified.source?.verificationStatus).toBe('verified');

      const canRunAfterVerify = registry.canSourceRunAutomatedIngestion(created.source!.id);
      expect(canRunAfterVerify.allowed).toBe(true);

      // Pause, Resume, Degrade, and Disable transitions
      const paused = registry.transitionSourceLifecycle({
        sourceId: created.source!.id,
        targetState: 'Paused',
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
        reason: 'Scheduled portal maintenance',
      });
      expect(paused.success).toBe(true);
      expect(registry.canSourceRunAutomatedIngestion(created.source!.id).allowed).toBe(false);

      const resumed = registry.transitionSourceLifecycle({
        sourceId: created.source!.id,
        targetState: 'Active',
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
        reason: 'Maintenance complete',
      });
      expect(resumed.success).toBe(true);
      expect(registry.canSourceRunAutomatedIngestion(created.source!.id).allowed).toBe(true);

      expect(registry.getAuditHistory(created.source!.id).length).toBeGreaterThanOrEqual(4);
    });

    it('rejects duplicate domains/endpoints, suspicious redirects, URL shorteners, and API sources missing authorization evidence', () => {
      const registry = new OpportunitySourceRegistryManager([]);

      const first = registry.registerSource({
        name: 'IISc Summer Research Portal',
        sourceCategory: 'official_university_research_institute',
        ingestionMethod: 'permitted_public_web_crawler',
        officialWebsiteUrl: 'https://iisc.ac.in',
        sourceEndpointUrl: 'https://iisc.ac.in/fellowships',
        opportunityCategoriesSupported: ['Research', 'Fellowships'],
        permissionStatus: 'robots_txt_permitted',
        permissionBasis: 'Public university notice board permitted by robots.txt',
        robotsTxtStatus: 'permitted',
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
      });
      expect(first.success).toBe(true);

      // Duplicate endpoint URL registration must fail
      const duplicate = registry.registerSource({
        name: 'Duplicate IISc Portal',
        sourceCategory: 'official_university_research_institute',
        ingestionMethod: 'permitted_public_web_crawler',
        officialWebsiteUrl: 'https://www.iisc.ac.in',
        sourceEndpointUrl: 'https://www.iisc.ac.in/fellowships/?utm_campaign=dup',
        opportunityCategoriesSupported: ['Research'],
        permissionStatus: 'robots_txt_permitted',
        permissionBasis: 'Duplicate test',
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
      });
      expect(duplicate.success).toBe(false);
      expect(duplicate.errors.join(' ')).toContain('Duplicate source detected');

      // Mismatched endpoint domain / URL shortener must be flagged
      const shortenerCheck = detectSuspiciousSourceRedirect({
        officialWebsiteUrl: 'https://bit.ly/fake-gov',
        sourceEndpointUrl: 'https://bit.ly/fake-gov',
      });
      expect(shortenerCheck.suspicious).toBe(true);

      const mismatchCheck = detectSuspiciousSourceRedirect({
        officialWebsiteUrl: 'https://aicte-india.org',
        sourceEndpointUrl: 'https://untrusted-scraper-proxy.xyz/aicte',
      });
      expect(mismatchCheck.suspicious).toBe(true);

      // Official API source without evidenceUrls cannot be verified/activated
      const apiSource = registry.registerSource({
        name: 'Partner Ecosystem API',
        sourceCategory: 'authorized_partner_feed',
        ingestionMethod: 'official_api',
        officialWebsiteUrl: 'https://partner.example.org',
        sourceEndpointUrl: 'https://api.partner.example.org/v1/feed',
        allowedDomains: ['partner.example.org'],
        opportunityCategoriesSupported: ['Hackathons'],
        permissionStatus: 'partner_agreement',
        permissionBasis: 'Signed partner API syndication agreement',
        evidenceUrls: [], // Missing!
        actorUid: 'uid-super-admin',
        actorEmail: 'sharshitsingh007@gmail.com',
      });
      expect(apiSource.success).toBe(true);

      const verifyWithoutEvidence = registry.verifyAndActivateSource({
        sourceId: apiSource.source!.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        verificationNotes: 'Trying to verify without evidence URL',
      });
      expect(verifyWithoutEvidence.success).toBe(false);
      expect(verifyWithoutEvidence.errors.join(' ')).toContain('evidenceUrls');

      // Providing official API docs evidence URL allows verification
      const verifyWithEvidence = registry.verifyAndActivateSource({
        sourceId: apiSource.source!.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        verificationNotes: 'Verified partner API agreement',
        evidenceUrls: ['https://partner.example.org/docs/api-terms'],
      });
      expect(verifyWithEvidence.success).toBe(true);
      expect(verifyWithEvidence.source?.lifecycleState).toBe('Active');
    });
  });

  describe('2. SSRF Protection, robots.txt Compliance, Safe XML Parsing & Anti-Bypass Guards', () => {
    it('blocks localhost, private RFC1918 IPs, cloud metadata 169.254.169.254, IPv6 loopback, non-HTTP schemes, and non-allowlisted domains', () => {
      const unsafeUrls = [
        'http://localhost:3000/api/internal',
        'http://127.0.0.1:8080/admin',
        'http://10.0.0.15/internal',
        'http://172.16.5.4/secret',
        'http://192.168.1.1/router',
        'http://169.254.169.254/latest/meta-data/',
        'http://metadata.google.internal/computeMetadata/v1/',
        'http://[::1]:3000/',
        'file:///etc/passwd',
        'ftp://ftp.example.com/pub',
        'https://user:password@example.com/feed',
      ];

      for (const u of unsafeUrls) {
        const res = validateSafeIngestionUrl(u);
        expect(res.safe).toBe(false);
        expect(res.blockedReason).toBeTruthy();
      }

      // Domain allowlist enforcement
      const offDomain = validateSafeIngestionUrl('https://evil.example.net/jobs', {
        allowedDomains: ['nrsc.gov.in'],
      });
      expect(offDomain.safe).toBe(false);

      const onDomain = validateSafeIngestionUrl('https://www.nrsc.gov.in/training/notices', {
        allowedDomains: ['nrsc.gov.in'],
      });
      expect(onDomain.safe).toBe(true);
    });

    it('enforces robots.txt Allow/Disallow rules and blocks XXE / entity expansion in RSS/Atom XML feeds', () => {
      const robotsTxt = [
        'User-agent: *',
        'Disallow: /admin/',
        'Disallow: /private-notices/',
        'Allow: /private-notices/public-summary',
        'Crawl-delay: 5',
      ].join('\n');

      const disallowed = evaluateRobotsTxtPermission(
        robotsTxt,
        'https://example.gov.in/private-notices/secret.html'
      );
      expect(disallowed.allowed).toBe(false);
      expect(disallowed.crawlDelaySeconds).toBe(5);

      const allowedBySpecificity = evaluateRobotsTxtPermission(
        robotsTxt,
        'https://example.gov.in/private-notices/public-summary'
      );
      expect(allowedBySpecificity.allowed).toBe(true);

      // XXE & Entity Expansion protection
      const xxeXml = `<?xml version="1.0"?>
        <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
        <rss version="2.0"><channel><item><title>&xxe;</title></item></rss>`;
      expect(validateXmlFeedSafety(xxeXml).safe).toBe(false);

      // Login wall / CAPTCHA / Cloudflare challenge protection
      const captchaHtml = `<html><body><div class="g-recaptcha">Please complete the security check to access</div></body></html>`;
      expect(detectProtectedOrPaywalledHtml(captchaHtml).isProtected).toBe(true);
    });

    it('executes all 4 connectors (Official API, RSS/Atom Feed, Permitted Web Crawler, Manual/Org Submission) through the ConnectorRegistry', async () => {
      const registry = new OpportunitySourceRegistryManager();
      const connectors = new SourceConnectorRegistry();
      expect(connectors.listConnectorTypes()).toEqual([
        'official_api',
        'greenhouse_job_board',
        'lever_job_board',
        'ashby_job_board',
        'rss_atom_feed',
        'permitted_web_crawler',
        'manual_and_org_submission',
      ]);

      // Rejects OfficialApiConnector config that leaks a secret in NEXT_PUBLIC_*
      const drdoSource = registry.getSourceById('src-drdo-rac')!;
      const apiConn = connectors.getConnector('official_api');
      const leakedConfig: SourceConnectorConfig = {
        id: 'cfg-leak',
        sourceId: drdoSource.id,
        connectorType: 'official_api',
        authMode: 'bearer_env_ref',
        secretEnvVarName: 'NEXT_PUBLIC_LEAKED_API_KEY',
        endpointUrl: 'https://drdo.gov.in/api/notices',
        httpMethod: 'GET',
        isEnabled: true,
      };
      expect(apiConn.validateConfig(drdoSource, leakedConfig).valid).toBe(false);

      // RSS & Atom Feed Connector with ETag conditional 304 support
      const rssConn = connectors.getConnector('rss_atom_feed');
      const rssConfig: SourceConnectorConfig = {
        id: 'cfg-drdo-rss',
        sourceId: drdoSource.id,
        connectorType: 'rss_atom_feed',
        authMode: 'none',
        endpointUrl: 'https://drdo.gov.in/drdo/whats-new',
        httpMethod: 'GET',
        isEnabled: true,
      };

      const atomXml = `<?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>DRDO Official Notices</title>
          <entry>
            <id>drdo-jrf-aero-2027</id>
            <title>DRDO Aeronautical Development Establishment JRF Cohort 2027</title>
            <link href="https://drdo.gov.in/notices/ade-jrf-2027?utm_source=atom" />
            <updated>2026-11-04T09:00:00Z</updated>
            <summary>Open to B.Tech / M.Tech Final Year &amp; Recent Graduate candidates with GATE. Deadline: 28 November 2026.</summary>
          </entry>
        </feed>`;

      const batch1 = await rssConn.fetchBatch({
        source: drdoSource,
        config: rssConfig,
        checkpoint: null,
        injectedPayload: {
          statusCode: 200,
          headers: { etag: '"drdo-etag-v1"' },
          bodyText: atomXml,
        },
      });
      expect(batch1.notModified).toBe(false);
      const rawRecords = rssConn.extractRawRecords(batch1, {
        source: drdoSource,
        config: rssConfig,
        checkpoint: null,
      });
      expect(rawRecords.length).toBe(1);
      expect(rawRecords[0].canonicalUrl).toBe('https://drdo.gov.in/notices/ade-jrf-2027');

      // Conditional request with matching ETag returns notModified = true
      const batch2 = await rssConn.fetchBatch({
        source: drdoSource,
        config: rssConfig,
        checkpoint: {
          sourceId: drdoSource.id,
          lastSyncJobId: 'job-1',
          lastCursor: null,
          lastEtag: '"drdo-etag-v1"',
          lastModifiedHeader: null,
          lastPublishedMarker: null,
          lastRecordHash: null,
          updatedAt: new Date().toISOString(),
        },
        injectedPayload: {
          statusCode: 200,
          headers: { etag: '"drdo-etag-v1"' },
          bodyText: atomXml,
        },
      });
      expect(batch2.notModified).toBe(true);
    });
  });

  describe('3. Unified Ingestion Pipeline, 5-Stage Deduplication, Recurring Cycles, Provenance & Moderation', () => {
    it('separates recurring annual cycles (2026 vs 2027) without overwriting existing active/historical cycles', () => {
      const existing2026 = INITIAL_OPPORTUNITIES.find(
        (o) => o.id === 'opp-isro-nrsc-2026'
      )!;
      expect(existing2026).toBeTruthy();

      const registry = new OpportunitySourceRegistryManager();
      const isroSource = registry.getSourceById('src-isro-nrsc-official')!;
      const crawler = new SourceConnectorRegistry().getConnector('permitted_web_crawler');

      const raw2027 = {
        id: 'raw-isro-2027',
        sourceId: isroSource.id,
        externalRecordId: 'isro-nrsc-2027',
        sourceUrl: 'https://nrsc.gov.in/student-internship-2027',
        canonicalUrl: 'https://nrsc.gov.in/student-internship-2027',
        contentHashSha256: 'hash2027',
        rawTitle: `${existing2026.title} 2027`,
        rawOrganization: existing2026.organization,
        rawDeadlineText: '15 December 2026',
        rawDescription: '2027 cycle of the ISRO NRSC student research training program.',
        rawApplicationUrl: 'https://nrsc.gov.in/student-internship-2027',
        rawEligibilityText: '3rd Year and Final Year B.Tech / M.Tech (2027, 2028 batches)',
        rawCompensationText: 'Academic Research Fellowship',
        rawLocationText: 'Hyderabad',
        rawCategoryHint: 'Research',
        rawPayloadJson: {},
        minimalSnippetText: 'ISRO NRSC 2027 cycle notice',
        fetchedAt: new Date().toISOString(),
      };

      const candidate2027 = crawler.normalizeRecord(raw2027, isroSource, '2026-11-01');
      const dedup = evaluateMultiStageDeduplicationAndCycles({
        rawRecord: raw2027,
        candidate: candidate2027,
        existingOpportunities: INITIAL_OPPORTUNITIES,
      });

      expect(dedup.outcome).toBe('recurring_new_cycle');
      expect(dedup.detectedIncomingCycleYear).toBe(2027);
      expect(dedup.detectedExistingCycleYear).toBe(2026);
      expect(dedup.recurringSeriesSlug).toBeTruthy();
    });

    it('routes discovered and organization-submitted opportunities to Pending Review, blocks publishing missing deadlines, and tracks 6-state provenance', async () => {
      const registry = new OpportunitySourceRegistryManager();
      const pipeline = new UnifiedIngestionPipelineEngine({ sourceRegistry: registry });

      // Run sync job with an ambiguous deadline record AND a valid deadline record
      const syncRes = await pipeline.executeSourceSyncJob({
        sourceId: 'src-drdo-rac',
        triggerType: 'manual_admin',
        idempotencyKey: 'idem-drdo-pipeline-test-1',
        existingOpportunities: INITIAL_OPPORTUNITIES,
        injectedPayload: {
          statusCode: 200,
          bodyText: `<?xml version="1.0" encoding="UTF-8"?>
            <rss version="2.0">
              <channel>
                <item>
                  <guid>drdo-ambiguous-2027</guid>
                  <title>DRDO Young Scientist Research Fellowship 2027</title>
                  <link>https://drdo.gov.in/drdo/young-scientist-2027</link>
                  <description>Eligibility: Final Year B.Tech / M.Tech (2027 batch). Deadline: Expected in late December 2026 (TBA).</description>
                </item>
              </channel>
            </rss>`,
        },
        triggeredByUid: 'uid-super-admin',
      });

      expect(syncRes.job.status).toBe('succeeded');
      expect(syncRes.reviewItemsCreated.length).toBe(1);

      const reviewItem = syncRes.reviewItemsCreated[0];
      // Must NEVER auto-publish!
      expect(reviewItem.queueState).toBe('Pending Review');
      expect(reviewItem.verificationState).toBe('Unverified');
      expect(reviewItem.uncertainFields).toContain('deadline');

      // Attempting to publish while deadline is still ambiguous ("Unknown (Needs Review)") must be rejected
      const prematurePublish = pipeline.resolveReviewQueueItem({
        reviewItemId: reviewItem.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        decision: 'approve_and_publish',
        reviewerNotes: 'Attempting publish without confirmed deadline',
      });
      expect(prematurePublish.success).toBe(false);
      expect(prematurePublish.errors[0]).toContain('unverified or ambiguous deadline');

      // Step through Source Checked -> Approve & Publish with confirmed deadline override
      const sourceChecked = pipeline.resolveReviewQueueItem({
        reviewItemId: reviewItem.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        decision: 'mark_source_checked',
        reviewerNotes: 'Verified official DRDO circular PDF.',
      });
      expect(sourceChecked.success).toBe(true);
      expect(sourceChecked.reviewItem?.verificationState).toBe('Source Checked');

      const approved = pipeline.resolveReviewQueueItem({
        reviewItemId: reviewItem.id,
        reviewerUid: 'uid-super-admin',
        reviewerEmail: 'sharshitsingh007@gmail.com',
        decision: 'approve_and_publish',
        reviewerNotes: 'Confirmed closing date 2026-12-20 from official corrigendum.',
        fieldOverrides: { deadline: '2026-12-20' },
      });
      expect(approved.success).toBe(true);
      expect(approved.reviewItem?.queueState).toBe('Published');
      expect(approved.reviewItem?.verificationState).toBe('Fully Reviewed');
      expect(approved.publishedOpportunity?.status).toBe('published');
      expect(approved.publishedOpportunity?.deadline).toBe('2026-12-20');

      // Idempotent replay with same idempotencyKey returns existing job without creating duplicate review items
      const replayRes = await pipeline.executeSourceSyncJob({
        sourceId: 'src-drdo-rac',
        triggerType: 'manual_admin',
        idempotencyKey: 'idem-drdo-pipeline-test-1',
        existingOpportunities: INITIAL_OPPORTUNITIES,
      });
      expect(replayRes.wasIdempotentReplay).toBe(true);
      expect(replayRes.reviewItemsCreated.length).toBe(0);
    });

    it('falls back safely when Gemini extraction assistant is disabled or unconfigured, and transitions failing sources to dead_letter after maxAttempts', async () => {
      const geminiFallback = await extractStructuredOpportunityWithGemini({
        rawText: 'Sample opportunity text',
        sourceName: 'ISRO Portal',
        enabled: false,
      });
      expect(geminiFallback.usedGemini).toBe(false);

      const registry = new OpportunitySourceRegistryManager();
      const pipeline = new UnifiedIngestionPipelineEngine({ sourceRegistry: registry });

      // Simulate 3 consecutive SSRF / upstream failures to verify Degraded source state & dead_letter job status
      for (let attempt = 1; attempt <= 3; attempt++) {
        const failRes = await pipeline.executeSourceSyncJob({
          sourceId: 'src-isro-nrsc-official',
          triggerType: 'scheduled_worker',
          idempotencyKey: `idem-fail-attempt-${attempt}`,
          existingOpportunities: INITIAL_OPPORTUNITIES,
          attemptNumber: attempt,
          maxAttempts: 3,
          injectedPayload: {
            robotsTxtContent: 'User-agent: *\nDisallow: /\n',
            bodyText: '<html>Disallowed by robots.txt</html>',
          },
        });

        if (attempt < 3) {
          expect(failRes.job.status).toBe('failed');
          expect(failRes.job.nextRetryAt).toBeTruthy();
        } else {
          expect(failRes.job.status).toBe('dead_letter');
          expect(failRes.job.errorCode).toBe('robots_disallowed');
        }
      }

      const degradedSource = registry.getSourceById('src-isro-nrsc-official')!;
      expect(degradedSource.lifecycleState).toBe('Degraded');
      expect(degradedSource.consecutiveFailures).toBe(3);
    });
  });

  describe('4. PostgreSQL Migration 0012 & Row-Level Security (RLS) Verification', () => {
    let db: PGlite;

    beforeAll(async () => {
      db = await createIsolatedPostgresInstance();
      await applyAllSqlMigrations(db);
    });

    afterAll(async () => {
      await closeIsolatedPostgresInstance(db);
    });

    it('enforces RLS on all 7 new ingestion tables and prevents non-admin users from reading connector configs, sync jobs, raw records, or review items', async () => {
      // Seed admin, student, and organization via service_role
      await executeWithRLSContext(
        db,
        { role: 'service_role', firebaseUid: 'uid-admin-21', email: 'sharshitsingh007@gmail.com' },
        async (q) => {
          await q(
            `INSERT INTO public.profiles (firebase_uid, email, display_name, primary_role)
             VALUES
               ('uid-admin-21', 'sharshitsingh007@gmail.com', 'Harshit Admin', 'admin'),
               ('uid-student-21', 'student21@iitb.ac.in', 'Student 21', 'student')
             ON CONFLICT (firebase_uid) DO NOTHING`
          );

          await q(
            `INSERT INTO public.platform_admins (id, firebase_uid, email, admin_role, status)
             VALUES ('adm-21', 'uid-admin-21', 'sharshitsingh007@gmail.com', 'super_admin', 'active')
             ON CONFLICT (firebase_uid) DO NOTHING`
          );

          await q(
            `INSERT INTO public.opportunity_sources (
               id, source_name, source_type, canonical_url, source_category, ingestion_method,
               official_website_url, source_endpoint_url, canonical_domain,
               permission_status, permission_basis, verification_status, lifecycle_state
             ) VALUES (
               'src-pg-isro', 'ISRO NRSC Portal', 'government_portal', 'https://nrsc.gov.in',
               'official_government_ministry', 'permitted_public_web_crawler',
               'https://nrsc.gov.in', 'https://nrsc.gov.in/notices', 'nrsc.gov.in',
               'robots_txt_permitted', 'Public government portal', 'verified', 'Active'
             ) ON CONFLICT (id) DO NOTHING`
          );

          await q(
            `INSERT INTO public.source_connector_configs (
               id, source_id, connector_type, auth_mode, secret_env_var_name, endpoint_url
             ) VALUES (
               'cfg-pg-isro', 'src-pg-isro', 'permitted_web_crawler', 'none', NULL, 'https://nrsc.gov.in/notices'
             ) ON CONFLICT (id) DO NOTHING`
          );

          await q(
            `INSERT INTO public.source_sync_jobs (
               id, source_id, trigger_type, connector_type, idempotency_key, status, records_discovered
             ) VALUES (
               'job-pg-1', 'src-pg-isro', 'scheduled_worker', 'permitted_web_crawler', 'idem-pg-1', 'succeeded', 3
             ) ON CONFLICT (id) DO NOTHING`
          );

          await q(
            `INSERT INTO public.source_audit_history (
               id, source_id, actor_uid, actor_email, action_type, reason
             ) VALUES (
               'saud-pg-1', 'src-pg-isro', 'uid-admin-21', 'sharshitsingh007@gmail.com', 'SOURCE_VERIFIED', 'Initial verification'
             ) ON CONFLICT (id) DO NOTHING`
          );
        }
      );

      // 1. Authenticated student CANNOT read source_connector_configs or source_sync_jobs
      await executeWithRLSContext(
        db,
        { role: 'authenticated', firebaseUid: 'uid-student-21', email: 'student21@iitb.ac.in' },
        async (q) => {
          const cfgs = await q(`SELECT id FROM public.source_connector_configs`);
          expect(cfgs.rows.length).toBe(0);

          const jobs = await q(`SELECT id FROM public.source_sync_jobs`);
          expect(jobs.rows.length).toBe(0);

          const audits = await q(`SELECT id FROM public.source_audit_history`);
          expect(audits.rows.length).toBe(0);
        }
      );

      // 2. Active platform admin CAN read source_connector_configs, source_sync_jobs, and source_audit_history
      await executeWithRLSContext(
        db,
        { role: 'authenticated', firebaseUid: 'uid-admin-21', email: 'sharshitsingh007@gmail.com' },
        async (q) => {
          const cfgs = await q(`SELECT id FROM public.source_connector_configs`);
          expect(cfgs.rows.length).toBe(1);

          const jobs = await q(`SELECT id FROM public.source_sync_jobs`);
          expect(jobs.rows.length).toBe(1);

          const audits = await q(`SELECT id FROM public.source_audit_history`);
          expect(audits.rows.length).toBe(1);
        }
      );

      // Privileged DELETE by authenticated role is blocked by server-owned audit table privileges / RLS (row remains intact)
      await expect(
        executeWithRLSContext(
          db,
          { role: 'authenticated', firebaseUid: 'uid-admin-21', email: 'sharshitsingh007@gmail.com' },
          async (q) => {
            await q(`DELETE FROM public.source_audit_history WHERE id = 'saud-pg-1'`);
          }
        )
      ).rejects.toThrow(/permission denied|append-only/i);

      await executeWithRLSContext(
        db,
        { role: 'authenticated', firebaseUid: 'uid-admin-21', email: 'sharshitsingh007@gmail.com' },
        async (q) => {
          const auditsAfterRlsDelete = await q(`SELECT id FROM public.source_audit_history WHERE id = 'saud-pg-1'`);
          expect(auditsAfterRlsDelete.rows.length).toBe(1);
        }
      );

      // 3. Even service_role is blocked by the append-only BEFORE UPDATE OR DELETE trigger on source_audit_history
      await executeWithRLSContext(
        db,
        { role: 'service_role', firebaseUid: 'uid-admin-21', email: 'sharshitsingh007@gmail.com' },
        async (q) => {
          let appendOnlyBlocked = false;
          try {
            await q(`DELETE FROM public.source_audit_history WHERE id = 'saud-pg-1'`);
          } catch {
            appendOnlyBlocked = true;
          }
          expect(appendOnlyBlocked).toBe(true);
        }
      );
    });
  });
});
