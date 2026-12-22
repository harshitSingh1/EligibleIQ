// Offline helper. Never reads credentials or sends a message.
import {
  ELIGIBLEIQ_CONFIRM_SIGNUP_EMAIL_TEMPLATE as signup,
  ELIGIBLEIQ_MAGIC_LINK_EMAIL_TEMPLATE as login,
  SUPABASE_DASHBOARD_SITE_URL as site,
  validateSupabaseEmailTemplateHtml,
} from '../lib/auth/supabase-email-templates';

for (const { htmlBody } of [login, signup]) {
  if (!validateSupabaseEmailTemplateHtml(htmlBody).valid ||
      !htmlBody.includes('{{ .Token }}') ||
      !htmlBody.includes('{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=email')) {
    throw new Error('Incomplete email template');
  }
}
if (process.argv.includes('--html')) {
  if (signup.htmlBody !== login.htmlBody) throw new Error('Templates differ');
  process.stdout.write(login.htmlBody);
} else {
  console.log(JSON.stringify({
    siteUrl: site, redirectUrl: site + '/auth/callback', emailOtpLength: 6,
    templates: [login, signup].map(({ dashboardTemplateName, subject }) => ({ dashboardTemplateName, subject })),
    mode: 'preview', changesApplied: false
  }, null, 2));
}
