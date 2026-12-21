/**
 * EligibleIQ — Automated Official Evidence Revalidation Engine (C02.03A.01)
 *
 * Revalidates pending or published opportunity records against their official source URLs,
 * official ATS APIs (Greenhouse / Lever), and official Government portals (e.g. NSP)
 * using EligibleIQ's existing SSRF-hardened, DNS-pinned `secureExternalFetch` transport
 * and RFC 9309 `robots.txt` / anti-bot / paywall guards.
 *
 * Security & Governance Guarantees:
 * - Reuses `secureExternalFetch` (IPv4/IPv6/DNS-pinning, redirect hop checks, byte/timeout caps).
 * - Strictly respects `robots.txt` disallow rules and never bypasses CAPTCHA, login, or paywalls.
 * - Never relies solely on HTTP `HEAD` for PDF/government links (uses bounded `GET` / `Range`).
 * - Never executes untrusted HTML or JavaScript; parses JSON with bounded depth/node checks.
 * - Dry-run by default; `--apply` performs non-destructive pending updates only and NEVER auto-publishes.
 */

import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  getIstCalendarDateKey,
  isOpportunityDeadlineExpired,
  type ApplicationCycleType,
  type OpportunityAvailabilityStatus,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import { isValidIsoCalendarDate } from '@/lib/catalogue/records';
import {
  loadAdminOpportunityCatalogue,
  upsertAdminOpportunityServer,
  type AdminCatalogueRejectedDocument,
  type CatalogueDiagnosticOutcome,
} from '@/lib/catalogue/server';
import {
  assessOpportunityUrlSpecificity,
  computeOpportunityEvidenceFingerprint,
  detectScholarshipDeadlineAndCycleAnomalies,
  type BulkReviewDecisionStatus,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  detectProtectedOrPaywalledHtml,
  evaluateRobotsTxtPermission,
  parseBoundedJsonSafely,
  sanitizeUntrustedHtmlToText,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  secureExternalFetch,
  SecureExternalFetchError,
  type SecureExternalFetchOptions,
  type SecureExternalFetchResult,
} from '@/lib/ingestion/secure-external-fetch';
import { cleanText } from '@/lib/ingestion/normalization';

export type RevalidationScope = 'pending' | 'published' | 'all';

export type EvidenceRevalidationStatus =
  | 'verified_open'
  | 'open_deadline_unspecified'
  | 'closed_or_deleted'
  | 'soft_closed_http_200'
  | 'redirected_to_generic_page'
  | 'conflicting_evidence'
  | 'material_change_detected'
  | 'unreachable_or_blocked'
  | 'skipped_policy';

export interface RevalidationFetchResponse {
  ok: boolean;
  statusCode: number;
  initialUrl: string;
  finalUrl: string;
  headers: Record<string, string>;
  bodyText: string;
  accessRestrictionDetected?: boolean;
  accessRestrictionReason?: string | null;
}

export type RevalidationFetcherFn = (
  url: string,
  options?: Pick<
    SecureExternalFetchOptions,
    'method' | 'headers' | 'timeoutMs' | 'maxResponseBytes' | 'maxRedirects' | 'requireHttps' | 'approvedSource'
  >
) => Promise<RevalidationFetchResponse>;

export interface OpportunityRevalidationItemReport {
  opportunityId: string;
  title: string;
  organization: string;
  currentStatus: OpportunityRecord['status'];
  checkedUrl: string;
  checkStrategy:
    | 'greenhouse_api'
    | 'lever_api'
    | 'ashby_api'
    | 'nsp_portal'
    | 'pdf_range_get'
    | 'official_webpage';
  revalidationStatus: EvidenceRevalidationStatus;
  recommendedReviewStatus: BulkReviewDecisionStatus;
  httpStatus: number | null;
  finalUrl: string | null;
  redirectedToGeneric: boolean;
  atsPostingAlive: boolean | null;
  softClosedDetected: boolean;
  closedReason: string | null;
  extractedDeadline: string | null;
  extractedAvailabilityStatus: OpportunityAvailabilityStatus | null;
  extractedCycleType: ApplicationCycleType | null;
  employerNameMatched: boolean | null;
  titleMatched: boolean | null;
  materialDifferences: string[];
  warnings: string[];
  proposedPatch: Record<string, unknown> | null;
  appliedUpdate: boolean;
  auditEventId: string | null;
  revalidatedAt: string;
}

export interface CatalogueEvidenceRevalidationReport {
  mode: 'dry_run' | 'apply';
  scope: RevalidationScope;
  revalidatedAt: string;
  diagnosticStatus: CatalogueDiagnosticOutcome;
  catalogueDiagnostics: {
    rawOpportunityCount: number;
    rawPendingReviewCount: number;
    parsedOpportunityCount: number;
    parsedPendingReviewCount: number;
    rejectedDocumentsCount: number;
    rejectedDocuments: AdminCatalogueRejectedDocument[];
    warnings: string[];
  };
  totalEvaluated: number;
  countsByStatus: Record<EvidenceRevalidationStatus, number>;
  appliedUpdatesCount: number;
  autoPublishedCount: 0;
  items: OpportunityRevalidationItemReport[];
}

const SOFT_CLOSED_OR_NOT_FOUND_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    re: /\b(?:this\s+)?(?:job|role|position|posting|opening|vacancy)\s+(?:has\s+been\s+(?:filled|closed|removed)|is\s+no\s+longer\s+(?:available|open|active|accepting\s+applications))\b/i,
    label: 'Job posting explicitly states the role is closed, filled, or no longer available',
  },
  {
    re: /\b(?:we\s+are\s+)?no\s+longer\s+accepting\s+applications\b/i,
    label: 'Official page states applications are no longer accepted',
  },
  {
    re: /\b(?:applications?|registrations?|submissions?)\s+(?:are|is|have)\s+(?:now\s+)?(?:closed|ended|over)\b/i,
    label: 'Official page states applications/registrations are closed',
  },
  {
    re: /\b(?:application\s+)?deadline\s+has\s+(?:already\s+)?passed\b/i,
    label: 'Official page states the application deadline has passed',
  },
  {
    re: /\b(?:page\s+not\s+found|404\s*[-–—|:]\s*(?:page\s+)?not\s+found|error\s+404|the\s+page\s+you\s+(?:are\s+looking\s+for|requested)\s+(?:could\s+not\s+be\s+found|does\s+not\s+exist|cannot\s+be\s+found))\b/i,
    label: 'HTTP 200 soft-404 error page detected',
  },
  {
    re: /\bthis\s+(?:opportunity|scholarship|fellowship|program|internship)\s+(?:is\s+closed|has\s+closed|has\s+expired|has\s+ended)\b/i,
    label: 'Official page states this opportunity is closed or expired',
  },
];

const EXPLICIT_ROLLING_EVIDENCE_RE =
  /\b(?:rolling\s+basis|rolling\s+admissions?|rolling\s+applications?|reviewed\s+on\s+a\s+rolling\s+basis|accepted\s+on\s+a\s+rolling\s+basis|open\s+year[- ]round|continuous\s+intake)\b/i;

function normalizeDmyToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (isValidIsoCalendarDate(trimmed)) return trimmed;
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(trimmed);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return isValidIsoCalendarDate(iso) ? iso : null;
}

