import { OpportunityCategory } from '@/lib/opportunities-data';

export type AuthFlowStatus =
  | 'idle'
  | 'validating'
  | 'requesting_otp'
  | 'otp_sent'
  | 'verifying_otp'
  | 'authenticating_google'
  | 'authenticating_email'
  | 'authenticated'
  | 'recovering_password'
  | 'error';

export type AuthViewMode =
  | 'login'
  | 'signup'
  | 'otp_entry'
  | 'verification_success'
  | 'link_expired'
  | 'resend_link'
  | 'password_reset'
  | 'account_summary';

export type AuthFlowMode = AuthViewMode;

export type AuthMethodTab = 'google' | 'otp' | 'email';

export type AuthErrorCategory =
  | 'field_validation'
  | 'auth_failure'
  | 'network_failure'
  | 'provider_config'
  | 'rate_limit'
  | 'user_cancelled';

export interface ProviderConfigurationRequirement {
  providerId: 'google.com' | 'phone' | 'password';
  providerLabel: string;
  status: 'configured_and_enabled' | 'sdk_wired_requires_console_config' | 'unavailable';
  missingSetting: string;
  requiredEnvVars: string[];
  consoleSteps: string[];
  domainAndSecurityRequirements: string[];
  localTestingPath: string;
}

export type AuthFieldKey =
  | 'email'
  | 'password'
  | 'displayName'
  | 'identifier'
  | 'otpCode';

export interface NormalizedAuthError {
  code: string;
  category: AuthErrorCategory;
  message: string;
  fieldErrors?: Partial<Record<AuthFieldKey, string>>;
  configGuidance?: ProviderConfigurationRequirement;
}

export interface AuthReturnContext {
  intentLabel?: string;
  returnTab?: string;
  activeTab?: string;
  returnOppId?: string | null;
  inspectedOpportunityId?: string | null;
  searchQuery?: string;
  searchQueryString?: string;
  selectedCategory?: OpportunityCategory | 'All';
  onSuccessCallback?: () => Promise<void> | void;
}

export type AuthIdentityKind = 'guest' | 'firebase' | 'supabase';

export type CrossProviderBridgeStatus =
  | 'not_applicable'
  | 'firebase_native'
  | 'supabase_session_no_firebase_bridge';

export interface CanonicalIdentityCapabilities {
  /** True ONLY when backed by a genuine Firebase Client SDK User session */
  hasFirebaseAuth: boolean;
  /** True ONLY when backed by a verified server-side Supabase Auth session */
  hasSupabaseSession: boolean;
  /** True ONLY when direct client-side Firestore access is backed by a genuine verified Firebase Auth session */
  canAccessFirestoreDirectly: boolean;
  /** True ONLY when backed by a genuine verified Firebase Auth session with verified server/token admin claims */
  canPerformAdminFirestoreActions: boolean;
}

/**
 * Single canonical client-side application identity model.
 * Strictly separates guests, genuine Firebase Auth users, and verified Supabase Auth sessions.
 * UI summaries derived from this model cannot grant Firestore access or administrative privileges.
 */
export interface CanonicalAppIdentity {
  kind: AuthIdentityKind;
  authenticated: boolean;
  /** Canonical application UID (Firebase Auth UID or server-bridged canonical UID); null for guests */
  canonicalUid: string | null;
  /** Genuine Firebase Auth UID ONLY when authenticated via Firebase Auth; null for guests and Supabase-only sessions */
  firebaseAuthUid: string | null;
  /** Verified Supabase Auth user UUID ONLY when authenticated via Supabase Auth; null otherwise */
  supabaseUserId: string | null;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  providerIds: string[];
  capabilities: CanonicalIdentityCapabilities;
  bridgeStatus: CrossProviderBridgeStatus;
}

/**
 * UI-only authentication summary for presentation and client UX flows.
 * NEVER treat this summary as proof of Firebase Auth, database access, or admin authorization.
 */
export interface AuthenticatedUserSummary {
  uid: string;
  supabaseUserId?: string | null;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  providerIds: string[];
  authProvider?: Exclude<AuthIdentityKind, 'guest'>;
  hasFirebaseAuth?: boolean;
  hasSupabaseSession?: boolean;
  canAccessFirestoreDirectly?: boolean;
}

export interface GuestMigrationReport {
  migrated: boolean;
  uid: string | null;
  profileMerged: boolean;
  applicationsMergedCount: number;
  conflictsResolvedCount: number;
  syncAvailable: boolean;
  syncStatusMessage: string;
  timestamp: string;
  error?: string;
  /** True when guest data could not be durably persisted yet and remains safely queued on this device */
  pendingSync?: boolean;
  /** True when a subset of guest items succeeded while other items failed and remain pending retry */
  partialFailure?: boolean;
  /** Number of guest collections merged and confirmed */
  collectionsMergedCount?: number;
  /** Number of personal & scheduled reminders merged and confirmed */
  remindersMergedCount?: number;
  /** True when guest notification/display preferences were merged and confirmed */
  preferencesMerged?: boolean;
  /** True when local data belonging to a different authenticated user was detected and blocked from import */
  skippedForeignUserData?: boolean;
  /** Count of pending items still retained locally awaiting durable cloud persistence */
  remainingPendingCount?: number;
}

export interface AuthMachineState {
  status: AuthFlowStatus;
  mode: AuthViewMode;
  activeMethod: AuthMethodTab;
  email: string;
  displayName: string;
  identifier: string;
  maskedIdentifier: string;
  error: NormalizedAuthError | null;
  infoMessage: string | null;
  resendCooldownSeconds: number;
  resendAvailableAt: number | null;
  operationId: number;
  user: AuthenticatedUserSummary | null;
  returnContext: AuthReturnContext | null;
}

export interface AuthProviderAdapter {
  signInWithGoogle: () => Promise<AuthenticatedUserSummary>;
  requestEmailOtp?: (
    email: string
  ) => Promise<{
    maskedEmail: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }>;
  verifyEmailOtp?: (
    email: string,
    otpCode: string
  ) => Promise<AuthenticatedUserSummary>;
  signInWithEmail: (email: string, password: string) => Promise<AuthenticatedUserSummary>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<AuthenticatedUserSummary>;
  sendPasswordReset: (email: string) => Promise<void>;
  requestPhoneOtp: (phoneE164: string, recaptchaContainerId?: string) => Promise<{
    verificationSessionId: string;
  }>;
  verifyPhoneOtp: (
    otpCode: string,
    verificationSessionId?: string
  ) => Promise<AuthenticatedUserSummary>;
  signOut: () => Promise<void>;
}
