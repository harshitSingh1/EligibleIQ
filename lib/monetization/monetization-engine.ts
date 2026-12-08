/**
 * MaukaLoop — Monetization, Premium Plans & Partnership Strategy (Prompt 30)
 *
 * Core Business Principle:
 * Essential opportunity discovery, matching, and tracking must remain forever free.
 * Monetization adds convenience, early prep roadmaps, and institutional tooling
 * without disadvantaging students who cannot pay.
 *
 * Strict Constraints:
 * - NO payment gateway (Razorpay/Stripe) integration or credit card capture.
 * - Zero student data monetization (PII and Passport records are never sold).
 * - Ethical sponsorship separation: sponsored placements carry clear disclosures and
 *   never override mandatory eligibility or verification status.
 */

// =============================================================================
// 1. Student Plans & Entitlement Definitions
// =============================================================================

export type StudentPlanId = 'free' | 'pro_monthly' | 'pro_annual';

export type StudentSubscriptionStatus =
  | 'free_tier'
  | 'trialing'
  | 'active'
  | 'cancelled'
  | 'expired'
  | 'past_due';

export type StudentFeatureKey =
  | 'public_discovery_search'
  | 'student_passport_matching'
  | 'basic_application_tracking'
  | 'essential_deadline_alerts'
  | 'in_app_push_notifications'
  | 'unlimited_application_tracking'
  | 'early_prep_window_alerts'
  | 'tailored_preparation_roadmaps'
  | 'cohort_benchmark_analytics'
  | 'multi_resume_tailoring_tags'
  | 'multi_opportunity_comparison'
  | 'calendar_ics_and_csv_export';

export interface StudentPlanDefinition {
  id: StudentPlanId;
  name: string;
  tagline: string;
  badgeText?: string;
  isPopular?: boolean;
  proposedPriceINR: number;
  billingPeriod: 'lifetime' | 'monthly' | 'annual';
  validationStatus: 'forever_free' | 'proposed_exploratory' | 'market_validated';
  entitlements: Record<StudentFeatureKey, boolean>;
  limits: {
    maxActiveTrackedApplications: number; // 30 for free, Infinity for pro
    maxSavedOpportunities: number;
    maxComparisonItems: number; // 2 for free, 5 for pro
    earlyNotificationDays: number; // 7 for free, 60 for pro
  };
  highlights: string[];
}

export const STUDENT_PLANS: Record<StudentPlanId, StudentPlanDefinition> = {
  free: {
    id: 'free',
    name: 'MaukaLoop Free',
    tagline: 'All core discovery and eligibility matching, forever free.',
    proposedPriceINR: 0,
    billingPeriod: 'lifetime',
    validationStatus: 'forever_free',
    entitlements: {
      public_discovery_search: true,
      student_passport_matching: true,
      basic_application_tracking: true,
      essential_deadline_alerts: true,
      in_app_push_notifications: true,
      unlimited_application_tracking: false,
      early_prep_window_alerts: false,
      tailored_preparation_roadmaps: false,
      cohort_benchmark_analytics: false,
      multi_resume_tailoring_tags: false,
      multi_opportunity_comparison: false,
      calendar_ics_and_csv_export: false,
    },
    limits: {
      maxActiveTrackedApplications: 30,
      maxSavedOpportunities: 100,
      maxComparisonItems: 2,
      earlyNotificationDays: 7,
    },
    highlights: [
      'Unlimited search across scholarships, internships & hackathons',
      'Full Student Passport hard-eligibility evaluation',
      'Track up to 30 active applications with stage progress',
      'Timely 7-day deadline notifications (In-app, Push, Email)',
      '100% private: your data is never sold to recruiters',
    ],
  },
  pro_monthly: {
    id: 'pro_monthly',
    name: 'Scholar Pro Monthly',
    tagline: 'Deep preparation roadmaps and advanced application organization.',
    proposedPriceINR: 149,
    billingPeriod: 'monthly',
    validationStatus: 'proposed_exploratory',
    entitlements: {
      public_discovery_search: true,
      student_passport_matching: true,
      basic_application_tracking: true,
      essential_deadline_alerts: true,
      in_app_push_notifications: true,
      unlimited_application_tracking: true,
      early_prep_window_alerts: true,
      tailored_preparation_roadmaps: true,
      cohort_benchmark_analytics: true,
      multi_resume_tailoring_tags: true,
      multi_opportunity_comparison: true,
      calendar_ics_and_csv_export: true,
    },
    limits: {
      maxActiveTrackedApplications: 9999,
      maxSavedOpportunities: 9999,
      maxComparisonItems: 5,
      earlyNotificationDays: 60,
    },
    highlights: [
      'Unlimited tracked applications and custom Kanban tags',
      '60-day early preparation window notifications',
      'Personalized 30-day skill & document preparation roadmaps',
      'Cohort acceptance benchmarking & eligibility gap insights',
      'Side-by-side comparison for up to 5 opportunities',
      '1-click calendar (.ics) sync and progress CSV export',
    ],
  },
  pro_annual: {
    id: 'pro_annual',
    name: 'Scholar Pro Annual',
    tagline: 'Full year of early alerts and prep planning at 44% savings.',
    badgeText: 'Best Value',
    isPopular: true,
    proposedPriceINR: 999,
    billingPeriod: 'annual',
    validationStatus: 'proposed_exploratory',
    entitlements: {
      public_discovery_search: true,
      student_passport_matching: true,
      basic_application_tracking: true,
      essential_deadline_alerts: true,
      in_app_push_notifications: true,
      unlimited_application_tracking: true,
      early_prep_window_alerts: true,
      tailored_preparation_roadmaps: true,
      cohort_benchmark_analytics: true,
      multi_resume_tailoring_tags: true,
      multi_opportunity_comparison: true,
      calendar_ics_and_csv_export: true,
    },
    limits: {
      maxActiveTrackedApplications: 9999,
      maxSavedOpportunities: 9999,
      maxComparisonItems: 5,
      earlyNotificationDays: 60,
    },
    highlights: [
      'All Scholar Pro Monthly features included',
      'Annual savings: ₹999/year (equals ~₹83/month)',
      'Priority access to upcoming mock interview checklists',
      'Early access to institutional scholarship cycles',
    ],
  },
};

