# MaukaLoop — Eligibility Matching & Explainable Recommendation Engine (Prompt 24)

## 1. Architecture Overview

MaukaLoop's **Eligibility Matching & Recommendation Engine** (`lib/passport/eligibility-recommendation-engine.ts`) unifies student profile evaluation, explainable rule-by-rule eligibility checks, and personalized opportunity discovery across the Student Passport, Opportunity Radar, Student Dashboard, and Opportunity Detail Drawer.

The engine strictly separates **Stage 1: Hard Eligibility Evaluation** from **Stage 2: Relevance Ranking & Recommendation Grouping** so that a high relevance score **never** overrides a failed mandatory eligibility condition.

---

## 2. Stage 1 — Deterministic Hard Eligibility Engine

`evaluateHardOpportunityEligibility(opp, profile)` evaluates an `OpportunityRecord` against a `StudentProfile` across 13 structured dimensions:

1. **Education Level & Degree** (`doesStudentDegreeMatchRequirement` — canonical Indian degree family matching without false cross-level inference).
2. **Branch / Discipline** (`doesStudentBranchMatchRequirement` — CS/IT, ECE/EE, Mechanical/Civil/Aerospace, Chemical/Bio/Materials, Basic Sciences, or all streams).
3. **Graduation Year & Eligible Batches / Ranges** (`eligibleBatches` and `graduationYearRange`).
4. **Current Academic Year / Stage** (`eligibleStages`).
5. **Minimum CGPA or Percentage** (`minCgpa`, `minPercentage`, and optional documented `scoreConversionRule`).
   - A missing CGPA in the Student Passport **never** makes a student ineligible when the opportunity has no CGPA requirement (`result: 'Not Applicable'`).
   - CGPA is **never** converted to percentage (or vice versa) unless the opportunity explicitly defines a `scoreConversionRule`.
6. **Backlog Restrictions** (`noActiveBacklogsRequired`, `maxAllowedBacklogs` vs. `profile.activeBacklogsCount`).
7. **Age Limits** (`minAge`, `maxAge` vs. `profile.ageYears` / `profile.ageRangeEligibility`).
8. **Experience Limits & Minimums** (`minExperienceMonths`, `maxExperienceMonths` vs. `profile.experienceMonths`).
9. **Nationality / Residency Restrictions** (`nationalityRestrictions` vs. `profile.nationalityEligibility`).
10. **Competitive Exam Qualification** (`requiredExam` vs. `profile.qualifiedExams`).
11. **Required vs. Preferred Skills** (`requiredSkills`, `preferredSkills`, `skillsAreMandatory`).
12. **Composite AND / OR Rule Groups** (`compositeEligibilityRules`).
13. **Ambiguous Source Requirement Guard** (`ambiguousEligibilityNote`).

### Canonical Eligibility Outcomes

| Canonical Outcome | Legacy Passport State | Legacy Status | Meaning |
| :--- | :--- | :--- | :--- |
| `eligible` | `Likely eligible` | `Eligible` | All known mandatory conditions are satisfied. |
| `potential_mismatch` | `Potential mismatch` | `Not eligible` | At least one confirmed mandatory requirement is not satisfied. |
| `more_information_needed` | `More information needed` | `Potential match / Needs confirmation` | Important Passport fields or opportunity requirements are missing or ambiguous. |
| `not_evaluated` | `Not evaluated` | `Potential match / Needs confirmation` | Insufficient core Passport or opportunity data to perform a meaningful evaluation. |

---

## 3. Explainable Requirement-by-Requirement Results

Every requirement evaluated by `evaluateHardOpportunityEligibility` returns a structured `ExplainableRequirementEvaluation`:

- `requirement`: Human-readable requirement name (e.g., `Degree & Education Level`, `Graduation Batch`, `Academic Score`).
- `importance`: `'mandatory' | 'preferred'`.
- `studentValue`: Exact value from the Student Passport (or `'Not provided in Passport'`).
- `requiredValue`: Stated requirement from the opportunity.
- `result`: `'Pass' | 'Fail' | 'Unknown' | 'Not Applicable'`.
- `explanation`: Concise, deterministic explanation.
- `missingInformation`: Missing field description when `result === 'Unknown'`, linked to the exact Passport section (`education`, `skills`, `goals`, `preferences`).

---

## 4. Stage 2 — Relevance Ranking & Recommendation Grouping

`evaluateOpportunityRelevanceAndExplanation` and `buildUnifiedOpportunityRecommendations` compute a transparent, configurable weighted score (`DEFAULT_RELEVANCE_RANKING_WEIGHTS`) across 9 signals:

| Signal | Default Weight | Description |
| :--- | :---: | :--- |
| `category_preference` | `20` | Match with student's `interests` and `opportunityTypesOfInterest`. |
| `skills_alignment` | `20` | Overlap with `skills`, `programmingLanguages`, `toolsAndTechnologies`, and `skillsToLearn`. |
| `career_roles_and_interests` | `15` | Match with `preferredRoles`, `areasOfInterest`, and `preferredIndustries`. |
| `academic_and_stage` | `15` | Degree, batch, and current academic stage alignment. |
| `location_preference` | `8` | Match with `preferredLocations`. |
| `work_mode_preference` | `8` | Match with `preferredWorkModes` (`Remote`, `Hybrid`, `On-site`). |
| `experience_alignment` | `6` | Fit with `experienceMonths`. |
| `career_goals` | `4` | Alignment with `careerGoals` and `followedPrograms`. |
| `deadline_proximity` | `4` (cap) | Gentle boost for upcoming confirmed deadlines (strictly capped so expiring items never rank high solely due to expiry). |

### Four Strictly Separated Recommendation Buckets

1. `eligible_and_relevant`: `outcome === 'eligible'` and `relevanceScore >= 35`.
2. `eligible_lower_relevance`: `outcome === 'eligible'` and `relevanceScore < 35`.
3. `more_information_needed`: `outcome === 'more_information_needed'` or `'not_evaluated'`.
4. `potential_mismatch`: `outcome === 'potential_mismatch'` (never mixed into eligible recommendations; available for separate inspection with explicit mismatch reasons).

---

## 5. Privacy, Caching & Database Integration (Migration 0015)

- **Zero External LLM Exposure of Private Passport Data**: All eligibility and recommendation explanations are generated deterministically without sending student Passport data to Gemini.
- **Cloud vs. Local Extended Passport Separation**: Respects the 20-field Firestore `/users/{userId}` whitelist (`CLOUD_SYNCHRONIZED_PROFILE_FIELDS`) while preserving local-only extended Passport fields (`LOCAL_ONLY_EXTENDED_PROFILE_FIELDS`, including `academicScore`, `activeBacklogsCount`, `ageYears`, `preferredRoles`) via `mergeCloudAndLocalProfile`.
- **Version-Hashed Evaluation Cache**: Evaluations are keyed by `(uid, opportunityId)` with `profileVersionHash` and `opportunityVersionHash`, automatically invalidating whenever either the student's Passport or the opportunity's eligibility fields change.
- **PostgreSQL Migration `0015_eligibility_matching_and_recommendations.sql`**:
  - Extends `public.opportunity_eligibility` with structured score, backlog, experience, skill, exam, and composite rule columns.
  - Creates `public.student_eligibility_evaluations` with `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` so authenticated students can only read or write their own cached evaluations (`student_uid = public.current_firebase_uid()`).
