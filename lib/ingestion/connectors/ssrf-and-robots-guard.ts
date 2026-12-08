/**
 * MaukaLoop — SSRF Protection, robots.txt Compliance & XML/HTML Security Guards (Prompt 21, Sections 6 & 16)
 *
 * Enforces:
 * 1. Strict SSRF URL validation (blocks localhost, private IPv4/IPv6 ranges, link-local, cloud metadata 169.254.169.254, non-HTTP/HTTPS schemes, and unauthorized redirect domains).
 * 2. robots.txt parser and crawl permission evaluator (User-agent matching, Allow/Disallow specificity, Crawl-delay).
 * 3. Safe XML feed validator (blocks <!ENTITY / SYSTEM / PUBLIC XXE and entity expansion).
 * 4. Login wall, paywall, and CAPTCHA detector (never bypasses authentication or anti-bot gates).
 */

export interface SsrfValidationResult {
  safe: boolean;
  normalizedUrl: string;
  hostname: string;
  blockedReason: string | null;
}

const FORBIDDEN_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

function isPrivateOrReservedIpv4(host: string): { blocked: boolean; reason: string | null } {
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) {
    return { blocked: false, reason: null };
  }

  const octets = [
    Number(ipv4Match[1]),
    Number(ipv4Match[2]),
    Number(ipv4Match[3]),
    Number(ipv4Match[4]),
  ];
  if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
    return { blocked: true, reason: `Malformed IPv4 address "${host}"` };
  }

  const [a, b] = octets;

  if (a === 0) {
    return { blocked: true, reason: 'Blocked reserved 0.0.0.0/8 network address' };
  }
  if (a === 127) {
    return { blocked: true, reason: 'Blocked loopback 127.0.0.0/8 address (SSRF protection)' };
  }
  if (a === 10) {
    return { blocked: true, reason: 'Blocked private RFC1918 10.0.0.0/8 address (SSRF protection)' };
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return { blocked: true, reason: 'Blocked private RFC1918 172.16.0.0/12 address (SSRF protection)' };
  }
  if (a === 192 && b === 168) {
    return { blocked: true, reason: 'Blocked private RFC1918 192.168.0.0/16 address (SSRF protection)' };
  }
  if (a === 169 && b === 254) {
    return {
      blocked: true,
      reason: 'Blocked link-local / cloud metadata 169.254.0.0/16 address (SSRF protection)',
    };
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return { blocked: true, reason: 'Blocked Carrier-Grade NAT 100.64.0.0/10 address (SSRF protection)' };
  }
  if (a >= 224) {
    return { blocked: true, reason: 'Blocked multicast/reserved IPv4 address' };
  }

  return { blocked: false, reason: null };
}

function isPrivateOrReservedIpv6(rawHost: string): { blocked: boolean; reason: string | null } {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) {
    return { blocked: false, reason: null };
  }

  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '::' || host === '0:0:0:0:0:0:0:0') {
    return { blocked: true, reason: 'Blocked IPv6 loopback/unspecified address (SSRF protection)' };
  }
  if (host.startsWith('fc') || host.startsWith('fd')) {
    return { blocked: true, reason: 'Blocked IPv6 Unique Local Address fc00::/7 (SSRF protection)' };
  }
  if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) {
    return { blocked: true, reason: 'Blocked IPv6 link-local fe80::/10 address (SSRF protection)' };
  }
  if (host.startsWith('::ffff:')) {
    const mappedV4 = host.replace(/^::ffff:/, '');
    return isPrivateOrReservedIpv4(mappedV4);
  }

  return { blocked: false, reason: null };
}

/**
 * Validates that a URL is safe for server-side HTTP fetching:
 * - Only http: and https: protocols allowed
 * - No embedded credentials (user:pass@host)
 * - Blocks localhost, internal domains, private IPv4/IPv6 ranges, and cloud metadata endpoints
 * - Enforces optional domain allowlist
 */
