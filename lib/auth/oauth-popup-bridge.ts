/**
 * EligibleIQ — Verified Cross-Window OAuth Popup Message Bridge
 *
 * Security invariants:
 * 1. Validates BOTH exact trusted origin (`event.origin === expectedOrigin`) AND
 *    exact window source reference (`event.source === expectedSource`).
 * 2. Strictly rejects any payload carrying access tokens, refresh tokens, ID tokens,
 *    session IDs, emails, UIDs, or other private identity fields.
 * 3. Accepts only completion signals (`OAUTH_AUTH_SUCCESS` / `OAUTH_AUTH_ERROR`)
 *    with a safe allowlisted code and an optional safe same-origin relative path.
 */

export type OAuthPopupMessageType = 'OAUTH_AUTH_SUCCESS' | 'OAUTH_AUTH_ERROR';

export interface VerifiedOAuthPopupMessage {
  type: OAuthPopupMessageType;
  code: string;
  redirectPath: string;
}

export const FORBIDDEN_POSTMESSAGE_KEYS = new Set<string>([
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'idtoken',
  'id_token',
  'token',
  'tokens',
  'session',
  'sessionid',
  'session_id',
  'email',
  'uid',
  'userid',
  'user_id',
  'firebaseuid',
  'firebase_uid',
  'supabaseuserid',
  'supabase_user_id',
  'user',
  'profile',
  'password',
  'secret',
  'codeverifier',
  'code_verifier',
  'cookie',
  'cookies',
]);

const SAFE_AUTH_CODE_PATTERN = /^[A-Z0-9_]{2,64}$/;

export function isSafePopupAuthCode(code: unknown): code is string {
  return typeof code === 'string' && SAFE_AUTH_CODE_PATTERN.test(code);
}

export function sanitizePopupRedirectPath(rawPath: unknown): string {
  if (typeof rawPath !== 'string') return '/';
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 1024) return '/';
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\\\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return '/';
  }

  let decoded = trimmed;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return '/';
    }
  }

  if (
    decoded.startsWith('//') ||
    decoded.startsWith('/\\') ||
    /[\\\u0000-\u001f\u007f]/.test(decoded) ||
    /^(?:javascript|data|vbscript|file|blob|about):/i.test(decoded.trim())
  ) {
    return '/';
  }

  try {
    const parsed = new URL(trimmed, 'https://eligibleiq.invalid');
    if (
      parsed.origin !== 'https://eligibleiq.invalid' ||
      parsed.pathname.startsWith('//') ||
      parsed.pathname === '/auth/callback' ||
      parsed.pathname.startsWith('/auth/callback/') ||
      parsed.pathname.startsWith('/api/v1/auth/')
    ) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return '/';
  }
}

function containsForbiddenKeys(value: unknown, depth = 0): boolean {
  if (depth > 4 || !value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenKeys(item, depth + 1));
  }
  const entries = Object.entries(value as Record<string, unknown>);
  for (const [key, nested] of entries) {
    if (FORBIDDEN_POSTMESSAGE_KEYS.has(key.toLowerCase())) {
      return true;
    }
    if (containsForbiddenKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

export interface OAuthPopupMessageValidationOptions {
  expectedOrigin: string;
  expectedSource: MessageEventSource | null;
}

export interface OAuthPopupMessageValidationResult {
  valid: boolean;
  message: VerifiedOAuthPopupMessage | null;
  rejectedReason?:
    | 'INVALID_EXPECTED_ORIGIN'
    | 'ORIGIN_MISMATCH'
    | 'SOURCE_MISMATCH'
    | 'INVALID_PAYLOAD'
    | 'FORBIDDEN_SENSITIVE_FIELD'
    | 'INVALID_MESSAGE_TYPE'
    | 'INVALID_AUTH_CODE';
}

/**
 * Validates an incoming cross-window `MessageEvent` from an OAuth callback popup.
 * Requires exact `event.origin` match AND exact `event.source` window reference match.
 */
export function validateOAuthPopupMessageEvent(
  event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
  options: OAuthPopupMessageValidationOptions
): OAuthPopupMessageValidationResult {
  let normalizedExpectedOrigin: string;
  try {
    const parsed = new URL(options.expectedOrigin);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.origin !== options.expectedOrigin.trim().replace(/\/+$/, '')
    ) {
      return {
        valid: false,
        message: null,
        rejectedReason: 'INVALID_EXPECTED_ORIGIN',
      };
    }
    normalizedExpectedOrigin = parsed.origin;
  } catch {
    return {
      valid: false,
      message: null,
      rejectedReason: 'INVALID_EXPECTED_ORIGIN',
    };
  }

  if (
    !event.origin ||
    event.origin === 'null' ||
    event.origin !== normalizedExpectedOrigin
  ) {
    return {
      valid: false,
      message: null,
      rejectedReason: 'ORIGIN_MISMATCH',
    };
  }

  if (!options.expectedSource || event.source !== options.expectedSource) {
    return {
      valid: false,
      message: null,
      rejectedReason: 'SOURCE_MISMATCH',
    };
  }

  if (
    !event.data ||
    typeof event.data !== 'object' ||
    Array.isArray(event.data)
  ) {
    return {
      valid: false,
      message: null,
      rejectedReason: 'INVALID_PAYLOAD',
    };
  }

  if (containsForbiddenKeys(event.data)) {
    return {
      valid: false,
      message: null,
      rejectedReason: 'FORBIDDEN_SENSITIVE_FIELD',
    };
  }

  const raw = event.data as Record<string, unknown>;
  if (raw.type !== 'OAUTH_AUTH_SUCCESS' && raw.type !== 'OAUTH_AUTH_ERROR') {
    return {
      valid: false,
      message: null,
      rejectedReason: 'INVALID_MESSAGE_TYPE',
    };
  }

  if (!isSafePopupAuthCode(raw.code)) {
    return {
      valid: false,
      message: null,
      rejectedReason: 'INVALID_AUTH_CODE',
    };
  }

  const candidatePath =
    typeof raw.redirectPath === 'string'
      ? raw.redirectPath
      : typeof raw.redirectTo === 'string' &&
          raw.redirectTo.startsWith(`${normalizedExpectedOrigin}/`)
        ? raw.redirectTo.slice(normalizedExpectedOrigin.length)
        : '/';

  return {
    valid: true,
    message: {
      type: raw.type,
      code: raw.code,
      redirectPath: sanitizePopupRedirectPath(candidatePath),
    },
  };
}

/**
 * Registers a scoped `message` listener bound to one exact popup window and origin.
 * Automatically ignores messages from any other origin or window source.
 */
export function createOAuthPopupMessageListener(params: {
  expectedOrigin: string;
  expectedSource: MessageEventSource | null;
  onVerifiedMessage: (message: VerifiedOAuthPopupMessage) => void;
  targetWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}): () => void {
  const target =
    params.targetWindow ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) {
    return () => {};
  }

  const handler = (event: MessageEvent) => {
    const validated = validateOAuthPopupMessageEvent(event, {
      expectedOrigin: params.expectedOrigin,
      expectedSource: params.expectedSource,
    });
    if (validated.valid && validated.message) {
      params.onVerifiedMessage(validated.message);
    }
  };

  target.addEventListener('message', handler);
  return () => {
    target.removeEventListener('message', handler);
  };
}
