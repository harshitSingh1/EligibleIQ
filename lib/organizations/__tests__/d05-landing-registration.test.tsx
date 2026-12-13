import { describe, expect, mock, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  ORGANIZATION_TYPES,
  registerOrganizationAccount,
  type PublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import {
  REGISTRATION_WIZARD_STEPS,
  clearOrgRegistrationDraftFromStorage,
  createEmptyOrganizationRegistrationInput,
  findEarliestStepWithErrors,
  getOrgTypeVerificationSummary,
  loadOrgRegistrationDraftFromStorage,
  saveOrgRegistrationDraftToStorage,
  validateRegistrationWizardStep,
} from '@/lib/organizations/registration-wizard';

let mockFirebaseState: {
  user: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
  } | null;
  isAuthReady: boolean;
} = {
  user: null,
  isAuthReady: true,
};

mock.module('@/lib/firebase', () => ({
  auth: { currentUser: null },
  db: null,
  googleProvider: {},
  resolvedFirebaseClientConfig: {
    apiKey: '',
    authDomain: 'test.firebaseapp.com',
    projectId: 'test',
    storageBucket: 'test.firebasestorage.app',
    messagingSenderId: '0',
    appId: '0',
    firestoreDatabaseId: '(default)',
  },
}));

mock.module('@/components/FirebaseProvider', () => ({
  useFirebase: () => ({
    user: mockFirebaseState.user,
    db: null,
    isAuthReady: mockFirebaseState.isAuthReady,
    isAdmin: false,
    opportunities: [],
    openAuthModal: () => {},
    isAuthModalOpen: false,
    closeAuthModal: () => {},
    authController: {},
    authenticatedUserSummary: null,
    providerCapabilities: {},
    migrationReport: null,
    isProfileIncomplete: false,
    authModalOptions: { mode: 'login' },
    signOutUser: async () => {},
  }),
}));

mock.module('next/dynamic', () => ({
  default: () => () => null,
}));

mock.module('@/components/ThemeToggle', () => ({
  ThemeToggle: () => React.createElement('button', { type: 'button' }, 'Theme'),
}));

describe('D05.01 For Organizations — Open-Canvas B2B Landing Page', () => {
  test('renders open-canvas hero, dimensional artwork, all four partner audiences, verification standard, and truthful directory states', async () => {
    mockFirebaseState = { user: null, isAuthReady: true };
    const { OrganizationPortalWorkspace } = await import(
      '@/components/OrganizationPortalWorkspace'
    );

    const verifiedOrg: PublicOrganizationProfileView = {
      id: 'org-iisc-research',
      slug: 'iisc-research-fellowships',
      displayName: 'IISc Systems Research Office',
      organizationType: 'Research Institute',
      officialWebsite: 'https://iisc.ac.in',
      description: 'Official undergraduate and postgraduate summer research fellowships.',
      publicLocation: 'Bengaluru, Karnataka, India',
      publicContactInfo: 'fellowships@iisc.ac.in',
      industryDomain: 'Academic Research & Engineering',
      isVerified: true,
      verificationStatus: 'Verified',
      verificationDate: '2026-10-01',
    };

    const htmlPopulated = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, {
        mode: 'landing',
        initialPublicDirectory: {
          organizations: [verifiedOrg],
          campaigns: [],
        },
        publicDataUnavailable: false,
      })
    );

    expect(htmlPopulated).toContain('data-testid="organizations-landing-page"');
    expect(htmlPopulated).toContain('Reach the students');
    expect(htmlPopulated).toContain('who truly fit.');
    expect(htmlPopulated).toContain('Employers &amp; Engineering Teams');
    expect(htmlPopulated).toContain('Universities &amp; Academic Offices');
    expect(htmlPopulated).toContain('Research Labs &amp; Institutes');
    expect(htmlPopulated).toContain('Communities, Foundations &amp; Hackathons');
    expect(htmlPopulated).toContain('Verified by humans,');
    expect(htmlPopulated).toContain('never automated.');
    expect(htmlPopulated).toContain('IISc Systems Research Office');
    expect(htmlPopulated).not.toContain('bg-emerald-500');
    expect(htmlPopulated).not.toContain('bg-green-500');

    const htmlEmpty = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, {
        mode: 'landing',
        initialPublicDirectory: { organizations: [], campaigns: [] },
        publicDataUnavailable: false,
      })
    );
    expect(htmlEmpty).toContain(
      'No verified public partner organizations are currently listed.'
    );

    const htmlOffline = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, {
        mode: 'landing',
        initialPublicDirectory: { organizations: [], campaigns: [] },
        publicDataUnavailable: true,
      })
    );
    expect(htmlOffline).toContain(
      'The live verified partner directory is currently offline.'
    );
  });
});

