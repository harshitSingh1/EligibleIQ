/**
 * EligibleIQ / MaukaLoop — SSRF Protection, IP Classification, robots.txt Compliance & Safe Untrusted Content Guards
 *
 * Pure JS/TS module (zero Node.js built-in imports) so it remains safe across both
 * server routes/workers and shared domain utilities.
 *
 * Enforces:
 * 1. Strict IPv4, IPv6, and IPv4-mapped IPv6 classification (blocking loopback, RFC1918 private,
 *    CGNAT, link-local, cloud metadata, multicast, reserved, documentation, 6to4, Teredo, NAT64).
 * 2. Strict URL validation (only http:/https:, no embedded credentials, port restrictions,
 *    host obfuscation rejection, domain allowlist with trailing-dot normalization, path allowlist).
 * 3. ReDoS-safe RFC 9309 robots.txt parser & evaluator (bounded size, lines, and wildcard matching).
 * 4. Safe XML feed validator (blocks <!ENTITY / SYSTEM / PUBLIC XXE and entity expansion).
 * 5. Login wall, paywall, and CAPTCHA detector (never bypasses authentication or anti-bot gates).
 * 6. Bounded JSON parsing, script-stripped HTML-to-text sanitization, and prompt-injection delimiter escaping.
 */

export interface SsrfValidationResult {
  safe: boolean;
  normalizedUrl: string;
  hostname: string;
  blockedReason: string | null;
}

export interface IpAddressSafetyResult {
  safe: boolean;
  normalizedIp: string;
  family: 4 | 6 | null;
  blockedReason: string | null;
}

export interface SafeUrlValidationOptions {
  allowedDomains?: string[];
  allowedPaths?: string[];
  allowedPorts?: number[];
  requireHttps?: boolean;
}

const FORBIDDEN_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'kubernetes.default',
  'kubernetes.default.svc',
  'kubernetes.default.svc.cluster.local',
]);

const FORBIDDEN_HOSTNAME_SUFFIXES = [
  '.local',
  '.internal',
  '.localhost',
  '.localdomain',
  '.home.arpa',
  '.cluster.local',
];

/**
 * Strictly parses a canonical dotted-decimal IPv4 literal (e.g. "93.184.216.34").
 * Rejects leading zeros (octal obfuscation like "0177.0.0.1"), hex, and out-of-range octets.
 */
export function parseIpv4ToOctets(rawIp: string): number[] | null {
  const parts = rawIp.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets;
}

function classifyIpv4Octets(octets: number[]): { blocked: boolean; reason: string | null } {
  const [a, b, c] = octets;

  if (a === 0) {
    return { blocked: true, reason: 'Blocked reserved 0.0.0.0/8 network address (SSRF protection)' };
  }
  if (a === 10) {
    return { blocked: true, reason: 'Blocked private RFC1918 10.0.0.0/8 address (SSRF protection)' };
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return { blocked: true, reason: 'Blocked Carrier-Grade NAT 100.64.0.0/10 address (SSRF protection)' };
  }
  if (a === 127) {
    return { blocked: true, reason: 'Blocked loopback 127.0.0.0/8 address (SSRF protection)' };
  }
  if (a === 169 && b === 254) {
    return {
      blocked: true,
      reason: 'Blocked link-local / cloud metadata 169.254.0.0/16 address (SSRF protection)',
    };
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return { blocked: true, reason: 'Blocked private RFC1918 172.16.0.0/12 address (SSRF protection)' };
  }
  if (a === 192 && b === 0 && c === 0) {
    return { blocked: true, reason: 'Blocked IETF protocol assignment 192.0.0.0/24 address (SSRF protection)' };
  }
  if (a === 192 && b === 0 && c === 2) {
    return { blocked: true, reason: 'Blocked documentation TEST-NET-1 192.0.2.0/24 address (SSRF protection)' };
  }
  if (a === 192 && b === 88 && c === 99) {
    return { blocked: true, reason: 'Blocked reserved 6to4 relay 192.88.99.0/24 address (SSRF protection)' };
  }
  if (a === 192 && b === 168) {
    return { blocked: true, reason: 'Blocked private RFC1918 192.168.0.0/16 address (SSRF protection)' };
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return { blocked: true, reason: 'Blocked benchmarking 198.18.0.0/15 address (SSRF protection)' };
  }
  if (a === 198 && b === 51 && c === 100) {
    return { blocked: true, reason: 'Blocked documentation TEST-NET-2 198.51.100.0/24 address (SSRF protection)' };
  }
  if (a === 203 && b === 0 && c === 113) {
    return { blocked: true, reason: 'Blocked documentation TEST-NET-3 203.0.113.0/24 address (SSRF protection)' };
  }
  if (a >= 224 && a <= 239) {
    return { blocked: true, reason: 'Blocked multicast 224.0.0.0/4 IPv4 address (SSRF protection)' };
  }
  if (a >= 240) {
    return { blocked: true, reason: 'Blocked reserved/broadcast 240.0.0.0/4 IPv4 address (SSRF protection)' };
  }

  return { blocked: false, reason: null };
}

