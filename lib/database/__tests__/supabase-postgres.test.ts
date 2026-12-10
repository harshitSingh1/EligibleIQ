import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import {
  ALL_38_POSTGRES_TABLES,
  ApplicationsRepository,
  applyAllSqlMigrations,
  closeIsolatedPostgresInstance,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
  getDatabaseConnectionStatus,
  MAUKALOOP_DATABASE_OWNERSHIP_MATRIX,
  MAUKALOOP_DB_OPERATIONS_STRATEGY,
  MAUKALOOP_FOREIGN_KEY_DELETION_RULES,
  OpportunitiesRepository,
  ORDERED_SQL_MIGRATION_FILES,
  OrganizationsRepository,
  ProfilesRepository,
  runFirestoreToPostgresMigration,
} from '@/lib/database';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';

describe('Prompt 19 — Complete Database Schema, Supabase PostgreSQL Migrations, RLS (10 Roles) & Reconciliation', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createIsolatedPostgresInstance();
  });

  afterAll(async () => {
    await closeIsolatedPostgresInstance(db);
  });

  it('applies all 26 SQL migration files (0001-0026) cleanly and enforces idempotency with SHA-256 checksums', async () => {
    expect(ORDERED_SQL_MIGRATION_FILES.length).toBe(26);

    const firstRun = await applyAllSqlMigrations(db);
    expect(firstRun.totalFiles).toBe(26);
    expect(firstRun.newlyAppliedCount).toBe(26);
    expect(firstRun.skippedIdempotentCount).toBe(0);

    // Second run must be 100% idempotent no-op
    const secondRun = await applyAllSqlMigrations(db);
    expect(secondRun.totalFiles).toBe(26);
    expect(secondRun.newlyAppliedCount).toBe(0);
    expect(secondRun.skippedIdempotentCount).toBe(26);
  });

  it('links verified identities durably and rotates hashed session records atomically', async () => {
    const uid='supa_123456781234123412341234567890ab';
    const supa='12345678-1234-1234-1234-1234567890ab';
    const email='durable-ledger@example.org';
    const linkSql="SELECT public.eligibleiq_link_verified_identity($1::uuid,$2,$3,$4,NULL) AS result";
    const result=await executeWithRLSContext(db,{role:'service_role'},q=>q<{result:{profile:{firebase_uid:string};isNewProfile:boolean}}>(linkSql,[supa,email,'Test Student','email_otp']));
    expect(result.rows[0].result.profile.firebase_uid).toBe(uid);
    expect(result.rows[0].result.isNewProfile).toBe(true);
    const repeat=await executeWithRLSContext(db,{role:'service_role'},q=>q<{result:{isNewProfile:boolean}}>(linkSql,[supa,email,'Changed Name','email_otp']));
    expect(repeat.rows[0].result.isNewProfile).toBe(false);
    await expect(executeWithRLSContext(db,{role:'service_role'},q=>q(linkSql,['12345678-1234-1234-1234-1234567890ac',email,'Conflict','email_otp']))).rejects.toThrow('AUTH_IDENTITY_CONFLICT');
    const call="SELECT public.eligibleiq_create_auth_session($1,$2,$3::uuid,'email_otp',$4,$5,now()+interval '1 hour',now()+interval '7 days',$6)";
    await executeWithRLSContext(db,{role:'service_role'},q=>q(call,['durable-test-old',uid,supa,'hash-a','hash-r',null]));
    await executeWithRLSContext(db,{role:'service_role'},q=>q(call,['durable-test-new',uid,supa,'hash-b','hash-s','hash-r']));
    await expect(executeWithRLSContext(db,{role:'service_role'},q=>q(call,['durable-test-replay',uid,supa,'hash-c','hash-t','hash-r']))).rejects.toThrow('AUTH_SESSION_REVOKED');
    const records=await db.query<{session_id:string;status:string}>("SELECT session_id,status FROM public.auth_session_records WHERE firebase_uid=$1 ORDER BY session_id",[uid]);
    expect(records.rows).toEqual([{session_id:'durable-test-new',status:'active'},{session_id:'durable-test-old',status:'refreshed'}]);
    const grants=await db.query<{can_execute:boolean}>("SELECT has_function_privilege('authenticated','public.eligibleiq_link_verified_identity(uuid,text,text,text,text)','EXECUTE') AS can_execute");
    expect(grants.rows[0].can_execute).toBe(false);
  });

  it('creates all domain tables with ROW LEVEL SECURITY enabled and forced, plus all performance indexes', async () => {
    for (const tableName of ALL_38_POSTGRES_TABLES) {
      const res = await db.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = $1`,
        [tableName]
      );

      expect(res.rows.length).toBe(1);
      expect(res.rows[0].relrowsecurity).toBe(true);
      expect(res.rows[0].relforcerowsecurity).toBe(true);
    }

    const idxRes = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE 'idx_%'`
    );
    expect(idxRes.rows.length).toBe(58);
  });

  it('enforces CHECK constraints, UNIQUE constraints, ON DELETE RESTRICT/CASCADE/SET NULL, and append-only audit triggers', async () => {
    // Seed test profiles & orgs via service_role
    await executeWithRLSContext(
      db,
      { role: 'service_role', firebaseUid: 'uid-super-admin', email: 'sharshitsingh007@gmail.com' },
      async (q) => {
        await q(
          `INSERT INTO public.profiles (firebase_uid, email, display_name, primary_role)
           VALUES
            ('uid-super-admin', 'sharshitsingh007@gmail.com', 'Harshit Singh', 'admin'),
            ('uid-moderator', 'mod@maukaloop.in', 'Platform Moderator', 'admin'),
            ('uid-verif-admin', 'verifier@maukaloop.in', 'Verification Reviewer', 'admin'),
            ('uid-org-owner-a', 'owner@alpha.in', 'Alpha Owner', 'organizer'),
            ('uid-org-admin-a', 'admin@alpha.in', 'Alpha Admin', 'organizer'),
            ('uid-org-editor-a', 'editor@alpha.in', 'Alpha Editor', 'organizer'),
            ('uid-org-viewer-a', 'viewer@alpha.in', 'Alpha Viewer', 'organizer'),
            ('uid-org-owner-b', 'owner@beta.in', 'Beta Owner', 'organizer'),
            ('uid-student-1', 'student1@iitd.ac.in', 'Student One', 'student'),
            ('uid-student-2', 'student2@nitk.ac.in', 'Student Two', 'student'),
            ('uid-temp-student', 'temp@student.in', 'Temp Student', 'student')
           ON CONFLICT (firebase_uid) DO NOTHING`
        );

        await q(
          `INSERT INTO public.platform_admins (id, firebase_uid, email, admin_role, status)
           VALUES
            ('adm-super', 'uid-super-admin', 'sharshitsingh007@gmail.com', 'super_admin', 'active'),
            ('adm-mod', 'uid-moderator', 'mod@maukaloop.in', 'moderator', 'active'),
            ('adm-verif', 'uid-verif-admin', 'verifier@maukaloop.in', 'verification_reviewer', 'active')
           ON CONFLICT (firebase_uid) DO NOTHING`
        );

        await q(
          `INSERT INTO public.organizations (
            id, slug, name, org_type, contact_email, verification_status, status, created_by_uid
          ) VALUES
            ('org-alpha', 'alpha-labs', 'Alpha Research Labs', 'research_lab', 'contact@alpha.in', 'verified', 'active', 'uid-org-owner-a'),
            ('org-beta', 'beta-foundation', 'Beta Foundation', 'foundation', 'contact@beta.in', 'unverified', 'active', 'uid-org-owner-b')
           ON CONFLICT (id) DO NOTHING`
        );

        await q(
          `INSERT INTO public.organization_memberships (id, organization_id, firebase_uid, org_role, status)
           VALUES
            ('mem-owner-a', 'org-alpha', 'uid-org-owner-a', 'owner', 'active'),
            ('mem-admin-a', 'org-alpha', 'uid-org-admin-a', 'admin', 'active'),
            ('mem-editor-a', 'org-alpha', 'uid-org-editor-a', 'editor', 'active'),
            ('mem-viewer-a', 'org-alpha', 'uid-org-viewer-a', 'viewer', 'active'),
            ('mem-owner-b', 'org-beta', 'uid-org-owner-b', 'owner', 'active')
           ON CONFLICT (organization_id, firebase_uid) DO NOTHING`
        );

        // Published verified opportunity vs Draft unverified vs Expired opportunity
        await q(
          `INSERT INTO public.opportunities (
            id, slug, title, provider_name, organization_id, category_slug,
            summary, description, application_url, source_url,
            status, verification_state, is_verified, deadline_state,
            published_at, approved_by_uid
          ) VALUES
            (
              'opp-pub-1', 'alpha-ai-fellowship-2027', 'Alpha AI Fellowship 2027',
              'Alpha Research Labs', 'org-alpha', 'fellowships',
              'Verified fellowship', 'Detailed fellowship description',
              'https://alpha.in/apply', 'https://alpha.in/fellowship',
              'published', 'verified', TRUE, 'open',
              NOW(), 'uid-moderator'
            ),
            (
              'opp-draft-alpha', 'alpha-draft-grant', 'Alpha Internal Draft Grant',
              'Alpha Research Labs', 'org-alpha', 'grants',
              'Draft summary', 'Draft description',
              'https://alpha.in/draft', 'https://alpha.in/draft-src',
              'draft', 'unverified', FALSE, 'open',
              NULL, NULL
            ),
            (
              'opp-expired-1', 'alpha-expired-2025', 'Alpha Expired Fellowship 2025',
              'Alpha Research Labs', 'org-alpha', 'fellowships',
              'Expired summary', 'Expired description',
              'https://alpha.in/2025', 'https://alpha.in/2025-src',
              'published', 'verified', TRUE, 'expired',
              NOW() - INTERVAL '1 year', 'uid-moderator'
            )
           ON CONFLICT (id) DO NOTHING`
        );
      }
    );

    // 1. CHECK constraint: cannot insert published opportunity without verification + approved_by_uid
    let checkConstraintFailed = false;
    try {
      await executeWithRLSContext(
        db,
        { role: 'service_role' },
        async (q) => {
          await q(
            `INSERT INTO public.opportunities (
              id, slug, title, provider_name, category_slug,
              summary, description, application_url, source_url,
              status, verification_state, is_verified
            ) VALUES (
              'opp-illegal-pub', 'illegal-pub', 'Illegal Published Listing',
              'Bad Actor', 'internships', 'Sum', 'Desc',
              'https://example.com/a', 'https://example.com/s',
              'published', 'unverified', FALSE
            )`
          );
        }
      );
    } catch {
      checkConstraintFailed = true;
    }
    expect(checkConstraintFailed).toBe(true);

    // 2. ON DELETE RESTRICT: cannot delete profile that owns an organization ('uid-org-owner-a')
    let restrictOwnerDeleteFailed = false;
    try {
      await executeWithRLSContext(db, { role: 'service_role' }, async (q) => {
        await q(`DELETE FROM public.profiles WHERE firebase_uid = 'uid-org-owner-a'`);
      });
    } catch {
      restrictOwnerDeleteFailed = true;
    }
    expect(restrictOwnerDeleteFailed).toBe(true);

    // 3. ON DELETE CASCADE + ON DELETE SET NULL on temporary student deletion
    await executeWithRLSContext(db, { role: 'service_role' }, async (q) => {
      await q(
        `INSERT INTO public.user_preferences (firebase_uid, preferred_categories)
         VALUES ('uid-temp-student', ARRAY['internships'])`
      );
      await q(
        `INSERT INTO public.applications (id, student_uid, opportunity_id, stage)
         VALUES ('app-temp-1', 'uid-temp-student', 'opp-pub-1', 'Saved')`
      );
      await q(
        `INSERT INTO public.admin_audit_events (id, actor_uid, actor_role, action, target_type, target_id)
         VALUES ('aud-temp-1', 'uid-temp-student', 'student', 'SELF_EXPORT', 'profile', 'uid-temp-student')`
      );

      // Delete temporary student profile
      await q(`DELETE FROM public.profiles WHERE firebase_uid = 'uid-temp-student'`);

      const prefAfter = await q(
        `SELECT firebase_uid FROM public.user_preferences WHERE firebase_uid = 'uid-temp-student'`
      );
      expect(prefAfter.rows.length).toBe(0);

      const appAfter = await q(
        `SELECT id FROM public.applications WHERE id = 'app-temp-1'`
      );
      expect(appAfter.rows.length).toBe(0);

      // Audit event is preserved with actor_uid = NULL (ON DELETE SET NULL)
      const auditAfter = await q<{ id: string; actor_uid: string | null }>(
        `SELECT id, actor_uid FROM public.admin_audit_events WHERE id = 'aud-temp-1'`
      );
      expect(auditAfter.rows.length).toBe(1);
      expect(auditAfter.rows[0].actor_uid).toBeNull();
    });

    // 4. Append-only trigger blocks UPDATE and DELETE on admin_audit_events even for service_role
    let auditMutateBlocked = false;
    try {
      await executeWithRLSContext(db, { role: 'service_role' }, async (q) => {
        await q(`DELETE FROM public.admin_audit_events WHERE id = 'aud-temp-1'`);
      });
    } catch {
      auditMutateBlocked = true;
    }
    expect(auditMutateBlocked).toBe(true);
  });

  it('enforces genuine PostgreSQL Row-Level Security (RLS) across all 10 actor roles', async () => {
    const profilesRepo = new ProfilesRepository(db);
    const oppsRepo = new OpportunitiesRepository(db);
    const appsRepo = new ApplicationsRepository(db);
    const orgsRepo = new OrganizationsRepository(db);

    // -------------------------------------------------------------------------
    // Role 1: anonymous (anon role)
    // -------------------------------------------------------------------------
    const anonOpps = await oppsRepo.listVisibleOpportunities({
      role: 'anon',
      actorLabel: 'anonymous',
    });
    // Anonymous only sees 'opp-pub-1' (published + verified + non-expired); NOT 'opp-draft-alpha' or 'opp-expired-1'
    expect(anonOpps.items.map((o) => o.id)).toEqual(['opp-pub-1']);

    // Anonymous can see verified org-alpha, but NOT unverified org-beta
    const anonOrgAlpha = await orgsRepo.getById({ role: 'anon' }, 'org-alpha');
    const anonOrgBeta = await orgsRepo.getById({ role: 'anon' }, 'org-beta');
    expect(anonOrgAlpha?.id).toBe('org-alpha');
    expect(anonOrgBeta).toBeNull();

    // -------------------------------------------------------------------------
    // Role 2: authenticated_student ('uid-student-1')
    // -------------------------------------------------------------------------
    const student1Ctx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-student-1',
      email: 'student1@iitd.ac.in',
      actorLabel: 'authenticated_student' as const,
    };

    const selfProfile = await profilesRepo.upsertSelfProfile(student1Ctx, {
      firebaseUid: 'uid-student-1',
      email: 'student1@iitd.ac.in',
      displayName: 'Student One Updated',
      educationLevel: 'Undergraduate',
      academicStream: 'Computer Science & IT',
      graduationYear: 2027,
      institutionName: 'IIT Delhi',
      profileCompleteness: 95,
    });
    expect(selfProfile.display_name).toBe('Student One Updated');

    // Student 1 creates an application, note, reminder, saved opportunity, and private collection
    await executeWithRLSContext(db, student1Ctx, async (q) => {
      await q(
        `INSERT INTO public.applications (id, student_uid, opportunity_id, stage, priority)
         VALUES ('app-s1-1', 'uid-student-1', 'opp-pub-1', 'Preparing', 'High')`
      );
      await q(
        `INSERT INTO public.application_notes (id, application_id, student_uid, content)
         VALUES ('note-s1-1', 'app-s1-1', 'uid-student-1', 'Private SOP draft link')`
      );
      await q(
        `INSERT INTO public.application_reminders (id, application_id, student_uid, remind_at)
         VALUES ('rem-s1-1', 'app-s1-1', 'uid-student-1', NOW() + INTERVAL '3 days')`
      );
      await q(
        `INSERT INTO public.saved_opportunities (id, student_uid, opportunity_id)
         VALUES ('sav-s1-1', 'uid-student-1', 'opp-pub-1')`
      );
      await q(
        `INSERT INTO public.collections (id, student_uid, name, visibility)
         VALUES ('col-s1-priv', 'uid-student-1', 'My Top Research Picks', 'private')`
      );
    });

    // Student 1 cannot self-escalate primary_role to 'admin'
    let studentRoleEscalationBlocked = false;
    try {
      await executeWithRLSContext(db, student1Ctx, async (q) => {
        await q(
          `UPDATE public.profiles SET primary_role = 'admin' WHERE firebase_uid = 'uid-student-1'`
        );
      });
    } catch {
      studentRoleEscalationBlocked = true;
    }
    expect(studentRoleEscalationBlocked).toBe(true);

    // -------------------------------------------------------------------------
    // Role 3: other_student ('uid-student-2')
    // -------------------------------------------------------------------------
    const student2Ctx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-student-2',
      email: 'student2@nitk.ac.in',
      actorLabel: 'other_student' as const,
    };

    // Student 2 cannot read Student 1's profile, applications, notes, saved items, or private collections
    const s2ReadsS1Profile = await profilesRepo.getByUid(
      student2Ctx,
      'uid-student-1'
    );
    expect(s2ReadsS1Profile).toBeNull();

    const s2Apps = await appsRepo.listStudentApplications(student2Ctx);
    expect(s2Apps.items.length).toBe(0);

    await executeWithRLSContext(db, student2Ctx, async (q) => {
      const notes = await q(`SELECT id FROM public.application_notes`);
      const saved = await q(`SELECT id FROM public.saved_opportunities`);
      const cols = await q(`SELECT id FROM public.collections`);
      expect(notes.rows.length).toBe(0);
      expect(saved.rows.length).toBe(0);
      expect(cols.rows.length).toBe(0);
    });

    // -------------------------------------------------------------------------
    // Role 4: org_owner ('uid-org-owner-a' of 'org-alpha')
    // -------------------------------------------------------------------------
    const orgOwnerACtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-org-owner-a',
      email: 'owner@alpha.in',
      actorLabel: 'org_owner' as const,
    };

    // Org Owner A sees own draft opportunity ('opp-draft-alpha') in addition to published opportunities
    const ownerAOpps = await oppsRepo.listVisibleOpportunities(orgOwnerACtx);
    expect(ownerAOpps.items.map((o) => o.id).sort()).toEqual([
      'opp-draft-alpha',
      'opp-expired-1',
      'opp-pub-1',
    ]);

    // Org Owner A CANNOT read Student 1's application even though Student 1 applied to 'opp-pub-1' (owned by org-alpha!)
    const ownerAReadsStudentApps = await appsRepo.listStudentApplications(
      orgOwnerACtx
    );
    expect(ownerAReadsStudentApps.items.length).toBe(0);

    // Org Owner A creates a verification record, verification document metadata, campaign, and opportunity submission
    await executeWithRLSContext(db, orgOwnerACtx, async (q) => {
      await q(
        `INSERT INTO public.organization_verification_records (
          id, organization_id, submitted_by_uid, status, evidence_summary
        ) VALUES ('vrec-alpha-1', 'org-alpha', 'uid-org-owner-a', 'pending_review', 'AICTE Registration PDF')`
      );
      await q(
        `INSERT INTO public.organization_verification_documents (
          id, verification_record_id, organization_id, uploaded_by_uid,
          storage_provider, storage_bucket, storage_object_path,
          original_filename, mime_type, file_size_bytes, sha256_checksum
        ) VALUES (
          'vdoc-alpha-1', 'vrec-alpha-1', 'org-alpha', 'uid-org-owner-a',
          'firebase', 'maukaloop.firebasestorage.app', 'orgs/org-alpha/verification/vdoc-alpha-1.pdf',
          'aicte.pdf', 'application/pdf', 20480,
          'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
        )`
      );
      await q(
        `INSERT INTO public.campaigns (id, organization_id, title, status, created_by_uid)
         VALUES ('camp-alpha-1', 'org-alpha', 'Summer 2027 Hiring Drive', 'active', 'uid-org-owner-a')`
      );
      await q(
        `INSERT INTO public.opportunity_submissions (
          id, organization_id, submitted_by_uid, campaign_id, title, provider_name,
          category_slug, source_url, application_url, moderation_status
        ) VALUES (
          'sub-alpha-1', 'org-alpha', 'uid-org-owner-a', 'camp-alpha-1',
          'Alpha Quantum Research Internship', 'Alpha Research Labs',
          'internships', 'https://alpha.in/quantum', 'https://alpha.in/quantum/apply',
          'pending_review'
        )`
      );
    });

    // Org Owner B ('org-beta') cannot read Org Alpha's verification documents, campaigns, or submissions
    const orgOwnerBCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-org-owner-b',
      email: 'owner@beta.in',
      actorLabel: 'org_owner' as const,
    };
    await executeWithRLSContext(db, orgOwnerBCtx, async (q) => {
      const alphaDocs = await q(
        `SELECT id FROM public.organization_verification_documents WHERE organization_id = 'org-alpha'`
      );
      const alphaCampaigns = await q(
        `SELECT id FROM public.campaigns WHERE organization_id = 'org-alpha'`
      );
      const alphaSubs = await q(
        `SELECT id FROM public.opportunity_submissions WHERE organization_id = 'org-alpha'`
      );
      expect(alphaDocs.rows.length).toBe(0);
      expect(alphaCampaigns.rows.length).toBe(0);
      expect(alphaSubs.rows.length).toBe(0);
    });

    // Org Owner B cannot self-verify their unverified organization 'org-beta'
    let selfVerifyOrgBlocked = false;
    try {
      await executeWithRLSContext(db, orgOwnerBCtx, async (q) => {
        await q(
          `UPDATE public.organizations SET verification_status = 'verified' WHERE id = 'org-beta'`
        );
      });
    } catch {
      selfVerifyOrgBlocked = true;
    }
    expect(selfVerifyOrgBlocked).toBe(true);

    // -------------------------------------------------------------------------
    // Role 5: org_admin ('uid-org-admin-a')
    // -------------------------------------------------------------------------
    const orgAdminACtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-org-admin-a',
      email: 'admin@alpha.in',
      actorLabel: 'org_admin' as const,
    };
    await executeWithRLSContext(db, orgAdminACtx, async (q) => {
      const docs = await q(
        `SELECT id FROM public.organization_verification_documents WHERE organization_id = 'org-alpha'`
      );
      expect(docs.rows.length).toBe(1);
    });

    // -------------------------------------------------------------------------
    // Role 6: org_editor ('uid-org-editor-a')
    // -------------------------------------------------------------------------
    const orgEditorACtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-org-editor-a',
      email: 'editor@alpha.in',
      actorLabel: 'org_editor' as const,
    };
    await executeWithRLSContext(db, orgEditorACtx, async (q) => {
      // Editor can read campaigns and submissions, but CANNOT read confidential verification documents
      const campaigns = await q(
        `SELECT id FROM public.campaigns WHERE organization_id = 'org-alpha'`
      );
      const docs = await q(
        `SELECT id FROM public.organization_verification_documents WHERE organization_id = 'org-alpha'`
      );
      expect(campaigns.rows.length).toBe(1);
      expect(docs.rows.length).toBe(0);
    });

    // -------------------------------------------------------------------------
    // Role 7: org_viewer ('uid-org-viewer-a')
    // -------------------------------------------------------------------------
    const orgViewerACtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-org-viewer-a',
      email: 'viewer@alpha.in',
      actorLabel: 'org_viewer' as const,
    };
    let viewerCreateCampaignBlocked = false;
    try {
      await executeWithRLSContext(db, orgViewerACtx, async (q) => {
        await q(
          `INSERT INTO public.campaigns (id, organization_id, title, status)
           VALUES ('camp-illegal-viewer', 'org-alpha', 'Viewer Campaign', 'draft')`
        );
      });
    } catch {
      viewerCreateCampaignBlocked = true;
    }
    expect(viewerCreateCampaignBlocked).toBe(true);

    // -------------------------------------------------------------------------
    // Role 8: moderator ('uid-moderator')
    // -------------------------------------------------------------------------
    const moderatorCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-moderator',
      email: 'mod@maukaloop.in',
      actorLabel: 'moderator' as const,
    };
    await executeWithRLSContext(db, moderatorCtx, async (q) => {
      // Moderator creates moderation queue item, records decision, and approves/publishes submission
      await q(
        `INSERT INTO public.moderation_queue (
          id, target_type, target_id, organization_id, submission_id, status, priority, assigned_admin_uid
        ) VALUES (
          'mq-1', 'submission', 'sub-alpha-1', 'org-alpha', 'sub-alpha-1', 'approved', 'high', 'uid-moderator'
        )`
      );
      await q(
        `INSERT INTO public.moderation_decisions (
          id, queue_item_id, reviewer_uid, decision, reason_code, notes
        ) VALUES (
          'mdec-1', 'mq-1', 'uid-moderator', 'approve', 'VERIFIED_SOURCE', 'Official link verified'
        )`
      );
    });

    // Moderator CANNOT grant or modify platform_admins (restricted to super_admin)
    let modEscalateAdminBlocked = false;
    try {
      await executeWithRLSContext(db, moderatorCtx, async (q) => {
        await q(
          `INSERT INTO public.platform_admins (id, firebase_uid, email, admin_role)
           VALUES ('adm-illegal', 'uid-student-2', 'student2@nitk.ac.in', 'admin')`
        );
      });
    } catch {
      modEscalateAdminBlocked = true;
    }
    expect(modEscalateAdminBlocked).toBe(true);

    // -------------------------------------------------------------------------
    // Role 9: verification_admin ('uid-verif-admin')
    // -------------------------------------------------------------------------
    const verifAdminCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-verif-admin',
      email: 'verifier@maukaloop.in',
      actorLabel: 'verification_admin' as const,
    };
    await executeWithRLSContext(db, verifAdminCtx, async (q) => {
      // Verification reviewer can inspect verification documents and verify org-beta
      const docs = await q(
        `SELECT id FROM public.organization_verification_documents WHERE organization_id = 'org-alpha'`
      );
      expect(docs.rows.length).toBe(1);

      await q(
        `UPDATE public.organizations
         SET verification_status = 'verified', verified_by_uid = 'uid-verif-admin', verified_at = NOW()
         WHERE id = 'org-beta'`
      );
      const betaAfter = await q<{ verification_status: string }>(
        `SELECT verification_status FROM public.organizations WHERE id = 'org-beta'`
      );
      expect(betaAfter.rows[0].verification_status).toBe('verified');
    });

    // -------------------------------------------------------------------------
    // Role 10: super_admin ('uid-super-admin')
    // -------------------------------------------------------------------------
    const superAdminCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-super-admin',
      email: 'sharshitsingh007@gmail.com',
      actorLabel: 'super_admin' as const,
    };
    await executeWithRLSContext(db, superAdminCtx, async (q) => {
      const admins = await q(`SELECT id FROM public.platform_admins`);
      expect(admins.rows.length).toBe(3);

      let directClientAuditInsertBlocked = false;
      try {
        await q(
          `INSERT INTO public.admin_audit_events (id, actor_uid, actor_email, actor_role, action, target_type, target_id)
           VALUES ('aud-super-client-blocked', 'uid-super-admin', 'sharshitsingh007@gmail.com', 'super_admin', 'VERIFY_ORG', 'organization', 'org-beta')`
        );
      } catch {
        directClientAuditInsertBlocked = true;
      }
      expect(directClientAuditInsertBlocked).toBe(true);
    });

    await executeWithRLSContext(db, { role: 'service_role' }, async (q) => {
      await q(
        `INSERT INTO public.admin_audit_events (id, actor_uid, actor_email, actor_role, action, target_type, target_id)
         VALUES ('aud-super-1', 'uid-super-admin', 'sharshitsingh007@gmail.com', 'super_admin', 'VERIFY_ORG', 'organization', 'org-beta')`
      );
    });
  });

  it('executes non-destructive Firestore-to-PostgreSQL dry_run, batch_migrate, idempotent re-run, and reconciliation', async () => {
    const sampleSnapshot = {
      profiles: [
        {
          firebaseUid: 'mig-student-1',
          email: 'mig1@student.in',
          displayName: 'Migrated Student 1',
          primaryRole: 'student' as const,
          educationLevel: 'Undergraduate',
          academicStream: 'Engineering',
          graduationYear: 2027,
          institutionName: 'BITS Pilani',
          profileCompleteness: 90,
        },
      ],
      organizations: [
        {
          id: 'mig-org-1',
          slug: 'mig-org-one',
          name: 'Migrated Org One',
          orgType: 'university' as const,
          contactEmail: 'admin@migorg.in',
          verificationStatus: 'verified' as const,
          createdByUid: 'mig-student-1',
        },
      ],
      organizationMemberships: [
        {
          id: 'mig-mem-1',
          organizationId: 'mig-org-1',
          firebaseUid: 'mig-student-1',
          orgRole: 'owner' as const,
          status: 'active' as const,
        },
      ],
      opportunities: [
        {
          id: 'mig-opp-1',
          slug: 'mig-fellowship-2027',
          title: 'Migrated National Fellowship 2027',
          providerName: 'Migrated Org One',
          organizationId: 'mig-org-1',
          categorySlug: 'fellowships',
          summary: 'Summary of migrated fellowship',
          description: 'Full description of migrated fellowship',
          applicationUrl: 'https://migorg.in/apply',
          sourceUrl: 'https://migorg.in/fellowship',
          status: 'published' as const,
          isVerified: true,
          approvedByUid: 'uid-super-admin',
          tags: ['STEM', 'Research'],
        },
      ],
      applications: [
        {
          id: 'mig-app-1',
          studentUid: 'mig-student-1',
          opportunityId: 'mig-opp-1',
          stage: 'Applied' as const,
          priority: 'High' as const,
          progressPercent: 100,
        },
      ],
      savedOpportunities: [
        {
          id: 'mig-sav-1',
          studentUid: 'mig-student-1',
          opportunityId: 'mig-opp-1',
        },
      ],
      platformAdmins: [],
    };

    // 1. Dry run does not mutate destination row counts
    const dryRunReport = await runFirestoreToPostgresMigration({
      db,
      mode: 'dry_run',
      source: sampleSnapshot,
    });
    expect(dryRunReport.mode).toBe('dry_run');
    expect(dryRunReport.nonDestructiveSourcePreserved).toBe(true);

    // 2. Batch migrate upserts all records and reconciles counts
    const migrateRun1 = await runFirestoreToPostgresMigration({
      db,
      mode: 'batch_migrate',
      source: sampleSnapshot,
    });
    expect(migrateRun1.allReconciled).toBe(true);

    // 3. Re-running batch_migrate with identical snapshot is 100% idempotent
    const migrateRun2 = await runFirestoreToPostgresMigration({
      db,
      mode: 'batch_migrate',
      source: sampleSnapshot,
    });
    expect(migrateRun2.allReconciled).toBe(true);
    expect(migrateRun2.entities.map((e) => e.destinationCount)).toEqual(
      migrateRun1.entities.map((e) => e.destinationCount)
    );
  });

  it('verifies FIRESTORE_DATABASE_ID normalization to ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11, ownership matrix, and Supabase env readiness', () => {
    const normalizedReport = loadBackendEnvConfig({
      FIREBASE_PROJECT_ID: 'maukaloop',
      FIRESTORE_DATABASE_ID: '(default)',
      NEXT_PUBLIC_FIRESTORE_DATABASE_ID:
        'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11',
    });
    expect(normalizedReport.valid).toBe(true);
    expect(normalizedReport.config.firebase.firestoreDatabaseId).toBe(
      'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11'
    );

    const status = getDatabaseConnectionStatus({});
    expect(status.firestoreDatabaseId).toBe(
      'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11'
    );
    expect(status.firebaseProjectId).toBe('maukaloop');
    expect(status.storageBucket).toBe('maukaloop.firebasestorage.app');
    expect(status.readinessStatus).toBe('Configured but awaiting credentials');

    // Exposing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_DB_URL in NEXT_PUBLIC_* is blocked
    const leakedSupabaseKey = loadBackendEnvConfig({
      NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret',
    });
    expect(leakedSupabaseKey.valid).toBe(false);

    expect(MAUKALOOP_DATABASE_OWNERSHIP_MATRIX.length).toBe(9);
    expect(MAUKALOOP_FOREIGN_KEY_DELETION_RULES.length).toBeGreaterThanOrEqual(10);
    expect(MAUKALOOP_DB_OPERATIONS_STRATEGY.backupPolicy.pointInTimeRecovery).toContain(
      'PITR'
    );
  });

  it('enforces student-scoped Row-Level Security (RLS) on public.student_notifications (Migration 0016)', async () => {
    const studentAlphaCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-student-1',
      email: 'student1@iitd.ac.in',
      actorLabel: 'authenticated_student' as const,
    };
    const studentBetaCtx = {
      role: 'authenticated' as const,
      firebaseUid: 'uid-student-2',
      email: 'student2@nitk.ac.in',
      actorLabel: 'other_student' as const,
    };

    // Student 1 inserts their own notification
    await executeWithRLSContext(db, studentAlphaCtx, async (q) => {
      await q(
        `INSERT INTO public.student_notifications (
          id, student_uid, idempotency_key, priority, category_tab, title, message, why_alerted
        ) VALUES (
          'notif-rls-a1', 'uid-student-1', 'notif::uid-student-1::deadline_closing_soon::opp-pub-1::2026-11-25::1d',
          'critical', 'deadlines', 'Closes Tomorrow', 'Complete your application before 23:59 IST.', 'Confirmed deadline is tomorrow'
        )`
      );
      const ownRows = await q(
        `SELECT id, title FROM public.student_notifications WHERE student_uid = 'uid-student-1'`
      );
      expect(ownRows.rows.length).toBe(1);
    });

    // Student 2 cannot read or modify Student 1's notifications
    await executeWithRLSContext(db, studentBetaCtx, async (q) => {
      const leakedRows = await q(
        `SELECT id FROM public.student_notifications WHERE student_uid = 'uid-student-1'`
      );
      expect(leakedRows.rows.length).toBe(0);
    });
  });
});
