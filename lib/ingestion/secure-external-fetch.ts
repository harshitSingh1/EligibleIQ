/**
 * EligibleIQ — Server-Only Secure External HTTP Transport (Prompt 01B.07A)
 *
 * Trusted server-only HTTP/HTTPS transport for external source fetching and link verification.
 * NEVER import this module from client components.
 *
 * Security invariants enforced on every hop:
 * 1. Only http: and https: schemes on approved ports (default 80/443, or 443 when requireHttps).
 * 2. Embedded URL credentials, internal hostnames, obfuscated IPs, private/loopback/link-local/
 *    multicast/reserved/cloud-metadata IPv4, IPv6, and IPv4-mapped IPv6 addresses are rejected.
 * 3. DNS resolution runs BEFORE connecting, EVERY resolved IP is validated, and the socket connects
 *    directly to the validated pinned IP (preserving original Host header and TLS SNI + cert verification)
 *    to neutralize DNS rebinding attacks.
 * 4. Redirects are handled manually with hop-by-hop URL validation, fresh DNS resolution & IP pinning,
 *    loop detection, and a strict max redirect cap.
 * 5. Sensitive internal headers (Authorization, Cookie, API keys, cron secrets, forwarding headers)
 *    are never sent to external destinations. Optional source-scoped auth headers are stripped on
 *    any cross-origin redirect.
 * 6. Hard timeout, raw wire-size cap, and streaming decompression-size cap prevent slowloris,
 *    memory exhaustion, and gzip/deflate/brotli decompression bombs.
 * 7. Responsible source access: per-source rate-limit budgets, Crawl-delay enforcement, Retry-After
 *    and exponential backoff tracking, and respectful handling of 401/403/CAPTCHA/paywall gates
 *    without ever attempting bypasses or executing untrusted JavaScript.
 */

import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import {
  classifyIpAddressSafety,
  detectProtectedOrPaywalledHtml,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  SourceGovernanceValidationOptions,
  SourceRegistryRecord,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';

export type SecureExternalFetchErrorCode =
  | 'SSRF_BLOCKED'
  | 'SOURCE_NOT_APPROVED'
  | 'DNS_RESOLUTION_FAILED'
  | 'DNS_UNSAFE_IP'
  | 'REDIRECT_LIMIT_EXCEEDED'
  | 'REDIRECT_LOOP_DETECTED'
  | 'REDIRECT_BLOCKED'
  | 'TIMEOUT'
  | 'RESPONSE_TOO_LARGE'
  | 'DECOMPRESSION_LIMIT_EXCEEDED'
  | 'UNSUPPORTED_CONTENT_ENCODING'
  | 'RATE_LIMITED_LOCALLY'
  | 'NETWORK_ERROR';

export class SecureExternalFetchError extends Error {
  public readonly code: SecureExternalFetchErrorCode;
  public readonly url: string;
  public readonly hopCount: number;
  public readonly retryAfterMs?: number;

  constructor(
    code: SecureExternalFetchErrorCode,
    message: string,
    url: string,
    hopCount = 0,
    retryAfterMs?: number
  ) {
    super(message);
    this.name = 'SecureExternalFetchError';
    this.code = code;
    this.url = url;
    this.hopCount = hopCount;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface DnsLookupRecord {
  address: string;
  family: 4 | 6;
}

export type DnsResolverFn = (hostname: string) => Promise<DnsLookupRecord[]>;

export interface PinnedTransportRequest {
  url: URL;
  method: 'GET' | 'HEAD';
  pinnedIp: string;
  family: 4 | 6;
  headers: Record<string, string>;
  timeoutMs: number;
}

export interface PinnedTransportResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  bodyStream: Readable;
  destroy: () => void;
}

export type PinnedHttpTransportFn = (
  request: PinnedTransportRequest
) => Promise<PinnedTransportResponse>;

export interface SecureExternalFetchHop {
  url: string;
  pinnedIp: string;
  family: 4 | 6;
  resolvedIps: string[];
  statusCode: number;
  locationHeader: string | null;
}

export interface SecureExternalFetchResult {
  ok: boolean;
  statusCode: number;
  initialUrl: string;
  finalUrl: string;
  pinnedIp: string;
  resolvedIps: string[];
  headers: Record<string, string>;
  bodyText: string;
  wireBytesRead: number;
  decompressedBytesRead: number;
  redirectChain: SecureExternalFetchHop[];
  retryAfterMs: number | null;
  accessRestrictionDetected: boolean;
  accessRestrictionReason: string | null;
  durationMs: number;
}

export interface SecureExternalFetchOptions {
  method?: 'GET' | 'HEAD';
  approvedSource?: SourceRegistryRecord;
  expectedConnectorType?: SourceGovernanceValidationOptions['expectedConnectorType'];
  allowedDomains?: string[];
  allowedPaths?: string[];
  allowedPorts?: number[];
  requireHttps?: boolean;
  maxRedirects?: number;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxDecompressedBytes?: number;
  headers?: Record<string, string>;
  /**
   * Optional authorization header scoped strictly to an approved official API source's
   * initial origin. Automatically stripped on any cross-origin redirect.
   */
  scopedSourceAuthHeader?: {
    headerName: string;
    headerValue: string;
  };
  userAgent?: string;
  crawlDelaySeconds?: number | null;
  budgetManager?: SourceFetchBudgetManager;
  nowMs?: number;
  /**
   * Injectable DNS resolver for deterministic testing. Defaults to Node `dns.lookup(host, { all: true, verbatim: true })`.
   */
  dnsResolver?: DnsResolverFn;
  /**
   * Injectable low-level pinned HTTP/HTTPS transport for deterministic testing.
   */
  transport?: PinnedHttpTransportFn;
}

const DEFAULT_USER_AGENT = 'EligibleIQBot/1.0 (+https://eligibleiq.in/bot-policy)';
const DEFAULT_TIMEOUT_MS = 10_000;
const HARD_MAX_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;
const HARD_MAX_REDIRECTS = 10;
const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB wire limit
const HARD_MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB hard cap
const DEFAULT_MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024; // 2 MB decompressed limit
const HARD_MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB hard cap

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

const FORBIDDEN_OUTBOUND_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-cron-worker-secret',
  'x-firebase-appcheck',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'forwarded',
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'upgrade',
  'te',
]);

