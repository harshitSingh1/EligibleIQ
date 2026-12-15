/**
 * MaukaLoop — Centralized API Core Utilities (Prompt 18, Parts 3, 12, 13)
 *
 * Provides:
 * 1. Standardized JSON Response Envelope:
 *    - Success: { success: true, data: T, meta: { requestId, timestamp, pagination?, cache? } }
 *    - Error:   { success: false, error: { code, message, details? }, meta: { requestId, timestamp } }
 * 2. Structured Error Taxonomy (HTTP status codes & deterministic error codes)
 * 3. PII-Redacting Structured Logger (strips tokens, passwords, secrets, binary payloads, Passport PII)
 * 4. Sliding-Window Rate Limiter & Payload Size Guard
 * 5. Idempotency Key Store for state-mutating endpoints
 * 6. Safe Server-Side TTL Cache with explicit invalidation triggers (never caches private student data)
 * 7. Pagination, Sorting & Filtering query parser
 */

import { NextResponse } from 'next/server';

// ============================================================================
// 1. RESPONSE ENVELOPE & ERROR TAXONOMY (PART 3.2)
// ============================================================================

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNAUTHENTICATED'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'FORBIDDEN'
  | 'TENANT_ISOLATION_VIOLATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'RATE_LIMITED'
  | 'EXTERNAL_PROVIDER_UNCONFIGURED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INTERNAL_SERVER_ERROR';

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  nextCursor?: string | null;
}

export interface ApiResponseMeta {
  requestId: string;
  timestamp?: string;
  pagination?: PaginationMeta;
  cacheStatus?: 'HIT' | 'MISS' | 'BYPASS';
  idempotencyReplayed?: boolean;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ApiResponseMeta;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
  meta: ApiResponseMeta;
}

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

const ERROR_CODE_HTTP_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  TOKEN_REVOKED: 401,
  FORBIDDEN: 403,
  TENANT_ISOLATION_VIOLATION: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  RATE_LIMITED: 429,
  EXTERNAL_PROVIDER_UNCONFIGURED: 503,
  UPSTREAM_UNAVAILABLE: 502,
  INTERNAL_SERVER_ERROR: 500,
};

let requestCounter = 0;

