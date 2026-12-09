import {
  AuthenticatedUserSummary,
  AuthFlowStatus,
  AuthMachineState,
  AuthMethodTab,
  AuthProviderAdapter,
  AuthReturnContext,
  AuthViewMode,
  NormalizedAuthError,
} from '@/lib/auth/auth-types';
import { normalizeAuthError } from '@/lib/auth/auth-errors';
import {
  validateEmailInput,
  validateOtpCodeInput,
  validatePasswordInput,
  validatePhoneIdentifier,
} from '@/lib/auth/auth-validation';

export const DEFAULT_OTP_RESEND_COOLDOWN_SECONDS = 30;

export function createInitialAuthMachineState(
  overrides?: Partial<AuthMachineState>
): AuthMachineState {
  return {
    status: 'idle',
    mode: 'login',
    activeMethod: 'google',
    email: '',
    displayName: '',
    identifier: '',
    maskedIdentifier: '',
    error: null,
    infoMessage: null,
    resendCooldownSeconds: 0,
    resendAvailableAt: null,
    operationId: 0,
    user: null,
    returnContext: null,
    ...overrides,
  };
}

export function isAuthStateBusy(status: AuthFlowStatus): boolean {
  return (
    status === 'validating' ||
    status === 'requesting_otp' ||
    status === 'verifying_otp' ||
    status === 'authenticating_google' ||
    status === 'authenticating_email' ||
    status === 'recovering_password'
  );
}

/**
 * Explicit, testable Authentication State Machine Controller (Prompt 10 Section 6).
 * - Prevents duplicate concurrent submissions.
 * - Uses monotonically increasing `operationId` to discard stale async responses from cancelled/unmounted flows.
 * - Never sets `otp_sent` or `authenticated` unless the provider confirms success.
 * - Never displays both success (`infoMessage`) and `error` for the same operation.
 */
export class AuthFlowController {
  private state: AuthMachineState;
  private adapter: AuthProviderAdapter;
  private listeners = new Set<(state: AuthMachineState) => void>();
  private verificationSessionId: string | undefined;
  private disposed = false;
  private isSigningOut = false;
  private cooldownDurationSeconds: number;

  constructor(
    adapter: AuthProviderAdapter,
    initialOverrides?: Partial<AuthMachineState>,
    cooldownDurationSeconds = DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
  ) {
    this.adapter = adapter;
    this.state = createInitialAuthMachineState(initialOverrides);
    this.cooldownDurationSeconds = cooldownDurationSeconds;
  }

  public getState(): AuthMachineState {
    return { ...this.state };
  }

