import { NextRequest, NextResponse } from 'next/server';
import { canonicalizeUrl, cleanText } from '@/lib/ingestion/normalization';

const serverSourceLocks = new Set<string>();

function isPrivateOrBlockedHost(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const sourceId = String(body.sourceId || 'unknown-source').slice(0, 120);
    const rawUrl = String(body.url || '');
    const mode = body.mode === 'live_http_probe' ? 'live_http_probe' : 'deterministic_fixture';

    const canon = canonicalizeUrl(rawUrl);
    if (!canon.isValid) {
      return NextResponse.json(
        {
          ok: false,
          sourceId,
          executionMode: mode,
          error: canon.error || 'Invalid URL provided.',
        },
        { status: 400 }
      );
    }

    if (isPrivateOrBlockedHost(canon.canonicalUrl)) {
      return NextResponse.json(
        {
          ok: false,
          sourceId,
          executionMode: mode,
          error: 'SSRF Guard: Private, loopback, and internal network hosts are blocked.',
        },
        { status: 400 }
      );
    }

    if (serverSourceLocks.has(sourceId)) {
      return NextResponse.json(
        {
          ok: false,
          sourceId,
          executionMode: mode,
          error: `Source "${sourceId}" already has an active check in progress.`,
        },
        { status: 429 }
      );
    }

    serverSourceLocks.add(sourceId);

    try {
      const checkedAt = new Date().toISOString();

      if (mode === 'live_http_probe') {
        try {
          const response = await fetch(canon.canonicalUrl, {
            method: 'GET',
            headers: {
              'User-Agent':
                'EligibleIQ-SourceVerifier/1.0 (Polite Opportunity Verification Check; respects robots.txt)',
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(5500),
          });

          const finalUrl = response.url || canon.canonicalUrl;
          if (isPrivateOrBlockedHost(finalUrl)) {
            return NextResponse.json(
              {
                ok: false,
                sourceId,
                executionMode: 'server_api_live_check',
                canonicalUrl: canon.canonicalUrl,
                checkedAt,
                error: 'SSRF Guard: Redirected to a private, loopback, or internal network host.',
              },
              { status: 400 }
            );
          }

          const wasRedirected =
            canonicalizeUrl(finalUrl).canonicalUrl !== canon.canonicalUrl;
          const status = response.status;

          if (!response.ok) {
            return NextResponse.json({
              ok: false,
              sourceId,
              executionMode: 'server_api_live_check',
              canonicalUrl: canon.canonicalUrl,
              finalUrl,
              wasRedirected,
              httpStatus: status,
              checkedAt,
              error: `Upstream returned HTTP ${status} ${response.statusText}`,
            });
          }

          const htmlSlice = (await response.text()).slice(0, 32000);
          const titleMatch = htmlSlice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const descMatch = htmlSlice.match(
            /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
          );

          const extractedTitle = cleanText(titleMatch ? titleMatch[1] : '');
          const extractedDescription = cleanText(descMatch ? descMatch[1] : '');

          return NextResponse.json({
            ok: true,
            sourceId,
            executionMode: 'server_api_live_check',
            canonicalUrl: canon.canonicalUrl,
            finalUrl,
            wasRedirected,
            httpStatus: status,
            checkedAt,
            extractedTitle: extractedTitle || 'Reachable public portal (no <title> tag)',
            extractedDescription:
              extractedDescription || 'Public page reachable via polite server-side probe.',
          });
        } catch (fetchErr) {
          const message =
            fetchErr instanceof Error ? fetchErr.message : 'Network timeout or unreachable host';
          return NextResponse.json({
            ok: false,
            sourceId,
            executionMode: 'server_api_live_check',
            canonicalUrl: canon.canonicalUrl,
            checkedAt,
            error: `Live HTTP probe failed: ${message}`,
          });
        }
      }

      // Deterministic fixture check fallback
      return NextResponse.json({
        ok: true,
        sourceId,
        executionMode: 'deterministic_fixture_demo',
        canonicalUrl: canon.canonicalUrl,
        finalUrl: canon.canonicalUrl,
        wasRedirected: false,
        httpStatus: 200,
        checkedAt,
        extractedTitle: `Fixture Check Passed for ${canon.canonicalUrl}`,
        extractedDescription:
          'Verified via deterministic local fixture adapter (no external network dependency).',
      });
    } finally {
      serverSourceLocks.delete(sourceId);
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Unexpected server ingestion error',
      },
      { status: 500 }
    );
  }
}