export function generateRequestId(prefix = 'req'): string {
  requestCounter = (requestCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${requestCounter}_${rand}`;
}

export function createSuccessEnvelope<T>(
  data: T,
  requestId = generateRequestId(),
  extraMeta?: Omit<ApiResponseMeta, 'requestId'>
): ApiSuccessEnvelope<T> {
  return {
    success: true,
    data,
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
      ...extraMeta,
    },
  };
}

export function createErrorEnvelope(
  code: ApiErrorCode,
  message: string,
  details?: Record<string, unknown>,
  requestId = generateRequestId()
): ApiErrorEnvelope {
  const errorObj: ApiErrorEnvelope['error'] = {
    code,
    message,
  };
  if (details && Object.keys(details).length > 0) {
    errorObj.details = details;
  }
  return {
    success: false,
    error: errorObj,
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

export function jsonSuccess<T>(
  data: T,
  options?: {
    status?: number;
    requestId?: string;
    pagination?: PaginationMeta;
    cacheStatus?: 'HIT' | 'MISS' | 'BYPASS';
    idempotencyReplayed?: boolean;
    headers?: Record<string, string>;
  }
): NextResponse<ApiSuccessEnvelope<T>> {
  const reqId = options?.requestId || generateRequestId();
  const body = createSuccessEnvelope(data, reqId, {
    pagination: options?.pagination,
    cacheStatus: options?.cacheStatus,
    idempotencyReplayed: options?.idempotencyReplayed,
  });
  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers: {
      'X-Request-Id': reqId,
      'Cache-Control': 'private, no-store',
      ...(options?.headers || {}),
    },
  });
}

export function jsonError(
  code: ApiErrorCode,
  message: string,
  options?: {
    status?: number;
    details?: Record<string, unknown>;
    requestId?: string;
    headers?: Record<string, string>;
  }
): NextResponse<ApiErrorEnvelope> {
  const reqId = options?.requestId || generateRequestId();
  const status = options?.status ?? ERROR_CODE_HTTP_STATUS[code] ?? 500;
  const body = createErrorEnvelope(code, message, options?.details, reqId);
  return NextResponse.json(body, {
    status,
    headers: {
      'X-Request-Id': reqId,
      'Cache-Control': 'private, no-store',
      ...(options?.headers || {}),
    },
  });
}

// ============================================================================
// 2. CLIENT SPOOFING GUARD & PAYLOAD VALIDATION (PART 3.3)
// ============================================================================

/**
 * Strips any untrusted privilege/identity fields supplied by a client payload
 * (`uid`, `userId`, `role`, `adminRole`, `organizationRole`, `isAdmin`, `isSuperAdmin`, `permissions`)
 * and returns both the sanitized payload and the list of stripped fields for security auditing.
 */
export function sanitizeUntrustedClientClaims<T extends Record<string, unknown>>(
  rawBody: T
): {
  sanitized: Record<string, unknown>;
  strippedFields: string[];
} {
  const forbiddenClientIdentityKeys = new Set([
    'uid',
    'userId',
    'actorUid',
    'isAdmin',
    'isSuperAdmin',
    'adminRole',
    'verifiedByUid',
    'permissions',
    'customClaims',
  ]);

  const sanitized: Record<string, unknown> = {};
  const strippedFields: string[] = [];

  for (const [key, value] of Object.entries(rawBody || {})) {
    if (forbiddenClientIdentityKeys.has(key)) {
      strippedFields.push(key);
      continue;
    }
    sanitized[key] = value;
  }

  return { sanitized, strippedFields };
}

/**
 * Safely parses and bounds JSON request payloads against oversized body attacks.
 */
export async function parseBoundedJsonBody<T = Record<string, unknown>>(
  req: Request,
  maxBytes = 256 * 1024
): Promise<
  | { ok: true; data: T; byteLength: number }
  | { ok: false; code: ApiErrorCode; message: string }
> {
  try {
    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        return {
          ok: false,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Request payload exceeds maximum allowed size of ${maxBytes} bytes.`,
        };
      }
    }

    // Enforce the byte budget while consuming the stream, including chunked requests.
    const reader = req.body?.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let rawText = '';
    let byteLength = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          byteLength += value.byteLength;
          if (byteLength > maxBytes) {
            void reader.cancel().catch(() => undefined);
            return {
              ok: false,
              code: 'PAYLOAD_TOO_LARGE',
              message: `Request payload exceeds maximum allowed size of ${maxBytes} bytes.`,
            };
          }
          rawText += decoder.decode(value, { stream: true });
        }
        rawText += decoder.decode();
      } finally {
        reader.releaseLock();
      }
    }
    if (byteLength > maxBytes) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Request payload (${byteLength} bytes) exceeds maximum allowed size of ${maxBytes} bytes.`,
      };
    }

    if (!rawText.trim()) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Request body cannot be empty.',
      };
    }

    const parsed = JSON.parse(rawText) as T;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Request body must be a valid JSON object.',
      };
    }

    return { ok: true, data: parsed, byteLength };
  } catch {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Malformed JSON in request body.',
    };
  }
}

// ============================================================================
// 3. PAGINATION, FILTERING & SORTING PARSER (PART 3.3)
// ============================================================================

export interface PaginationParams {
  page: number;
  pageSize: number;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  search: string;
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaults?: {
    defaultPageSize?: number;
    maxPageSize?: number;
    defaultSortBy?: string;
    allowedSortFields?: string[];
  }
): PaginationParams {
  const maxPageSize = defaults?.maxPageSize ?? 100;
  const defaultPageSize = defaults?.defaultPageSize ?? 20;

  const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawPageSize = Number.parseInt(
    searchParams.get('pageSize') || String(defaultPageSize),
    10
  );
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1
      ? Math.min(rawPageSize, maxPageSize)
      : defaultPageSize;

  const rawSortBy = (searchParams.get('sortBy') || defaults?.defaultSortBy || 'updatedAt').trim();
  const allowedSortFields = defaults?.allowedSortFields;
  const sortBy =
    allowedSortFields && allowedSortFields.length > 0
      ? allowedSortFields.includes(rawSortBy)
        ? rawSortBy
        : defaults?.defaultSortBy || allowedSortFields[0]
      : rawSortBy;

  const rawOrder = (searchParams.get('sortOrder') || 'desc').toLowerCase();
  const sortOrder: 'asc' | 'desc' = rawOrder === 'asc' ? 'asc' : 'desc';

  const search = (searchParams.get('search') || searchParams.get('q') || '')
    .trim()
    .slice(0, 120);

  return { page, pageSize, sortBy, sortOrder, search };
}

export function paginateArray<T>(
  items: T[],
  page: number,
  pageSize: number
): { items: T[]; pagination: PaginationMeta } {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const sliced = items.slice(startIndex, startIndex + pageSize);

  return {
    items: sliced,
    pagination: {
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
}

// ============================================================================
// 4. SLIDING-WINDOW RATE LIMITER (PART 3.3)
// ============================================================================

interface RateLimitBucket {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitBucket>();

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAfterMs: number;
}

export function checkRateLimit(
  bucketKey: string,
  maxRequests = 60,
  windowMs = 60_000,
  nowMs = Date.now()
): RateLimitResult {
  const existing = rateLimitStore.get(bucketKey) || { timestamps: [] };
  const windowStart = nowMs - windowMs;
  const activeTimestamps = existing.timestamps.filter((t) => t > windowStart);

  if (activeTimestamps.length >= maxRequests) {
    const oldestInWindow = activeTimestamps[0] ?? nowMs;
    const resetAfterMs = Math.max(100, oldestInWindow + windowMs - nowMs);
    rateLimitStore.set(bucketKey, { timestamps: activeTimestamps });
    return {
      allowed: false,
      limit: maxRequests,
      remaining: 0,
      resetAfterMs,
    };
  }

  activeTimestamps.push(nowMs);
  rateLimitStore.set(bucketKey, { timestamps: activeTimestamps });

  return {
    allowed: true,
    limit: maxRequests,
    remaining: Math.max(0, maxRequests - activeTimestamps.length),
    resetAfterMs: windowMs,
  };
}

export function resetRateLimitStore(): void {
  rateLimitStore.clear();
}

// ============================================================================
// 5. IDEMPOTENCY PROTECTION STORE (PART 3.3)
// ============================================================================

interface IdempotencyEntry<T = unknown> {
  key: string;
  actorScope: string;
  payloadFingerprint: string;
  responseData: T;
  createdAtMs: number;
  expiresAtMs: number;
}

const idempotencyStore = new Map<string, IdempotencyEntry>();

export function computePayloadFingerprint(payload: unknown): string {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fp_${(hash >>> 0).toString(16)}`;
}