export function validateSafeIngestionUrl(
  rawUrl: string,
  options?: {
    allowedDomains?: string[];
    requireHttps?: boolean;
  }
): SsrfValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: 'URL is empty',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: `Malformed URL "${trimmed}"`,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: `Disallowed URL scheme "${parsed.protocol}" (only http: and https: are permitted)`,
    };
  }

  if (options?.requireHttps && parsed.protocol !== 'https:') {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: 'HTTPS is required for this source connector',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: 'Embedded credentials in URLs are prohibited',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!hostname) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: 'Missing hostname in URL',
    };
  }

  if (
    FORBIDDEN_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: `Blocked internal/local hostname "${hostname}" (SSRF protection)`,
    };
  }

  // Block octal/hex integer IP obfuscation (e.g. 0x7f000001 or 2130706433)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: `Blocked numeric/hex IP literal "${hostname}" (SSRF protection)`,
    };
  }

  const v4Check = isPrivateOrReservedIpv4(hostname);
  if (v4Check.blocked) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: v4Check.reason,
    };
  }

  const v6Check = isPrivateOrReservedIpv6(parsed.hostname);
  if (v6Check.blocked) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: v6Check.reason,
    };
  }

  if (options?.allowedDomains && options.allowedDomains.length > 0) {
    const normalizedAllowed = options.allowedDomains.map((d) =>
      d.toLowerCase().replace(/^www\./, '').trim()
    );
    const matchesAllowed = normalizedAllowed.some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
    );
    if (!matchesAllowed) {
      return {
        safe: false,
        normalizedUrl: '',
        hostname,
        blockedReason: `Hostname "${hostname}" is outside the source's allowedDomains (${normalizedAllowed.join(', ')})`,
      };
    }
  }

  return {
    safe: true,
    normalizedUrl: parsed.toString(),
    hostname,
    blockedReason: null,
  };
}

export interface RobotsTxtEvaluation {
  allowed: boolean;
  matchedUserAgent: string;
  matchedRule: string | null;
  crawlDelaySeconds: number | null;
  reason: string;
}

interface RobotsGroup {
  agents: string[];
  allows: string[];
  disallows: string[];
  crawlDelaySeconds: number | null;
}

/**
 * Evaluates a robots.txt file against a target URL path for MaukaLoopBot (or `*`).
 */
export function evaluateRobotsTxtPermission(
  robotsTxtContent: string,
  targetUrl: string,
  botUserAgent = 'MaukaLoopBot'
): RobotsTxtEvaluation {
  let pathname = '/';
  try {
    const u = new URL(targetUrl);
    pathname = u.pathname + (u.search || '');
  } catch {
    return {
      allowed: false,
      matchedUserAgent: botUserAgent,
      matchedRule: null,
      crawlDelaySeconds: null,
      reason: `Invalid target URL "${targetUrl}"`,
    };
  }

  const lines = (robotsTxtContent || '').split(/\r?\n/);
  const groups: RobotsGroup[] = [];
  let currentGroup: RobotsGroup | null = null;
  let lastLineWasAgent = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) {
      lastLineWasAgent = false;
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const field = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (!currentGroup || !lastLineWasAgent) {
        currentGroup = {
          agents: [value.toLowerCase()],
          allows: [],
          disallows: [],
          crawlDelaySeconds: null,
        };
        groups.push(currentGroup);
      } else {
        currentGroup.agents.push(value.toLowerCase());
      }
      lastLineWasAgent = true;
    } else if (currentGroup) {
      lastLineWasAgent = false;
      if (field === 'disallow') {
        if (value) currentGroup.disallows.push(value);
      } else if (field === 'allow') {
        if (value) currentGroup.allows.push(value);
      } else if (field === 'crawl-delay') {
        const delay = Number.parseFloat(value);
        if (Number.isFinite(delay) && delay >= 0) {
          currentGroup.crawlDelaySeconds = delay;
        }
      }
    }
  }

  const lowerBot = botUserAgent.toLowerCase();
  const specificGroups = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && lowerBot.includes(a))
  );
  const wildcardGroups = groups.filter((g) => g.agents.includes('*'));
  const applicableGroups = specificGroups.length > 0 ? specificGroups : wildcardGroups;

  if (applicableGroups.length === 0) {
    return {
      allowed: true,
      matchedUserAgent: '*',
      matchedRule: null,
      crawlDelaySeconds: null,
      reason: 'No restrictive robots.txt group matched; public access permitted.',
    };
  }

  const pathMatchesPattern = (path: string, pattern: string): boolean => {
    if (pattern === '/') return true;
    const escaped = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    const regex = new RegExp(`^${escaped}`);
    return regex.test(path);
  };

  let bestAllowLen = -1;
  let bestAllowRule: string | null = null;
  let bestDisallowLen = -1;
  let bestDisallowRule: string | null = null;
  let crawlDelaySeconds: number | null = null;

  for (const grp of applicableGroups) {
    if (grp.crawlDelaySeconds !== null) {
      crawlDelaySeconds = grp.crawlDelaySeconds;
    }
    for (const allowRule of grp.allows) {
      if (pathMatchesPattern(pathname, allowRule) && allowRule.length > bestAllowLen) {
        bestAllowLen = allowRule.length;
        bestAllowRule = allowRule;
      }
    }
    for (const disallowRule of grp.disallows) {
      if (pathMatchesPattern(pathname, disallowRule) && disallowRule.length > bestDisallowLen) {
        bestDisallowLen = disallowRule.length;
        bestDisallowRule = disallowRule;
      }
    }
  }

  // RFC 9309: Most specific (longest) rule wins; on tie, Allow wins over Disallow
  if (bestDisallowLen > bestAllowLen) {
    return {
      allowed: false,
      matchedUserAgent: specificGroups.length > 0 ? botUserAgent : '*',
      matchedRule: `Disallow: ${bestDisallowRule}`,
      crawlDelaySeconds,
      reason: `Blocked by robots.txt rule "Disallow: ${bestDisallowRule}" for path "${pathname}"`,
    };
  }

  return {
    allowed: true,
    matchedUserAgent: specificGroups.length > 0 ? botUserAgent : '*',
    matchedRule: bestAllowRule ? `Allow: ${bestAllowRule}` : null,
    crawlDelaySeconds,
    reason: bestAllowRule
      ? `Permitted by robots.txt rule "Allow: ${bestAllowRule}"`
      : 'Permitted by robots.txt',
  };
}