const ALLOWED_SAFE_OUTBOUND_HEADERS = new Set([
  'accept',
  'accept-language',
  'accept-encoding',
  'cache-control',
  'if-none-match',
  'if-modified-since',
  'user-agent',
]);

interface SourceBudgetState {
  requestTimestampsMs: number[];
  lastRequestAtMs: number;
  backoffUntilMs: number;
  consecutiveRetryableErrors: number;
}

/**
 * Per-source request budget, Crawl-delay, Retry-After, and exponential backoff coordinator.
 */
export class SourceFetchBudgetManager {
  private readonly states = new Map<string, SourceBudgetState>();

  private getOrCreate(sourceId: string): SourceBudgetState {
    let state = this.states.get(sourceId);
    if (!state) {
      state = {
        requestTimestampsMs: [],
        lastRequestAtMs: 0,
        backoffUntilMs: 0,
        consecutiveRetryableErrors: 0,
      };
      this.states.set(sourceId, state);
    }
    return state;
  }

  public checkAndConsume(params: {
    sourceId: string;
    rateLimitPerMinute: number;
    crawlDelaySeconds?: number | null;
    nowMs: number;
  }): { allowed: boolean; retryAfterMs: number; reason: string | null } {
    const state = this.getOrCreate(params.sourceId);

    // 1. Respect active Retry-After / exponential backoff window
    if (state.backoffUntilMs > params.nowMs) {
      const waitMs = state.backoffUntilMs - params.nowMs;
      return {
        allowed: false,
        retryAfterMs: waitMs,
        reason: `Source "${params.sourceId}" is in cooldown/backoff for ${waitMs}ms`,
      };
    }

    // 2. Respect robots.txt Crawl-delay
    const crawlDelayMs =
      typeof params.crawlDelaySeconds === 'number' && params.crawlDelaySeconds > 0
        ? Math.min(params.crawlDelaySeconds, 300) * 1000
        : 0;
    if (crawlDelayMs > 0 && state.lastRequestAtMs > 0) {
      const elapsed = params.nowMs - state.lastRequestAtMs;
      if (elapsed < crawlDelayMs) {
        const waitMs = crawlDelayMs - elapsed;
        return {
          allowed: false,
          retryAfterMs: waitMs,
          reason: `Source "${params.sourceId}" Crawl-delay (${params.crawlDelaySeconds}s) requires waiting ${waitMs}ms`,
        };
      }
    }

    // 3. Enforce per-minute sliding-window request budget
    const windowStart = params.nowMs - 60_000;
    state.requestTimestampsMs = state.requestTimestampsMs.filter((ts) => ts > windowStart);
    const limit = Math.max(1, Math.min(120, Math.floor(params.rateLimitPerMinute)));
    if (state.requestTimestampsMs.length >= limit) {
      const oldestInWindow = state.requestTimestampsMs[0] ?? params.nowMs;
      const waitMs = Math.max(1, oldestInWindow + 60_000 - params.nowMs);
      return {
        allowed: false,
        retryAfterMs: waitMs,
        reason: `Source "${params.sourceId}" exceeded per-minute request budget (${limit}/min); retry in ${waitMs}ms`,
      };
    }

    state.requestTimestampsMs.push(params.nowMs);
    state.lastRequestAtMs = params.nowMs;
    return { allowed: true, retryAfterMs: 0, reason: null };
  }

