# EligibleIQ — Supabase Email Authentication & Confirmation Link Setup (Prompt 36)

## 1. Root-Cause Audit Summary

An end-to-end audit of EligibleIQ's authentication stack (`lib/auth/supabase-auth-server.ts`, `app/auth/callback/route.ts`, `app/api/v1/auth/otp/send/route.ts`, `app/api/v1/auth/otp/verify/route.ts`, `components/AuthenticationModal.tsx`, `components/FirebaseProvider.tsx`, and `supabase/migrations/0011_supabase_auth_identity_bridge.sql`) identified four root causes behind the broken email confirmation flow:

1. **Missing `emailRedirectTo` in `signInWithOtp` + Malformed Supabase Dashboard Template URL**:
   - `client.auth.signInWithOtp` in `lib/auth/supabase-auth-server.ts` previously omitted `options.emailRedirectTo`, causing Supabase Auth to fall back to the project's Dashboard `Site URL`.
   - In the Supabase Dashboard, either the `Site URL` or the Email Template `href` had been pasted as the Supabase Dashboard template editor URL (`https://supabase.com/dashboard/project/.../auth/templates`) instead of `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email` or `{{ .ConfirmationURL }}`.
2. **Callback Route Limited to Google OAuth**:
   - `/app/auth/callback/route.ts` previously only invoked `exchangeGoogleOAuthCallbackServer`, which rejected requests that did not carry a Google OAuth `state` cookie or carried SSR `token_hash` parameters (`?token_hash=...&type=email|signup|magiclink`).
3. **Client Session Hydration Gap for Server-Cookie Auth**:
   - `components/FirebaseProvider.tsx` previously only listened to `onAuthStateChanged(auth)` from the Firebase Web SDK (`firebase/auth`). When a user completed passwordless Email verification via Supabase (which sets `HttpOnly` server cookies `maukaloop_access_token` and `maukaloop_session_id`), `FirebaseProvider` did not query `/api/v1/auth/session` and left `user` as `null` on reload.
4. **Missing UI Screens for Expired Links & Post-Verification Confirmation**:
   - `components/AuthenticationModal.tsx` lacked dedicated screens for **Verification Successful** and **Link Expired / Resend Confirmation Link** when returning from `/auth/callback`.

---

## 2. Exact Supabase Dashboard Configuration Steps (Required in Live Project)

Because Supabase's hosted **URL Configuration** and **Email Templates** live inside the Supabase project control plane, apply the following exact settings in the Supabase Dashboard (`https://supabase.com/dashboard/project/<YOUR_PROJECT_REF>`):

### Step A — Configure Site URL & Redirect Allowlist
Navigate to **Authentication → URL Configuration**:

1. **Site URL** (set to the primary HTTPS deployment URL — **never** a `supabase.com/dashboard` URL):
   ```text
   https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app
   ```

2. **Redirect URLs** (add all of the following exact callback URLs to the allowlist):
   ```text
   https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback
   https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/**
   https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback
   https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/**
   http://localhost:3000/auth/callback
   http://localhost:3000/**
   http://127.0.0.1:3000/auth/callback
   http://127.0.0.1:3000/**
   ```

3. Click **Save changes**.

---

### Step B — Configure "Confirm signup" Email Template
Navigate to **Authentication → Email Templates → Confirm signup**:

- **Subject heading**:
  ```text
  Confirm your EligibleIQ account
  ```
