# Qualification rollout: exact ATS qualifications and legacy Passport safety

## Implemented scope

* Separate B.Sc, BCA, MCA, M.Sc, MBA, PGDM, B.Com, BBA, B.Des and M.Des options. The existing B.Tech / B.E. and M.Tech / M.E. engineering families remain compatible aliases, not a claim that an employer necessarily accepts both variants.
* ATS extraction emits separate named qualification labels from the mandatory qualification text. The original captured notice and excerpts remain evidence.
* The publication gate recomputes evidence against the latest proposal. A grouped legacy qualification or exact-degree mismatch cannot pass simply because a prior audit was ready.
* The existing eligibility repair command can plan corrections to complete ATS captures. It retains revision, source, duplicate, expiry, identity, and human approval gates. It never publishes.
* An ambiguous saved Passport value is preserved. Optional user re-selection in Passport/settings is non-destructive. Eligibility matching is Unknown when only some members of a legacy group could satisfy the requirement; a grouped legacy catalogue requirement is not proof that every member is accepted.

## Owner rollout (before deployment)

1. Pull the updated code. Run `bun install --frozen-lockfile` and `bun run verify`.
2. Preview `repair-staging-eligibility` for the affected pending ATS IDs (for the Paytm service operations role, `stg_ing_8c767f9fadd4bfaf8157cb50`). Write the preview to a file. Do not apply a skipped repair or incomplete notice. If needed use existing exact targeted enrichment, then inspect the current revision and preview again.
3. Review the old/new qualification lists and original official notice. Apply the saved preview only when correct, re-run live exact-vacancy evidence assessment if stale, generate a fresh owner-review manifest, and use existing dry-run/explicit publication workflow.
4. In the student app, ensure a legacy B.Sc / BCA value is retained, shows a confirmation prompt, and is not treated as eligible for a BCA-only role until resolved. Verify the exact matches and mismatch states, including on mobile.
5. Audit existing published grouped requirements and non-ATS source normalization in a separate governed migration. Do not bulk reinterpret historical opportunities or user degrees.

## Not performed by this change

No Firestore writes, migrations, deployment, source activation, scheduled task activation, or live publication. No forced Passport conversion. Exact independent B.Tech versus B.E. and M.Tech versus M.E. distinctions, additional qualification families, generic/non-ATS normalization, all legacy canonical catalogue reconciliation, and full production smoke tests are separate follow-up work. Do not infer mandatory degrees from a preferred qualification or an unsupported relationship.