function tokenizeSignificantWords(text: string): string[] {
  const stop = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'that',
    'this',
    'of',
    'in',
    'to',
    'on',
    'at',
    'by',
    'scheme',
    'scholarship',
    'programme',
    'program',
    'india',
    'government',
    'ministry',
    'department',
    '2026',
    '2027',
    '2026-27',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function checkTokenOverlap(needle: string, haystack: string, minRatio = 0.45): boolean {
  const tokens = tokenizeSignificantWords(needle);
  if (tokens.length === 0) return true;
  const lowerHay = haystack.toLowerCase();
  let matched = 0;
  for (const t of tokens) {
    if (lowerHay.includes(t)) matched += 1;
  }
  return matched / tokens.length >= minRatio;
}

export function detectSoftClosedOrSoft404Text(plainText: string): {
  detected: boolean;
  reason: string | null;
} {
  const snippet = (plainText || '').slice(0, 32_000);
  for (const pat of SOFT_CLOSED_OR_NOT_FOUND_PATTERNS) {
    if (pat.re.test(snippet)) {
      return { detected: true, reason: pat.label };
    }
  }
  return { detected: false, reason: null };
}

/**
 * Extracts a structured Greenhouse or Lever public JSON API endpoint from an opportunity's
 * URLs or recorded provenance text, if applicable.
 */
export function resolveAtsApiEndpoint(opp: {
  officialUrl: string;
  applicationUrl?: string;
  sourceName?: string;
  supportingEvidence?: string;
  verificationMethod?: string;
  externalRecordId?: string | null;
}):
  | { kind: 'greenhouse_api'; apiUrl: string; boardUrl: string; boardToken: string; jobId: string }
  | { kind: 'lever_api'; apiUrl: string; boardUrl: string; site: string; postingId: string }
  | { kind: 'ashby_api'; apiUrl: string; boardUrl: string; boardName: string; postingId: string }
  | null {
  const urls = [opp.officialUrl, opp.applicationUrl].filter(Boolean) as string[];
  const combinedText = `${urls.join(' ')} ${opp.sourceName || ''} ${opp.supportingEvidence || ''} ${opp.verificationMethod || ''} ${opp.externalRecordId || ''}`;

  // Branded Greenhouse careers links, restricted to known exact employer paths.
  // Arbitrary gh_jid parameters on unrelated websites are not ATS evidence.
  for (const value of urls) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
      const ids = url.searchParams.getAll('gh_jid');
      if (ids.length !== 1 || !/^\d{1,20}$/.test(ids[0])) continue;
      const stripe = ['stripe.com', 'www.stripe.com'].includes(url.hostname) && /^\/jobs\/search\/?$/.test(url.pathname);
      const rubrik = ['rubrik.com', 'www.rubrik.com'].includes(url.hostname)
        && /^\/company\/careers\/departments\/job\.(\d+)\/?$/.exec(url.pathname)?.[1] === ids[0];
      if (!stripe && !rubrik) continue;
      const boardToken = stripe ? 'stripe' : 'rubrik';
      return {
        kind: 'greenhouse_api',
        apiUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs/${ids[0]}`,
        boardUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs?content=true`,
        boardToken, jobId: ids[0],
      };
    } catch { /* A malformed public URL is not ATS evidence. */ }
  }

  // 1. Direct Greenhouse API URL anywhere in URLs or provenance
  const ghApiMatch = combinedText.match(
    /https?:\/\/boards-api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9_-]+)\/jobs\/(\d+)/i
  );
  if (ghApiMatch) {
    const boardToken = ghApiMatch[1].toLowerCase();
    return {
      kind: 'greenhouse_api',
      apiUrl: `https://boards-api.greenhouse.io/v1/boards/${ghApiMatch[1]}/jobs/${ghApiMatch[2]}`,
      boardUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs?content=true`,
      boardToken,
      jobId: ghApiMatch[2],
    };
  }

  // 2. Greenhouse public hosted job board URL (or ?gh_jid=)
  for (const u of urls) {
    const ghBoardMatch = u.match(
      /^https?:\/\/(?:job-boards|boards)\.greenhouse\.io\/([A-Za-z0-9_-]+)\/jobs\/(\d+)/i
    );
    if (ghBoardMatch) {
      const boardToken = ghBoardMatch[1].toLowerCase();
      return {
        kind: 'greenhouse_api',
        apiUrl: `https://boards-api.greenhouse.io/v1/boards/${ghBoardMatch[1]}/jobs/${ghBoardMatch[2]}`,
        boardUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs?content=true`,
        boardToken,
        jobId: ghBoardMatch[2],
      };
    }
  }
  const ghExtMatch = (opp.externalRecordId || '').match(/^greenhouse:([^:]+):(\d+)$/i);
  if (ghExtMatch) {
    const boardToken = ghExtMatch[1].toLowerCase();
    return {
      kind: 'greenhouse_api',
      apiUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs/${ghExtMatch[2]}`,
      boardUrl: `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs?content=true`,
      boardToken,
      jobId: ghExtMatch[2],
    };
  }

  // 3. Lever posting URL or API URL
  const leverApiMatch = combinedText.match(
    /https?:\/\/api\.lever\.co\/v0\/postings\/([A-Za-z0-9._-]+)\/([0-9a-f-]{36})/i
  );
  if (leverApiMatch) {
    const site = leverApiMatch[1].toLowerCase();
    return {
      kind: 'lever_api',
      apiUrl: `https://api.lever.co/v0/postings/${leverApiMatch[1]}/${leverApiMatch[2]}`,
      boardUrl: `https://api.lever.co/v0/postings/${site}?mode=json`,
      site,
      postingId: leverApiMatch[2],
    };
  }

  for (const u of urls) {
    const leverWebMatch = u.match(
      /^https?:\/\/jobs\.lever\.co\/([A-Za-z0-9._-]+)\/([0-9a-f-]{36})(?:\/apply)?\/?(?:[?#].*)?$/i
    );
    if (leverWebMatch) {
      const site = leverWebMatch[1].toLowerCase();
      return {
        kind: 'lever_api',
        apiUrl: `https://api.lever.co/v0/postings/${leverWebMatch[1]}/${leverWebMatch[2]}`,
        boardUrl: `https://api.lever.co/v0/postings/${site}?mode=json`,
        site,
        postingId: leverWebMatch[2],
      };
    }
  }
  const leverExtMatch = (opp.externalRecordId || '').match(/^lever:([^:]+):([0-9a-f-]{36})$/i);
  if (leverExtMatch) {
    const site = leverExtMatch[1].toLowerCase();
    return {
      kind: 'lever_api',
      apiUrl: `https://api.lever.co/v0/postings/${site}/${leverExtMatch[2]}`,
      boardUrl: `https://api.lever.co/v0/postings/${site}?mode=json`,
      site,
      postingId: leverExtMatch[2],
    };
  }

  // 4. Ashby public posting URL or API URL (jobs.ashbyhq.com/{board}/{postingId})
  for (const u of urls) {
    const ashbyWebMatch = u.match(
      /^https?:\/\/jobs\.ashbyhq\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9_-]{8,64})(?:\/application)?\/?(?:[?#].*)?$/i
    );
    if (ashbyWebMatch) {
      const boardName = ashbyWebMatch[1].toLowerCase();
      const boardUrl = `https://api.ashbyhq.com/posting-api/job-board/${boardName}?includeCompensation=true`;
      return {
        kind: 'ashby_api',
        apiUrl: boardUrl,
        boardUrl,
        boardName,
        postingId: ashbyWebMatch[2],
      };
    }
  }
  const ashbyExtMatch = (opp.externalRecordId || '').match(/^ashby:([^:]+):([A-Za-z0-9_-]{8,64})$/i);
  if (ashbyExtMatch) {
    const boardName = ashbyExtMatch[1].toLowerCase();
    const boardUrl = `https://api.ashbyhq.com/posting-api/job-board/${boardName}?includeCompensation=true`;
    return {
      kind: 'ashby_api',
      apiUrl: boardUrl,
      boardUrl,
      boardName,
      postingId: ashbyExtMatch[2],
    };
  }

  return null;
}

export interface ParsedNspSchemeLiveEntry {
  schemeTitle: string;
  isRenewalTaggedInTitle: boolean;
  openFromIso: string | null;
  studentOpenTillIso: string | null;
  studentClosedOnIso: string | null;
  instituteVerificationTillIso: string | null;
  nodalVerificationTillIso: string | null;
  specificationPdfUrl: string | null;
  rawSnippet: string;
}

/**
 * Parses scheme blocks from `https://scholarships.gov.in/All-Scholarships` HTML
 * without executing scripts. Extracts student open/closed dates separately from
 * Defective/Institute and DNO/SNO/MNO verification dates.
 */
export function parseNspAllScholarshipsHtml(html: string): ParsedNspSchemeLiveEntry[] {
  if (!html || typeof html !== 'string') return [];

  // Split around scheme card boundaries or headings while preserving href links
  const normalizedHtml = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/\r?\n/g, ' ');

  // Replace anchors with inline marker `[LINK:href|text]` before stripping tags
  const withLinks = normalizedHtml.replace(
    /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return ` [LINK:${href.trim()}|${text}] `;
    }
  );

  const text = withLinks
    .replace(/<\/(?:div|section|article|li|tr|p|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ');

  const entries: ParsedNspSchemeLiveEntry[] = [];
  const blocks = text.split(/(?=Scheme\s+Open\s+from\s*:)/i);

  for (let i = 1; i < blocks.length; i += 1) {
    const prevTail = (blocks[i - 1] || '').slice(-320);
    const curr = blocks[i].slice(0, 900);

    // Heuristic: last non-empty title line before "Scheme Open from :"
    const prevLines = prevTail
      .split('\n')
      .map((l) => l.replace(/\[LINK:[^\]]*\]/g, '').trim())
      .filter((l) => l.length >= 8 && !/^(?:open|closed|specifications|faq|apply|academic\s+year|defective|dno|student\s+application)/i.test(l));
    const schemeTitle = prevLines[prevLines.length - 1] || '';
    if (!schemeTitle) continue;

    const openFromMatch = curr.match(/Scheme\s+Open\s+from\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i);
    const studentOpenMatch = curr.match(
      /Student\s+Application\s+Open\s+till\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
    );
    const studentClosedMatch = curr.match(
      /Student\s+Application\s+Closed\s+on\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
    );
    const instVerMatch = curr.match(
      /(?:Defective|Institute)[^:\n]{0,45}Verification\s+Open\s+till\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
    );
    const nodalVerMatch = curr.match(
      /DNO\/SNO\/MNO\s+Verification\s+Open\s+till\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
    );

    const specLinkMatch = curr.match(/\[LINK:([^|\]]+)\|\s*Specifications?\s*\]/i);
    let specificationPdfUrl: string | null = null;
    if (specLinkMatch && specLinkMatch[1] && specLinkMatch[1].toLowerCase() !== 'null') {
      const rawHref = specLinkMatch[1].trim();
      if (/^https?:\/\//i.test(rawHref)) {
        specificationPdfUrl = rawHref;
      } else if (rawHref.startsWith('/')) {
        specificationPdfUrl = `https://scholarships.gov.in${rawHref}`;
      } else if (rawHref.endsWith('.pdf')) {
        specificationPdfUrl = `https://scholarships.gov.in/${rawHref.replace(/^\/+/, '')}`;
      }
    }

    entries.push({
      schemeTitle,
      isRenewalTaggedInTitle: /\(\s*for\s+renewal\s*\)|\brenewal\s+only\b/i.test(schemeTitle),
      openFromIso: openFromMatch ? normalizeDmyToIso(openFromMatch[1]) : null,
      studentOpenTillIso: studentOpenMatch ? normalizeDmyToIso(studentOpenMatch[1]) : null,
      studentClosedOnIso: studentClosedMatch ? normalizeDmyToIso(studentClosedMatch[1]) : null,
      instituteVerificationTillIso: instVerMatch ? normalizeDmyToIso(instVerMatch[1]) : null,
      nodalVerificationTillIso: nodalVerMatch ? normalizeDmyToIso(nodalVerMatch[1]) : null,
      specificationPdfUrl,
      rawSnippet: `${schemeTitle} | ${curr.slice(0, 320).replace(/\s+/g, ' ')}`,
    });
  }

  return entries;
}

