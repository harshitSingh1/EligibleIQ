import { describe, expect, it } from 'bun:test';
import {
  STUDENT_PLANS,
  ORGANIZATION_PACKAGES,
  INITIAL_PRICING_EXPERIMENTS,
  canStudentAccessFeature,
  getStudentLimits,
  assertSponsoredIntegrity,
  assertStudentPrivacyIntegrity,
  validatePromotionalCoupon,
  verifyBillingWebhookSignature,
  StudentSubscriptionRecord,
} from '@/lib/monetization';

describe('Prompt 30 — Monetization, Premium Plans & Partnership Strategy', () => {
  describe('1. Free Plan Integrity & Forever-Free Guarantee', () => {
    it('guarantees that public search, Passport matching, and deadline alerts are forever free and never paywalled', () => {
      const freePlan = STUDENT_PLANS.free;
      expect(freePlan.proposedPriceINR).toBe(0);
      expect(freePlan.validationStatus).toBe('forever_free');

      // Essential capabilities MUST be true
      expect(freePlan.entitlements.public_discovery_search).toBe(true);
      expect(freePlan.entitlements.student_passport_matching).toBe(true);
      expect(freePlan.entitlements.basic_application_tracking).toBe(true);
      expect(freePlan.entitlements.essential_deadline_alerts).toBe(true);
      expect(freePlan.entitlements.in_app_push_notifications).toBe(true);

      // Advanced preparation capabilities are Pro features
      expect(freePlan.entitlements.unlimited_application_tracking).toBe(false);
      expect(freePlan.entitlements.early_prep_window_alerts).toBe(false);
      expect(freePlan.entitlements.tailored_preparation_roadmaps).toBe(false);
      expect(freePlan.entitlements.cohort_benchmark_analytics).toBe(false);
      expect(freePlan.entitlements.calendar_ics_and_csv_export).toBe(false);
    });

    it('enforces generous free limits (30 active tracked applications, 7-day alerts)', () => {
      const freeLimits = STUDENT_PLANS.free.limits;
      expect(freeLimits.maxActiveTrackedApplications).toBe(30);
      expect(freeLimits.earlyNotificationDays).toBe(7);
      expect(freeLimits.maxComparisonItems).toBe(2);
    });
  });

  describe('2. Scholar Pro Plans & Entitlement Evaluator', () => {
    it('defines Scholar Pro Monthly and Annual with deep preparation roadmaps and early alerts', () => {
      const monthly = STUDENT_PLANS.pro_monthly;
      const annual = STUDENT_PLANS.pro_annual;

      expect(monthly.proposedPriceINR).toBe(149);
      expect(annual.proposedPriceINR).toBe(999);
      expect(monthly.validationStatus).toBe('proposed_exploratory');
      expect(annual.validationStatus).toBe('proposed_exploratory');

      // Pro entitlements
      expect(monthly.entitlements.unlimited_application_tracking).toBe(true);
      expect(monthly.entitlements.early_prep_window_alerts).toBe(true);
      expect(monthly.entitlements.tailored_preparation_roadmaps).toBe(true);
      expect(monthly.entitlements.cohort_benchmark_analytics).toBe(true);
      expect(monthly.entitlements.multi_resume_tailoring_tags).toBe(true);
      expect(monthly.entitlements.calendar_ics_and_csv_export).toBe(true);

      expect(monthly.limits.earlyNotificationDays).toBe(60);
      expect(monthly.limits.maxActiveTrackedApplications).toBeGreaterThan(1000);
    });

    it('evaluates student feature access dynamically based on subscription state', () => {
      // Unauthenticated or free student
      expect(canStudentAccessFeature(null, 'public_discovery_search')).toBe(true);
      expect(canStudentAccessFeature(null, 'tailored_preparation_roadmaps')).toBe(false);

      const activeProSub: StudentSubscriptionRecord = {
        id: 'sub-001',
        studentUid: 'student-pro-uid',
        planId: 'pro_annual',
        status: 'active',
        billingCycle: 'annual',
        currency: 'INR',
        amountINR: 999,
        currentPeriodStart: '2026-01-01T00:00:00Z',
        cancelAtPeriodEnd: false,
        entitlements: {},
      };

      expect(canStudentAccessFeature(activeProSub, 'tailored_preparation_roadmaps')).toBe(true);
      expect(canStudentAccessFeature(activeProSub, 'early_prep_window_alerts')).toBe(true);
      expect(getStudentLimits(activeProSub).earlyNotificationDays).toBe(60);

      // Expired Pro subscription falls back safely to Free plan entitlements
      const expiredSub: StudentSubscriptionRecord = {
        ...activeProSub,
        status: 'expired',
      };
      expect(canStudentAccessFeature(expiredSub, 'public_discovery_search')).toBe(true);
      expect(canStudentAccessFeature(expiredSub, 'tailored_preparation_roadmaps')).toBe(false);
      expect(getStudentLimits(expiredSub).maxActiveTrackedApplications).toBe(30);
    });
  });

  describe('3. Organization Packages & Verification Separation', () => {
    it('defines 4 transparent commercial packages for employers and colleges', () => {
      const keys = Object.keys(ORGANIZATION_PACKAGES);
      expect(keys).toEqual([
        'starter_free',
        'employer_standard',
        'campus_partner',
        'institutional_sponsor',
      ]);

      const campusPartner = ORGANIZATION_PACKAGES.campus_partner;
      expect(campusPartner.proposedPriceINR).toBe(24999);
      expect(campusPartner.billingPeriod).toBe('annual');
      expect(campusPartner.features.some((f) => f.includes('NIRF / NAAC'))).toBe(true);
    });

    it('strictly enforces that commercial subscription never waives manual organization verification', () => {
      // Invariant: all org packages must require manual verification
      for (const pkg of Object.values(ORGANIZATION_PACKAGES)) {
        expect(pkg.requiresManualVerification).toBe(true);
      }
    });
  });

  describe('4. Ethical Sponsorship Invariant & Integrity Checks', () => {
    it('rejects sponsorship activation for unverified organizations', () => {
      const result = assertSponsoredIntegrity(
        {
          organizationName: 'Shady Corp',
          labelText: 'Sponsored',
          disclosureNotes: 'Valid disclosure explanation note for campus hackathon.',
          startsAt: '2026-11-01T00:00:00Z',
          endsAt: '2026-12-01T00:00:00Z',
        },
        false // NOT verified
      );

      expect(result.valid).toBe(false);
      expect(result.reasons.some((r) => r.includes('unverified organizations'))).toBe(true);
    });

    it('rejects missing or misleading disclosure notes', () => {
      const result = assertSponsoredIntegrity(
        {
          organizationName: 'Legit Org',
          labelText: 'Sponsored',
          disclosureNotes: '', // Missing
          startsAt: '2026-11-01T00:00:00Z',
          endsAt: '2026-12-01T00:00:00Z',
        },
        true // Verified
      );

      expect(result.valid).toBe(false);
      expect(result.reasons.some((r) => r.includes('disclosure note'))).toBe(true);
    });

    it('accepts compliant sponsored placements with verified org and explicit disclosures', () => {
      const result = assertSponsoredIntegrity(
        {
          organizationName: 'Google Summer of Code',
          labelText: 'Featured Partner',
          disclosureNotes: 'Partner spotlight placement for national scholarship program.',
          startsAt: '2026-11-01T00:00:00Z',
          endsAt: '2026-12-01T00:00:00Z',
        },
        true
      );

      expect(result.valid).toBe(true);
      expect(result.reasons.length).toBe(0);
    });
  });

  describe('5. Zero Student Data Monetization', () => {
    it('prohibits querying or exporting student PII for commercial packages', () => {
      expect(assertStudentPrivacyIntegrity(['email', 'view_count'])).toBe(false);
      expect(assertStudentPrivacyIntegrity(['passport_answers'])).toBe(false);
      expect(assertStudentPrivacyIntegrity(['resume_url'])).toBe(false);
      expect(assertStudentPrivacyIntegrity(['cgpa_exact'])).toBe(false);

      // K-anonymized aggregate counts are allowed
      expect(assertStudentPrivacyIntegrity(['aggregate_impressions', 'click_through_rate'])).toBe(
        true
      );
    });
  });

  describe('6. Pricing Experiments & Coupon Validation', () => {
    it('registers student and campus pilot pricing experiments with proposed status', () => {
      expect(INITIAL_PRICING_EXPERIMENTS.length).toBeGreaterThanOrEqual(2);
      for (const exp of INITIAL_PRICING_EXPERIMENTS) {
        expect(exp.validationStatus).toBe('proposed_exploratory');
        expect(exp.status).toBe('draft');
      }
    });

    it('validates promotional coupon discounts accurately', () => {
      const earlyBird = validatePromotionalCoupon('EARLYBIRD50', 'pro_annual');
      expect(earlyBird.valid).toBe(true);
      expect(earlyBird.discountPercentage).toBe(50);

      const campus = validatePromotionalCoupon('CAMPUS2026', 'pro_monthly');
      expect(campus.valid).toBe(true);
      expect(campus.discountPercentage).toBe(30);

      const scholarship = validatePromotionalCoupon('MAUKAFREE', 'pro_annual');
      expect(scholarship.valid).toBe(true);
      expect(scholarship.discountPercentage).toBe(100);

      const onFree = validatePromotionalCoupon('EARLYBIRD50', 'free');
      expect(onFree.valid).toBe(false);

      const invalid = validatePromotionalCoupon('RANDOM_CODE', 'pro_annual');
      expect(invalid.valid).toBe(false);
    });
  });

  describe('7. Billing-Ready Contracts & Webhook Security Stub', () => {
    it('safely handles missing billing secrets without crashing', () => {
      const result = verifyBillingWebhookSignature('{}', null, null);
      expect(result.verified).toBe(false);
      expect(result.error).toContain('secrets are not configured');
    });

    it('verifies valid payload when secrets are present', () => {
      const result = verifyBillingWebhookSignature('{"event":"test"}', 'sig_test_123', 'sec_test_abc');
      expect(result.verified).toBe(true);
    });
  });
});