  public subscribe(listener: (state: AuthMachineState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.disposed = true;
    // Increment operationId so any in-flight async calls are ignored upon completion
    this.state = {
      ...this.state,
      operationId: this.state.operationId + 1,
    };
    this.listeners.clear();
  }

  public clearError(): void {
    if (this.disposed || !this.state.error) return;
    this.updateState({
      status: this.state.user
        ? 'authenticated'
        : this.state.mode === 'otp_entry'
          ? 'otp_sent'
          : 'idle',
      error: null,
    });
  }

  public cancelCurrentOperation(): void {
    const nextOpId = this.state.operationId + 1;
    this.updateState({
      status: this.state.user
        ? 'authenticated'
        : this.state.mode === 'otp_entry'
          ? 'otp_sent'
          : 'idle',
      operationId: nextOpId,
      error: null,
      infoMessage: null,
    });
  }

  public setMode(mode: AuthViewMode): void {
    if (isAuthStateBusy(this.state.status)) return;
    this.updateState({
      mode,
      status: this.state.user ? 'authenticated' : 'idle',
      error: null,
      infoMessage: null,
    });
  }

  public setActiveMethod(method: AuthMethodTab): void {
    if (isAuthStateBusy(this.state.status)) return;
    this.updateState({
      activeMethod: method,
      mode: method === 'otp' && this.state.status === 'otp_sent' ? 'otp_entry' : 'login',
      error: null,
      infoMessage: null,
    });
  }

  public setReturnContext(context: AuthReturnContext | null): void {
    this.updateState({ returnContext: context });
  }

  public updateInputs(inputs: {
    email?: string;
    displayName?: string;
    identifier?: string;
  }): void {
    this.updateState({
      email: inputs.email !== undefined ? inputs.email : this.state.email,
      displayName:
        inputs.displayName !== undefined ? inputs.displayName : this.state.displayName,
      identifier:
        inputs.identifier !== undefined ? inputs.identifier : this.state.identifier,
    });
  }

  public syncExternalAuthUser(
    user: AuthenticatedUserSummary | null,
    options?: { force?: boolean }
  ): void {
    if (this.disposed) return;
    if (this.isSigningOut && !options?.force) {
      return;
    }
    // Never let a background null restore overwrite an in-flight interactive authentication attempt
    if (!user && isAuthStateBusy(this.state.status) && !options?.force) {
      return;
    }
    const preserveVerificationSuccess =
      user && this.state.mode === 'verification_success';
    this.updateState({
      user,
      status: user ? 'authenticated' : 'idle',
      mode: user
        ? preserveVerificationSuccess
          ? 'verification_success'
          : 'account_summary'
        : this.state.mode === 'link_expired' || this.state.mode === 'resend_link'
          ? this.state.mode
          : 'login',
      error: this.state.mode === 'link_expired' ? this.state.error : null,
    });
  }

  /**
   * Transitions the state machine when returning from `/auth/callback` (Prompt 36).
   * Strictly requires a verified user session before reporting `authenticated`.
   */
  public handleEmailCallbackOutcome(params: {
    status: 'verified' | 'expired' | 'error';
    code?: string | null;
    email?: string | null;
    user?: AuthenticatedUserSummary | null;
  }): void {
    if (this.disposed) return;
    if (params.status === 'verified') {
      const verifiedUser = params.user ?? this.state.user;
      if (!verifiedUser || !verifiedUser.uid || verifiedUser.emailVerified !== true) {
        const normalized = normalizeAuthError(
          { code: 'AUTH_SESSION_NOT_ESTABLISHED' },
          'otp'
        );
        this.updateState({
          status: 'error',
          mode: 'link_expired',
          activeMethod: 'otp',
          user: null,
          error: normalized,
          infoMessage: null,
        });
        return;
      }

      this.updateState({
        status: 'authenticated',
        mode: 'verification_success',
        user: verifiedUser,
        error: null,
        infoMessage:
          params.code === 'AUTH_ALREADY_VERIFIED'
            ? 'Your email is already verified and your session is active.'
            : 'Email verified! Your EligibleIQ account is active.',
      });
      return;
    }

    const errorCode =
      params.code ||
      (params.status === 'expired'
        ? 'AUTH_EMAIL_LINK_EXPIRED'
        : 'AUTH_EMAIL_LINK_INVALID');

    const isGoogleCallbackError =
      errorCode === 'AUTH_GOOGLE_CANCELLED' ||
      errorCode === 'AUTH_GOOGLE_PROVIDER_ERROR' ||
      errorCode === 'OAUTH_INIT_FAILED' ||
      errorCode.startsWith('AUTH_OAUTH_');

    const normalized = normalizeAuthError(
      { code: errorCode },
      isGoogleCallbackError ? 'google' : 'otp'
    );
    const cleanEmail = (params.email || this.state.email || '').trim();

    this.updateState({
      status: 'error',
      mode: isGoogleCallbackError ? 'login' : 'link_expired',
      activeMethod: isGoogleCallbackError ? 'google' : 'otp',
      email: cleanEmail,
      identifier: cleanEmail,
      error: normalized,
      infoMessage: null,
    });
  }

  /**
   * 1. Google OAuth Flow
   */
  public async signInWithGoogle(): Promise<AuthenticatedUserSummary | null> {
    if (isAuthStateBusy(this.state.status) || this.isSigningOut) {
      return null;
    }

    const opId = this.nextOperationId();
    this.updateState({
      activeMethod: 'google',
      status: 'authenticating_google',
      error: null,
      infoMessage: null,
    });

    try {
      const user = await this.adapter.signInWithGoogle();
      if (!this.isCurrentOperation(opId)) return null;

      if (!user || !user.uid) {
        const err = new Error('Google sign-in did not return a verified session.') as Error & {
          code: string;
        };
        err.code = 'AUTH_SESSION_NOT_ESTABLISHED';
        throw err;
      }

      if (user.emailVerified !== true) {
        const err = new Error('Google account email is not verified.') as Error & {
          code: string;
        };
        err.code = 'AUTH_UNVERIFIED_EMAIL';
        throw err;
      }

      this.updateState({
        status: 'authenticated',
        mode: 'account_summary',
        user,
        error: null,
        infoMessage: 'Signed in with Google.',
      });
      await this.state.returnContext?.onSuccessCallback?.();
      return user;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return null;
      const normalized = normalizeAuthError(err, 'google');
      this.updateState({
        status: 'error',
        error: normalized,
        infoMessage: null,
      });
      return null;
    }
  }

  /**
   * 2. Request Numeric OTP (Firebase Phone SMS)
   */
  public async requestOtp(
    rawIdentifier?: string,
    recaptchaContainerId?: string,
    nowMs = Date.now()
  ): Promise<boolean> {
    if (isAuthStateBusy(this.state.status)) {
      return false;
    }

    const inputPhone =
      rawIdentifier !== undefined ? rawIdentifier : this.state.identifier;

    // Enforce cooldown if user is trying to resend before cooldown expires
    if (
      this.state.resendAvailableAt &&
      nowMs < this.state.resendAvailableAt &&
      this.state.maskedIdentifier
    ) {
      const remaining = Math.max(
        1,
        Math.ceil((this.state.resendAvailableAt - nowMs) / 1000)
      );
      this.updateState({
        status: 'error',
        resendCooldownSeconds: remaining,
        error: {
          code: 'auth/resend-cooldown-active',
          category: 'rate_limit',
          message: `Please wait ${remaining}s before requesting another code.`,
        },
        infoMessage: null,
      });
      return false;
    }

    this.updateState({
      activeMethod: 'otp',
      identifier: inputPhone,
      status: 'validating',
      error: null,
      infoMessage: null,
    });

    const validation = validatePhoneIdentifier(inputPhone);
    if (!validation.valid) {
      this.updateState({
        status: 'error',
        error: {
          code: 'auth/invalid-phone-number',
          category: 'field_validation',
          message: validation.error || 'Enter a valid 10-digit mobile number.',
          fieldErrors: {
            identifier: validation.error || 'Enter a valid 10-digit mobile number.',
          },
        },
        infoMessage: null,
      });
      return false;
    }

    const opId = this.nextOperationId();
    this.updateState({
      status: 'requesting_otp',
      identifier: inputPhone,
      maskedIdentifier: validation.maskedDisplay,
      error: null,
      infoMessage: null,
    });

    try {
      const result = await this.adapter.requestPhoneOtp(
        validation.normalizedE164,
        recaptchaContainerId
      );
      if (!this.isCurrentOperation(opId)) return false;

      this.verificationSessionId = result.verificationSessionId;
      const resendAvailableAt = Date.now() + this.cooldownDurationSeconds * 1000;

      this.updateState({
        status: 'otp_sent',
        mode: 'otp_entry',
        resendCooldownSeconds: this.cooldownDurationSeconds,
        resendAvailableAt,
        error: null,
        infoMessage: `Verification code sent to ${validation.maskedDisplay}.`,
      });
      return true;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return false;
      const normalized = normalizeAuthError(err, 'otp');
      this.updateState({
        status: 'error',
        error: normalized,
        infoMessage: null,
      });
      return false;
    }
  }

  /**
   * 3. Verify Numeric OTP Code
   */
  public async verifyOtp(rawCode: string): Promise<AuthenticatedUserSummary | null> {
    if (isAuthStateBusy(this.state.status)) {
      return null;
    }

    this.updateState({
      status: 'validating',
      error: null,
      infoMessage: null,
    });

    const validation = validateOtpCodeInput(rawCode);
    if (!validation.valid) {
      this.updateState({
        status: 'error',
        mode: 'otp_entry',
        error: {
          code: 'auth/invalid-verification-code',
          category: 'field_validation',
          message: validation.error || 'Enter the 6-digit numeric verification code.',
          fieldErrors: {
            otpCode: validation.error || 'Enter the 6-digit numeric verification code.',
          },
        },
        infoMessage: null,
      });
      return null;
    }

    const opId = this.nextOperationId();
    this.updateState({
      status: 'verifying_otp',
      mode: 'otp_entry',
      error: null,
      infoMessage: null,
    });

    try {
      const user = await this.adapter.verifyPhoneOtp(
        validation.sanitized,
        this.verificationSessionId
      );
      if (!this.isCurrentOperation(opId)) return null;

      this.verificationSessionId = undefined;
      this.updateState({
        status: 'authenticated',
        mode: 'account_summary',
        user,
        error: null,
        infoMessage: 'Mobile number verified and signed in.',
      });
      await this.state.returnContext?.onSuccessCallback?.();
      return user;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return null;
      const normalized = normalizeAuthError(err, 'otp');
      this.updateState({
        status: 'error',
        mode: 'otp_entry',
        error: normalized,
        infoMessage: null,
      });
      return null;
    }
  }

  /**
   * Support editing the original phone identifier and requesting a new code (Prompt 10 Section 3.B.10)
   */
  public editOtpIdentifier(): void {
    if (isAuthStateBusy(this.state.status)) return;
    this.verificationSessionId = undefined;
    this.updateState({
      status: 'idle',
      mode: 'login',
      activeMethod: 'otp',
      resendCooldownSeconds: 0,
      resendAvailableAt: null,
      error: null,
      infoMessage: null,
    });
  }

  /**
   * 3A. Request Passwordless 6-Digit Email OTP & Verification Link (Prompt 20)
   */
  public async requestEmailOtp(
    rawEmail?: string,
    nowMs = Date.now()
  ): Promise<boolean> {
    if (isAuthStateBusy(this.state.status) || this.isSigningOut) {
      return false;
    }

    const inputEmail =
      rawEmail !== undefined ? rawEmail : this.state.email || this.state.identifier;

    // Validate email format first so malformed addresses get immediate field validation feedback
    const validation = validateEmailInput(inputEmail);
    if (!validation.valid) {
      this.updateState({
        activeMethod: 'otp',
        email: inputEmail,
        identifier: inputEmail,
        status: 'error',
        error: {
          code: 'auth/invalid-email',
          category: 'field_validation',
          message: validation.error || 'Enter a valid email address.',
          fieldErrors: {
            email: validation.error || 'Enter a valid email address.',
            identifier: validation.error || 'Enter a valid email address.',
          },
        },
        infoMessage: null,
      });
      return false;
    }

    // Enforce resend cooldown ONLY when requesting again for the same normalized email address
    const isSameEmailCooldown =
      this.state.email.trim().toLowerCase() === validation.normalized &&
      Boolean(this.state.resendAvailableAt) &&
      nowMs < (this.state.resendAvailableAt ?? 0);

    if (isSameEmailCooldown && this.state.resendAvailableAt) {
      const remaining = Math.max(
        1,
        Math.ceil((this.state.resendAvailableAt - nowMs) / 1000)
      );
      this.updateState({
        status: 'error',
        resendCooldownSeconds: remaining,
        error: {
          code: 'AUTH_OTP_COOLDOWN_ACTIVE',
          category: 'rate_limit',
          message: `Please wait ${remaining}s before requesting another verification link or code.`,
        },
        infoMessage: null,
      });
      return false;
    }

    const opId = this.nextOperationId();
    const localPart = validation.normalized.split('@')[0] || '';
    const domainPart = validation.normalized.split('@')[1] || '';
    const fallbackMask =
      localPart.length <= 2
        ? `${localPart[0] ?? '*'}*@${domainPart}`
        : `${localPart.slice(0, 2)}***@${domainPart}`;

    this.updateState({
      activeMethod: 'otp',
      status: 'requesting_otp',
      email: validation.normalized,
      identifier: validation.normalized,
      maskedIdentifier: fallbackMask,
      error: null,
      infoMessage: null,
    });

    try {
      if (!this.adapter.requestEmailOtp) {
        const notConfigured = new Error(
          'Email OTP verification is awaiting Supabase Auth credentials.'
        ) as Error & { code: string };
        notConfigured.code = 'AUTH_PROVIDER_AWAITING_CREDENTIALS';
        throw notConfigured;
      }

      const result = await this.adapter.requestEmailOtp(validation.normalized);
      if (!this.isCurrentOperation(opId)) return false;

      const cooldownSec =
        result.resendCooldownSeconds ?? this.cooldownDurationSeconds;
      const resendAvailableAt = nowMs + cooldownSec * 1000;
      const maskedDisplay = result.maskedEmail || fallbackMask;

      this.updateState({
        status: 'otp_sent',
        mode: 'otp_entry',
        activeMethod: 'otp',
        email: validation.normalized,
        identifier: validation.normalized,
        maskedIdentifier: maskedDisplay,
        resendCooldownSeconds: cooldownSec,
        resendAvailableAt,
        error: null,
        infoMessage: `We sent a confirmation link and 6-digit verification code to ${maskedDisplay}.`,
      });
      return true;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return false;
      const normalized = normalizeAuthError(err, 'otp');
      const serverCooldown =
        typeof err === 'object' &&
        err !== null &&
        'resendCooldownSeconds' in err &&
        typeof (err as { resendCooldownSeconds?: unknown }).resendCooldownSeconds ===
          'number'
          ? Math.max(
              1,
              Math.ceil(
                (err as { resendCooldownSeconds: number }).resendCooldownSeconds
              )
            )
          : null;

      this.updateState({
        status: 'error',
        error: normalized,
        infoMessage: null,
        ...(serverCooldown
          ? {
              resendCooldownSeconds: serverCooldown,
              resendAvailableAt: nowMs + serverCooldown * 1000,
            }
          : {}),
      });
      return false;
    }
  }

  /**
   * 3B. Verify Passwordless 6-Digit Email OTP (Prompt 20)
   */
  public async verifyEmailOtp(
    rawCode: string
  ): Promise<AuthenticatedUserSummary | null> {
    if (isAuthStateBusy(this.state.status) || this.isSigningOut) {
      return null;
    }

    this.updateState({
      status: 'validating',
      error: null,
      infoMessage: null,
    });

    const validation = validateOtpCodeInput(rawCode);
    if (!validation.valid) {
      this.updateState({
        status: 'error',
        mode: 'otp_entry',
        error: {
          code: 'AUTH_OTP_MALFORMED',
          category: 'field_validation',
          message:
            validation.error || 'Enter the 6-digit numeric verification code.',
          fieldErrors: {
            otpCode:
              validation.error || 'Enter the 6-digit numeric verification code.',
          },
        },
        infoMessage: null,
      });
      return null;
    }

    const targetEmail = (this.state.email || this.state.identifier || '')
      .trim()
      .toLowerCase();
    const emailValidation = validateEmailInput(targetEmail);
    if (!emailValidation.valid) {
      this.updateState({
        status: 'error',
        mode: 'login',
        error: {
          code: 'auth/invalid-email',
          category: 'field_validation',
          message: 'Please enter your email address first.',
          fieldErrors: { email: 'Please enter your email address first.' },
        },
        infoMessage: null,
      });
      return null;
    }

    const opId = this.nextOperationId();
    this.updateState({
      status: 'verifying_otp',
      mode: 'otp_entry',
      error: null,
      infoMessage: null,
    });

    try {
      if (!this.adapter.verifyEmailOtp) {
        const notConfigured = new Error(
          'Email OTP verification is awaiting Supabase Auth credentials.'
        ) as Error & { code: string };
        notConfigured.code = 'AUTH_PROVIDER_AWAITING_CREDENTIALS';
        throw notConfigured;
      }

      const user = await this.adapter.verifyEmailOtp(
        emailValidation.normalized,
        validation.sanitized
      );
      if (!this.isCurrentOperation(opId)) return null;

      if (!user || !user.uid) {
        const missingErr = new Error(
          'Verification did not return a confirmed session.'
        ) as Error & { code: string };
        missingErr.code = 'AUTH_SESSION_NOT_ESTABLISHED';
        throw missingErr;
      }

      if (user.emailVerified !== true) {
        const unverifiedErr = new Error(
          'Email verification could not be confirmed by the authentication server.'
        ) as Error & { code: string };
        unverifiedErr.code = 'AUTH_UNVERIFIED_EMAIL';
        throw unverifiedErr;
      }

      this.updateState({
        status: 'authenticated',
        mode: 'account_summary',
        user,
        error: null,
        infoMessage: 'Email verified and signed in.',
      });
      await this.state.returnContext?.onSuccessCallback?.();
      return user;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return null;
      const normalized = normalizeAuthError(err, 'otp');
      this.updateState({
        status: 'error',
        mode: 'otp_entry',
        error: normalized,
        infoMessage: null,
      });
      return null;
    }
  }

  /**
   * 3C. Allow editing the email address during Email OTP verification without page reload (Prompt 20)
   */
  public editEmailOtpAddress(): void {
    if (isAuthStateBusy(this.state.status)) return;
    this.verificationSessionId = undefined;
    this.updateState({
      status: 'idle',
      mode: 'login',
      activeMethod: 'otp',
      resendCooldownSeconds: 0,
      resendAvailableAt: null,
      error: null,
      infoMessage: null,
    });
  }

  /**
   * 4. Email & Password Login / Signup
   */
  public async submitEmailAuth(params: {
    email: string;
    password: string;
    displayName?: string;
    mode: 'login' | 'signup';
  }): Promise<AuthenticatedUserSummary | null> {
    if (isAuthStateBusy(this.state.status)) {
      return null;
    }

    this.updateState({
      activeMethod: 'email',
      mode: params.mode,
      email: params.email,
      displayName: params.displayName ?? this.state.displayName,
      status: 'validating',
      error: null,
      infoMessage: null,
    });

    const emailCheck = validateEmailInput(params.email);
    const passwordCheck = validatePasswordInput(params.password, params.mode);

    if (!emailCheck.valid || !passwordCheck.valid) {
      const fieldErrors: NormalizedAuthError['fieldErrors'] = {};
      if (!emailCheck.valid) fieldErrors.email = emailCheck.error;
      if (!passwordCheck.valid) fieldErrors.password = passwordCheck.error;

      this.updateState({
        status: 'error',
        error: {
          code: !emailCheck.valid ? 'auth/invalid-email' : 'auth/weak-password',
          category: 'field_validation',
          message:
            emailCheck.error || passwordCheck.error || 'Check the highlighted fields.',
          fieldErrors,
        },
        infoMessage: null,
      });
      return null;
    }

    const opId = this.nextOperationId();
    this.updateState({
      status: 'authenticating_email',
      email: emailCheck.normalized,
      error: null,
      infoMessage: null,
    });

    try {
      const user =
        params.mode === 'signup'
          ? await this.adapter.signUpWithEmail(
              emailCheck.normalized,
              params.password,
              params.displayName?.trim() || undefined
            )
          : await this.adapter.signInWithEmail(emailCheck.normalized, params.password);

      if (!this.isCurrentOperation(opId)) return null;

      this.updateState({
        status: 'authenticated',
        mode: 'account_summary',
        user,
        error: null,
        infoMessage:
          params.mode === 'signup'
            ? 'Account created successfully.'
            : 'Signed in successfully.',
      });
      await this.state.returnContext?.onSuccessCallback?.();
      return user;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return null;
      const normalized = normalizeAuthError(err, 'email');
      this.updateState({
        status: 'error',
        error: normalized,
        infoMessage: null,
      });
      return null;
    }
  }

  /**
   * 5. Password Reset Flow
   */
  public async requestPasswordReset(rawEmail?: string): Promise<boolean> {
    if (isAuthStateBusy(this.state.status)) {
      return false;
    }

    const emailInput = rawEmail !== undefined ? rawEmail : this.state.email;
    this.updateState({
      activeMethod: 'email',
      mode: 'password_reset',
      email: emailInput,
      status: 'validating',
      error: null,
      infoMessage: null,
    });

    const emailCheck = validateEmailInput(emailInput);
    if (!emailCheck.valid) {
      this.updateState({
        status: 'error',
        mode: 'password_reset',
        error: {
          code: 'auth/invalid-email',
          category: 'field_validation',
          message: emailCheck.error || 'Enter a valid email address.',
          fieldErrors: { email: emailCheck.error || 'Enter a valid email address.' },
        },
        infoMessage: null,
      });
      return false;
    }

    const opId = this.nextOperationId();
    this.updateState({
      status: 'recovering_password',
      email: emailCheck.normalized,
      error: null,
      infoMessage: null,
    });

    try {
      await this.adapter.sendPasswordReset(emailCheck.normalized);
      if (!this.isCurrentOperation(opId)) return false;

      this.updateState({
        status: 'idle',
        mode: 'login',
        error: null,
        infoMessage:
          'If an account exists for this email, password reset instructions have been sent.',
      });
      return true;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return false;
      const normalized = normalizeAuthError(err, 'email');
      this.updateState({
        status: 'error',
        mode: 'password_reset',
        error: normalized,
        infoMessage: null,
      });
      return false;
    }
  }

  /**
   * 6. Sign Out
   * Immediately clears local authenticated user state (`user: null`) so private access
   * is blocked right away, even if remote provider termination fails.
   */
  public async signOut(): Promise<boolean> {
    if (this.isSigningOut) {
      return false;
    }
    this.isSigningOut = true;
    const opId = this.nextOperationId();
    this.verificationSessionId = undefined;

    // Block local private access immediately before awaiting remote session termination
    this.updateState({
      status: 'idle',
      mode: 'login',
      user: null,
      resendCooldownSeconds: 0,
      resendAvailableAt: null,
      error: null,
      infoMessage: null,
    });

    try {
      await this.adapter.signOut();
      if (!this.isCurrentOperation(opId)) return false;

      this.updateState({
        status: 'idle',
        mode: 'login',
        user: null,
        resendCooldownSeconds: 0,
        resendAvailableAt: null,
        error: null,
        infoMessage: 'Signed out. Browsing in public mode.',
      });
      return true;
    } catch (err) {
      if (!this.isCurrentOperation(opId)) return false;
      const normalized = normalizeAuthError(err, 'google');
      // Never retain local user summary or report complete logout on remote termination failure
      this.updateState({
        status: 'error',
        mode: 'login',
        user: null,
        error: normalized,
        infoMessage: null,
      });
      return false;
    } finally {
      this.isSigningOut = false;
    }
  }

  private nextOperationId(): number {
    const next = this.state.operationId + 1;
    this.state = { ...this.state, operationId: next };
    return next;
  }

  private isCurrentOperation(opId: number): boolean {
    return !this.disposed && this.state.operationId === opId;
  }

  private updateState(partial: Partial<AuthMachineState>): void {
    if (this.disposed) return;
    this.state = {
      ...this.state,
      ...partial,
    };
    this.listeners.forEach((listener) => listener({ ...this.state }));
  }
}
