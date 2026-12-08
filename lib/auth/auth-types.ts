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

export interface AuthenticatedUserSummary {
  uid: string;
  supabaseUserId?: string | null;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  providerIds: string[];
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