/**
 * Parses any valid IPv6 literal (compressed `::`, full 8-hextet, or embedded dotted-IPv4 suffix)
 * into its canonical array of 8 unsigned 16-bit hextets.
 */
export function parseIpv6ToHextets(rawIp: string): number[] | null {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!cleaned || !cleaned.includes(':') || cleaned.includes('%')) {
    return null;
  }

  const doubleColonParts = cleaned.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(':');
    const result: number[] = [];

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!token) return null;

      if (token.includes('.')) {
        // Dotted IPv4 suffix is only valid as the final token in the address
        if (i !== tokens.length - 1) return null;
        const octets = parseIpv4ToOctets(token);
        if (!octets) return null;
        result.push((octets[0] << 8) | octets[1]);
        result.push((octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        result.push(Number.parseInt(token, 16));
      }
    }
    return result;
  };

  if (doubleColonParts.length === 1) {
    const hextets = parseSegment(doubleColonParts[0]);
    if (!hextets || hextets.length !== 8) return null;
    return hextets;
  }

  const left = parseSegment(doubleColonParts[0]);
  const right = parseSegment(doubleColonParts[1]);
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function classifyIpv6Hextets(h: number[]): { blocked: boolean; reason: string | null } {
  const allZeroPrefix6 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
  const allZeroPrefix5 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;

  // ::/128 unspecified
  if (allZeroPrefix6 && h[6] === 0 && h[7] === 0) {
    return { blocked: true, reason: 'Blocked IPv6 unspecified address ::/128 (SSRF protection)' };
  }

  // ::1/128 loopback
  if (allZeroPrefix6 && h[6] === 0 && h[7] === 1) {
    return { blocked: true, reason: 'Blocked IPv6 loopback address ::1/128 (SSRF protection)' };
  }

  // ::ffff:0:0/96 IPv4-mapped IPv6 (always reject to prevent IPv4-mapped SSRF smuggling)
  if (allZeroPrefix5 && h[5] === 0xffff) {
    const embeddedOctets = [(h[6] >> 8) & 0xff, h[6] & 0xff, (h[7] >> 8) & 0xff, h[7] & 0xff];
    const embeddedCheck = classifyIpv4Octets(embeddedOctets);
    return {
      blocked: true,
      reason: embeddedCheck.blocked
        ? `Blocked IPv4-mapped IPv6 address (${embeddedOctets.join('.')}): ${embeddedCheck.reason}`
        : `Blocked IPv4-mapped IPv6 address ::ffff:${embeddedOctets.join('.')} (SSRF protection)`,
    };
  }

  // ::ffff:0:0:0/96 IPv4-translated IPv6 (RFC 2765)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return { blocked: true, reason: 'Blocked IPv4-translated IPv6 address ::ffff:0:0:0/96 (SSRF protection)' };
  }

  // ::/96 deprecated IPv4-compatible IPv6
  if (allZeroPrefix6) {
    return { blocked: true, reason: 'Blocked deprecated IPv4-compatible IPv6 address ::/96 (SSRF protection)' };
  }

  // 64:ff9b::/96 NAT64 well-known prefix and 64:ff9b:1::/48 local-use NAT64
  if (h[0] === 0x0064 && h[1] === 0xff9b && ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 0x0001)) {
    return { blocked: true, reason: 'Blocked NAT64 IPv6 translation address 64:ff9b::/48 (SSRF protection)' };
  }

  // 100::/64 discard-only prefix (RFC 6666)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) {
    return { blocked: true, reason: 'Blocked IPv6 discard-only prefix 100::/64 (SSRF protection)' };
  }

  // 2001::/32 Teredo tunneling
  if (h[0] === 0x2001 && h[1] === 0x0000) {
    return { blocked: true, reason: 'Blocked IPv6 Teredo tunnel prefix 2001::/32 (SSRF protection)' };
  }

  // 2001:2::/48 benchmarking
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0x0000) {
    return { blocked: true, reason: 'Blocked IPv6 benchmarking prefix 2001:2::/48 (SSRF protection)' };
  }

  // 2001:10::/28 ORCHID and 2001:20::/28 ORCHIDv2
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) {
    return { blocked: true, reason: 'Blocked IPv6 ORCHID prefix 2001:10::/28 (SSRF protection)' };
  }
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) {
    return { blocked: true, reason: 'Blocked IPv6 ORCHIDv2 prefix 2001:20::/28 (SSRF protection)' };
  }

  // 2001:db8::/32 documentation
  if (h[0] === 0x2001 && h[1] === 0x0db8) {
    return { blocked: true, reason: 'Blocked IPv6 documentation prefix 2001:db8::/32 (SSRF protection)' };
  }

  // 2002::/16 6to4
  if (h[0] === 0x2002) {
    return { blocked: true, reason: 'Blocked IPv6 6to4 prefix 2002::/16 (SSRF protection)' };
  }

  // fc00::/7 Unique Local Address (fc00:: - fdff::)
  if ((h[0] & 0xfe00) === 0xfc00) {
    return { blocked: true, reason: 'Blocked IPv6 Unique Local Address fc00::/7 (SSRF protection)' };
  }

  // fe80::/10 Link-Local
  if ((h[0] & 0xffc0) === 0xfe80) {
    return { blocked: true, reason: 'Blocked IPv6 link-local fe80::/10 address (SSRF protection)' };
  }

  // fec0::/10 Deprecated Site-Local
  if ((h[0] & 0xffc0) === 0xfec0) {
    return { blocked: true, reason: 'Blocked IPv6 site-local fec0::/10 address (SSRF protection)' };
  }

  // ff00::/8 Multicast
  if ((h[0] & 0xff00) === 0xff00) {
    return { blocked: true, reason: 'Blocked IPv6 multicast ff00::/8 address (SSRF protection)' };
  }

  return { blocked: false, reason: null };
}