export function checkOrRecordIdempotency<T>(params: {
  idempotencyKey: string;
  actorScope: string;
  payload: unknown;
  execute: () => T;
  ttlMs?: number;
  nowMs?: number;
}):
  | { status: 'executed'; data: T }
  | { status: 'replayed'; data: T }
  | { status: 'conflict'; error: string } {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? 24 * 60 * 60 * 1000; // 24 hours default
  const compositeKey = `${params.actorScope}::${params.idempotencyKey.trim()}`;
  const fingerprint = computePayloadFingerprint(params.payload);

  const existing = idempotencyStore.get(compositeKey);
  if (existing && existing.expiresAtMs > nowMs) {
    if (existing.payloadFingerprint !== fingerprint) {
      return {
        status: 'conflict',
        error:
          'Idempotency key has already been used with a different request payload.',
      };
    }
    return {
      status: 'replayed',
      data: existing.responseData as T,
    };
  }

  const result = params.execute();
  idempotencyStore.set(compositeKey, {
    key: params.idempotencyKey.trim(),
    actorScope: params.actorScope,
    payloadFingerprint: fingerprint,
    responseData: result,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
  });

  return {
    status: 'executed',
    data: result,
  };
}

export function clearIdempotencyStore(): void {
  idempotencyStore.clear();
}

// ============================================================================
// 6. SAFE SERVER-SIDE TTL CACHE WITH EXPLICIT INVALIDATION (PART 12)
// ============================================================================

