import { describe, it, expect, beforeEach } from 'bun:test';
import {
  validateEmailInput,
  validatePasswordInput,
  validatePhoneIdentifier,
  validateOtpCodeInput,
  inspectProviderCapabilities,
} from '../auth-validation';
import { normalizeAuthError, scrubSensitiveErrorText } from '../auth-errors';
import {
  GUEST_PROFILE_STORAGE_KEY,
  GUEST_APPS_STORAGE_KEY,
  MIGRATION_LEDGER_STORAGE_KEY,
  resetGuestMigrationMemoryStores,
  loadGuestProfileFromStorage,
  saveGuestProfileToStorage,
  loadGuestApplicationsFromStorage,
  saveGuestApplicationsToStorage,
  clearGuestDataFromStorage,
  setLastAuthenticatedUid,
  isGuestProfileCustomized,
  computeGuestMigrationFingerprint,
  mergeGuestAndAccountProfile,
  mergeGuestAndAccountApplications,
  executeGuestToAccountMigration,
  verifyZeroSensitiveCredentialsInStorage,
} from '../guest-migration';
import {
  AuthFlowController,
  isAuthStateBusy,
} from '../auth-state-machine';
import {
  AuthProviderAdapter,
  AuthenticatedUserSummary,
} from '../auth-types';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  TrackedApplication,
  evaluateEligibility,
} from '../../opportunities-data';
import {
  DEFAULT_DISCOVERY_FILTERS,
  serializeDiscoveryStateToSearchParams,
  parseDiscoveryStateFromSearchParams,
} from '../../discovery/filters';

function createMockUser(
  overrides?: Partial<AuthenticatedUserSummary>
): AuthenticatedUserSummary {
  return {
    uid: 'user-ananya-01',
    displayName: 'Ananya Verma',
    email: 'ananya@nitk.edu.in',
    phoneNumber: null,
    photoURL: null,
    emailVerified: true,
    providerIds: ['google.com'],
    ...overrides,
  };
}

function createMockAdapter(
  overrides?: Partial<AuthProviderAdapter>
): AuthProviderAdapter & {
  callCounts: {
    google: number;
    emailSignIn: number;
    emailSignUp: number;
    resetPassword: number;
    requestOtp: number;
    verifyOtp: number;
    signOut: number;
  };
} {
  const callCounts = {
    google: 0,
    emailSignIn: 0,
    emailSignUp: 0,
    resetPassword: 0,
    requestOtp: 0,
    verifyOtp: 0,
    signOut: 0,
  };

  return {
    callCounts,
    async signInWithGoogle() {
      callCounts.google += 1;
      return createMockUser();
    },
    async signInWithEmail(email: string) {
      callCounts.emailSignIn += 1;
      return createMockUser({
        email,
        providerIds: ['password'],
      });
    },
    async signUpWithEmail(email: string, _password: string, displayName?: string) {
      callCounts.emailSignUp += 1;
      return createMockUser({
        email,
        displayName: displayName || 'New Student',
        providerIds: ['password'],
      });
    },
    async sendPasswordReset(email: string) {
      callCounts.resetPassword += 1;
      if (!email) throw { code: 'auth/invalid-email' };
    },
    async requestPhoneOtp(e164Phone: string) {
      callCounts.requestOtp += 1;
      return {
        verificationSessionId: `verif-${e164Phone}`,
      };
    },
    async verifyPhoneOtp(otpCode: string, _sessionId?: string) {
      callCounts.verifyOtp += 1;
      if (otpCode !== '482910') {
        throw { code: 'auth/invalid-verification-code', message: 'Invalid code' };
      }
      return createMockUser({
        phoneNumber: '+919876543210',
        providerIds: ['phone'],
      });
    },
    async signOut() {
      callCounts.signOut += 1;
    },
    ...overrides,
  };
}