const defaultSecureFetcher: RevalidationFetcherFn = async (url, opts) => {
  const res: SecureExternalFetchResult = await secureExternalFetch(url, {
    method: opts?.method ?? 'GET',
    headers: opts?.headers,
    timeoutMs: opts?.timeoutMs ?? 12_000,
    maxResponseBytes: opts?.maxResponseBytes ?? 512 * 1024,
    maxRedirects: opts?.maxRedirects ?? 5,
    requireHttps: opts?.requireHttps ?? false,
    approvedSource: opts?.approvedSource,
  });
  return {
    ok: res.ok,
    statusCode: res.statusCode,
    initialUrl: res.initialUrl,
    finalUrl: res.finalUrl,
    headers: res.headers,
    bodyText: res.bodyText,
    accessRestrictionDetected: res.accessRestrictionDetected,
    accessRestrictionReason: res.accessRestrictionReason,
  };
};

export interface AtsBoardCacheEntry {
  ok: boolean;
  statusCode: number;
  finalUrl: string;
  accessRestrictionDetected?: boolean;
  accessRestrictionReason?: string | null;
  jobsById: Map<string, Record<string, unknown>>;
  errorMessage?: string;
  /** Only resource-size failures allow a bounded exact-posting fallback. */
  capacityExceeded?: boolean;
}

export interface RevalidationExecutionContext {
  fetcher?: RevalidationFetcherFn;
  nowIso?: string;
  respectRobotsTxt?: boolean;
  botUserAgent?: string;
  /** Optional pre-fetched robots.txt cache keyed by origin (e.g. `https://example.com`). */
  robotsCache?: Map<string, string | null>;
  /** Optional pre-fetched NSP All-Scholarships entries cache for the batch. */
  nspEntriesCache?: { loaded: boolean; entries: ParsedNspSchemeLiveEntry[]; homepageText: string };
  /** When true, shares one board fetch; oversized Greenhouse/Lever boards can fall back to exact job details. */
  groupAtsByBoard?: boolean;
  /** Shared board-level fetch cache keyed by `${kind}:${boardSlug}`. */
  atsBoardCache?: Map<string, Promise<AtsBoardCacheEntry>>;
}

async function checkRobotsPermissionForUrl(
  targetUrl: string,
  fetcher: RevalidationFetcherFn,
  ctx: RevalidationExecutionContext
): Promise<{ allowed: boolean; reason: string }> {
  if (ctx.respectRobotsTxt === false) {
    return { allowed: true, reason: 'robots.txt check explicitly disabled by caller' };
  }

  let origin: string;
  try {
    origin = new URL(targetUrl).origin;
  } catch {
    return { allowed: false, reason: 'Invalid URL for robots.txt evaluation' };
  }

  const cache = ctx.robotsCache ?? new Map<string, string | null>();
  ctx.robotsCache = cache;

  let robotsBody: string | null;
  if (cache.has(origin)) {
    robotsBody = cache.get(origin) ?? null;
  } else {
    try {
      const res = await fetcher(`${origin}/robots.txt`, {
        method: 'GET',
        timeoutMs: 6_000,
        maxResponseBytes: 64 * 1024,
        maxRedirects: 2,
      });
      robotsBody = res.statusCode >= 200 && res.statusCode < 300 ? res.bodyText : null;
    } catch {
      robotsBody = null;
    }
    cache.set(origin, robotsBody);
  }

  if (!robotsBody) {
    return { allowed: true, reason: 'No restrictive robots.txt published at origin.' };
  }

  const evaluation = evaluateRobotsTxtPermission(
    robotsBody,
    targetUrl,
    ctx.botUserAgent || 'MaukaLoopBot'
  );
  return { allowed: evaluation.allowed, reason: evaluation.reason };
}

function mapRevalidationStatusToReviewStatus(
  status: EvidenceRevalidationStatus
): BulkReviewDecisionStatus {
  switch (status) {
    case 'verified_open':
    case 'open_deadline_unspecified':
      return 'ready_for_approval';
    case 'closed_or_deleted':
    case 'soft_closed_http_200':
      return 'closed_or_expired';
    case 'redirected_to_generic_page':
      return 'generic_source_url';
    case 'conflicting_evidence':
      return 'conflicting_source_evidence';
    case 'material_change_detected':
      return 'material_change_requires_review';
    case 'unreachable_or_blocked':
    case 'skipped_policy':
    default:
      return 'needs_availability_verification';
  }
}

/**
 * Revalidates a single opportunity record against its live official source.
 * Pure with respect to Firestore (returns a report and optional `proposedPatch`; caller decides whether to persist).
 */