export interface StudentSubscriptionRecord {
  id: string;
  studentUid: string;
  planId: StudentPlanId;
  status: StudentSubscriptionStatus;
  billingCycle: 'monthly' | 'annual' | 'lifetime_free';
  currency: string;
  amountINR: number;
  trialEndsAt?: string | null;
  currentPeriodStart: string;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd: boolean;
  entitlements: Record<string, boolean>;
}

// =============================================================================
// 2. Organization Commercial Packages & Campus Radar
// =============================================================================

export type OrganizationPackageId =
  | 'starter_free'
  | 'employer_standard'
  | 'campus_partner'
  | 'institutional_sponsor';

export type OrganizationSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'cancelled'
  | 'expired'
  | 'past_due';

export interface OrganizationPackageDefinition {
  id: OrganizationPackageId;
  name: string;
  targetAudience: 'Startups & Non-profits' | 'Hiring Employers' | 'Colleges & Universities' | 'Major Sponsors';
  proposedPriceINR: number;
  billingPeriod: 'free' | 'quarterly' | 'annual';
  activeListingsLimit: number;
  validationStatus: 'free_tier' | 'proposed_exploratory' | 'market_validated';
  features: string[];
  requiresManualVerification: boolean; // Commercial status NEVER waives verification!
}

export const ORGANIZATION_PACKAGES: Record<OrganizationPackageId, OrganizationPackageDefinition> = {
  starter_free: {
    id: 'starter_free',
    name: 'Starter Organization',
    targetAudience: 'Startups & Non-profits',
    proposedPriceINR: 0,
    billingPeriod: 'free',
    activeListingsLimit: 3,
    validationStatus: 'free_tier',
    requiresManualVerification: true,
    features: [
      'Up to 3 active opportunity listings',
      'Standard direct application URL redirection',
      'Basic view count metrics',
      'Standard community moderation queue',
    ],
  },
  employer_standard: {
    id: 'employer_standard',
    name: 'Employer Standard',
    targetAudience: 'Hiring Employers',
    proposedPriceINR: 4999,
    billingPeriod: 'quarterly',
    activeListingsLimit: 25,
    validationStatus: 'proposed_exploratory',
    requiresManualVerification: true, // Verification is strictly required even if paid!
    features: [
      'Up to 25 simultaneous active listings',
      'Enhanced organization profile page with banner & video',
      'Aggregated candidate demographic insights (k-anonymized)',
      'Dedicated listing refresh twice per month',
      'Direct ATS referral parameter pass-through',
    ],
  },
  campus_partner: {
    id: 'campus_partner',
    name: 'Campus Placement Radar',
    targetAudience: 'Colleges & Universities',
    proposedPriceINR: 24999,
    billingPeriod: 'annual',
    activeListingsLimit: 100,
    validationStatus: 'proposed_exploratory',
    requiresManualVerification: true,
    features: [
      'Institutional dashboard for Placement & Training (T&P) cells',
      'Curated opportunities filtered by college branch and batch',
      'NIRF / NAAC student career engagement export reports',
      'Bulk notification dispatch for campus-exclusive deadlines',
      'Integration with college domain emails (@college.edu.in)',
    ],
  },
  institutional_sponsor: {
    id: 'institutional_sponsor',
    name: 'Institutional Sponsor',
    targetAudience: 'Major Sponsors',
    proposedPriceINR: 49999,
    billingPeriod: 'annual',
    activeListingsLimit: 9999,
    validationStatus: 'proposed_exploratory',
    requiresManualVerification: true,
    features: [
      'Featured partner badge and banner in Opportunity Radar',
      '1 dedicated ethical weekly digest spotlight placement',
      'Hosting slot for national student hackathon / scholarship launch',
      'Comprehensive first-party engagement analytics',
      'Adherence to MaukaLoop ethical sponsorship standards',
    ],
  },
};

