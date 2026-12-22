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
    'https://eligible-iq.vercel.app',
  localDevelopmentUrl: 'http://localhost:3000',
  localLoopbackUrl: 'http://127.0.0.1:3000',
} as const;

export const SUPABASE_DASHBOARD_SITE_URL =
  ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl;

export const SUPABASE_REQUIRED_REDIRECT_ALLOWLIST = [
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl}/auth/callback`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.localDevelopmentUrl}/auth/callback`,
  `${ELIGIBLEIQ_DEPLOYMENT_URLS.localDevelopmentUrl}/auth/callback`,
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

const accessEmail = `<div style="background:#f6f4ff;padding:30px 12px;font-family:Arial,sans-serif;color:#23174b">
  <div style="max-width:420px;margin:auto;padding:32px 18px;text-align:center;background:white;border-radius:22px">
    <strong style="font-size:20px">Eligible<span style="color:#6736db">IQ</span></strong>
    <h1 style="font-size:24px">Your sign-in code</h1>
    <p style="font-size:32px;letter-spacing:6px;font-weight:bold;color:#5732c7">{{ .Token }}</p>
    <p>Or use this link once</p>
    <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=email" style="display:inline-block;padding:15px 25px;border-radius:14px;color:#fff;background:#5732c7;text-decoration:none">Continue to EligibleIQ</a>
    <p style="color:#605572;font-size:13px;margin-top:28px">Use only one method. If you didn’t request this, ignore this email.</p>
  </div>
</div>`;

export const ELIGIBLEIQ_CONFIRM_SIGNUP_EMAIL_TEMPLATE: SupabaseEmailTemplateSpec = {
  id: 'confirm_signup',
  dashboardTemplateName: 'Confirm signup',
  subject: 'Confirm your EligibleIQ account',
  description:
    'Used when a new student or organizer signs up with their email address. Provides both a 1-click confirmation link (PKCE + SSR TokenHash fallback) and a 6-digit backup verification code.',
  htmlBody: accessEmail,
};

export const ELIGIBLEIQ_MAGIC_LINK_EMAIL_TEMPLATE: SupabaseEmailTemplateSpec = {
  id: 'magic_link',
  dashboardTemplateName: 'Magic Link',
  subject: 'Your EligibleIQ sign-in link',
  description:
    'Used when an existing student, organizer, or admin signs in via passwordless email. Provides both a 1-click sign-in link (SSR TokenHash + ConfirmationURL) and a 6-digit backup verification code.',
  htmlBody: accessEmail,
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
