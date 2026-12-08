import { NextRequest, NextResponse } from 'next/server';
import {
  AdminActorIdentity,
  assertAdminPermission,
  validateSafeExternalUrlForCheck,
} from '@/lib/admin/admin-engine';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { url, actor } = body as {
      url?: string;
      actor?: AdminActorIdentity;
    };

    // 1. Server-side authorization check
    const permCheck = assertAdminPermission(actor, 'verify_source_url');
    if (!permCheck.allowed) {
      return NextResponse.json(
        {
          ok: false,
          httpStatus: 403,
          summary: permCheck.error || 'Unauthorized source verification request.',
        },
        { status: 403 }
      );
    }

    // 2. SSRF & protocol validation
    const urlValidation = validateSafeExternalUrlForCheck(url || '');
    if (!urlValidation.safe || !urlValidation.normalizedUrl) {
      return NextResponse.json(
        {
          ok: false,
          httpStatus: null,
          summary: urlValidation.error || 'Rejected unsafe URL.',
        },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const response = await fetch(urlValidation.normalizedUrl, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'EligibleIQ-SourceVerifier/1.0 (+https://eligibleiq.in)',
          Accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8',
        },
      });

      clearTimeout(timeoutId);

      // Re-validate final redirected URL against SSRF rules
      if (response.url) {
        const redirectSafety = validateSafeExternalUrlForCheck(response.url);
        if (!redirectSafety.safe) {
          return NextResponse.json(
            {
              ok: false,
              httpStatus: 400,
              summary: 'Redirected to a disallowed internal/private address.',
            },
            { status: 400 }
          );
        }
      }

      const status = response.status;
      const isSuccess = status >= 200 && status < 400;

      return NextResponse.json({
        ok: isSuccess,
        httpStatus: status,
        checkedAtIso: new Date().toISOString(),
        summary: isSuccess
          ? `HTTP ${status} OK — Endpoint reachable (Note: HTTP availability does not automatically promote source reliability to Trusted).`
          : `HTTP ${status} — Endpoint returned an error status. Manual curator inspection required.`,
      });
    } catch (fetchErr: unknown) {
      clearTimeout(timeoutId);
      const isTimeout =
        fetchErr instanceof Error && fetchErr.name === 'AbortError';
      return NextResponse.json({
        ok: false,
        httpStatus: isTimeout ? 408 : 502,
        checkedAtIso: new Date().toISOString(),
        summary: isTimeout
          ? 'Request timed out after 6 seconds.'
          : 'Source endpoint unreachable or refused connection.',
      });
    }
  } catch {
    return NextResponse.json(
      {
        ok: false,
        httpStatus: 400,
        summary: 'Invalid request payload.',
      },
      { status: 400 }
    );
  }
}
