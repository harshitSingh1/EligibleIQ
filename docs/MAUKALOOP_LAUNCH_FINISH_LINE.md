# MaukaLoop launch finish line

This checklist complements the existing launch runbook and hosted maintenance guide. It deliberately distinguishes repository changes from production readiness. The application is not hosted yet; passing repository tests is not evidence that a hosted Firebase or Supabase connection works.

## 1. Finish the real catalogue

- Review current pending staging and canonical moderation separately. Never approve unknown eligibility, unsupported exact degrees, title-only evidence or closed/uncertain vacancies just to empty the queue.
- Open Sources → Master Official Source Library. The additional candidates are DST INSPIRE, Reliance Foundation UG, Inlaks, Inlaks–Weidenfeld-Hoffmann, ANRF calls, ANRF N-PDF, PMRF and ICSSR doctoral fellowships. They are **discovery seeds only** and remain unapproved. Inspect the official terms, ownership, allowed paths and robots before enabling a specific public programme. Multi-notice indexes and account-based portals stay manual until a dedicated approved connector exists. A dated notice and exact official application link are required for every published opportunity.
- Already verified ATS feed ingestion, bounded recovery, pending evidence refresh, published ATS revalidation and known-deadline expiry are available through the owner/scheduler workflows.
- Published official-web reachability checks are intentionally narrower than verification. Reachable pages never establish applications open; missing pages are review signals. No login, CAPTCHA, generic index scraping, or automatic publication.
- Review Ingestion & Workers → Published availability review and student reports. A confirmed official closure or correction should use the ordinary governed canonical update; the task resolution itself does not change publication.
- Preserve the approved Jobs audience policy: exact minimum 0–24 months, exact maximum if stated, no fresher tag when prior experience is mandatory; exact degrees only. Do not turn absent source requirements into assumed eligibility.

## 2. Deploy and verify (recommended initial target: Node-based Next.js host)

Vercel is the straightforward first candidate because the application uses Next.js server routes, Firebase Admin and Node DNS-pinned HTTPS transport. Cloudflare is a separate compatibility target: don't assume a static Pages export or a Workers adapter can execute the Node socket, storage and Firebase Admin paths. No host is required for the source checks below.

- Pull the final tested main branch. Run `bun install --frozen-lockfile`.
- Run `bun run verify:dev`, `bun run test`, `bun run build` (or inspect all equivalent passing CI jobs).
- Run `node --test scripts/check-launch-readiness.test.mjs scripts/run-hosted-catalogue-maintenance.test.mjs`.
- Configure production-only environment variables from `.env.example`; keep Firebase Admin credentials, cron and storage secrets in the host secret store. Do not copy development/project credentials to public variables, commit them, or paste them into chat. Keep server/browser Firebase project and named Firestore database IDs aligned with the intended existing catalogue, not an accidental default database. Choose whether production uses the existing project or a separate project before migrating.
- Run `bun scripts/check-launch-readiness.mjs` in an environment with the intended production variables loaded (configuration only; no secrets printed and no remote calls). A green result is not a live connection check.
- Add the production host/domain to Firebase Auth authorized domains and configure the real authentication redirect origins. Verify Google sign-in, student onboarding, sign-out and account isolation. Verify Firestore rules for the target named database using the documented deployment command; never apply migrations or rules to a different database. If Supabase-backed features are used, run the repository migration/security workflow against the chosen project and verify remote RLS first.
- Set `APP_URL` to the actual public HTTPS origin and `MAUKALOOP_ENV=production`. Configure staging/preview separately; don't give unfinished previews the production indexing origin. Do not make fake domains canonical.
- After deployment, run `node scripts/check-launch-readiness.mjs --origin https://your-real-domain`. It probes only public health, catalogue, robots and sitemap. Next manually inspect authenticated admin catalogue health, public projection, moderation, student application status/feedback and reports. Check expired detail pages and confirm public API does not leak private staging.
- Confirm that admin/staging pages are not indexed, the sitemap contains only actual public content, and public metadata/canonical URLs use the real domain. Submit the sitemap to search engines only after these checks; indexing itself cannot be verified before deployment.

## 3. Turn on catalogue maintenance

Follow [Hosted catalogue maintenance](./HOSTED_CATALOGUE_MAINTENANCE.md). Set matching server and GitHub cron secrets and the actual origin, with the Actions scheduler still disabled. Preview first; enable only after authenticated production and worker checks pass. Inspect the run summary and private tasks in Admin. A schedule approximately every two hours is a bounded sweep, not a guarantee that every source is checked every two hours.

## 4. First launch metrics and monetization

First-party event and feedback analytics, admin analytics, entitlement and waitlist foundations already exist. Check that real signed-in activity generates persisted application outcomes (applied, not applied with reason, broken link/expired reports), that duplicate reports don't inflate distinct-reporter prioritization, that aggregates do not expose individual student activity, and that unavailable analytics are not shown as zero. Review moderation workload, verified opportunity freshness, outbound application clicks, application completion and reported issues before expanding ingestion volume.

Keep paid plans in early-access/waitlist mode until the live data is verified and a real checkout, tax/refund workflow and entitlement integration are ready. Do not activate paid features, sponsor campaigns or claim revenue automatically. Confirm privacy, contact/support, and terms are usable before launch.

## Release decision

- **Repository ready**: code, regression tests, and CI pass.
- **Production ready**: real HTTPS deployment, correct live storage and authentication, security rules, public catalogue, moderation, feedback, and scheduled-worker smoke tests pass.
- **Launch ready**: production ready plus owner content review, legal/support review, real-domain SEO and honest optional feature states.

Only the owner can configure the host, secrets, permission approvals, domain and live publication decisions. Continue growing the catalogue after launch rather than delaying release until every candidate is resolved.
