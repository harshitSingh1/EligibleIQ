# EligibleIQ passwordless email

Vercel deployments do not change Supabase Auth settings. Use the project matching SUPABASE_URL.
Keep a copy of the previous settings before saving. On a shared project, coordinate with the other apps first.

1. Set Vercel Production APP_URL to https://eligible-iq.vercel.app and redeploy if changed. Check that SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY belong to the same project. Never put the service key in a browser variable.
2. In Supabase Authentication → URL Configuration set Site URL to https://eligible-iq.vercel.app and add https://eligible-iq.vercel.app/auth/callback to Redirect URLs. Remove obsolete AI Studio redirects for this app. Use a separate development project for local URLs.
3. Under Email provider settings enable email, allow signups for new users and set email OTP length to six. Use production SMTP for external recipients.
4. Run these commands from the repository root in PowerShell.

~~~powershell
bun scripts/eligibleiq-email.ts
bun scripts/eligibleiq-email.ts --html | Set-Clipboard
~~~

5. Under Authentication → Email Templates, replace the HTML body of both **Magic Link** and **Confirm signup** with the clipboard contents and save each. Use the corresponding subjects from the preview. The button sends a token hash directly to the server callback. Keep link tracking disabled to avoid rewriting one-time URLs.
6. Confirm database migrations have been applied, including the durable identity and session functions in 0021 and protections in 0022. The public health endpoint checks configuration only.
7. At /sign-in request a new message, enter its code and reload to verify the session. Sign out, request a separate email and test its button. At /sign-up test a new address. Each email is single-use. Never share codes or links. An email from before the change cannot be repaired.