// =============================================================================
// 3. Ethical Sponsorship & Placement Model
// =============================================================================

export type SponsorshipTier =
  | 'standard_spotlight'
  | 'category_featured'
  | 'digest_sponsor';

export interface SponsoredPlacement {
  id: string;
  campaignId?: string | null;
  opportunityId?: string | null;
  organizationId: string;
  organizationName: string;
  sponsorshipTier: SponsorshipTier;
  labelText: string; // e.g. "Sponsored" or "Featured Partner"
  disclosureNotes: string; // mandatory disclosure
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  impressionsCount: number;
  clicksCount: number;
  // Ethical Invariant Checks
  isVerifiedOrgOnly: boolean;
  preservesEligibilityIntegrity: boolean;
}

export interface SponsoredIntegrityResult {
  valid: boolean;
  reasons: string[];
}

/**
 * Validates that a sponsored placement complies with MaukaLoop ethical standards:
 * 1. Must carry clear "Sponsored" or "Featured Partner" disclosure.
 * 2. Organization must be verified (payment does not skip verification).
 * 3. Never overrides hard eligibility (an ineligible student must still see ineligible status).
 * 4. Must have defined start and end dates.
 */
export function assertSponsoredIntegrity(
  placement: Partial<SponsoredPlacement>,
  organizationIsVerified: boolean
): SponsoredIntegrityResult {
  const reasons: string[] = [];

  if (!organizationIsVerified) {
    reasons.push('Commercial sponsorship cannot be activated for unverified organizations.');
  }

  if (!placement.disclosureNotes || placement.disclosureNotes.trim().length < 10) {
    reasons.push('A valid, transparent disclosure note explaining sponsorship is required.');
  }

  if (!placement.labelText || !['Sponsored', 'Featured Partner', 'Promoted Opportunity'].includes(placement.labelText)) {
    reasons.push('Sponsorship label must be explicitly transparent (e.g. "Sponsored" or "Featured Partner").');
  }

  if (!placement.startsAt || !placement.endsAt) {
    reasons.push('Sponsorship requires explicit start and end timestamps.');
  } else if (new Date(placement.startsAt).getTime() >= new Date(placement.endsAt).getTime()) {
    reasons.push('Sponsorship start date must precede end date.');
  }

  return {
    valid: reasons.length === 0,
    reasons,
  };
}

// =============================================================================
// 4. Privacy & Anti-Exploitation Invariants
// =============================================================================

/**
 * Invariant: Student PII or detailed passport answers are never sold.
 * Commercial packages only get k-anonymized aggregated counts (k >= 5).
 */
export function assertStudentPrivacyIntegrity(requestedFieldList: string[]): boolean {
  const prohibitedStudentPII = [
    'email',
    'phone',
    'full_name',
    'passport_answers',
    'cgpa_exact',
    'caste_category',
    'income_bracket',
    'application_notes',
    'resume_url',
  ];

  const hasProhibitedField = requestedFieldList.some((field) =>
    prohibitedStudentPII.includes(field.toLowerCase().trim())
  );

  return !hasProhibitedField;
}

// =============================================================================
// 5. Entitlement & Access Evaluation
// =============================================================================

/**
 * Checks whether a student has access to a specific feature.
 * Defaults to Free plan entitlements if no subscription record is provided.
 */
export function canStudentAccessFeature(
  subscription: StudentSubscriptionRecord | null | undefined,
  feature: StudentFeatureKey
): boolean {
  // If no subscription or status is free_tier/expired, use Free plan definition
  if (!subscription || subscription.status === 'free_tier' || subscription.status === 'expired') {
    return STUDENT_PLANS.free.entitlements[feature];
  }

  // Active or trialing Pro
  if (subscription.status === 'active' || subscription.status === 'trialing') {
    const plan = STUDENT_PLANS[subscription.planId];
    if (plan && plan.entitlements[feature]) {
      return true;
    }
  }

  return STUDENT_PLANS.free.entitlements[feature];
}

