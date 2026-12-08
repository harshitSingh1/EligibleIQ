/**
 * EligibleIQ — Supabase Email Authentication Templates, Redirect Allowlist & URL Guards (Prompt 36)
 *
 * Root Cause Fixed:
 * Previously, `signInWithOtp` did not pass an explicit `emailRedirectTo` callback URL, and the
 * Supabase project's Site URL / Email Template linked to the Supabase Dashboard template editor
 * (`https://supabase.com/dashboard/project/.../auth/templates`) instead of EligibleIQ's
 * `/auth/callback` verification endpoint.
 *
 * This module defines:
 * 1. The canonical HTTPS deployment URLs and Redirect URL allowlist (no custom domain required).
 * 2. Strict guards that reject any redirect or `emailRedirectTo` pointing to `supabase.com/dashboard`.
 * 3. Production-ready EligibleIQ HTML email templates for both "Confirm signup" and "Magic Link"
 *    using Supabase's supported Go template variables (`{{ .ConfirmationURL }}`, `{{ .TokenHash }}`,
 *    `{{ .Token }}`, `{{ .SiteURL }}`, `{{ .RedirectTo }}`, `{{ .Email }}`).
 */

export const ELIGIBLEIQ_DEPLOYMENT_URLS = {
  productionSharedUrl:
    'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app',
  developmentPreviewUrl:
    'https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app',
  localDevelopmentUrl: 'http://localhost:3000',
  localLoopbackUrl: 'http://127.0.0.1:3000',
} as const;

export const SUPABASE_DASHBOARD_SITE_URL =
  ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl;