export async function revalidateSingleOpportunityEvidence(
  opp: OpportunityRecord,
  context: RevalidationExecutionContext = {}
): Promise<OpportunityRevalidationItemReport> {
  const fetcher = context.fetcher ?? defaultSecureFetcher;
  const nowIso = context.nowIso ?? new Date().toISOString();
  const warnings: string[] = [];
  const materialDifferences: string[] = [];
  const proposedPatch: Record<string, unknown> = {};

  const primaryUrl = cleanText(opp.officialUrl);
  const urlSafety = validateSafeIngestionUrl(primaryUrl);
  if (!urlSafety.safe) {
    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: 'official_webpage',
      revalidationStatus: 'unreachable_or_blocked',
      recommendedReviewStatus: 'needs_availability_verification',
      httpStatus: null,
      finalUrl: null,
      redirectedToGeneric: false,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: null,
      extractedAvailabilityStatus: null,
      extractedCycleType: null,
      employerNameMatched: null,
      titleMatched: null,
      materialDifferences: [],
      warnings: [urlSafety.blockedReason || 'Blocked unsafe officialUrl'],
      proposedPatch: null,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  }

  // Strategy 1: Official Greenhouse / Lever / Ashby public ATS JSON APIs
  const atsEndpoint = resolveAtsApiEndpoint({
    officialUrl: opp.officialUrl,
    applicationUrl: opp.applicationUrl,
    sourceName: opp.sourceName,
    supportingEvidence: opp.supportingEvidence,
    verificationMethod: opp.verificationMethod,
    externalRecordId: (opp as { externalRecordId?: string | null }).externalRecordId ?? null,
  });

  if (atsEndpoint) {
    let useBoardGroupedFetch =
      atsEndpoint.kind === 'ashby_api' || context.groupAtsByBoard === true;
    let lastResponse: RevalidationFetchResponse | undefined;
    const targetJobId = atsEndpoint.kind === 'greenhouse_api' ? atsEndpoint.jobId : atsEndpoint.postingId;
    const fetchExactPosting = () => fetcher(atsEndpoint.apiUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeoutMs: 10_000,
      maxResponseBytes: 512 * 1024,
      maxRedirects: 3,
      requireHttps: true,
    });
    try {
      let res: RevalidationFetchResponse;
      let payload: Record<string, unknown> | null = null;
      let missingFromAliveBoard = false;

      if (useBoardGroupedFetch) {
        const boardSlug =
          atsEndpoint.kind === 'greenhouse_api'
            ? atsEndpoint.boardToken
            : atsEndpoint.kind === 'lever_api'
              ? atsEndpoint.site
              : atsEndpoint.boardName;
        const boardKey = `${atsEndpoint.kind}:${boardSlug}`;
        const cache = context.atsBoardCache ?? new Map<string, Promise<AtsBoardCacheEntry>>();
        context.atsBoardCache = cache;

        let pending = cache.get(boardKey);
        if (!pending) {
          pending = (async (): Promise<AtsBoardCacheEntry> => {
            try {
              const boardRes = await fetcher(atsEndpoint.boardUrl, {
                method: 'GET',
                headers: { Accept: 'application/json' },
                timeoutMs: 12_000,
                maxResponseBytes: 4 * 1024 * 1024,
                maxRedirects: 3,
                requireHttps: true,
              });
              const jobsById = new Map<string, Record<string, unknown>>();
              if (boardRes.ok && boardRes.statusCode >= 200 && boardRes.statusCode < 300 && !boardRes.accessRestrictionDetected) {
                // Match the existing 4 MiB transport limit, without increasing any
                // global decompression, depth, or node-count safety limits.
                const parsedBoard = parseBoundedJsonSafely<unknown>(boardRes.bodyText, {
                  maxBytes: 4 * 1024 * 1024,
                  maxDepth: 28,
                  maxNodes: 150_000,
                });
                if (!parsedBoard.ok) {
                  return {
                    ok: false,
                    statusCode: boardRes.statusCode,
                    finalUrl: boardRes.finalUrl,
                    jobsById,
                    errorMessage: `ATS board JSON parse error: ${parsedBoard.error}`,
                    capacityExceeded: /^JSON payload (?:size .* exceeds maximum allowed|exceeds maximum node limit)/.test(parsedBoard.error),
                  };
                }
                const val = parsedBoard.value;
                const rawList: unknown[] | null = atsEndpoint.kind === 'lever_api'
                  ? (Array.isArray(val) ? val : null)
                  : val && typeof val === 'object' && Array.isArray((val as { jobs?: unknown[] }).jobs)
                    ? (val as { jobs: unknown[] }).jobs
                    : null;
                // A 200 error envelope, truncated/partial board, or malformed
                // item must not be interpreted as an authoritative empty board.
                const boardObject = val && typeof val === 'object' && !Array.isArray(val)
                  ? val as Record<string, unknown> : null;
                const meta = boardObject?.meta && typeof boardObject.meta === 'object'
                  ? boardObject.meta as Record<string, unknown> : null;
                const total = meta?.total ?? boardObject?.total;
                if (!rawList || (typeof total === 'number' && total > rawList.length) ||
                    boardObject?.next || boardObject?.nextPage || boardObject?.hasMore ||
                    rawList.some((entry) => !entry || typeof entry !== 'object' || !String((entry as Record<string, unknown>).id ?? '').trim())) {
                  return {
                    ok: false,
                    statusCode: boardRes.statusCode,
                    finalUrl: boardRes.finalUrl,
                    jobsById,
                    errorMessage: 'ATS board response is malformed or incomplete; absence cannot establish closure.',
                  };
                }
                for (const entry of rawList) {
                  const rec = entry as Record<string, unknown>;
                  jobsById.set(String(rec.id), rec);
                }
                return {
                  ok: true,
                  statusCode: boardRes.statusCode,
                  finalUrl: boardRes.finalUrl,
                  jobsById,
                };
              }
              return {
                ok: false,
                statusCode: boardRes.statusCode,
                finalUrl: boardRes.finalUrl,
                accessRestrictionDetected: boardRes.accessRestrictionDetected,
                accessRestrictionReason: boardRes.accessRestrictionReason,
                jobsById,
              };
            } catch (err) {
              return {
                ok: false,
                statusCode: 0,
                finalUrl: atsEndpoint.boardUrl,
                jobsById: new Map(),
                errorMessage: err instanceof SecureExternalFetchError
                  ? `${err.code}: ${err.message}`
                  : err instanceof Error ? err.message : 'Board fetch failure',
                capacityExceeded: err instanceof SecureExternalFetchError &&
                  (err.code === 'RESPONSE_TOO_LARGE' || err.code === 'DECOMPRESSION_LIMIT_EXCEEDED'),
              };
            }
          })();
          cache.set(boardKey, pending);
        }

        const boardEntry = await pending;
        if (!boardEntry.ok) {
          // Do not retry access denials, rate limits, malformed JSON, or timeouts.
          // The same source-scoped budgeted fetcher governs this exact posting
          // request. Ashby's public API has no separate posting-detail endpoint.
          if (boardEntry.capacityExceeded && atsEndpoint.kind !== 'ashby_api' && !boardEntry.accessRestrictionDetected) {
            useBoardGroupedFetch = false;
            warnings.push(`Oversized ATS board; switched to exact posting endpoint (${boardEntry.errorMessage || 'capacity limit'}).`);
            res = await fetchExactPosting();
          } else {
            if (boardEntry.errorMessage && boardEntry.statusCode === 0) {
              throw new Error(boardEntry.errorMessage);
            }
            res = {
              ok: false,
              statusCode: boardEntry.statusCode,
              initialUrl: atsEndpoint.boardUrl,
              finalUrl: boardEntry.finalUrl,
              headers: {},
              bodyText: '',
              accessRestrictionDetected: boardEntry.accessRestrictionDetected,
              accessRestrictionReason:
                boardEntry.accessRestrictionReason || boardEntry.errorMessage || null,
            };
          }
        } else {
          res = {
            ok: true,
            statusCode: boardEntry.statusCode,
            initialUrl: atsEndpoint.boardUrl,
            finalUrl: boardEntry.finalUrl,
            headers: {},
            bodyText: '',
          };
          const matchedJob = boardEntry.jobsById.get(targetJobId) ?? null;
          if (!matchedJob) {
            missingFromAliveBoard = true;
          } else {
            payload = matchedJob;
          }
        }
      } else {
        res = await fetchExactPosting();
      }
      lastResponse = res;

      // An exact-vacancy 404 or success is only authoritative at the exact
      // endpoint, not after a redirect to another posting or generic API route.
      if (!useBoardGroupedFetch && !res.accessRestrictionDetected &&
          ((res.ok && res.statusCode >= 200 && res.statusCode < 300) || res.statusCode === 404 || res.statusCode === 410)) {
        const final = new URL(res.finalUrl);
        const expected = new URL(atsEndpoint.apiUrl);
        if (final.origin !== expected.origin || final.pathname.replace(/\/$/, '') !== expected.pathname.replace(/\/$/, '')) {
          throw new Error('Exact ATS detail request redirected to a different endpoint; availability is unconfirmed.');
        }
      }

      if (missingFromAliveBoard || (!useBoardGroupedFetch && !res.accessRestrictionDetected && (res.statusCode === 404 || res.statusCode === 410))) {
        return {
          opportunityId: opp.id,
          title: opp.title,
          organization: opp.organization,
          currentStatus: opp.status,
          checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
          checkStrategy: atsEndpoint.kind,
          revalidationStatus: 'closed_or_deleted',
          recommendedReviewStatus: 'closed_or_expired',
          httpStatus: res.statusCode || 404,
          finalUrl: res.finalUrl,
          redirectedToGeneric: false,
          atsPostingAlive: false,
          softClosedDetected: false,
          closedReason: missingFromAliveBoard
            ? `Posting ID is no longer present on live ${atsEndpoint.kind} board.`
            : `Official ${atsEndpoint.kind} returned HTTP ${res.statusCode} (posting closed or deleted).`,
          extractedDeadline: 'Closed',
          extractedAvailabilityStatus: 'closed_window',
          extractedCycleType: null,
          employerNameMatched: null,
          titleMatched: null,
          materialDifferences: ['ATS posting no longer exists on live employer board.'],
          warnings: [
            missingFromAliveBoard
              ? 'ATS posting absent from live board snapshot.'
              : `ATS posting closed or deleted (HTTP ${res.statusCode}).`,
          ],
          proposedPatch: {
            deadline: 'Closed',
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
            lastRevalidatedAt: nowIso,
          },
          appliedUpdate: false,
          auditEventId: null,
          revalidatedAt: nowIso,
        };
      }

      if (!res.ok || res.statusCode < 200 || res.statusCode >= 300 || res.accessRestrictionDetected) {
        return {
          opportunityId: opp.id,
          title: opp.title,
          organization: opp.organization,
          currentStatus: opp.status,
          checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
          checkStrategy: atsEndpoint.kind,
          revalidationStatus: 'unreachable_or_blocked',
          recommendedReviewStatus: 'needs_availability_verification',
          httpStatus: res.statusCode,
          finalUrl: res.finalUrl,
          redirectedToGeneric: false,
          atsPostingAlive: null,
          softClosedDetected: false,
          closedReason: null,
          extractedDeadline: null,
          extractedAvailabilityStatus: null,
          extractedCycleType: null,
          employerNameMatched: null,
          titleMatched: null,
          materialDifferences: [],
          warnings: [
            res.accessRestrictionReason || `ATS endpoint returned HTTP ${res.statusCode}.`,
            ...warnings,
          ],
          proposedPatch: null,
          appliedUpdate: false,
          auditEventId: null,
          revalidatedAt: nowIso,
        };
      }

      if (!payload) {
        const parsed = parseBoundedJsonSafely<Record<string, unknown>>(res.bodyText);
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') {
          return {
            opportunityId: opp.id,
            title: opp.title,
            organization: opp.organization,
            currentStatus: opp.status,
            checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
            checkStrategy: atsEndpoint.kind,
            revalidationStatus: 'unreachable_or_blocked',
            recommendedReviewStatus: 'needs_availability_verification',
            httpStatus: res.statusCode,
            finalUrl: res.finalUrl,
            redirectedToGeneric: false,
            atsPostingAlive: null,
            softClosedDetected: false,
            closedReason: null,
            extractedDeadline: null,
            extractedAvailabilityStatus: null,
            extractedCycleType: null,
            employerNameMatched: null,
            titleMatched: null,
            materialDifferences: [],
            warnings: [`ATS JSON parse error: ${parsed.ok ? 'invalid payload' : parsed.error}`],
            proposedPatch: null,
            appliedUpdate: false,
            auditEventId: null,
            revalidatedAt: nowIso,
          };
        }
        payload = parsed.value;
      }
      const errField = typeof payload.error === 'string' ? payload.error : '';
      const statusField = typeof payload.status === 'number' ? payload.status : null;
      if (/not\s+found|closed|deleted/i.test(errField) || statusField === 404 || statusField === 410) {
        return {
          opportunityId: opp.id,
          title: opp.title,
          organization: opp.organization,
          currentStatus: opp.status,
          checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
          checkStrategy: atsEndpoint.kind,
          revalidationStatus: 'closed_or_deleted',
          recommendedReviewStatus: 'closed_or_expired',
          httpStatus: res.statusCode,
          finalUrl: res.finalUrl,
          redirectedToGeneric: false,
          atsPostingAlive: false,
          softClosedDetected: true,
          closedReason: `ATS JSON payload indicates posting not found/closed (${errField || statusField}).`,
          extractedDeadline: 'Closed',
          extractedAvailabilityStatus: 'closed_window',
          extractedCycleType: null,
          employerNameMatched: null,
          titleMatched: null,
          materialDifferences: ['ATS JSON returned error/closed status.'],
          warnings: ['ATS posting closed or removed.'],
          proposedPatch: {
            deadline: 'Closed',
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
            lastRevalidatedAt: nowIso,
          },
          appliedUpdate: false,
          auditEventId: null,
          revalidatedAt: nowIso,
        };
      }

      // HTTP 200 alone cannot prove that the exact vacancy exists. Grouped
      // boards already select by ID; detail endpoints must return that ID too.
      if (!useBoardGroupedFetch && (String(payload.id ?? '') !== targetJobId ||
          (!(typeof payload.title === 'string' && payload.title.trim()) &&
           !(typeof payload.text === 'string' && payload.text.trim())))) {
        throw new Error('Exact ATS detail response is missing the requested posting identity or title.');
      }

      if (payload.isListed === false) {
        return {
          opportunityId: opp.id,
          title: opp.title,
          organization: opp.organization,
          currentStatus: opp.status,
          checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
          checkStrategy: atsEndpoint.kind,
          revalidationStatus: 'closed_or_deleted',
          recommendedReviewStatus: 'closed_or_expired',
          httpStatus: res.statusCode,
          finalUrl: res.finalUrl,
          redirectedToGeneric: false,
          atsPostingAlive: false,
          softClosedDetected: true,
          closedReason: `Live ${atsEndpoint.kind} posting is marked unlisted (isListed=false).`,
          extractedDeadline: 'Closed',
          extractedAvailabilityStatus: 'closed_window',
          extractedCycleType: null,
          employerNameMatched: null,
          titleMatched: null,
          materialDifferences: ['ATS posting has isListed=false on public board.'],
          warnings: ['ATS posting is unlisted / closed.'],
          proposedPatch: {
            deadline: 'Closed',
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
            lastRevalidatedAt: nowIso,
          },
          appliedUpdate: false,
          auditEventId: null,
          revalidatedAt: nowIso,
        };
      }

      const liveTitle =
        typeof payload.title === 'string'
          ? payload.title
          : typeof payload.text === 'string'
            ? payload.text
            : '';
      const rawContent = [
        typeof payload.content === 'string' ? payload.content : '',
        typeof payload.descriptionHtml === 'string' ? payload.descriptionHtml : '',
        typeof payload.descriptionPlain === 'string' ? payload.descriptionPlain : '',
        typeof payload.description === 'string' ? payload.description : '',
        typeof payload.additionalPlain === 'string' ? payload.additionalPlain : '',
      ].join(' ');
      if (!useBoardGroupedFetch && !rawContent.trim()) {
        throw new Error('Exact ATS detail response contains no posting description; availability is unconfirmed.');
      }
      const sanitizedContent = sanitizeUntrustedHtmlToText(rawContent);
      const plainBody = `${liveTitle} ${sanitizedContent.ok ? sanitizedContent.text : rawContent}`;

      const softClosed = detectSoftClosedOrSoft404Text(plainBody);
      if (softClosed.detected) {
        return {
          opportunityId: opp.id,
          title: opp.title,
          organization: opp.organization,
          currentStatus: opp.status,
          checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
          checkStrategy: atsEndpoint.kind,
          revalidationStatus: 'soft_closed_http_200',
          recommendedReviewStatus: 'closed_or_expired',
          httpStatus: res.statusCode,
          finalUrl: res.finalUrl,
          redirectedToGeneric: false,
          atsPostingAlive: false,
          softClosedDetected: true,
          closedReason: softClosed.reason,
          extractedDeadline: 'Closed',
          extractedAvailabilityStatus: 'closed_window',
          extractedCycleType: null,
          employerNameMatched: true,
          titleMatched: liveTitle ? checkTokenOverlap(opp.title, liveTitle, 0.4) : null,
          materialDifferences: [softClosed.reason || 'Posting text indicates closure.'],
          warnings: [softClosed.reason || 'Soft-closed ATS posting detected.'],
          proposedPatch: {
            deadline: 'Closed',
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
            lastRevalidatedAt: nowIso,
          },
          appliedUpdate: false,
          auditEventId: null,
          revalidatedAt: nowIso,
        };
      }

      const titleMatched = liveTitle ? checkTokenOverlap(opp.title, liveTitle, 0.4) : null;
      if (titleMatched === false) {
        materialDifferences.push(
          `ATS live title ("${liveTitle}") differs materially from stored title ("${opp.title}").`
        );
      }

      const explicitRollingInLiveBody = EXPLICIT_ROLLING_EVIDENCE_RE.test(plainBody);
      const extractedAvailabilityStatus: OpportunityAvailabilityStatus = explicitRollingInLiveBody
        ? 'explicit_rolling'
        : 'open_deadline_unspecified';

      if (
        (opp.deadlineType === 'Rolling applications' ||
          opp.availabilityStatus === 'explicit_rolling') &&
        !explicitRollingInLiveBody
      ) {
        materialDifferences.push(
          'Stored record claims "Rolling applications", but live ATS posting contains no explicit rolling language; correct to "Deadline unspecified" (open_deadline_unspecified).'
        );
        proposedPatch.deadline = 'Unspecified';
        proposedPatch.deadlineType = 'Deadline unspecified';
        proposedPatch.availabilityStatus = 'open_deadline_unspecified';
      }

      proposedPatch.lastRevalidatedAt = nowIso;

      const revalidationStatus: EvidenceRevalidationStatus =
        materialDifferences.length > 0
          ? 'material_change_detected'
          : extractedAvailabilityStatus === 'open_deadline_unspecified'
            ? 'open_deadline_unspecified'
            : 'verified_open';

      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
        checkStrategy: atsEndpoint.kind,
        revalidationStatus,
        recommendedReviewStatus: mapRevalidationStatusToReviewStatus(revalidationStatus),
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: true,
        softClosedDetected: false,
        closedReason: null,
        extractedDeadline: explicitRollingInLiveBody ? 'Rolling' : 'Unspecified',
        extractedAvailabilityStatus,
        extractedCycleType: null,
        employerNameMatched: true,
        titleMatched,
        materialDifferences,
        warnings,
        proposedPatch: Object.keys(proposedPatch).length > 0 ? proposedPatch : null,
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    } catch (err) {
      const msg =
        err instanceof SecureExternalFetchError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'ATS revalidation network failure';
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: useBoardGroupedFetch ? atsEndpoint.boardUrl : atsEndpoint.apiUrl,
        checkStrategy: atsEndpoint.kind,
        revalidationStatus: 'unreachable_or_blocked',
        recommendedReviewStatus: 'needs_availability_verification',
        httpStatus: lastResponse?.statusCode ?? null,
        finalUrl: lastResponse?.finalUrl ?? null,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: null,
        extractedDeadline: null,
        extractedAvailabilityStatus: null,
        extractedCycleType: null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [],
        warnings: [msg, ...warnings],
        proposedPatch: null,
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }
  }

  // Strategy 2: National Scholarship Portal (scholarships.gov.in)
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(primaryUrl);
  } catch {
    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: 'official_webpage',
      revalidationStatus: 'unreachable_or_blocked',
      recommendedReviewStatus: 'needs_availability_verification',
      httpStatus: null,
      finalUrl: null,
      redirectedToGeneric: false,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: null,
      extractedAvailabilityStatus: null,
      extractedCycleType: null,
      employerNameMatched: null,
      titleMatched: null,
      materialDifferences: [],
      warnings: ['Invalid URL'],
      proposedPatch: null,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  }

  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'scholarships.gov.in' || host.endsWith('.scholarships.gov.in')) {
    // Load live All-Scholarships and homepage notices once per batch
    if (!context.nspEntriesCache) {
      context.nspEntriesCache = { loaded: false, entries: [], homepageText: '' };
    }
    if (!context.nspEntriesCache.loaded) {
      try {
        const listRes = await fetcher('https://scholarships.gov.in/All-Scholarships', {
          method: 'GET',
          timeoutMs: 15_000,
          maxResponseBytes: 1_500_000,
          maxRedirects: 3,
        });
        if (listRes.statusCode >= 200 && listRes.statusCode < 300) {
          context.nspEntriesCache.entries = parseNspAllScholarshipsHtml(listRes.bodyText);
        }
      } catch {
        // Leave entries empty; individual check below handles fallback
      }
      try {
        const homeRes = await fetcher('https://scholarships.gov.in/', {
          method: 'GET',
          timeoutMs: 10_000,
          maxResponseBytes: 512 * 1024,
          maxRedirects: 3,
        });
        if (homeRes.statusCode >= 200 && homeRes.statusCode < 300) {
          const san = sanitizeUntrustedHtmlToText(homeRes.bodyText);
          context.nspEntriesCache.homepageText = san.ok ? san.text : '';
        }
      } catch {
        // Optional homepage notice context
      }
      context.nspEntriesCache.loaded = true;
    }

    // Verify specific PDF if officialUrl points to a PDF (using bounded Range GET, never HEAD-only!)
    let pdfHttpStatus: number | null = null;
    let pdfFinalUrl: string | null = primaryUrl;
    const isPdfUrl = /\.pdf(?:[?#].*)?$/i.test(parsedUrl.pathname);
    if (isPdfUrl) {
      try {
        const pdfRes = await fetcher(primaryUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-2048' },
          timeoutMs: 10_000,
          maxResponseBytes: 32 * 1024,
          maxRedirects: 3,
        });
        pdfHttpStatus = pdfRes.statusCode;
        pdfFinalUrl = pdfRes.finalUrl;
        const ct = (pdfRes.headers['content-type'] || '').toLowerCase();
        const looksPdf =
          ct.includes('application/pdf') || pdfRes.bodyText.trimStart().startsWith('%PDF-');
        if ((pdfRes.statusCode !== 200 && pdfRes.statusCode !== 206) || !looksPdf) {
          warnings.push(
            `NSP specification PDF check returned HTTP ${pdfRes.statusCode} (content-type: ${ct || 'unknown'}).`
          );
        }
      } catch (err) {
        warnings.push(
          `Failed to fetch NSP PDF (${err instanceof Error ? err.message : 'network error'}).`
        );
      }
    }

    // Match scheme entry in All-Scholarships
    const matchedEntry = context.nspEntriesCache.entries.find((e) => {
      if (e.specificationPdfUrl && e.specificationPdfUrl === primaryUrl) return true;
      return checkTokenOverlap(opp.title, e.schemeTitle, 0.55);
    });

    const urlSpec = assessOpportunityUrlSpecificity(primaryUrl);
    if (!urlSpec.isSpecific && urlSpec.reason) {
      warnings.push(urlSpec.reason);
    }

    const staticAnomaly = detectScholarshipDeadlineAndCycleAnomalies({
      category: opp.category,
      title: opp.title,
      deadline: opp.deadline,
      applicationCycleType: opp.applicationCycleType,
      importantDates: opp.importantDates,
      supportingEvidence: opp.supportingEvidence,
      sourceEvidenceConflict: opp.sourceEvidenceConflict,
    });

    if (matchedEntry?.studentClosedOnIso) {
      const closedReason = `Live NSP portal reports "Student Application Closed on : ${matchedEntry.studentClosedOnIso}" for "${matchedEntry.schemeTitle}".`;
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: 'nsp_portal',
        revalidationStatus: 'closed_or_deleted',
        recommendedReviewStatus: 'closed_or_expired',
        httpStatus: pdfHttpStatus ?? 200,
        finalUrl: pdfFinalUrl,
        redirectedToGeneric: !urlSpec.isSpecific,
        atsPostingAlive: null,
        softClosedDetected: true,
        closedReason,
        extractedDeadline: matchedEntry.studentClosedOnIso,
        extractedAvailabilityStatus: 'closed_window',
        extractedCycleType: matchedEntry.isRenewalTaggedInTitle ? 'renewal_only' : null,
        employerNameMatched: true,
        titleMatched: true,
        materialDifferences: [closedReason],
        warnings: [...warnings, closedReason],
        proposedPatch: {
          deadline: matchedEntry.studentClosedOnIso,
          deadlineType: 'Closed',
          availabilityStatus: 'closed_window',
          lastRevalidatedAt: nowIso,
        },
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    // Check if stored deadline matches institute/nodal verification deadline instead of student deadline
    if (
      matchedEntry &&
      matchedEntry.studentOpenTillIso &&
      (opp.deadline === matchedEntry.instituteVerificationTillIso ||
        opp.deadline === matchedEntry.nodalVerificationTillIso) &&
      opp.deadline !== matchedEntry.studentOpenTillIso
    ) {
      const msg = `Stored deadline (${opp.deadline}) matches NSP verification deadline instead of student application deadline (${matchedEntry.studentOpenTillIso}).`;
      materialDifferences.push(msg);
      proposedPatch.deadline = matchedEntry.studentOpenTillIso;
    }

    if (
      matchedEntry &&
      matchedEntry.specificationPdfUrl &&
      isPdfUrl &&
      matchedEntry.specificationPdfUrl !== primaryUrl
    ) {
      materialDifferences.push(
        `NSP live Specifications PDF (${matchedEntry.specificationPdfUrl}) differs from stored officialUrl (${primaryUrl}).`
      );
      proposedPatch.officialUrl = matchedEntry.specificationPdfUrl;
    }

    if (matchedEntry && matchedEntry.studentOpenTillIso && opp.deadline !== matchedEntry.studentOpenTillIso) {
      materialDifferences.push(
        `NSP live student application deadline (${matchedEntry.studentOpenTillIso}) differs from stored deadline (${opp.deadline}).`
      );
      proposedPatch.deadline = matchedEntry.studentOpenTillIso;
    }

    const renewalOnlyDetected =
      Boolean(matchedEntry?.isRenewalTaggedInTitle) || staticAnomaly.isRenewalOnly;
    if (renewalOnlyDetected && opp.applicationCycleType !== 'renewal_only') {
      materialDifferences.push('Scheme is Renewal-only on NSP; set applicationCycleType="renewal_only".');
      proposedPatch.applicationCycleType = 'renewal_only';
    }

    proposedPatch.lastRevalidatedAt = nowIso;

    let revalidationStatus: EvidenceRevalidationStatus = 'verified_open';
    if (!urlSpec.isSpecific) {
      revalidationStatus = 'redirected_to_generic_page';
    } else if (
      staticAnomaly.hasConflict ||
      staticAnomaly.verificationDeadlineMistaken ||
      renewalOnlyDetected
    ) {
      revalidationStatus = 'conflicting_evidence';
      warnings.push(...staticAnomaly.reasons);
    } else if (materialDifferences.length > 0) {
      revalidationStatus = 'material_change_detected';
    } else if (
      matchedEntry?.studentOpenTillIso &&
      matchedEntry.studentOpenTillIso < getIstCalendarDateKey(nowIso)
    ) {
      revalidationStatus = 'closed_or_deleted';
    } else if (!matchedEntry) {
      // A reachable specifications PDF alone does NOT confirm that student applications are currently open.
      revalidationStatus = 'unreachable_or_blocked';
      warnings.push(
        pdfHttpStatus === 200 || pdfHttpStatus === 206
          ? 'Specification PDF is reachable (HTTP 200/206), but no live open student application window was matched on scholarships.gov.in/All-Scholarships. A reachable PDF alone is not sufficient evidence that applications are open.'
          : 'Could not confirm scheme status on live NSP portal or specification PDF.'
      );
    }

    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: 'nsp_portal',
      revalidationStatus,
      recommendedReviewStatus: mapRevalidationStatusToReviewStatus(revalidationStatus),
      httpStatus: pdfHttpStatus ?? (matchedEntry ? 200 : null),
      finalUrl: pdfFinalUrl,
      redirectedToGeneric: !urlSpec.isSpecific,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: matchedEntry?.studentOpenTillIso ?? null,
      extractedAvailabilityStatus:
        revalidationStatus === 'verified_open'
          ? 'official_fixed_deadline'
          : revalidationStatus === 'closed_or_deleted'
            ? 'closed_window'
            : 'unknown_availability',
      extractedCycleType: renewalOnlyDetected
        ? 'renewal_only'
        : opp.applicationCycleType ?? null,
      employerNameMatched: matchedEntry ? true : null,
      titleMatched: matchedEntry ? true : null,
      materialDifferences,
      warnings,
      proposedPatch: Object.keys(proposedPatch).length > 0 ? proposedPatch : null,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  }

  // Strategy 3: General Official Web Page / PDF revalidation (robots.txt enforced)
  const robotsPerm = await checkRobotsPermissionForUrl(primaryUrl, fetcher, context);
  if (!robotsPerm.allowed) {
    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: 'official_webpage',
      revalidationStatus: 'skipped_policy',
      recommendedReviewStatus: 'needs_availability_verification',
      httpStatus: null,
      finalUrl: null,
      redirectedToGeneric: false,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: null,
      extractedAvailabilityStatus: null,
      extractedCycleType: null,
      employerNameMatched: null,
      titleMatched: null,
      materialDifferences: [],
      warnings: [`Skipped live fetch due to robots.txt policy: ${robotsPerm.reason}`],
      proposedPatch: null,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  }

  const isPdf = /\.pdf(?:[?#].*)?$/i.test(parsedUrl.pathname);

  try {
    const res = await fetcher(primaryUrl, {
      method: 'GET',
      headers: isPdf ? { Range: 'bytes=0-2048' } : { Accept: 'text/html,application/xhtml+xml' },
      timeoutMs: 12_000,
      maxResponseBytes: isPdf ? 32 * 1024 : 512 * 1024,
      maxRedirects: 5,
    });

    if (res.statusCode === 404 || res.statusCode === 410) {
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: isPdf ? 'pdf_range_get' : 'official_webpage',
        revalidationStatus: 'closed_or_deleted',
        recommendedReviewStatus: 'closed_or_expired',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: `Official URL returned HTTP ${res.statusCode} (page removed or expired).`,
        extractedDeadline: 'Closed',
        extractedAvailabilityStatus: 'closed_window',
        extractedCycleType: null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [`Official URL returned HTTP ${res.statusCode}.`],
        warnings: [`Official URL returned HTTP ${res.statusCode}.`],
        proposedPatch: {
          deadline: 'Closed',
          deadlineType: 'Closed',
          availabilityStatus: 'closed_window',
          lastRevalidatedAt: nowIso,
        },
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    if (
      res.accessRestrictionDetected ||
      res.statusCode === 401 ||
      res.statusCode === 403 ||
      res.statusCode === 429 ||
      res.statusCode >= 500
    ) {
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: isPdf ? 'pdf_range_get' : 'official_webpage',
        revalidationStatus: 'unreachable_or_blocked',
        recommendedReviewStatus: 'needs_availability_verification',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: null,
        extractedDeadline: null,
        extractedAvailabilityStatus: null,
        extractedCycleType: null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [],
        warnings: [
          res.accessRestrictionReason ||
            `Target URL returned HTTP ${res.statusCode} (not bypassed).`,
        ],
        proposedPatch: null,
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    // Redirect-to-generic-page check (e.g. closed job URL redirecting to /careers or homepage /)
    const finalUrlSpec = assessOpportunityUrlSpecificity(res.finalUrl || primaryUrl);
    if (!finalUrlSpec.isSpecific) {
      const reason =
        res.finalUrl !== primaryUrl
          ? `Official URL redirected to generic page "${res.finalUrl}" (${finalUrlSpec.reason}).`
          : finalUrlSpec.reason || 'Official URL is a generic portal/homepage.';
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: isPdf ? 'pdf_range_get' : 'official_webpage',
        revalidationStatus: 'redirected_to_generic_page',
        recommendedReviewStatus: 'generic_source_url',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: true,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: reason,
        extractedDeadline: null,
        extractedAvailabilityStatus: 'unknown_availability',
        extractedCycleType: null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [reason],
        warnings: [reason],
        proposedPatch: {
          availabilityStatus: 'unknown_availability',
          lastRevalidatedAt: nowIso,
        },
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    if (isPdf) {
      const ct = (res.headers['content-type'] || '').toLowerCase();
      const validPdf =
        (res.statusCode === 200 || res.statusCode === 206) &&
        (ct.includes('application/pdf') || res.bodyText.trimStart().startsWith('%PDF-'));
      // A reachable specification PDF confirms document existence only, NEVER that applications are currently open.
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: 'pdf_range_get',
        revalidationStatus: 'unreachable_or_blocked',
        recommendedReviewStatus: 'needs_availability_verification',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: null,
        extractedDeadline: null,
        extractedAvailabilityStatus: 'unknown_availability',
        extractedCycleType: opp.applicationCycleType ?? null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [],
        warnings: validPdf
          ? [
              'Specification PDF is reachable, but a reachable PDF document alone is not sufficient evidence that student applications are currently open. Confirm open status on the official application portal.',
            ]
          : [`Expected PDF document, received HTTP ${res.statusCode} (${ct}).`],
        proposedPatch: validPdf ? { lastRevalidatedAt: nowIso } : null,
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    // Protected / paywall / CAPTCHA HTML detection (never bypass!)
    const paywallCheck = detectProtectedOrPaywalledHtml(res.bodyText);
    if (paywallCheck.isProtected) {
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: 'official_webpage',
        revalidationStatus: 'unreachable_or_blocked',
        recommendedReviewStatus: 'needs_availability_verification',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: null,
        extractedDeadline: null,
        extractedAvailabilityStatus: null,
        extractedCycleType: null,
        employerNameMatched: null,
        titleMatched: null,
        materialDifferences: [],
        warnings: [paywallCheck.reason || 'Target page is protected by login wall or CAPTCHA.'],
        proposedPatch: null,
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    const sanitized = sanitizeUntrustedHtmlToText(res.bodyText);
    const plainText = sanitized.ok ? sanitized.text : '';

    // HTTP 200 soft-closed / soft-404 check
    const softClosed = detectSoftClosedOrSoft404Text(plainText);
    if (softClosed.detected) {
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: 'official_webpage',
        revalidationStatus: 'soft_closed_http_200',
        recommendedReviewStatus: 'closed_or_expired',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: true,
        closedReason: softClosed.reason,
        extractedDeadline: 'Closed',
        extractedAvailabilityStatus: 'closed_window',
        extractedCycleType: null,
        employerNameMatched: checkTokenOverlap(opp.organization, plainText, 0.4),
        titleMatched: checkTokenOverlap(opp.title, plainText, 0.35),
        materialDifferences: [softClosed.reason || 'HTTP 200 soft-closed notice detected.'],
        warnings: [softClosed.reason || 'HTTP 200 soft-closed notice detected.'],
        proposedPatch: {
          deadline: 'Closed',
          deadlineType: 'Closed',
          availabilityStatus: 'closed_window',
          lastRevalidatedAt: nowIso,
        },
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    const employerNameMatched = checkTokenOverlap(opp.organization, plainText, 0.4);
    const titleMatched = checkTokenOverlap(opp.title, plainText, 0.35);
    if (!employerNameMatched) {
      warnings.push(`Organization "${opp.organization}" was not clearly matched on fetched page.`);
    }
    if (!titleMatched) {
      warnings.push(`Opportunity title "${opp.title}" was not clearly matched on fetched page.`);
    }

    const explicitRollingInPage = EXPLICIT_ROLLING_EVIDENCE_RE.test(plainText);
    if (
      (opp.deadlineType === 'Rolling applications' ||
        opp.availabilityStatus === 'explicit_rolling') &&
      !explicitRollingInPage
    ) {
      materialDifferences.push(
        'Stored record claims "Rolling applications", but fetched official page has no explicit rolling language.'
      );
      proposedPatch.deadline = 'Unspecified';
      proposedPatch.deadlineType = 'Deadline unspecified';
      proposedPatch.availabilityStatus = 'open_deadline_unspecified';
    }

    const alreadyExpired = isOpportunityDeadlineExpired(opp, nowIso);
    if (alreadyExpired) {
      return {
        opportunityId: opp.id,
        title: opp.title,
        organization: opp.organization,
        currentStatus: opp.status,
        checkedUrl: primaryUrl,
        checkStrategy: 'official_webpage',
        revalidationStatus: 'closed_or_deleted',
        recommendedReviewStatus: 'closed_or_expired',
        httpStatus: res.statusCode,
        finalUrl: res.finalUrl,
        redirectedToGeneric: false,
        atsPostingAlive: null,
        softClosedDetected: false,
        closedReason: `Stored deadline (${opp.deadlineExactAt || opp.deadline}) is already past ${nowIso}.`,
        extractedDeadline: opp.deadline,
        extractedAvailabilityStatus: 'closed_window',
        extractedCycleType: opp.applicationCycleType ?? null,
        employerNameMatched,
        titleMatched,
        materialDifferences: ['Deadline already passed.'],
        warnings,
        proposedPatch: {
          deadlineType: 'Closed',
          availabilityStatus: 'closed_window',
          lastRevalidatedAt: nowIso,
        },
        appliedUpdate: false,
        auditEventId: null,
        revalidatedAt: nowIso,
      };
    }

    proposedPatch.lastRevalidatedAt = nowIso;
    const revalidationStatus: EvidenceRevalidationStatus =
      materialDifferences.length > 0 ? 'material_change_detected' : 'verified_open';

    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: 'official_webpage',
      revalidationStatus,
      recommendedReviewStatus: mapRevalidationStatusToReviewStatus(revalidationStatus),
      httpStatus: res.statusCode,
      finalUrl: res.finalUrl,
      redirectedToGeneric: false,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: null,
      extractedAvailabilityStatus:
        opp.availabilityStatus ??
        (opp.deadlineType === 'Deadline unspecified' ? 'open_deadline_unspecified' : null),
      extractedCycleType: opp.applicationCycleType ?? null,
      employerNameMatched,
      titleMatched,
      materialDifferences,
      warnings,
      proposedPatch,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  } catch (err) {
    const msg =
      err instanceof SecureExternalFetchError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Network error during revalidation';
    return {
      opportunityId: opp.id,
      title: opp.title,
      organization: opp.organization,
      currentStatus: opp.status,
      checkedUrl: primaryUrl,
      checkStrategy: isPdf ? 'pdf_range_get' : 'official_webpage',
      revalidationStatus: 'unreachable_or_blocked',
      recommendedReviewStatus: 'needs_availability_verification',
      httpStatus: null,
      finalUrl: null,
      redirectedToGeneric: false,
      atsPostingAlive: null,
      softClosedDetected: false,
      closedReason: null,
      extractedDeadline: null,
      extractedAvailabilityStatus: null,
      extractedCycleType: null,
      employerNameMatched: null,
      titleMatched: null,
      materialDifferences: [],
      warnings: [msg],
      proposedPatch: null,
      appliedUpdate: false,
      auditEventId: null,
      revalidatedAt: nowIso,
    };
  }
}

/**
 * Batch evidence revalidation workflow invoked by the owner CLI (`revalidate-evidence`).
 *
 * - Default `mode: 'dry_run'` executes zero Firestore writes.
 * - With `mode: 'apply'`, updates ONLY `pending_review` records non-destructively
 *   (recording `lastRevalidatedAt`, updated deadline/availability metadata, and refreshed
 *   `evidenceFingerprint`). Published records are NEVER silently overwritten or auto-republished.
 */
export async function revalidateCatalogueEvidenceServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    scope?: RevalidationScope;
    mode?: 'dry_run' | 'apply';
    ids?: string[];
    maxRecords?: number;
    nowIso?: string;
    reason?: string;
    fetcher?: RevalidationFetcherFn;
    respectRobotsTxt?: boolean;
  } = {}
): Promise<CatalogueEvidenceRevalidationReport> {
  const mode = options.mode ?? 'dry_run';
  const scope = options.scope ?? 'pending';
  const nowIso = options.nowIso ?? new Date().toISOString();
  const maxRecords = Math.max(1, Math.min(options.maxRecords ?? 50, 100));
  const idFilter = options.ids && options.ids.length > 0 ? new Set(options.ids) : null;

  const loaded = await loadAdminOpportunityCatalogue(actor, {
    db: options.db,
    referenceDate: nowIso,
  });

  const targetRecords = loaded.opportunities
    .filter((opp) => {
      if (idFilter && !idFilter.has(opp.id)) return false;
      if (scope === 'pending') return opp.status === 'pending_review';
      if (scope === 'published') return opp.status === 'published';
      return opp.status === 'pending_review' || opp.status === 'published';
    })
    .slice(0, maxRecords);

  const sharedCtx: RevalidationExecutionContext = {
    fetcher: options.fetcher ?? defaultSecureFetcher,
    nowIso,
    respectRobotsTxt: options.respectRobotsTxt ?? true,
    robotsCache: new Map(),
  };

  const countsByStatus: Record<EvidenceRevalidationStatus, number> = {
    verified_open: 0,
    open_deadline_unspecified: 0,
    closed_or_deleted: 0,
    soft_closed_http_200: 0,
    redirected_to_generic_page: 0,
    conflicting_evidence: 0,
    material_change_detected: 0,
    unreachable_or_blocked: 0,
    skipped_policy: 0,
  };

  const items: OpportunityRevalidationItemReport[] = [];
  let appliedUpdatesCount = 0;

  for (const opp of targetRecords) {
    const itemReport = await revalidateSingleOpportunityEvidence(opp, sharedCtx);
    countsByStatus[itemReport.revalidationStatus] += 1;

    if (
      mode === 'apply' &&
      opp.status === 'pending_review' &&
      itemReport.proposedPatch &&
      Object.keys(itemReport.proposedPatch).length > 0
    ) {
      const mergedRaw: Record<string, unknown> = {
        ...opp,
        ...itemReport.proposedPatch,
      };
      // Strip any optional null properties (except maxExperienceMonths) before upsert
      for (const [k, v] of Object.entries(mergedRaw)) {
        if (v === null && k !== 'maxExperienceMonths') {
          delete mergedRaw[k];
        }
      }
      const merged = mergedRaw as unknown as OpportunityRecord;
      const nextFingerprint = computeOpportunityEvidenceFingerprint(merged);
      const res = await upsertAdminOpportunityServer(
        actor,
        {
          ...mergedRaw,
          id: opp.id,
          evidenceFingerprint: nextFingerprint,
          lastRevalidatedAt: nowIso,
          targetStatus: 'pending_review',
          verificationStatus: 'needs_review',
          reason:
            cleanText(options.reason || '') ||
            `Automated evidence revalidation (${itemReport.revalidationStatus}) for pending record ${opp.id}`,
        },
        { db: options.db, nowIso }
      );
      itemReport.appliedUpdate = true;
      itemReport.auditEventId = res.auditEventId;
      appliedUpdatesCount += 1;
    }

    items.push(itemReport);
  }

  const diagWarnings: string[] = [];
  let diagnosticStatus: CatalogueDiagnosticOutcome = 'ok';

  if (loaded.rawOpportunityCount === 0) {
    diagnosticStatus = 'genuinely_empty_collection';
    diagWarnings.push(
      'Raw Firestore "opportunities" collection contains 0 documents. Verify target Firebase project and named database ID.'
    );
  } else if (loaded.rejectedDocuments.length > 0) {
    diagnosticStatus =
      items.length === 0 && scope !== 'published' && loaded.rawPendingReviewCount > 0
        ? 'parser_incompatibility'
        : 'invalid_persisted_records';
    diagWarnings.push(
      `${loaded.rejectedDocuments.length} raw Firestore opportunity document(s) were rejected by readCatalogueRecord (raw pending_review=${loaded.rawPendingReviewCount}, parsed pending_review=${loaded.parsedPendingReviewCount}). Run diagnose-records and repair-records before re-running revalidate-evidence.`
    );
  } else if (items.length === 0) {
    diagnosticStatus = 'no_matching_statuses';
    diagWarnings.push(
      `Firestore contains ${loaded.rawOpportunityCount} valid opportunity document(s), but 0 matched scope="${scope}"${idFilter ? ' and the provided --ids filter' : ''}. Raw status distribution: ${JSON.stringify(loaded.rawStatusDistribution)}.`
    );
  }

  return {
    mode,
    scope,
    revalidatedAt: nowIso,
    diagnosticStatus,
    catalogueDiagnostics: {
      rawOpportunityCount: loaded.rawOpportunityCount,
      rawPendingReviewCount: loaded.rawPendingReviewCount,
      parsedOpportunityCount: loaded.opportunities.length,
      parsedPendingReviewCount: loaded.parsedPendingReviewCount,
      rejectedDocumentsCount: loaded.rejectedDocuments.length,
      rejectedDocuments: loaded.rejectedDocuments,
      warnings: diagWarnings,
    },
    totalEvaluated: items.length,
    countsByStatus,
    appliedUpdatesCount,
    autoPublishedCount: 0,
    items,
  };
}