/**
 * Classifies an IP literal (IPv4 or IPv6, e.g. from DNS lookup or URL hostname)
 * and rejects any private, loopback, link-local, metadata, multicast, reserved,
 * tunnel, or IPv4-mapped IPv6 address.
 */
export function classifyIpAddressSafety(rawIp: string): IpAddressSafetyResult {
  const trimmed = (rawIp || '').trim();
  if (!trimmed) {
    return {
      safe: false,
      normalizedIp: '',
      family: null,
      blockedReason: 'Resolved IP address is empty',
    };
  }

  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      safe: false,
      normalizedIp: '',
      family: null,
      blockedReason: 'IP address contains illegal whitespace or control characters',
    };
  }

  const unwrapped = trimmed.replace(/^\[|\]$/g, '').toLowerCase();

  if (unwrapped.includes('%')) {
    return {
      safe: false,
      normalizedIp: unwrapped,
      family: 6,
      blockedReason: 'Blocked scoped IPv6 address with zone identifier (SSRF protection)',
    };
  }

  // Check strict IPv4
  const ipv4Octets = parseIpv4ToOctets(unwrapped);
  if (ipv4Octets) {
    const check = classifyIpv4Octets(ipv4Octets);
    return {
      safe: !check.blocked,
      normalizedIp: ipv4Octets.join('.'),
      family: 4,
      blockedReason: check.reason,
    };
  }

  // Check IPv6
  if (unwrapped.includes(':')) {
    const hextets = parseIpv6ToHextets(unwrapped);
    if (!hextets) {
      return {
        safe: false,
        normalizedIp: unwrapped,
        family: 6,
        blockedReason: `Malformed IPv6 address "${unwrapped}"`,
      };
    }
    const check = classifyIpv6Hextets(hextets);
    return {
      safe: !check.blocked,
      normalizedIp: hextets.map((x) => x.toString(16).padStart(4, '0')).join(':'),
      family: 6,
      blockedReason: check.reason,
    };
  }

  return {
    safe: false,
    normalizedIp: unwrapped,
    family: null,
    blockedReason: `Unrecognized or obfuscated IP address "${unwrapped}"`,
  };
}