  public recordResponseOutcome(params: {
    sourceId: string;
    statusCode: number;
    retryAfterMs: number | null;
    nowMs: number;
  }): void {
    const state = this.getOrCreate(params.sourceId);

    if (params.statusCode >= 200 && params.statusCode < 400) {
      state.consecutiveRetryableErrors = 0;
      state.backoffUntilMs = 0;
      return;
    }

    if (params.statusCode === 429 || params.statusCode >= 500) {
      state.consecutiveRetryableErrors += 1;
      // Exponential backoff: 2s, 4s, 8s, 16s, ..., capped at 10 minutes
      const exponentialMs = Math.min(
        10 * 60_000,
        2_000 * Math.pow(2, Math.min(state.consecutiveRetryableErrors - 1, 8))
      );
      const effectiveWaitMs =
        params.retryAfterMs !== null
          ? Math.min(15 * 60_000, Math.max(params.retryAfterMs, 1_000))
          : exponentialMs;
      state.backoffUntilMs = Math.max(state.backoffUntilMs, params.nowMs + effectiveWaitMs);
    }
  }

  public getStateSnapshot(sourceId: string): Readonly<SourceBudgetState> | null {
    const state = this.states.get(sourceId);
    if (!state) return null;
    return {
      requestTimestampsMs: [...state.requestTimestampsMs],
      lastRequestAtMs: state.lastRequestAtMs,
      backoffUntilMs: state.backoffUntilMs,
      consecutiveRetryableErrors: state.consecutiveRetryableErrors,
    };
  }

  public reset(sourceId?: string): void {
    if (sourceId) {
      this.states.delete(sourceId);
    } else {
      this.states.clear();
    }
  }
}

export const globalSourceFetchBudgetManager = new SourceFetchBudgetManager();

export function parseRetryAfterHeader(
  rawHeader: string | undefined,
  nowMs: number
): number | null {
  if (!rawHeader) return null;
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, 15 * 60_000);
    }
  }

  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedDateMs)) {
    return Math.max(0, Math.min(parsedDateMs - nowMs, 15 * 60_000));
  }

  return null;
}