describe('D05.02 Organization Registration — Zero Invented Defaults, 3-Step Validation, Drafts & Governance', () => {
  test('creates clean initial registration state with zero invented defaults', () => {
    const empty = createEmptyOrganizationRegistrationInput();
    expect(empty.displayName).toBe('');
    expect(empty.officialWebsite).toBe('');
    expect(empty.country).toBe('');
    expect(empty.stateRegion).toBe('');
    expect(empty.city).toBe('');
    expect(empty.industryDomain).toBe('');
    expect(empty.organizationSize).toBe('');
    expect(empty.foundedYear).toBeUndefined();
    expect(empty.representativeDesignation).toBe('');
    expect(empty.officialContactEmail).toBe('');
    expect(empty.representativeWorkEmail).toBe('');

    const withUser = createEmptyOrganizationRegistrationInput({
      email: 'recruiting@company.org',
      displayName: 'Meera Nair',
    });
    expect(withUser.officialContactEmail).toBe('recruiting@company.org');
    expect(withUser.representativeWorkEmail).toBe('recruiting@company.org');
    expect(withUser.representativeName).toBe('Meera Nair');
    expect(withUser.representativeDesignation).toBe('');
    expect(withUser.city).toBe('');
    expect(withUser.stateRegion).toBe('');

    const workspaceSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'OrganizationPortalWorkspace.tsx'),
      'utf8'
    );
    expect(workspaceSource).not.toContain("representativeDesignation: 'Head of University Recruiting'");
    expect(workspaceSource).not.toContain("organizationSize: '50–250 Employees'");
    expect(workspaceSource).not.toContain('foundedYear: 2021');
    expect(workspaceSource).not.toContain("stateRegion: 'Karnataka'");
    expect(workspaceSource).not.toContain("city: 'Bengaluru'");
  });

  test('validates each wizard step cleanly and preserves organization-type specific verification evidence', () => {
    expect(REGISTRATION_WIZARD_STEPS.map((s) => s.step)).toEqual([1, 2, 3]);
    expect(ORGANIZATION_TYPES.length).toBe(7);

    const blank = createEmptyOrganizationRegistrationInput();

    // Step 1 rejects missing organization fields
    const step1Fail = validateRegistrationWizardStep(1, blank);
    expect(step1Fail.valid).toBe(false);
    expect(step1Fail.errors.displayName).toBeDefined();
    expect(step1Fail.errors.officialWebsite).toBeDefined();
    expect(step1Fail.errors.country).toBeDefined();
    expect(step1Fail.errors.stateRegion).toBeDefined();
    expect(step1Fail.errors.city).toBeDefined();
    expect(step1Fail.errors.description).toBeDefined();
    expect(step1Fail.errors.industryDomain).toBeDefined();
    expect(step1Fail.errors.officialContactEmail).toBeDefined();
    // Step 1 must not leak Step 2 or Step 3 errors prematurely
    expect(step1Fail.errors.representativeName).toBeUndefined();
    expect(step1Fail.errors.authorityProofSummary).toBeUndefined();

    const step1ValidInput = {
      ...blank,
      displayName: 'Bharat Photonics Private Limited',
      organizationType: 'Company' as const,
      officialWebsite: 'https://bharatphotonics.com',
      industryDomain: 'Semiconductor & Photonics Engineering',
      officialContactEmail: 'careers@bharatphotonics.com',
      country: 'India',
      stateRegion: 'Tamil Nadu',
      city: 'Chennai',
      description:
        'Engineering company offering summer internships, apprenticeships, and graduate systems roles for university students.',
    };
    expect(validateRegistrationWizardStep(1, step1ValidInput).valid).toBe(true);

    // Step 2 requires representative details
    const step2Fail = validateRegistrationWizardStep(2, step1ValidInput);
    expect(step2Fail.valid).toBe(false);
    expect(step2Fail.errors.representativeName).toBeDefined();
    expect(step2Fail.errors.representativeDesignation).toBeDefined();
    expect(step2Fail.errors.representativeWorkEmail).toBeDefined();

    const step2ValidInput = {
      ...step1ValidInput,
      representativeName: 'Dr. Karthik Subramanian',
      representativeDesignation: 'Campus Hiring Lead',
      representativeWorkEmail: 'karthik@bharatphotonics.com',
    };
    expect(validateRegistrationWizardStep(2, step2ValidInput).valid).toBe(true);

    // Step 3 enforces organization-specific registration ID & authority proof
    const companySpec = getOrgTypeVerificationSummary('Company');
    expect(companySpec.registrationRequired).toBe(true);
    expect(
      getOrgTypeVerificationSummary('Research Institute').registrationRequired
    ).toBe(false);

    const step3Fail = validateRegistrationWizardStep(3, step2ValidInput, {
      submitForVerificationImmediately: true,
    });
    expect(step3Fail.valid).toBe(false);
    expect(step3Fail.errors.registrationIdentifier).toBeDefined();
    expect(step3Fail.errors.authorityProofSummary).toBeDefined();

    const studentOrgSpec = getOrgTypeVerificationSummary('Student Organization');
    expect(studentOrgSpec.registrationRequired).toBe(false);

    const step3Complete = {
      ...step2ValidInput,
      registrationIdentifier: 'U72900TN2021PTC142908',
      authorityProofSummary:
        'Authorized by VP Engineering via official corporate hiring policy letter dated October 2026.',
    };
    expect(
      validateRegistrationWizardStep(3, step3Complete, {
        submitForVerificationImmediately: true,
      }).valid
    ).toBe(true);

    // Canonical registration NEVER auto-verifies
    const regResult = registerOrganizationAccount({
      input: { ...step3Complete, submitForVerificationImmediately: true },
      creatorUser: {
        uid: 'uid-faculty-1',
        email: 'karthik@nrrc.ac.in',
        displayName: 'Dr. Karthik Subramanian',
      },
      existingOrganizations: [],
    });
    expect(regResult.success).toBe(true);
    expect(regResult.organization?.verificationStatus).toBe(
      'Pending Verification'
    );
    expect(regResult.organization?.organizationStatus).toBe(
      'Pending Verification'
    );
    expect(regResult.organization?.verificationStatus).not.toBe('Verified');

    // Draft organization creation starts as Draft / Not Submitted (never Verified)
    const draftResult = registerOrganizationAccount({
      input: { ...step2ValidInput, submitForVerificationImmediately: false },
      creatorUser: {
        uid: 'uid-faculty-1',
        email: 'karthik@nrrc.ac.in',
        displayName: 'Dr. Karthik Subramanian',
      },
      existingOrganizations: [],
    });
    expect(draftResult.success).toBe(true);
    expect(draftResult.organization?.verificationStatus).toBe('Not Submitted');
    expect(draftResult.organization?.organizationStatus).toBe('Draft');

    expect(findEarliestStepWithErrors({ representativeWorkEmail: 'err' })).toBe(2);
    expect(findEarliestStepWithErrors({ displayName: 'err', authorityProofSummary: 'err' })).toBe(1);
  });

  test('saves, restores, isolates, and clears user-scoped registration drafts', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    const form = {
      ...createEmptyOrganizationRegistrationInput({
        email: 'lead@acme.org',
        displayName: 'Priya Sharma',
      }),
      displayName: 'Acme Systems India',
      organizationType: 'Startup' as const,
      city: 'Hyderabad',
    };

    const saved = saveOrgRegistrationDraftToStorage(
      storage,
      'uid-user-a',
      2,
      form,
      '2026-12-12T10:00:00.000Z'
    );
    expect(saved?.step).toBe(2);

    // Owner restores cleanly
    const loadedA = loadOrgRegistrationDraftFromStorage(storage, 'uid-user-a');
    expect(loadedA?.step).toBe(2);
    expect(loadedA?.form.displayName).toBe('Acme Systems India');
    expect(loadedA?.form.organizationType).toBe('Startup');

    // Different user never sees User A's draft
    const loadedB = loadOrgRegistrationDraftFromStorage(storage, 'uid-user-b');
    expect(loadedB).toBeNull();

    // Clearing removes draft cleanly
    clearOrgRegistrationDraftFromStorage(storage, 'uid-user-a');
    expect(loadOrgRegistrationDraftFromStorage(storage, 'uid-user-a')).toBeNull();
  });

  test('enforces sign-in gate, verified-email gate, and renders compact 3-step wizard for verified accounts', async () => {
    const { OrganizationPortalWorkspace } = await import(
      '@/components/OrganizationPortalWorkspace'
    );

    // 1. Unauthenticated -> Sign-in gate
    mockFirebaseState = { user: null, isAuthReady: true };
    const guestHtml = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, { mode: 'register' })
    );
    expect(guestHtml).toContain('Sign in to register your');
    expect(guestHtml).not.toContain('data-testid="org-reg-panel-1"');

    // 2. Signed in with UNVERIFIED email -> Verified-email gate
    mockFirebaseState = {
      user: {
        uid: 'uid-unverified',
        email: 'unverified@org.com',
        displayName: 'Unverified User',
        emailVerified: false,
      },
      isAuthReady: true,
    };
    const unverifiedHtml = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, { mode: 'register' })
    );
    expect(unverifiedHtml).toContain('data-testid="org-reg-verified-email-gate"');
    expect(unverifiedHtml).toContain('Verified email required before registration');
    expect(unverifiedHtml).not.toContain('data-testid="org-reg-panel-1"');

    // 3. Verified account -> 3-step wizard Step 1 with progress bar and draft button
    mockFirebaseState = {
      user: {
        uid: 'uid-verified-owner',
        email: 'coordinator@institute.ac.in',
        displayName: 'Prof. Arjun Rao',
        emailVerified: true,
      },
      isAuthReady: true,
    };
    const wizardHtml = renderToStaticMarkup(
      React.createElement(OrganizationPortalWorkspace, { mode: 'register' })
    );
    expect(wizardHtml).toContain('data-testid="organization-registration-wizard"');
    expect(wizardHtml).toContain('role="progressbar"');
    expect(wizardHtml).toContain('data-testid="org-reg-step-1"');
    expect(wizardHtml).toContain('data-testid="org-reg-step-2"');
    expect(wizardHtml).toContain('data-testid="org-reg-step-3"');
    expect(wizardHtml).toContain('data-testid="org-reg-panel-1"');
    expect(wizardHtml).toContain('data-testid="org-reg-save-draft-local-btn"');
    expect(wizardHtml).toContain('Continue to Representative');
    expect(wizardHtml).toContain('Moderator review is always required');

    // CSS reduced motion and zero decorative green check
    const cssSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'OrganizationD05.module.css'),
      'utf8'
    );
    expect(cssSource).toContain('prefers-reduced-motion: reduce');
    expect(cssSource).toContain('animation-timeline: view()');
    expect(cssSource).not.toContain('#10b981');
    expect(cssSource).not.toContain('#22c55e');
  });
});