function isObfuscatedIpHostname(rawHost: string): boolean {
  // Single integer or hex IP (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(rawHost)) {
    return true;
  }
  // Multi-part dotted numeric/octal/hex shorthand (e.g. 127.1, 0177.0.0.1, 0x7f.0.0.1)
  const parts = rawHost.split('.');
  if (parts.length >= 2 && parts.length <= 4) {
    const allNumericOrHex = parts.every((p) => /^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p));
    if (allNumericOrHex) {
      // If it is not a canonical 4-octet decimal IPv4, it is an obfuscated IP literal
      if (!parseIpv4ToOctets(rawHost)) {
        return true;
      }
    }
  }
  return false;
}

function normalizePathPrefix(rawPath: string): string {
  const trimmed = (rawPath || '').trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function hasUnsafePathTraversal(rawUrl: string): boolean {
  // Extract raw path segment between authority and query/hash
  const schemeEnd = rawUrl.indexOf('://');
  if (schemeEnd === -1) return false;
  const afterScheme = rawUrl.slice(schemeEnd + 3);
  const pathStart = afterScheme.indexOf('/');
  if (pathStart === -1) return false;
  const rawPathAndRest = afterScheme.slice(pathStart);
  const rawPath = rawPathAndRest.split(/[?#]/)[0] || '/';

  if (rawPath.includes('\\')) return true;
  if (/(?:^|\/)\.\.(?:\/|$)/.test(rawPath)) return true;
  if (/%2e%2e|%2f|%5c/i.test(rawPath)) return true;
  return false;
}

/**
 * Validates that a URL is safe for server-side HTTP fetching:
 * - Only http: and https: protocols allowed
 * - No control characters or embedded credentials (user:pass@host)
 * - Port restricted to standard web ports (80/443 or configured allowedPorts)
 * - Blocks localhost, single-label internal hostnames, internal domains, obfuscated IPs,
 *   private/reserved IPv4, IPv6, IPv4-mapped IPv6, and cloud metadata endpoints
 * - Enforces optional domain allowlist (normalizing trailing dots) and path prefix allowlist
 */
export function validateSafeIngestionUrl(
  rawUrl: string,
  options?: SafeUrlValidationOptions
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

  if (/[\x00-\x1f\x7f\r\n\t]/.test(trimmed)) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: 'URL contains forbidden control characters or whitespace',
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

  // Enforce port restrictions (default: [443] when requireHttps, else [80, 443])
  const effectivePort = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === 'https:'
      ? 443
      : 80;

  if (!Number.isInteger(effectivePort) || effectivePort < 1 || effectivePort > 65535) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: '',
      blockedReason: `Invalid port "${parsed.port}"`,
    };
  }

  const allowedPorts =
    options?.allowedPorts && options.allowedPorts.length > 0
      ? options.allowedPorts
      : options?.requireHttps
        ? [443]
        : [80, 443];

  if (!allowedPorts.includes(effectivePort)) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname: parsed.hostname.toLowerCase(),
      blockedReason: `Disallowed port ${effectivePort} (permitted ports: ${allowedPorts.join(', ')})`,
    };
  }

  const rawHostnameLower = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const hostname = rawHostnameLower.replace(/^www\./, '');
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
    FORBIDDEN_HOSTNAMES.has(rawHostnameLower) ||
    FORBIDDEN_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: `Blocked internal/local hostname "${hostname}" (SSRF protection)`,
    };
  }

  // Extract raw authority host before URL normalization to catch octal/hex tricks
  const authorityMatch = trimmed.match(/^https?:\/\/([^/?#]+)/i);
  const rawAuthorityHost = authorityMatch
    ? authorityMatch[1].replace(/^\[/, '').replace(/\](:\d+)?$/, '').replace(/:\d+$/, '').toLowerCase()
    : rawHostnameLower;

  if (isObfuscatedIpHostname(rawAuthorityHost) || isObfuscatedIpHostname(rawHostnameLower)) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: `Blocked numeric/octal/hex IP literal "${rawAuthorityHost}" (SSRF protection)`,
    };
  }

  // IPv6 literal check
  if (parsed.hostname.includes(':') || parsed.hostname.startsWith('[')) {
    const ipCheck = classifyIpAddressSafety(parsed.hostname);
    if (!ipCheck.safe) {
      return {
        safe: false,
        normalizedUrl: '',
        hostname,
        blockedReason: ipCheck.blockedReason,
      };
    }
  }

  // IPv4 literal check
  if (/^\d+\.\d+\.\d+\.\d+$/.test(rawHostnameLower)) {
    const ipCheck = classifyIpAddressSafety(rawHostnameLower);
    if (!ipCheck.safe) {
      return {
        safe: false,
        normalizedUrl: '',
        hostname,
        blockedReason: ipCheck.blockedReason,
      };
    }
  }

  // Reject single-label hostnames (e.g. http://redis/, http://intranet/)
  if (!rawHostnameLower.includes('.') && !rawHostnameLower.includes(':')) {
    return {
      safe: false,
      normalizedUrl: '',
      hostname,
      blockedReason: `Blocked single-label internal hostname "${hostname}" (SSRF protection)`,
    };
  }

  if (options?.allowedDomains && options.allowedDomains.length > 0) {
    const normalizedAllowed = options.allowedDomains
      .map((d) => d.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '').trim())
      .filter(Boolean);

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

  if (options?.allowedPaths && options.allowedPaths.length > 0) {
    if (hasUnsafePathTraversal(trimmed)) {
      return {
        safe: false,
        normalizedUrl: '',
        hostname,
        blockedReason: 'Blocked URL containing path traversal sequence outside allowedPaths',
      };
    }

    const normalizedPaths = options.allowedPaths
      .map((p) => normalizePathPrefix(p))
      .filter(Boolean);

    const actualPath = parsed.pathname || '/';
    const matchesPath = normalizedPaths.some((allowedPath) => {
      if (allowedPath === '/') return true;
      if (allowedPath.endsWith('/')) {
        return actualPath.startsWith(allowedPath);
      }
      return actualPath === allowedPath || actualPath.startsWith(`${allowedPath}/`);
    });

    if (!matchesPath) {
      return {
        safe: false,
        normalizedUrl: '',
        hostname,
        blockedReason: `Path "${actualPath}" is outside the source's allowedPaths (${normalizedPaths.join(', ')})`,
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

const MAX_ROBOTS_TXT_CHARS = 64 * 1024;
const MAX_ROBOTS_TXT_LINES = 1000;
const MAX_ROBOTS_PATTERN_LENGTH = 256;
const MAX_ROBOTS_WILDCARDS = 8;

/**
 * Linear-time / bounded wildcard matcher for RFC 9309 robots.txt patterns.
 * Supports `*` wildcards and trailing `$` anchor without compiling untrusted RegExp.
 */
function matchRobotsPatternSafe(path: string, rawPattern: string): boolean {
  if (!rawPattern) return false;
  if (rawPattern === '/') return true;
  if (rawPattern.length > MAX_ROBOTS_PATTERN_LENGTH) return false;

  const hasEndAnchor = rawPattern.endsWith('$');
  const pattern = hasEndAnchor ? rawPattern.slice(0, -1) : rawPattern;
  const parts = pattern.split('*');

  if (parts.length - 1 > MAX_ROBOTS_WILDCARDS) {
    return false;
  }

  // First literal segment must match at index 0
  if (!path.startsWith(parts[0])) {
    return false;
  }

  let cursor = parts[0].length;
  for (let i = 1; i < parts.length; i += 1) {
    const segment = parts[i];
    if (!segment) continue;

    if (i === parts.length - 1 && hasEndAnchor) {
      return path.length >= cursor + segment.length && path.endsWith(segment);
    }

    const foundIdx = path.indexOf(segment, cursor);
    if (foundIdx === -1) {
      return false;
    }
    cursor = foundIdx + segment.length;
  }

  if (hasEndAnchor) {
    if (parts.length === 1) {
      return path === pattern;
    }
    // Trailing wildcard before `$` matches everything to end
    return true;
  }

  return true;
}

/**
 * Evaluates a robots.txt file against a target URL path for MaukaLoopBot (or `*`).
 * Bounded against oversized files and ReDoS wildcard bombs.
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

  const boundedContent = (robotsTxtContent || '').slice(0, MAX_ROBOTS_TXT_CHARS);
  const lines = boundedContent.split(/\r?\n/).slice(0, MAX_ROBOTS_TXT_LINES);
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
        if (value && value.length <= MAX_ROBOTS_PATTERN_LENGTH) {
          currentGroup.disallows.push(value);
        }
      } else if (field === 'allow') {
        if (value && value.length <= MAX_ROBOTS_PATTERN_LENGTH) {
          currentGroup.allows.push(value);
        }
      } else if (field === 'crawl-delay') {
        const delay = Number.parseFloat(value);
        if (Number.isFinite(delay) && delay >= 0 && delay <= 3600) {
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

  let bestAllowLen = -1;
  let bestAllowRule: string | null = null;
  let bestDisallowLen = -1;
  let bestDisallowRule: string | null = null;
  let crawlDelaySeconds: number | null = null;

  for (const grp of applicableGroups) {
    if (grp.crawlDelaySeconds !== null) {
      crawlDelaySeconds =
        crawlDelaySeconds === null
          ? grp.crawlDelaySeconds
          : Math.max(crawlDelaySeconds, grp.crawlDelaySeconds);
    }
    for (const allowRule of grp.allows) {
      if (matchRobotsPatternSafe(pathname, allowRule) && allowRule.length > bestAllowLen) {
        bestAllowLen = allowRule.length;
        bestAllowRule = allowRule;
      }
    }
    for (const disallowRule of grp.disallows) {
      if (matchRobotsPatternSafe(pathname, disallowRule) && disallowRule.length > bestDisallowLen) {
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

  if (/<!DOCTYPE\s+[^\s>]+\s*\[/i.test(xmlContent)) {
    return {
      safe: false,
      error: 'Blocked XML feed containing inline DTD subset declaration (XXE protection)',
    };
  }

  return { safe: true, error: null };
}

/**
 * Detects whether a fetched HTML document is behind a login wall, paywall, or anti-bot CAPTCHA.
 * EligibleIQ never bypasses authentication, paywalls, or anti-bot protections.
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

/**
 * Safely parses untrusted JSON with strict byte size, nesting depth, and node count limits.
 */
export function parseBoundedJsonSafely<T = unknown>(
  rawText: string,
  options?: {
    maxBytes?: number;
    maxDepth?: number;
    maxNodes?: number;
  }
): { ok: true; value: T } | { ok: false; error: string } {
  const maxBytes = options?.maxBytes ?? 2 * 1024 * 1024;
  const maxDepth = options?.maxDepth ?? 20;
  const maxNodes = options?.maxNodes ?? 25_000;

  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'JSON payload is empty' };
  }

  const byteLen = new TextEncoder().encode(rawText).byteLength;
  if (byteLen > maxBytes) {
    return {
      ok: false,
      error: `JSON payload size (${byteLen} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `Malformed JSON payload: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }

  // Iterative depth and node count validation (prevents stack overflow on adversarial nesting)
  const stack: Array<{ node: unknown; depth: number }> = [{ node: parsed, depth: 1 }];
  let visited = 0;

  while (stack.length > 0) {
    const current = stack.pop()!;
    visited += 1;
    if (visited > maxNodes) {
      return {
        ok: false,
        error: `JSON payload exceeds maximum node limit (${maxNodes})`,
      };
    }
    if (current.depth > maxDepth) {
      return {
        ok: false,
        error: `JSON payload exceeds maximum nesting depth (${maxDepth})`,
      };
    }

    const { node, depth } = current;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        stack.push({ node: node[i], depth: depth + 1 });
      }
    } else if (node && typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      for (const key of Object.keys(obj)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          return {
            ok: false,
            error: `JSON payload contains forbidden prototype-pollution key "${key}"`,
          };
        }
        stack.push({ node: obj[key], depth: depth + 1 });
      }
    }
  }

  return { ok: true, value: parsed as T };
}