- **Message body (HTML)**:
  ```html
  <div style="font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px 24px; background-color: #0B1020; color: #F8FAFC; border-radius: 16px; border: 1px solid #1E293B;">
    <div style="margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 10px; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #38BDF8; background-color: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 6px;">
        EligibleIQ Identity Verification
      </span>
    </div>
    <h1 style="font-size: 22px; font-weight: 700; color: #FFFFFF; margin: 0 0 12px 0;">
      Confirm your email to activate EligibleIQ
    </h1>
    <p style="font-size: 14px; line-height: 1.6; color: #CBD5E1; margin: 0 0 24px 0;">
      Verify <strong>{{ .Email }}</strong> to sync your Opportunity Passport, saved collections, and deadline alerts across devices.
    </p>
    <div style="margin: 0 0 24px 0;">
      <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email"
         style="display: inline-block; background: linear-gradient(135deg, #4F46E5 0%, #0EA5E9 100%); color: #FFFFFF; font-weight: 600; font-size: 14px; text-decoration: none; padding: 12px 24px; border-radius: 10px;">
        Confirm Email &amp; Sign In
      </a>
    </div>
    <div style="padding: 16px; background-color: #111827; border: 1px solid #1E293B; border-radius: 12px; margin-bottom: 24px;">
      <p style="font-size: 12px; color: #94A3B8; margin: 0 0 8px 0;">
        Or enter this 6-digit verification code in the EligibleIQ sign-in window:
      </p>
      <div style="font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 700; letter-spacing: 0.35em; color: #38BDF8;">
        {{ .Token }}
      </div>
    </div>
    <p style="font-size: 12px; line-height: 1.5; color: #64748B; margin: 0;">
      If the button above does not open, copy and paste this link into your browser:<br />
      <a href="{{ .ConfirmationURL }}" style="color: #38BDF8; word-break: break-all;">{{ .ConfirmationURL }}</a>
    </p>
  </div>
  ```

---

### Step C — Configure "Magic Link" Email Template
Navigate to **Authentication → Email Templates → Magic Link**:

- **Subject heading**:
  ```text
  Your EligibleIQ sign-in link & verification code
  ```
- **Message body (HTML)**:
  ```html
  <div style="font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px 24px; background-color: #0B1020; color: #F8FAFC; border-radius: 16px; border: 1px solid #1E293B;">
    <div style="margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 10px; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #38BDF8; background-color: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 6px;">
        EligibleIQ Passwordless Sign-In
      </span>
    </div>
    <h1 style="font-size: 22px; font-weight: 700; color: #FFFFFF; margin: 0 0 12px 0;">
      Sign in to EligibleIQ
    </h1>
    <p style="font-size: 14px; line-height: 1.6; color: #CBD5E1; margin: 0 0 24px 0;">
      Click the secure button below to sign in as <strong>{{ .Email }}</strong> and open your Opportunity Radar workspace.
    </p>
    <div style="margin: 0 0 24px 0;">
      <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email"
         style="display: inline-block; background: linear-gradient(135deg, #4F46E5 0%, #0EA5E9 100%); color: #FFFFFF; font-weight: 600; font-size: 14px; text-decoration: none; padding: 12px 24px; border-radius: 10px;">
        Sign In to EligibleIQ
      </a>
    </div>
    <div style="padding: 16px; background-color: #111827; border: 1px solid #1E293B; border-radius: 12px; margin-bottom: 24px;">
      <p style="font-size: 12px; color: #94A3B8; margin: 0 0 8px 0;">
        Prefer entering a code? Use this 6-digit verification code in the open EligibleIQ tab:
      </p>
      <div style="font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 700; letter-spacing: 0.35em; color: #38BDF8;">
        {{ .Token }}
      </div>
    </div>
    <p style="font-size: 12px; line-height: 1.5; color: #64748B; margin: 0;">
      Direct confirmation link:<br />
      <a href="{{ .ConfirmationURL }}" style="color: #38BDF8; word-break: break-all;">{{ .ConfirmationURL }}</a>
    </p>
  </div>
  ```

---

## 3. Supported Supabase Template Variables Reference

| Variable | Description | Usage in EligibleIQ Templates |
| :--- | :--- | :--- |
| `{{ .SiteURL }}` | Configured Site URL (`https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app`) | Base origin for SSR `/auth/callback` link |
| `{{ .TokenHash }}` | Hashed verification token for SSR `verifyOtp({ token_hash, type })` | Query parameter `?token_hash={{ .TokenHash }}&type=email` |
| `{{ .ConfirmationURL }}` | Full Supabase-generated verification URL with redirect | Fallback direct link in email footer |
| `{{ .Token }}` | 6-digit numeric OTP code | Displayed in monospace block for in-tab code entry |
| `{{ .Email }}` | Recipient's email address | Displayed in greeting for anti-phishing clarity |
| `{{ .RedirectTo }}` | Passed `emailRedirectTo` URL | Used by `{{ .ConfirmationURL }}` |