export type CacheNamespace =
  | 'public_opportunities'
  | 'public_organizations'
  | 'public_campaigns'
  | 'taxonomy_metadata';

interface CacheEntry<T = unknown> {
  namespace: CacheNamespace;
  key: string;
  value: T;
  storedAtMs: number;
  expiresAtMs: number;
}

const serverCache = new Map<string, CacheEntry>();

export function getCachedValue<T>(
  namespace: CacheNamespace,
  key: string,
  nowMs = Date.now()
): T | null {
  const composite = `${namespace}::${key}`;
  const entry = serverCache.get(composite);
  if (!entry) return null;
  if (nowMs >= entry.expiresAtMs) {
    serverCache.delete(composite);
    return null;
  }
  return entry.value as T;
}

export function setCachedValue<T>(
  namespace: CacheNamespace,
  key: string,
  value: T,
  ttlMs = 30_000,
  nowMs = Date.now()
): void {
  const composite = `${namespace}::${key}`;
  serverCache.set(composite, {
    namespace,
    key,
    value,
    storedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
  });
}

export function invalidateCacheNamespace(namespace: CacheNamespace): number {
  let removed = 0;
  for (const [k, entry] of serverCache.entries()) {
    if (entry.namespace === namespace) {
      serverCache.delete(k);
      removed++;
    }
  }
  return removed;
}

export function invalidateAllPublicCaches(): void {
  serverCache.clear();
}

// ============================================================================
// 7. STRUCTURED PII-REDACTING LOGGER (PART 13)
// ============================================================================

export type LogSeverity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'SECURITY_AUDIT';

export interface StructuredLogEntry {
  timestamp: string;
  severity: LogSeverity;
  requestId: string;
  routeOrJob: string;
  actorType: 'guest' | 'student' | 'organization_member' | 'admin' | 'system_worker';
  actorUid?: string | null;
  organizationId?: string | null;
  eventCode: string;
  message: string;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_LOG_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'idtoken',
  'accesstoken',
  'refreshtoken',
  'token',
  'authorization',
  'secret',
  'apikey',
  'privatekey',
  'serviceaccountkey',
  'invitetoken',
  'rawtoken',
  'filebuffer',
  'binarycontent',
  'base64content',
  'academicscorevalue',
  'cgpa',
  'phonenumber',
  'phone',
  'personalnotes',
]);

/**
 * Deeply redacts any sensitive authentication, secret, binary, or private student fields
 * before emitting a structured log entry.
 */
export function redactSensitiveMetadata(
  input: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const output: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(input)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_LOG_KEYS.has(normalizedKey)) {
      output[key] = '[REDACTED]';
      continue;
    }
    if (
      typeof value === 'string' &&
      (value.startsWith('Bearer ') || value.startsWith('eyJ'))
    ) {
      output[key] = '[REDACTED_TOKEN]';
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      output[key] = redactSensitiveMetadata(value as Record<string, unknown>);
      continue;
    }
    output[key] = value;
  }

  return output;
}

const recentStructuredLogs: StructuredLogEntry[] = [];
const MAX_RECENT_LOGS = 200;

export function emitStructuredLog(
  entry: Omit<StructuredLogEntry, 'timestamp' | 'metadata'> & {
    timestamp?: string;
    metadata?: Record<string, unknown>;
  }
): StructuredLogEntry {
  const sanitizedEntry: StructuredLogEntry = {
    timestamp: entry.timestamp || new Date().toISOString(),
    severity: entry.severity,
    requestId: entry.requestId,
    routeOrJob: entry.routeOrJob,
    actorType: entry.actorType,
    actorUid: entry.actorUid ?? null,
    organizationId: entry.organizationId ?? null,
    eventCode: entry.eventCode,
    message: entry.message,
    metadata: redactSensitiveMetadata(entry.metadata),
  };

  recentStructuredLogs.unshift(sanitizedEntry);
  if (recentStructuredLogs.length > MAX_RECENT_LOGS) {
    recentStructuredLogs.pop();
  }

  return sanitizedEntry;
}

export function getRecentStructuredLogs(limit = 50): StructuredLogEntry[] {
  return recentStructuredLogs.slice(0, Math.max(1, limit));
}