/**
 * Strips executable/active HTML elements (<script>, <style>, <iframe>, <noscript>, <svg>, comments)
 * and all HTML tags without ever executing JavaScript, producing bounded plain text.
 */
export function sanitizeUntrustedHtmlToText(
  rawHtml: string,
  options?: {
    maxBytes?: number;
    maxTextChars?: number;
  }
): { ok: true; text: string; truncated: boolean } | { ok: false; error: string } {
  const maxBytes = options?.maxBytes ?? 2 * 1024 * 1024;
  const maxTextChars = options?.maxTextChars ?? 50_000;

  if (typeof rawHtml !== 'string') {
    return { ok: false, error: 'HTML input must be a string' };
  }

  const byteLen = new TextEncoder().encode(rawHtml).byteLength;
  if (byteLen > maxBytes) {
    return {
      ok: false,
      error: `HTML payload size (${byteLen} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
    };
  }

  const stripped = rawHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, ' ')
    .replace(/<embed\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const truncated = stripped.length > maxTextChars;
  return {
    ok: true,
    text: truncated ? stripped.slice(0, maxTextChars) : stripped,
    truncated,
  };
}

/**
 * Escapes untrusted external content before embedding inside structured LLM prompt delimiters.
 * Neutralizes tag-breakout attempts (e.g. `</untrusted_source_document>`) and control characters.
 */
export function escapeUntrustedPromptData(rawText: string, maxChars = 12_000): string {
  if (typeof rawText !== 'string') return '';
  return rawText
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/<\s*\/?\s*(untrusted_source_document|system|instruction|assistant|user|tool_call|function_call)\b[^>]*>/gi, (match) =>
      match.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    )
    .slice(0, maxChars)
    .trim();
}