export const SUPABASE_REQUIRED_REDIRECT_ALLOWLIST = [
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl}/auth/callback`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl}/**`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl}/auth/callback`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl}/**`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.localDevelopmentUrl}/auth/callback`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.localDevelopmentUrl}/**`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.localLoopbackUrl}/auth/callback`,
] as const;

export const SUPABASE_SUPPORTED_TEMPLATE_VARIABLES = [
  '{{ .ConfirmationURL }}',
  '{{ .TokenHash }}',
  '{{ .Token }}',
  '{{ .SiteURL }}',
  '{{ .RedirectTo }}',
  '{{ .Email }}',
] as const;

const FORBIDDEN_SUPABASE_DASHBOARD_PATTERNS = [
  /supabase\.com\/dashboard/i,
  /app\.supabase\.com/i,
  /supabase\.co\/dashboard/i,
  /\/auth\/templates/i,
  /\/project\/[a-z0-9_-]+\/auth/i,
];

/**
 * Returns true if the candidate URL points to the Supabase Dashboard or template editor.
 * Users must NEVER be redirected to the Supabase Dashboard.
 */
export function isForbiddenSupabaseDashboardUrl(
  rawUrl: string | null | undefined
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return FORBIDDEN_SUPABASE_DASHBOARD_PATTERNS.some((pattern) =>
    pattern.test(trimmed)
  );
}

/**
 * Throws a descriptive error if a URL points to the Supabase Dashboard.
 */
export function assertNotSupabaseDashboardUrl(rawUrl: string): void {
  if (isForbiddenSupabaseDashboardUrl(rawUrl)) {
    const err = new Error(
      `Forbidden redirect target "${rawUrl}": Authentication links must never point to the Supabase Dashboard.`
    ) as Error & { code: string };
    err.code = 'SUPABASE_DASHBOARD_REDIRECT_FORBIDDEN';
    throw err;
  }
}

export interface SupabaseEmailTemplateSpec {
  id: 'confirm_signup' | 'magic_link';
  dashboardTemplateName: string;
  subject: string;
  description: string;
  htmlBody: string;
}

export const ELIGIBLEIQ_CONFIRM_SIGNUP_EMAIL_TEMPLATE: SupabaseEmailTemplateSpec = {
  id: 'confirm_signup',
  dashboardTemplateName: 'Confirm signup',
  subject: 'Confirm your EligibleIQ account',
  description:
    'Used when a new student or organizer signs up with their email address. Provides both a 1-click confirmation link (PKCE + SSR TokenHash fallback) and a 6-digit backup verification code.',
  htmlBody: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirm your EligibleIQ account</title>
</head>
<body style="margin:0;padding:0;background-color:#070B14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F8FAFC;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070B14;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0B1020;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#6D4AFF 0%,#22D3EE 50%,#10B981 100%);"></td>
          </tr>
          <tr>
            <td style="padding:32px 28px;">
              <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#22D3EE;">
                EligibleIQ · Verified Opportunity Intelligence
              </p>
              <h1 style="margin:0 0 14px 0;font-size:22px;font-weight:700;color:#F8FAFC;line-height:1.3;">
                Confirm your email to activate EligibleIQ
              </h1>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#A7B4CC;">
                We received a request to create or verify your EligibleIQ account for <strong style="color:#F8FAFC;">{{ .Email }}</strong>. Click the button below to confirm your email and open your dashboard immediately:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="border-radius:10px;background-color:#6D4AFF;">
                    <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:10px;">
                      Confirm Email &amp; Sign In
                    </a>
                  </td>
                </tr>
              </table>
              <div style="margin:0 0 24px 0;padding:16px;background-color:#111936;border:1px solid #293650;border-radius:12px;">
                <p style="margin:0 0 6px 0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#A7B4CC;">
                  Or enter this 6-digit verification code in the app
                </p>
                <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:24px;font-weight:700;letter-spacing:0.3em;color:#F8FAFC;">
                  {{ .Token }}
                </p>
              </div>
              <p style="margin:0 0 12px 0;font-size:12px;line-height:1.6;color:#94A3B8;">
                If the button above does not open automatically, copy and paste this verification link into your browser:
              </p>
              <p style="margin:0 0 20px 0;font-size:12px;line-height:1.5;word-break:break-all;">
                <a href="{{ .ConfirmationURL }}" style="color:#22D3EE;text-decoration:underline;">{{ .ConfirmationURL }}</a>
              </p>
              <hr style="border:none;border-top:1px solid #1E293B;margin:20px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
                This link and code expire in 10 minutes. If you did not request this email, you can safely ignore it.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
};

export const ELIGIBLEIQ_MAGIC_LINK_EMAIL_TEMPLATE: SupabaseEmailTemplateSpec = {
  id: 'magic_link',
  dashboardTemplateName: 'Magic Link',
  subject: 'Your EligibleIQ sign-in link',
  description:
    'Used when an existing student, organizer, or admin signs in via passwordless email. Provides both a 1-click sign-in link (SSR TokenHash + ConfirmationURL) and a 6-digit backup verification code.',
  htmlBody: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Your EligibleIQ sign-in link</title>
</head>
<body style="margin:0;padding:0;background-color:#070B14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F8FAFC;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#070B14;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0B1020;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#6D4AFF 0%,#22D3EE 50%,#10B981 100%);"></td>
          </tr>
          <tr>
            <td style="padding:32px 28px;">
              <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#22D3EE;">
                EligibleIQ · Passwordless Sign-In
              </p>
              <h1 style="margin:0 0 14px 0;font-size:22px;font-weight:700;color:#F8FAFC;line-height:1.3;">
                Sign in to EligibleIQ
              </h1>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#A7B4CC;">
                Click the secure button below to sign in to your EligibleIQ account (<strong style="color:#F8FAFC;">{{ .Email }}</strong>):
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="border-radius:10px;background-color:#6D4AFF;">
                    <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:10px;">
                      Sign In to EligibleIQ
                    </a>
                  </td>
                </tr>
              </table>
              <div style="margin:0 0 24px 0;padding:16px;background-color:#111936;border:1px solid #293650;border-radius:12px;">
                <p style="margin:0 0 6px 0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#A7B4CC;">
                  Or enter this 6-digit sign-in code in the open tab
                </p>
                <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:24px;font-weight:700;letter-spacing:0.3em;color:#F8FAFC;">
                  {{ .Token }}
                </p>
              </div>
              <p style="margin:0 0 12px 0;font-size:12px;line-height:1.6;color:#94A3B8;">
                Direct verification link:
              </p>
              <p style="margin:0 0 20px 0;font-size:12px;line-height:1.5;word-break:break-all;">
                <a href="{{ .ConfirmationURL }}" style="color:#22D3EE;text-decoration:underline;">{{ .ConfirmationURL }}</a>
              </p>
              <hr style="border:none;border-top:1px solid #1E293B;margin:20px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
                This sign-in link and code expire in 10 minutes and can only be used once. If you did not request this email, no action is needed.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
};

/**
 * Validates that a Supabase email template HTML string:
 * 1. Does NOT contain any link to `supabase.com/dashboard` or `/auth/templates`.
 * 2. Includes at least one valid Supabase confirmation variable (`{{ .ConfirmationURL }}` or `{{ .TokenHash }}`).
 * 3. Targets `/auth/callback` when `{{ .TokenHash }}` is used.
 */
export function validateSupabaseEmailTemplateHtml(html: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!html || !html.trim()) {
    errors.push('Template HTML cannot be empty.');
    return { valid: false, errors };
  }

  if (isForbiddenSupabaseDashboardUrl(html)) {
    errors.push(
      'Template HTML contains a forbidden Supabase Dashboard URL (e.g., supabase.com/dashboard or /auth/templates).'
    );
  }

  const hasConfirmationUrl = html.includes('{{ .ConfirmationURL }}');
  const hasTokenHash = html.includes('{{ .TokenHash }}');

  if (!hasConfirmationUrl && !hasTokenHash) {
    errors.push(
      'Template HTML must include {{ .ConfirmationURL }} or {{ .TokenHash }}.'
    );
  }

  if (hasTokenHash && !html.includes('/auth/callback')) {
    errors.push(
      'When using {{ .TokenHash }}, the link must point to /auth/callback.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