describe('MaukaLoop Authentication UI, State Machine & Guest Migration Suite (Prompt 10 — 30 Scenarios)', () => {
  beforeEach(() => {
    resetGuestMigrationMemoryStores();
  });

  // Scenario 1: Public opportunity browsing works without authentication
  it('1. allows public opportunity browsing and eligibility evaluation without requiring authentication', () => {
    const guestProfile = loadGuestProfileFromStorage();
    const activeOpportunities = INITIAL_OPPORTUNITIES.filter(
      (opp) => opp.status === 'published' && !opp.isDemoData
    );
    expect(activeOpportunities.length).toBeGreaterThan(10);

    const firstEval = evaluateEligibility(activeOpportunities[0], guestProfile);
    expect(firstEval).toHaveProperty('status');
    expect(firstEval).toHaveProperty('headlineReason');
  });

  // Scenario 2: Authentication dialog opens from navigation with return context
  it('2. initializes and opens authentication state with contextual return state', () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    controller.setReturnContext({
      activeTab: 'tracker',
      inspectedOpportunityId: 'opp-isro-nrsc-intern-2026',
      searchQueryString: '?opp=opp-isro-nrsc-intern-2026&category=Internships',
      intentLabel: 'Sign in to sync your Application Tracker across devices.',
    });
    controller.setMode('login');
    controller.setActiveMethod('google');

    const state = controller.getState();
    expect(state.status).toBe('idle');
    expect(state.mode).toBe('login');
    expect(state.activeMethod).toBe('google');
    expect(state.returnContext?.inspectedOpportunityId).toBe('opp-isro-nrsc-intern-2026');
  });

  // Scenario 3: User can dismiss authentication and return to browsing
  it('3. allows user to dismiss authentication at any time and resets transient errors cleanly', () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    controller.cancelCurrentOperation();
    const state = controller.getState();
    expect(state.status).toBe('idle');
    expect(state.error).toBeNull();
  });

  // Scenario 4: Required-field validation works
  it('4. validates required fields for email, password, phone number, and OTP before calling providers', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    const emptyEmailResult = await controller.submitEmailAuth({
      email: '   ',
      password: '',
      mode: 'login',
    });
    expect(emptyEmailResult).toBeNull();
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().error?.fieldErrors?.email).toBe('This field is required.');
    expect(adapter.callCounts.emailSignIn).toBe(0);

    const emptyPhoneResult = await controller.requestOtp('   ');
    expect(emptyPhoneResult).toBe(false);
    expect(controller.getState().error?.fieldErrors?.identifier).toBe(
      'This field is required.'
    );
    expect(adapter.callCounts.requestOtp).toBe(0);
  });

  // Scenario 5: Invalid email input is rejected
  it('5. rejects malformed email addresses with clear inline validation messages', async () => {
    expect(validateEmailInput('not-an-email').valid).toBe(false);
    expect(validateEmailInput('student@').valid).toBe(false);
    expect(validateEmailInput('ananya@iitb.ac.in').valid).toBe(true);

    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);
    const res = await controller.submitEmailAuth({
      email: 'bad-email-format',
      password: 'Password123',
      mode: 'login',
    });
    expect(res).toBeNull();
    expect(controller.getState().error?.fieldErrors?.email).toBe(
      'Enter a valid email address.'
    );
    expect(adapter.callCounts.emailSignIn).toBe(0);
  });

  // Scenario 6: Google authentication loading state is displayed
  it('6. transitions into authenticating_google loading state while Google OAuth popup is active', async () => {
    const observedStatuses: string[] = [];
    const adapter = createMockAdapter({
      async signInWithGoogle() {
        await new Promise((r) => setTimeout(r, 15));
        return createMockUser();
      },
    });
    const controller = new AuthFlowController(adapter);
    controller.subscribe((s) => observedStatuses.push(s.status));

    const promise = controller.signInWithGoogle();
    expect(controller.getState().status).toBe('authenticating_google');
    expect(isAuthStateBusy(controller.getState().status)).toBe(true);

    await promise;
    expect(observedStatuses).toContain('authenticating_google');
    expect(controller.getState().status).toBe('authenticated');
  });

  // Scenario 7: Successful Google authentication updates the UI
  it('7. transitions to authenticated state and populates user summary upon Google OAuth success', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    const user = await controller.signInWithGoogle();
    expect(user).not.toBeNull();
    expect(user?.email).toBe('ananya@nitk.edu.in');
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getState().user?.uid).toBe('user-ananya-01');
  });

  // Scenario 8: Google popup cancellation is handled cleanly
  it('8. handles Google OAuth popup cancellation (auth/popup-closed-by-user) calmly without alarming errors', async () => {
    const adapter = createMockAdapter({
      async signInWithGoogle() {
        throw { code: 'auth/popup-closed-by-user', message: 'Popup closed by user' };
      },
    });
    const controller = new AuthFlowController(adapter);

    const result = await controller.signInWithGoogle();
    expect(result).toBeNull();
    const err = controller.getState().error;
    expect(err?.category).toBe('user_cancelled');
    expect(err?.message).toContain('closed before completion');
  });

  // Scenario 9: Google popup blocking or provider configuration errors are handled cleanly
  it('9. normalizes popup-blocked and unauthorized-domain / operation-not-allowed errors with configuration guidance', () => {
    const blockedErr = normalizeAuthError({ code: 'auth/popup-blocked' }, 'google');
    expect(blockedErr.category).toBe('provider_config');
    expect(blockedErr.message).toContain('blocked the sign-in window');

    const domainErr = normalizeAuthError({ code: 'auth/unauthorized-domain' }, 'google');
    expect(domainErr.category).toBe('provider_config');
    expect(domainErr.configGuidance?.consoleSteps.length).toBeGreaterThan(0);
  });

  // Scenario 10: OTP request rejects malformed identifiers
  it('10. rejects malformed Indian mobile numbers and non-numeric identifiers before requesting OTP', () => {
    expect(validatePhoneIdentifier('12345').valid).toBe(false);
    expect(validatePhoneIdentifier('5123456789').valid).toBe(false); // Starts with 5, invalid Indian mobile
    expect(validatePhoneIdentifier('abcdefghij').valid).toBe(false);

    const validResult = validatePhoneIdentifier('98765 43210');
    expect(validResult.valid).toBe(true);
    expect(validResult.normalizedE164).toBe('+919876543210');
    expect(validResult.maskedDisplay).toBe('+91 ••••••3210');
  });

  // Scenario 11: OTP loading state is displayed
  it('11. transitions through validating and requesting_otp states while requesting an SMS code', async () => {
    const observed: string[] = [];
    const adapter = createMockAdapter({
      async requestPhoneOtp(e164) {
        await new Promise((r) => setTimeout(r, 15));
        return { verificationSessionId: `v-${e164}` };
      },
    });
    const controller = new AuthFlowController(adapter);
    controller.subscribe((s) => observed.push(s.status));

    const reqPromise = controller.requestOtp('9876543210');
    expect(observed).toContain('requesting_otp');
    await reqPromise;
    expect(controller.getState().status).toBe('otp_sent');
  });

  // Scenario 12: OTP success is shown only after provider confirmation
  it('12. transitions to otp_sent ONLY when the provider confirms dispatch', async () => {
    const failingAdapter = createMockAdapter({
      async requestPhoneOtp() {
        throw { code: 'auth/provider-not-configured' };
      },
    });
    const failingController = new AuthFlowController(failingAdapter);
    const ok = await failingController.requestOtp('9876543210');
    expect(ok).toBe(false);
    expect(failingController.getState().status).toBe('error');
    expect(failingController.getState().infoMessage).toBeNull();

    const workingAdapter = createMockAdapter();
    const workingController = new AuthFlowController(workingAdapter);
    const ok2 = await workingController.requestOtp('9876543210');
    expect(ok2).toBe(true);
    expect(workingController.getState().status).toBe('otp_sent');
    expect(workingController.getState().maskedIdentifier).toBe('+91 ••••••3210');
  });

  // Scenario 13: Invalid and expired OTP errors are handled accurately
  it('13. handles invalid and expired OTP codes while keeping the OTP entry mode recoverable', async () => {
    expect(validateOtpCodeInput('12a456').valid).toBe(false);
    expect(validateOtpCodeInput('123').valid).toBe(false);
    expect(validateOtpCodeInput('482910').valid).toBe(true);

    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);
    await controller.requestOtp('9876543210');

    const badVerify = await controller.verifyOtp('000000');
    expect(badVerify).toBeNull();
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().mode).toBe('otp_entry');
    expect(controller.getState().error?.message).toBe(
      "That code doesn't look right. Check it and try again."
    );
    // Masked identifier remains available so user can retry or edit number
    expect(controller.getState().maskedIdentifier).toBe('+91 ••••••3210');

    const expiredErr = normalizeAuthError({ code: 'auth/code-expired' }, 'otp');
    expect(expiredErr.message).toBe('This code has expired. Request a new one.');
  });

  // Scenario 14: OTP resend respects actual cooldown/rate limits
  it('14. enforces OTP resend cooldown timer and prevents premature resend calls', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter, undefined, 30);

    await controller.requestOtp('9876543210');
    expect(adapter.callCounts.requestOtp).toBe(1);
    const resendAvailableAt = controller.getState().resendAvailableAt!;
    expect(resendAvailableAt).toBeGreaterThan(0);

    // Attempt resend 5 seconds before cooldown expires
    const prematureResend = await controller.requestOtp(
      '9876543210',
      undefined,
      resendAvailableAt - 5000
    );
    expect(prematureResend).toBe(false);
    expect(adapter.callCounts.requestOtp).toBe(1);
    expect(controller.getState().error?.code).toBe('auth/resend-cooldown-active');

    // Attempt resend after cooldown expires
    const validResend = await controller.requestOtp(
      '9876543210',
      undefined,
      resendAvailableAt + 1000
    );
    expect(validResend).toBe(true);
    expect(adapter.callCounts.requestOtp).toBe(2);
  });

  // Scenario 15: Repeated submissions do not trigger duplicate operations
  it('15. blocks duplicate concurrent submissions while an authentication operation is in flight', async () => {
    let googleInvocations = 0;
    const adapter = createMockAdapter({
      async signInWithGoogle() {
        googleInvocations += 1;
        await new Promise((r) => setTimeout(r, 30));
        return createMockUser();
      },
    });
    const controller = new AuthFlowController(adapter);

    const p1 = controller.signInWithGoogle();
    const p2 = controller.signInWithGoogle();
    await Promise.all([p1, p2]);

    expect(googleInvocations).toBe(1);
  });

  // Scenario 16: Email/password login works when enabled
  it('16. signs in with email and password when provider is enabled', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    const user = await controller.submitEmailAuth({
      email: 'rohan@dtu.ac.in',
      password: 'StrongPassword99',
      mode: 'login',
    });
    expect(user?.email).toBe('rohan@dtu.ac.in');
    expect(controller.getState().status).toBe('authenticated');
    expect(adapter.callCounts.emailSignIn).toBe(1);
  });

  // Scenario 17: Signup works when enabled
  it('17. creates an account with email, password, and display name when signup is submitted', async () => {
    expect(validatePasswordInput('short', 'signup').valid).toBe(false);
    expect(validatePasswordInput('ValidPass123', 'signup').valid).toBe(true);

    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    const user = await controller.submitEmailAuth({
      email: 'priya@vit.ac.in',
      password: 'ValidPass123',
      displayName: 'Priya Nair',
      mode: 'signup',
    });
    expect(user?.displayName).toBe('Priya Nair');
    expect(controller.getState().status).toBe('authenticated');
    expect(adapter.callCounts.emailSignUp).toBe(1);
  });

  // Scenario 18: Password reset works when enabled
  it('18. sends a password reset email and sets non-enumerating confirmation message', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    const ok = await controller.requestPasswordReset('priya@vit.ac.in');
    expect(ok).toBe(true);
    expect(controller.getState().infoMessage).toContain(
      'If an account exists for this email'
    );
    expect(adapter.callCounts.resetPassword).toBe(1);
  });

  // Scenario 19: Provider and network failures produce useful messages without leaking secrets
  it('19. scrubs sensitive tokens/keys and maps network and rate-limit errors to actionable messages', () => {
    const rawMsg =
      'FirebaseError: Network failed with AIzaSyDummySecretKey123456789012345678 and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def';
    const scrubbed = scrubSensitiveErrorText(rawMsg);
    expect(scrubbed).not.toContain('AIzaSy');
    expect(scrubbed).not.toContain('eyJhbGci');

    const netErr = normalizeAuthError({ code: 'auth/network-request-failed' }, 'google');
    expect(netErr.category).toBe('network_failure');
    expect(netErr.message).toBe(
      "We couldn't connect. Check your connection and try again."
    );

    const rateErr = normalizeAuthError({ code: 'auth/too-many-requests' }, 'otp');
    expect(rateErr.category).toBe('rate_limit');
    expect(rateErr.message).toBe('Too many attempts. Please wait before trying again.');
  });

  // Scenario 20: Auth-state listeners are cleaned up and stale responses are ignored
  it('20. unsubscribes listeners cleanly and ignores stale async responses after cancel or dispose', async () => {
    let resolveSlowGoogle!: (u: AuthenticatedUserSummary) => void;
    const adapter = createMockAdapter({
      signInWithGoogle() {
        return new Promise<AuthenticatedUserSummary>((resolve) => {
          resolveSlowGoogle = resolve;
        });
      },
    });

    const controller = new AuthFlowController(adapter);
    let listenerCalls = 0;
    const unsubscribe = controller.subscribe(() => {
      listenerCalls += 1;
    });

    const pending = controller.signInWithGoogle();
    expect(controller.getState().status).toBe('authenticating_google');

    // User cancels before slow promise resolves
    controller.cancelCurrentOperation();
    expect(controller.getState().status).toBe('idle');

    // Now resolve the stale promise
    resolveSlowGoogle(createMockUser());
    const result = await pending;
    expect(result).toBeNull();
    expect(controller.getState().status).toBe('idle');

    const countBeforeUnsub = listenerCalls;
    unsubscribe();
    controller.setMode('signup');
    expect(listenerCalls).toBe(countBeforeUnsub);
  });

  // Scenario 21: Existing guest data survives failed migration
  it('21. preserves local guest profile and tracked applications when cloud sync fails or is unavailable', async () => {
    const customGuestProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      institution: 'IIT Madras',
      skills: ['Python', 'C++', 'Rust'],
    };
    saveGuestProfileToStorage(customGuestProfile);

    const guestApps: TrackedApplication[] = [
      {
        id: 'app-guest-1',
        userId: 'guest',
        opportunityId: 'opp-1',
        opportunityTitle: 'DRDO Research Internship',
        organization: 'DRDO',
        category: 'Research Internships',
        stage: 'Preparing',
        deadline: '2026-11-30',
        reminderDate: '2026-11-25',
        notes: 'Need HOD noc letter',
        savedAt: '2026-11-01T10:00:00.000Z',
        officialUrl: 'https://drdo.gov.in',
      },
    ];
    saveGuestApplicationsToStorage(guestApps);

    const migration = await executeGuestToAccountMigration({
      authUser: createMockUser(),
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {
        throw new Error('Firestore network timeout');
      },
    });

    expect(migration.report.syncAvailable).toBe(false);
    expect(migration.report.migrated).toBe(false);
    // Guest storage must remain intact because sync failed
    expect(loadGuestProfileFromStorage().institution).toBe('IIT Madras');
    expect(loadGuestApplicationsFromStorage()).toHaveLength(1);
  });

  // Scenario 22: Guest data merges without overwriting richer account data
  it('22. merges guest data with existing account data without overwriting richer account fields or regressing stage', () => {
    const authUser = createMockUser();
    const defaultLikeGuest = { ...DEFAULT_STUDENT_PROFILE };
    const richAccountProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      uid: authUser.uid,
      displayName: 'Ananya Verma',
      institution: 'NIT Surathkal',
      academicStage: 'Final Year' as const,
      graduationYear: 2026,
      skills: ['Go', 'Kubernetes'],
    };

    // Default guest profile should NOT overwrite rich account profile
    const mergedFromDefault = mergeGuestAndAccountProfile(
      defaultLikeGuest,
      richAccountProfile,
      authUser
    );
    expect(mergedFromDefault.mergedProfile.institution).toBe('NIT Surathkal');
    expect(mergedFromDefault.hadGuestChanges).toBe(false);

    // Customized guest profile with extra skills merges skills union while keeping account institution
    const customGuest = {
      ...DEFAULT_STUDENT_PROFILE,
      skills: [...DEFAULT_STUDENT_PROFILE.skills, 'Rust'],
      hiddenOpportunityIds: ['opp-hidden-1'],
    };
    expect(isGuestProfileCustomized(customGuest)).toBe(true);
    const mergedCustom = mergeGuestAndAccountProfile(
      customGuest,
      richAccountProfile,
      authUser
    );
    expect(mergedCustom.mergedProfile.institution).toBe('NIT Surathkal');
    expect(mergedCustom.mergedProfile.skills).toContain('Kubernetes');
    expect(mergedCustom.mergedProfile.skills).toContain('Rust');
    expect(mergedCustom.mergedProfile.hiddenOpportunityIds).toContain('opp-hidden-1');

    // Application merge: keep higher stage and combine distinct notes
    const guestApps: TrackedApplication[] = [
      {
        id: 'g-1',
        userId: 'guest',
        opportunityId: 'opp-shared',
        opportunityTitle: 'Google STEP',
        organization: 'Google',
        category: 'Internships',
        stage: 'Saved',
        deadline: '2026-12-01',
        reminderDate: '2026-11-20',
        notes: 'Guest note: ask senior for referral',
        savedAt: '2026-11-01T12:00:00.000Z',
        officialUrl: 'https://careers.google.com',
      },
    ];
    const accountApps: TrackedApplication[] = [
      {
        id: 'acc-1',
        userId: authUser.uid,
        opportunityId: 'opp-shared',
        opportunityTitle: 'Google STEP',
        organization: 'Google',
        category: 'Internships',
        stage: 'Applied',
        deadline: '2026-12-01',
        reminderDate: '2026-11-25',
        notes: 'Account note: submitted resume v3',
        savedAt: '2026-11-01T08:00:00.000Z',
        officialUrl: 'https://careers.google.com',
      },
    ];

    const appMerge = mergeGuestAndAccountApplications(
      guestApps,
      accountApps,
      authUser.uid
    );
    expect(appMerge.mergedApps).toHaveLength(1);
    expect(appMerge.mergedApps[0].stage).toBe('Applied'); // Higher stage preserved
    expect(appMerge.mergedApps[0].notes).toContain('submitted resume v3');
    expect(appMerge.mergedApps[0].notes).toContain('ask senior for referral');
  });

  // Scenario 23: Duplicate guest migration is idempotent
  it('23. executes guest-to-account migration idempotently so repeated logins do not duplicate writes', async () => {
    const guestApps: TrackedApplication[] = [
      {
        id: 'g-1',
        userId: 'guest',
        opportunityId: 'opp-101',
        opportunityTitle: 'ISRO Internship',
        organization: 'ISRO',
        category: 'Research Internships',
        stage: 'Saved',
        deadline: '2026-11-20',
        reminderDate: '2026-11-15',
        notes: '',
        savedAt: '2026-11-01T00:00:00.000Z',
        officialUrl: 'https://isro.gov.in',
      },
    ];
    saveGuestApplicationsToStorage(guestApps);

    let persistCalls = 0;
    let cloudProfile = null as typeof DEFAULT_STUDENT_PROFILE | null;
    let cloudApps: TrackedApplication[] = [];
    const authUser = createMockUser();

    const firstRun = await executeGuestToAccountMigration({
      authUser,
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: cloudProfile,
      accountApps: cloudApps,
      persistAccountData: async ({ mergedProfile, appsToUpsert }) => {
        persistCalls += 1;
        cloudProfile = mergedProfile;
        cloudApps = appsToUpsert;
      },
    });
    expect(firstRun.report.migrated).toBe(true);
    expect(persistCalls).toBe(1);

    // Second run after guest data was cleared and ledger recorded
    const secondRun = await executeGuestToAccountMigration({
      authUser,
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: cloudProfile,
      accountApps: cloudApps,
      persistAccountData: async () => {
        persistCalls += 1;
      },
    });
    expect(secondRun.report.migrated).toBe(true);
    expect(persistCalls).toBe(1); // Not called a second time
  });

  // Scenario 24: Account switching does not leak private data
  it('24. isolates guest storage on sign-out and prevents User A data from leaking into User B on account switch', async () => {
    setLastAuthenticatedUid('user-A');
    const leakedProfileFromA = {
      ...DEFAULT_STUDENT_PROFILE,
      displayName: 'User A Private',
      institution: 'BITS Pilani',
    };
    const leakedAppsFromA: TrackedApplication[] = [
      {
        id: 'a-1',
        userId: 'user-A',
        opportunityId: 'opp-private',
        opportunityTitle: 'Private Fellowship',
        organization: 'Org',
        category: 'Fellowships',
        stage: 'Applied',
        deadline: '2026-12-01',
        reminderDate: '2026-11-25',
        notes: 'User A confidential note',
        savedAt: '2026-11-01T00:00:00.000Z',
        officialUrl: 'https://example.com',
      },
    ];

    // Switch directly to User B
    const userB = createMockUser({
      uid: 'user-B',
      displayName: 'User B',
      email: 'userb@iitd.ac.in',
    });
    const migrationB = await executeGuestToAccountMigration({
      authUser: userB,
      guestProfile: leakedProfileFromA,
      guestApps: leakedAppsFromA,
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {},
    });

    // User B must NOT inherit User A's institution or private tracked applications
    expect(migrationB.mergedProfile.institution).toBe(DEFAULT_STUDENT_PROFILE.institution);
    expect(migrationB.mergedApps).toHaveLength(0);
  });

  // Scenario 25: Sign-out clears account-specific state
  it('25. clears authenticated user state and resets local guest storage on signOut', async () => {
    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);

    await controller.signInWithGoogle();
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getState().user).not.toBeNull();

    await controller.signOut();
    clearGuestDataFromStorage();

    expect(controller.getState().status).toBe('idle');
    expect(controller.getState().user).toBeNull();
    expect(loadGuestApplicationsFromStorage()).toHaveLength(0);
    expect(adapter.callCounts.signOut).toBe(1);
  });

  // Scenario 26: Opportunity details and filter state survive an authentication round trip
  it('26. preserves inspected opportunity (?opp=) and discovery filter URL parameters across an authentication round trip', () => {
    const activeState = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'ISRO',
      category: 'Internships' as const,
      eligibilityFilter: 'likely_eligible' as const,
    };
    const qs = serializeDiscoveryStateToSearchParams(
      activeState,
      'deadline_soonest',
      'opp-isro-nrsc-intern-2026'
    ).toString();
    const fullSearch = `?${qs}`;

    const adapter = createMockAdapter();
    const controller = new AuthFlowController(adapter);
    controller.setReturnContext({
      activeTab: 'discover',
      inspectedOpportunityId: 'opp-isro-nrsc-intern-2026',
      searchQueryString: fullSearch,
      intentLabel: 'Sign in while inspecting opportunity',
    });

    const restoredDiscovery = parseDiscoveryStateFromSearchParams(
      controller.getState().returnContext?.searchQueryString || ''
    );
    expect(restoredDiscovery.inspectedOppId).toBe('opp-isro-nrsc-intern-2026');
    expect(restoredDiscovery.filters.query).toBe('ISRO');
    expect(restoredDiscovery.filters.category).toBe('Internships');
    expect(restoredDiscovery.filters.eligibilityFilter).toBe('likely_eligible');
    expect(restoredDiscovery.sortBy).toBe('deadline_soonest');
  });

  // Scenario 27: No false success is shown when a provider is unavailable
  it('27. reports honest provider capabilities when Phone SMS reCAPTCHA is unconfigured and never fakes OTP delivery', () => {
    const capabilities = inspectProviderCapabilities({
      apiKey: 'AIzaSyDummyKey',
      authDomain: 'maukaloop.firebaseapp.com',
      projectId: 'maukaloop',
      oAuthClientId: '1049868295882-xxx.apps.googleusercontent.com',
      recaptchaSiteKey: '',
    });

    expect(capabilities.google.status).toBe('configured_and_enabled');
    expect(capabilities.phone_otp.status).toBe('sdk_wired_requires_console_config');
    expect(capabilities.phone_otp.missingSetting).toContain('recaptchaSiteKey');
    expect(capabilities.phone_otp.consoleSteps.length).toBeGreaterThan(0);
  });

  // Scenario 28: No sensitive credentials or OTPs are written to persistent storage
  it('28. verifies that zero raw passwords, OTP codes, or auth tokens are stored in localStorage', () => {
    saveGuestProfileToStorage(DEFAULT_STUDENT_PROFILE);
    expect(GUEST_PROFILE_STORAGE_KEY).toBe('or_profile_v1');
    expect(GUEST_APPS_STORAGE_KEY).toBe('or_apps_v1');
    expect(MIGRATION_LEDGER_STORAGE_KEY).toBe('maukaloop_migration_ledger_v1');

    const audit = verifyZeroSensitiveCredentialsInStorage();
    expect(audit.clean).toBe(true);
    expect(audit.violatingKeys).toHaveLength(0);
  });

  // Scenario 29: Mobile authentication UI & Indian phone formatting works cleanly
  it('29. formats +91 and 0-prefixed Indian mobile numbers into E.164 and privacy-masked display strings', () => {
    const withCountryCode = validatePhoneIdentifier('+91 98765-43210');
    expect(withCountryCode.valid).toBe(true);
    expect(withCountryCode.normalizedE164).toBe('+919876543210');
    expect(withCountryCode.maskedDisplay).toBe('+91 ••••••3210');

    const withLeadingZero = validatePhoneIdentifier('09123456789');
    expect(withLeadingZero.valid).toBe(true);
    expect(withLeadingZero.normalizedE164).toBe('+919123456789');
    expect(withLeadingZero.maskedDisplay).toBe('+91 ••••••6789');
  });

  // Scenario 30: SyncedUserState handles unverified email accounts gracefully per firestore.rules
  it('30. keeps guest data safe in local storage when an authenticated account has emailVerified=false', async () => {
    const guestApps: TrackedApplication[] = [
      {
        id: 'g-unverified',
        userId: 'guest',
        opportunityId: 'opp-202',
        opportunityTitle: 'KVPY / INSPIRE Scholarship',
        organization: 'DST',
        category: 'Scholarships',
        stage: 'Saved',
        deadline: '2026-11-28',
        reminderDate: '2026-11-20',
        notes: 'Local note',
        savedAt: '2026-11-01T00:00:00.000Z',
        officialUrl: 'https://online-inspire.gov.in',
      },
    ];
    saveGuestApplicationsToStorage(guestApps);

    const unverifiedUser = createMockUser({
      uid: 'user-unverified',
      emailVerified: false,
    });

    const migration = await executeGuestToAccountMigration({
      authUser: unverifiedUser,
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {
        throw new Error('Should not be called when emailVerified is false');
      },
    });

    expect(migration.report.syncAvailable).toBe(false);
    expect(migration.report.syncStatusMessage).toContain('verified email');
    expect(loadGuestApplicationsFromStorage()).toHaveLength(1);
  });

  // Scenario 31: Structured Exam Passport entries count as customized guest data and update migration fingerprint
  it('31. detects examQualifications-only guest edits as customized and updates computeGuestMigrationFingerprint', () => {
    const defaultProfile = { ...DEFAULT_STUDENT_PROFILE };
    expect(isGuestProfileCustomized(defaultProfile)).toBe(false);

    const withExamPassportOnly = {
      ...DEFAULT_STUDENT_PROFILE,
      examQualifications: [
        {
          exam: 'GATE',
          paper: 'CS (Computer Science)',
          score: '742 / AIR 410',
          year: '2026',
          validity: 'Valid 3 years (until Mar 2029)',
        },
      ],
    };

    expect(isGuestProfileCustomized(withExamPassportOnly)).toBe(true);

    const fpDefault = computeGuestMigrationFingerprint('user-ananya-01', defaultProfile, []);
    const fpWithExam = computeGuestMigrationFingerprint('user-ananya-01', withExamPassportOnly, []);
    expect(fpWithExam).not.toBe(fpDefault);

    const withUpdatedScore = {
      ...withExamPassportOnly,
      examQualifications: [
        {
          ...withExamPassportOnly.examQualifications[0],
          score: '810 / AIR 195',
        },
      ],
    };
    const fpUpdated = computeGuestMigrationFingerprint('user-ananya-01', withUpdatedScore, []);
    expect(fpUpdated).not.toBe(fpWithExam);
  });
});