function normalizeHeaders(
  raw: Record<string, string | string[] | undefined>
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    result[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return result;
}

function buildSanitizedOutboundHeaders(params: {
  hostname: string;
  port: string;
  protocol: string;
  userAgent: string;
  customHeaders?: Record<string, string>;
  scopedSourceAuthHeader?: { headerName: string; headerValue: string };
  allowScopedAuthOnThisHop: boolean;
}): Record<string, string> {
  const hostHeader = params.port ? `${params.hostname}:${params.port}` : params.hostname;
  const sanitized: Record<string, string> = {
    host: hostHeader,
    'user-agent': params.userAgent,
    accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, text/plain;q=0.5',
    'accept-encoding': 'gzip, deflate, br',
    connection: 'close',
  };

  if (params.customHeaders) {
    for (const [rawKey, rawVal] of Object.entries(params.customHeaders)) {
      const key = rawKey.trim().toLowerCase();
      if (!key || FORBIDDEN_OUTBOUND_HEADERS.has(key)) continue;
      if (!ALLOWED_SAFE_OUTBOUND_HEADERS.has(key)) continue;
      const cleanVal = String(rawVal || '').replace(/[\r\n\x00]/g, '').trim();
      if (cleanVal) {
        sanitized[key] = cleanVal;
      }
    }
  }

  if (params.allowScopedAuthOnThisHop && params.scopedSourceAuthHeader) {
    const authName = params.scopedSourceAuthHeader.headerName.trim().toLowerCase();
    const authVal = params.scopedSourceAuthHeader.headerValue.replace(/[\r\n\x00]/g, '').trim();
    if (
      authName &&
      authVal &&
      (authName === 'authorization' || authName === 'x-api-key')
    ) {
      sanitized[authName] = authVal;
    }
  }

  return sanitized;
}

async function defaultDnsResolver(hostname: string): Promise<DnsLookupRecord[]> {
  // Handle IP literals directly without OS DNS resolution
  const unwrapped = hostname.replace(/^\[|\]$/g, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(unwrapped) || unwrapped.includes(':')) {
    const check = classifyIpAddressSafety(unwrapped);
    if (!check.safe || !check.family) {
      throw new SecureExternalFetchError(
        'DNS_UNSAFE_IP',
        check.blockedReason || `Blocked unsafe IP literal "${unwrapped}"`,
        hostname
      );
    }
    return [{ address: check.normalizedIp, family: check.family }];
  }

  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

async function resolveAndPinSafeIp(
  hostname: string,
  urlForError: string,
  hopCount: number,
  dnsResolver: DnsResolverFn
): Promise<{ pinnedIp: string; family: 4 | 6; resolvedIps: string[] }> {
  let records: DnsLookupRecord[];
  try {
    records = await dnsResolver(hostname);
  } catch (err) {
    if (err instanceof SecureExternalFetchError) throw err;
    throw new SecureExternalFetchError(
      'DNS_RESOLUTION_FAILED',
      `DNS resolution failed for "${hostname}": ${err instanceof Error ? err.message : 'unknown error'}`,
      urlForError,
      hopCount
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new SecureExternalFetchError(
      'DNS_RESOLUTION_FAILED',
      `DNS returned zero address records for "${hostname}"`,
      urlForError,
      hopCount
    );
  }

  const validated: Array<{ address: string; family: 4 | 6 }> = [];
  for (const record of records) {
    const ipCheck = classifyIpAddressSafety(record.address);
    if (!ipCheck.safe || !ipCheck.family) {
      throw new SecureExternalFetchError(
        'DNS_UNSAFE_IP',
        `DNS for "${hostname}" resolved to unsafe IP "${record.address}": ${ipCheck.blockedReason}`,
        urlForError,
        hopCount
      );
    }
    validated.push({ address: ipCheck.normalizedIp, family: ipCheck.family });
  }

  return {
    pinnedIp: validated[0].address,
    family: validated[0].family,
    resolvedIps: validated.map((v) => v.address),
  };
}

/**
 * Default Node.js HTTP/HTTPS transport that pins the socket directly to the pre-validated IP
 * while preserving the original Host header and TLS SNI (`servername`) + certificate validation.
 */
function defaultPinnedHttpTransport(
  request: PinnedTransportRequest
): Promise<PinnedTransportResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = request.url.protocol === 'https:';
    const port = request.url.port
      ? Number(request.url.port)
      : isHttps
        ? 443
        : 80;

    // Pin socket connection strictly to the validated IP (neutralizing DNS rebinding)
    const pinnedLookup = (
      _hostname: string,
      options: unknown,
      callback: (
        err: NodeJS.ErrnoException | null,
        address: string | Array<{ address: string; family: number }>,
        family?: number
      ) => void
    ) => {
      // Node's auto-family selection can request the lookup-all callback shape.
      // Return ONLY the already validated address, never perform another DNS lookup.
      if (typeof options === 'object' && options !== null && 'all' in options && options.all === true) {
        callback(null, [{ address: request.pinnedIp, family: request.family }]);
      } else {
        callback(null, request.pinnedIp, request.family);
      }
    };

    const commonOptions: http.RequestOptions = {
      protocol: request.url.protocol,
      hostname: request.url.hostname,
      port,
      path: `${request.url.pathname}${request.url.search}`,
      method: request.method,
      headers: request.headers,
      timeout: request.timeoutMs,
      family: request.family,
      autoSelectFamily: false,
      agent: false,
      lookup: pinnedLookup as http.RequestOptions['lookup'],
    };

    const req = isHttps
      ? https.request({
          ...commonOptions,
          servername: request.url.hostname,
          rejectUnauthorized: true,
        })
      : http.request(commonOptions);

    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(err);
    };

    req.setTimeout(request.timeoutMs, () => {
      fail(
        new SecureExternalFetchError(
          'TIMEOUT',
          `External HTTP request timed out after ${request.timeoutMs}ms`,
          request.url.toString()
        )
      );
    });

    req.on('error', (err) => {
      fail(
        new SecureExternalFetchError(
          'NETWORK_ERROR',
          `External HTTP transport error: ${err.message}`,
          request.url.toString()
        )
      );
    });

    req.on('response', (res) => {
      if (settled) {
        res.destroy();
        return;
      }
      settled = true;
      resolve({
        statusCode: res.statusCode ?? 0,
        headers: res.headers,
        bodyStream: res,
        destroy: () => {
          res.destroy();
          req.destroy();
        },
      });
    });

    req.end();
  });
}