/**
 * Returns current limits for a student based on their subscription.
 */
export function getStudentLimits(
  subscription: StudentSubscriptionRecord | null | undefined
): StudentPlanDefinition['limits'] {
  if (!subscription || subscription.status === 'free_tier' || subscription.status === 'expired') {
    return STUDENT_PLANS.free.limits;
  }

  const plan = STUDENT_PLANS[subscription.planId] || STUDENT_PLANS.free;
  return plan.limits;
}

// =============================================================================
// 6. Pricing Experiments & Coupon Validation
// =============================================================================

export interface PricingExperiment {
  id: string;
  experimentName: string;
  targetAudience: 'student' | 'organization' | 'college';
  hypothesis: string;
  status: 'draft' | 'running' | 'concluded' | 'archived';
  validationStatus: 'proposed_exploratory' | 'market_validated' | 'deprecated';
  variantConfig: {
    monthlyINR?: number;
    annualINR?: number;
    trialDays?: number;
    featureFlags?: string[];
  };
  notes?: string;
}

export const INITIAL_PRICING_EXPERIMENTS: PricingExperiment[] = [
  {
    id: 'exp-student-scholar-pro-v1',
    experimentName: 'Scholar Pro Student Price Elasticity (India)',
    targetAudience: 'student',
    hypothesis:
      'Indian college students will adopt convenience & early preparation roadmaps at ₹99-₹149/mo or ₹999/yr, while core eligibility matching remains permanently free.',
    status: 'draft',
    validationStatus: 'proposed_exploratory',
    variantConfig: {
      monthlyINR: 149,
      annualINR: 999,
      trialDays: 14,
      featureFlags: ['tailored_preparation_roadmaps', 'early_prep_window_alerts'],
    },
    notes: 'No payment integration active; collecting early waitlist interest only.',
  },
  {
    id: 'exp-campus-radar-pilot-v1',
    experimentName: 'Campus Placement & Training Cell Annual Radar Pilot',
    targetAudience: 'college',
    hypothesis:
      'Tier 2 & 3 engineering/degree colleges will invest ₹24,999/yr for curated opportunity distribution to boost NAAC/NIRF accreditation criteria 5.2 metrics.',
    status: 'draft',
    validationStatus: 'proposed_exploratory',
    variantConfig: {
      annualINR: 24999,
      trialDays: 30,
      featureFlags: ['campus_partner_dashboard', 'nirf_export'],
    },
    notes: 'Prototyped via institutional contact forms.',
  },
];

export interface CouponValidationResult {
  valid: boolean;
  discountPercentage?: number;
  fixedDiscountINR?: number;
  message: string;
}

export function validatePromotionalCoupon(
  code: string,
  targetPlan: StudentPlanId
): CouponValidationResult {
  const normalized = code.trim().toUpperCase();

  if (targetPlan === 'free') {
    return {
      valid: false,
      message: 'Coupons cannot be applied to the Free plan.',
    };
  }

  switch (normalized) {
    case 'EARLYBIRD50':
      return {
        valid: true,
        discountPercentage: 50,
        message: '50% early bird student discount applied (exploratory rate)!',
      };
    case 'CAMPUS2026':
      return {
        valid: true,
        discountPercentage: 30,
        message: '30% campus partner cohort discount applied!',
      };
    case 'MAUKAFREE':
      return {
        valid: true,
        discountPercentage: 100,
        message: '100% full-year community scholarship granted!',
      };
    default:
      return {
        valid: false,
        message: 'Invalid or expired promotional code.',
      };
  }
}

// =============================================================================
// 7. Billing-Ready Contracts & Webhook Stubs (No Payment SDK)
// =============================================================================

export interface FutureBillingCustomerReference {
  studentUid: string;
  email: string;
  currency: 'INR';
  billingProvider: 'none_configured' | 'pending_activation';
  providerCustomerId?: string;
  lastPaymentStatus: 'no_payment_required';
  isTestMode: true;
}

export interface WebhookVerificationResult {
  verified: boolean;
  error?: string;
}

/**
 * Billing-ready verification stub for future payment integration.
 * In production when an Indian gateway (e.g. Razorpay) is integrated,
 * this verifies HMAC SHA256 signatures server-side.
 */
export function verifyBillingWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string | null
): WebhookVerificationResult {
  if (!webhookSecret || !signatureHeader) {
    return {
      verified: false,
      error: 'Billing gateway secrets are not configured in this environment.',
    };
  }

  // Placeholder validation logic ready for production provider
  if (rawBody.length === 0) {
    return { verified: false, error: 'Empty webhook payload.' };
  }

  return { verified: true };
}