/**
 * Validates XML feed input before RSS/Atom parsing to block XXE (XML External Entity)
 * and entity expansion (billion laughs) attacks.
 */
export function validateXmlFeedSafety(
  xmlContent: string,
  maxBytes = 1024 * 1024 // 1 MB default cap
): {
  safe: boolean;
  error: string | null;
} {
  if (!xmlContent || !xmlContent.trim()) {
    return { safe: false, error: 'XML feed body is empty' };
  }

  const byteLen = new TextEncoder().encode(xmlContent).byteLength;
  if (byteLen > maxBytes) {
    return {
      safe: false,
      error: `XML feed size (${byteLen} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
    };
  }

  if (/<!ENTITY\b/i.test(xmlContent)) {
    return {
      safe: false,
      error: 'Blocked XML feed containing <!ENTITY declaration (XXE / Entity Expansion protection)',
    };
  }

  if (/<!DOCTYPE[^>]+(\bSYSTEM\b|\bPUBLIC\b)/i.test(xmlContent)) {
    return {
      safe: false,
      error: 'Blocked XML feed containing external DTD SYSTEM/PUBLIC reference (XXE protection)',
    };
  }

  return { safe: true, error: null };
}

/**
 * Detects whether a fetched HTML document is behind a login wall, paywall, or anti-bot CAPTCHA.
 * MaukaLoop never bypasses authentication, paywalls, or anti-bot protections.
 */
export function detectProtectedOrPaywalledHtml(html: string): {
  isProtected: boolean;
  reason: string | null;
} {
  const snippet = (html || '').slice(0, 16384);
  if (/cf-browser-verification|cf-chl-bypass|Just a moment\.\.\.|Attention Required! \| Cloudflare/i.test(snippet)) {
    return {
      isProtected: true,
      reason: 'Target page is protected by an anti-bot challenge (Cloudflare). Crawler will not bypass anti-bot protections.',
    };
  }
  if (/g-recaptcha|h-captcha|Please complete the security check to access/i.test(snippet) && !/<article|<main|opportunity|internship|fellowship/i.test(snippet)) {
    return {
      isProtected: true,
      reason: 'Target page requires CAPTCHA verification. Crawler never bypasses CAPTCHAs.',
    };
  }
  if (/subscription required to read|paywall-container|sign in to view this job/i.test(snippet)) {
    return {
      isProtected: true,
      reason: 'Target page is behind a login wall or paywall. Crawler never bypasses authentication or paywalls.',
    };
  }
  return { isProtected: false, reason: null };
}