async function readBoundedResponseBody(params: {
  response: PinnedTransportResponse;
  contentEncoding: string;
  maxWireBytes: number;
  maxDecompressedBytes: number;
  remainingTimeoutMs: number;
  url: string;
  hopCount: number;
}): Promise<{ bodyText: string; wireBytesRead: number; decompressedBytesRead: number }> {
  const {
    response,
    contentEncoding,
    maxWireBytes,
    maxDecompressedBytes,
    remainingTimeoutMs,
    url,
    hopCount,
  } = params;

  const encoding = (contentEncoding || 'identity').trim().toLowerCase();
  const allowedEncodings = new Set(['', 'identity', 'gzip', 'x-gzip', 'deflate', 'br']);
  if (!allowedEncodings.has(encoding)) {
    response.destroy();
    throw new SecureExternalFetchError(
      'UNSUPPORTED_CONTENT_ENCODING',
      `Unsupported or stacked Content-Encoding "${contentEncoding}" rejected`,
      url,
      hopCount
    );
  }

  return new Promise((resolve, reject) => {
    let wireBytesRead = 0;
    let decompressedBytesRead = 0;
    const chunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      abortWithError(
        new SecureExternalFetchError(
          'TIMEOUT',
          `Reading response body timed out after ${remainingTimeoutMs}ms`,
          url,
          hopCount
        )
      );
    }, Math.max(1, remainingTimeoutMs));

    const cleanup = () => {
      clearTimeout(timer);
    };

    const abortWithError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (decompressor) {
        decompressor.destroy();
      }
      response.destroy();
      reject(err);
    };

    let decompressor: zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | null = null;
    if (encoding === 'gzip' || encoding === 'x-gzip') {
      decompressor = zlib.createGunzip();
    } else if (encoding === 'deflate') {
      decompressor = zlib.createInflate();
    } else if (encoding === 'br') {
      decompressor = zlib.createBrotliDecompress();
    }

    const handleFinalChunk = (chunk: Buffer) => {
      if (settled) return;
      decompressedBytesRead += chunk.byteLength;
      if (decompressedBytesRead > maxDecompressedBytes) {
        abortWithError(
          new SecureExternalFetchError(
            'DECOMPRESSION_LIMIT_EXCEEDED',
            `Decompressed response exceeded limit of ${maxDecompressedBytes} bytes (decompression bomb protection)`,
            url,
            hopCount
          )
        );
        return;
      }
      chunks.push(chunk);
    };

    if (decompressor) {
      decompressor.on('data', (chunk: Buffer) => {
        handleFinalChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      decompressor.on('error', (err) => {
        abortWithError(
          new SecureExternalFetchError(
            'NETWORK_ERROR',
            `Failed to decompress "${encoding}" response: ${err.message}`,
            url,
            hopCount
          )
        );
      });
      decompressor.on('end', () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          bodyText: Buffer.concat(chunks).toString('utf8'),
          wireBytesRead,
          decompressedBytesRead,
        });
      });
    }

    response.bodyStream.on('data', (rawChunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      wireBytesRead += buf.byteLength;
      if (wireBytesRead > maxWireBytes) {
        abortWithError(
          new SecureExternalFetchError(
            'RESPONSE_TOO_LARGE',
            `Response wire size exceeded limit of ${maxWireBytes} bytes`,
            url,
            hopCount
          )
        );
        return;
      }
      if (decompressor) {
        decompressor.write(buf);
      } else {
        handleFinalChunk(buf);
      }
    });

    response.bodyStream.on('error', (err) => {
      abortWithError(
        new SecureExternalFetchError(
          'NETWORK_ERROR',
          `Response stream error: ${err.message}`,
          url,
          hopCount
        )
      );
    });

    response.bodyStream.on('end', () => {
      if (settled) return;
      if (decompressor) {
        decompressor.end();
      } else {
        settled = true;
        cleanup();
        resolve({
          bodyText: Buffer.concat(chunks).toString('utf8'),
          wireBytesRead,
          decompressedBytesRead,
        });
      }
    });
  });
}

/**
 * Executes a single SSRF-hardened, DNS-pinned, bounded external HTTP/HTTPS fetch.
 */
export async function secureExternalFetch(
  rawUrl: string,
  options: SecureExternalFetchOptions = {}
): Promise<SecureExternalFetchResult> {
  const startedAtMs = options.nowMs ?? Date.now();
  const method = options.method ?? 'GET';
  const maxRedirects = Math.max(
    0,
    Math.min(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, HARD_MAX_REDIRECTS)
  );
  const timeoutMs = Math.max(
    50,
    Math.min(
      options.timeoutMs ?? options.approvedSource?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      HARD_MAX_TIMEOUT_MS
    )
  );
  const maxResponseBytes = Math.max(
    1024,
    Math.min(options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES, HARD_MAX_RESPONSE_BYTES)
  );
  const maxDecompressedBytes = Math.max(
    maxResponseBytes,
    Math.min(
      options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES,
      HARD_MAX_DECOMPRESSED_BYTES
    )
  );
  const userAgent = (options.userAgent || DEFAULT_USER_AGENT).replace(/[\r\n\x00]/g, '').trim();
  const dnsResolver = options.dnsResolver ?? defaultDnsResolver;
  const transport = options.transport ?? defaultPinnedHttpTransport;

  // 1. Source governance validation (when approvedSource is attached)
  if (options.approvedSource) {
    const governance = validateApprovedSourceForFetch(options.approvedSource, rawUrl, {
      expectedConnectorType: options.expectedConnectorType,
      allowedPorts: options.allowedPorts,
      requireHttps: options.requireHttps,
    });
    if (!governance.allowed) {
      throw new SecureExternalFetchError(
        'SOURCE_NOT_APPROVED',
        governance.reasons.join('; '),
        rawUrl,
        0
      );
    }

    // Per-source budget / Crawl-delay / backoff check
    const budgetManager = options.budgetManager ?? globalSourceFetchBudgetManager;
    const budget = budgetManager.checkAndConsume({
      sourceId: options.approvedSource.id,
      rateLimitPerMinute: options.approvedSource.rateLimitPerMinute,
      crawlDelaySeconds: options.crawlDelaySeconds ?? null,
      nowMs: startedAtMs,
    });
    if (!budget.allowed) {
      throw new SecureExternalFetchError(
        'RATE_LIMITED_LOCALLY',
        budget.reason || 'Source rate limit / backoff active',
        rawUrl,
        0,
        budget.retryAfterMs
      );
    }
  }

  const effectiveAllowedDomains =
    options.allowedDomains ?? options.approvedSource?.allowedDomains;
  const effectiveAllowedPaths =
    options.allowedPaths ?? options.approvedSource?.allowedPaths;

  // 2. Initial URL validation
  const initialValidation = validateSafeIngestionUrl(rawUrl, {
    allowedDomains: effectiveAllowedDomains,
    allowedPaths: effectiveAllowedPaths,
    allowedPorts: options.allowedPorts,
    requireHttps: options.requireHttps,
  });
  if (!initialValidation.safe) {
    throw new SecureExternalFetchError(
      'SSRF_BLOCKED',
      initialValidation.blockedReason || `Blocked unsafe URL "${rawUrl}"`,
      rawUrl,
      0
    );
  }

  const initialParsed = new URL(initialValidation.normalizedUrl);
  const initialOrigin = initialParsed.origin;
  const visitedUrls = new Set<string>([initialValidation.normalizedUrl]);
  const redirectChain: SecureExternalFetchHop[] = [];

  let currentUrl = initialValidation.normalizedUrl;
  let currentParsed = initialParsed;
  const deadlineMs = Date.now() + timeoutMs;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      throw new SecureExternalFetchError(
        'TIMEOUT',
        `External fetch exceeded total timeout of ${timeoutMs}ms`,
        currentUrl,
        hop
      );
    }

    // 3. Fresh DNS resolution & IP pinning on every hop (prevents DNS rebinding)
    const dnsPinned = await resolveAndPinSafeIp(
      currentParsed.hostname,
      currentUrl,
      hop,
      dnsResolver
    );

    const sameOriginAsInitial = currentParsed.origin === initialOrigin;
    const outboundHeaders = buildSanitizedOutboundHeaders({
      hostname: currentParsed.hostname,
      port: currentParsed.port,
      protocol: currentParsed.protocol,
      userAgent,
      customHeaders: options.headers,
      scopedSourceAuthHeader: options.scopedSourceAuthHeader,
      allowScopedAuthOnThisHop: sameOriginAsInitial,
    });

    // 4. Execute pinned HTTP/HTTPS transport request
    const response = await transport({
      url: currentParsed,
      method,
      pinnedIp: dnsPinned.pinnedIp,
      family: dnsPinned.family,
      headers: outboundHeaders,
      timeoutMs: remainingMs,
    });

    const normalizedHeaders = normalizeHeaders(response.headers);
    const locationHeader = normalizedHeaders.location ?? null;

    // 5. Manual redirect handling with loop detection and full hop re-validation
    if (REDIRECT_STATUS_CODES.has(response.statusCode) && locationHeader) {
      response.destroy();

      redirectChain.push({
        url: currentUrl,
        pinnedIp: dnsPinned.pinnedIp,
        family: dnsPinned.family,
        resolvedIps: dnsPinned.resolvedIps,
        statusCode: response.statusCode,
        locationHeader,
      });

      if (hop >= maxRedirects) {
        throw new SecureExternalFetchError(
          'REDIRECT_LIMIT_EXCEEDED',
          `Redirect limit (${maxRedirects}) exceeded starting from "${rawUrl}"`,
          currentUrl,
          hop + 1
        );
      }

      let resolvedNextUrl: string;
      try {
        resolvedNextUrl = new URL(locationHeader, currentParsed).toString();
      } catch {
        throw new SecureExternalFetchError(
          'REDIRECT_BLOCKED',
          `Malformed redirect Location header "${locationHeader}"`,
          currentUrl,
          hop + 1
        );
      }

      const nextValidation = validateSafeIngestionUrl(resolvedNextUrl, {
        allowedDomains: effectiveAllowedDomains,
        allowedPaths: effectiveAllowedPaths,
        allowedPorts: options.allowedPorts,
        requireHttps: options.requireHttps,
      });
      if (!nextValidation.safe) {
        throw new SecureExternalFetchError(
          'REDIRECT_BLOCKED',
          `Unsafe redirect destination "${resolvedNextUrl}": ${nextValidation.blockedReason}`,
          resolvedNextUrl,
          hop + 1
        );
      }

      if (visitedUrls.has(nextValidation.normalizedUrl)) {
        throw new SecureExternalFetchError(
          'REDIRECT_LOOP_DETECTED',
          `Redirect loop detected involving "${nextValidation.normalizedUrl}"`,
          nextValidation.normalizedUrl,
          hop + 1
        );
      }

      visitedUrls.add(nextValidation.normalizedUrl);
      currentUrl = nextValidation.normalizedUrl;
      currentParsed = new URL(currentUrl);
      continue;
    }

    // 6. Read bounded response body (skip body for HEAD or 304)
    let bodyText = '';
    let wireBytesRead = 0;
    let decompressedBytesRead = 0;

    if (method === 'HEAD' || response.statusCode === 304) {
      response.destroy();
    } else {
      const contentLengthRaw = normalizedHeaders['content-length'];
      if (contentLengthRaw && /^\d+$/.test(contentLengthRaw.trim())) {
        const declaredBytes = Number(contentLengthRaw.trim());
        if (declaredBytes > maxResponseBytes) {
          response.destroy();
          throw new SecureExternalFetchError(
            'RESPONSE_TOO_LARGE',
            `Declared Content-Length (${declaredBytes} bytes) exceeds limit of ${maxResponseBytes} bytes`,
            currentUrl,
            hop
          );
        }
      }

      const bodyTimeoutRemaining = Math.max(1, deadlineMs - Date.now());
      const readResult = await readBoundedResponseBody({
        response,
        contentEncoding: normalizedHeaders['content-encoding'] || 'identity',
        maxWireBytes: maxResponseBytes,
        maxDecompressedBytes,
        remainingTimeoutMs: bodyTimeoutRemaining,
        url: currentUrl,
        hopCount: hop,
      });

      bodyText = readResult.bodyText;
      wireBytesRead = readResult.wireBytesRead;
      decompressedBytesRead = readResult.decompressedBytesRead;
    }

    const nowAfterMs = options.nowMs ?? Date.now();
    const retryAfterMs = parseRetryAfterHeader(normalizedHeaders['retry-after'], nowAfterMs);

    if (options.approvedSource) {
      const budgetManager = options.budgetManager ?? globalSourceFetchBudgetManager;
      budgetManager.recordResponseOutcome({
        sourceId: options.approvedSource.id,
        statusCode: response.statusCode,
        retryAfterMs,
        nowMs: nowAfterMs,
      });
    }

    // Detect auth walls / paywalls / CAPTCHAs without bypassing
    let accessRestrictionDetected = false;
    let accessRestrictionReason: string | null = null;
    if (response.statusCode === 401 || response.statusCode === 403) {
      accessRestrictionDetected = true;
      accessRestrictionReason = `Upstream returned HTTP ${response.statusCode}; access is restricted and will not be bypassed.`;
    } else if (bodyText) {
      const protectionCheck = detectProtectedOrPaywalledHtml(bodyText);
      if (protectionCheck.isProtected) {
        accessRestrictionDetected = true;
        accessRestrictionReason = protectionCheck.reason;
      }
    }

    return {
      ok: response.statusCode >= 200 && response.statusCode < 300 && !accessRestrictionDetected,
      statusCode: response.statusCode,
      initialUrl: initialValidation.normalizedUrl,
      finalUrl: currentUrl,
      pinnedIp: dnsPinned.pinnedIp,
      resolvedIps: dnsPinned.resolvedIps,
      headers: normalizedHeaders,
      bodyText,
      wireBytesRead,
      decompressedBytesRead,
      redirectChain,
      retryAfterMs,
      accessRestrictionDetected,
      accessRestrictionReason,
      durationMs: Math.max(0, Date.now() - startedAtMs),
    };
  }

  throw new SecureExternalFetchError(
    'REDIRECT_LIMIT_EXCEEDED',
    `Redirect limit (${maxRedirects}) exceeded starting from "${rawUrl}"`,
    currentUrl,
    maxRedirects
  );
}
