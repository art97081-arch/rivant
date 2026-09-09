# Rivant Auth v1

## Rollout boundary

Auth v1 remains parallel to the signed beta-code session. Migrations `010_auth_v1.sql` and `011_auth_v1_closed_roles.sql` are staging artifacts: this repository change must not apply them to a shared or live Supabase project, deploy production code, or disable beta access. Cutover is a separate controlled operation.

## Final authentication model

### Client

Client chooses Telegram through a Supabase custom OIDC provider or Email OTP through Supabase Auth. Both first factors establish Supabase AAL1 only. Rivant then requires a verified Supabase TOTP factor and AAL2 before it creates an active client session. A client has no invite and is activated automatically only after TOTP. Telegram username, email, profile metadata, request body, and query parameters never assign a role.

For the Email-first beta, Client providers are controlled independently by server-only feature flags. Both flags default to disabled and only the exact value `true` enables a provider. The login page renders only providers that are enabled and fully configured. The corresponding API routes repeat the check: a disabled provider returns `404`, while an explicitly enabled but incomplete provider returns `503` without starting the external flow. Merchant, Support, and Admin registration, password login, and MFA routes do not depend on these Client flags.

Telegram runs through Supabase Auth so the same user session can enroll and verify TOTP. The app uses Supabase PKCE, a short-lived signed HttpOnly flow cookie, a canonical callback origin, one-time code exchange, and `getUser()` verification. The Telegram OIDC `sub` is read from the provider identity after Supabase verifies the response.

Email OTP uses `signInWithOtp` and `verifyOtp`. The send response does not reveal whether an address exists. An OTP belonging to an existing Merchant, Support, or Admin Auth user cannot create or replace a Client profile.

### Merchant, Support, and Admin

All closed roles use one flow:

```text
server-generated invite
→ login/email + password + confirmation
→ Supabase TOTP / AAL2
→ pending_activation
→ active Admin AAL2 activation
```

The registration payload contains only `inviteToken`, `login`, `password`, and `confirmPassword`. The role is read exclusively from the locked `staff_invites` row and is immutable after registration. There is no public role selector and no public registration route for a closed role.

An invite is cryptographically random, stored only as a SHA-256 hash, expires, is revocable, is single-use, records creator/consumer, and is consumed under a row lock. `staff_auth_accounts` is the common state table for Merchant, Support, and Admin. Protected APIs require `active`; `pending_mfa`, `pending_activation`, and `suspended` are denied.

## Admin rules

Creating any staff invite, activating, suspending, or reactivating an account requires an active Admin with a valid Auth v1 password+TOTP session. Legacy beta Admin sessions are intentionally rejected by the new access-management API.

Database functions verify the exact Admin session ID, profile, active account state, password auth method, MFA timestamps, non-revocation, and expiry in the same transaction. Admin cannot activate or suspend their own account. Suspending a user revokes every active Rivant session immediately.

The last active Admin is protected by an advisory transaction lock plus a table trigger. Direct suspension, status update, cascade delete, and account deletion are rejected when only one active Admin remains. Auth v1 profile and staff roles are immutable, preventing Merchant/Support promotion through a profile update.

## Schema extension

Migration 011 adds or extends:

- `client_auth_states` for mandatory client MFA and suspension;
- `client_external_identities` providers `telegram | email`;
- `staff_invites` with server-assigned `merchant | support | admin`;
- unified `staff_auth_accounts` role, invite, activation, suspension, and bootstrap markers;
- Auth v1 session methods for Telegram+TOTP, Email OTP+TOTP, Phone OTP+TOTP, and password+TOTP;
- the complete `staff_*` audit vocabulary;
- AAL2 Admin functions, immutable-role triggers, and last-active-Admin protection.

Existing staging merchant invite/state rows from migration 010 are copied into the unified tables. Old non-MFA Telegram Rivant sessions are revoked and existing Auth v1 Telegram clients return to `pending_mfa` until they establish AAL2.

All auth tables have RLS enabled, direct `public`, `anon`, and `authenticated` access revoked, and service-role-only functions. Browser sessions contain only a signed opaque Rivant session ID; the database stores its hash and re-checks role, state, MFA, expiry, and revocation on every protected API request.

## Admin Control Center

`/admin/access` is “Команда / Доступы” with Merchant, Support, and Admin sections. It can create an invite, show the raw invite only in the creation response, revoke an unused invite, activate, suspend, reactivate, and display MFA/security status. It never returns or renders passwords, TOTP secrets, Supabase access/refresh tokens, or Rivant session secrets.

Audit events are `staff_invite_created`, `staff_invite_revoked`, `staff_invite_consumed`, `staff_registered`, `staff_mfa_enabled`, `staff_activated`, `staff_suspended`, and `staff_reactivated`. Admin creation and activation include the actor. Invite audit metadata contains the server-side role.

## Required configuration

Server/runtime environment names:

- `CLIENT_EMAIL_AUTH_ENABLED` (`true` only after Email Auth is configured);
- `CLIENT_PHONE_AUTH_ENABLED` (`true` only after a real SMS provider passes staging);
- `AUTH_V1_PHONE_SMS_CONFIGURED` (second fail-closed acknowledgement for Phone Auth);
- `CLIENT_TELEGRAM_AUTH_ENABLED` (`false` for the Email-first beta);
- `AUTH_V1_SESSION_SECRET`;
- `AUTH_V1_LOGIN_PEPPER`;
- `AUTH_V1_OIDC_STATE_SECRET`;
- `AUTH_V1_APP_ORIGIN`;
- `AUTH_V1_TELEGRAM_OIDC_CLIENT_ID` (server-only);
- `AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET` (server-only, provider-issued);
- `SUPABASE_TELEGRAM_OIDC_PROVIDER` (for example `custom:telegram`);
- existing `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

Secrets are never committed. `AUTH_V1_APP_ORIGIN` is a canonical HTTPS origin; local HTTP is accepted only for localhost development. Email availability requires valid Supabase URL, anon key, service role, canonical origin, session secret, and login pepper. Phone requires the same base configuration plus both explicit Phone/SMS flags. Telegram additionally requires OIDC state secret, custom provider ID, and server-only Client ID/Secret. Missing configuration fails closed and is never listed in a client response.

Custom SMTP credentials are configured only in Supabase Auth SMTP settings. They are not application environment variables and must never be prefixed with `NEXT_PUBLIC_` or included in a client bundle.

Supabase staging configuration:

1. Create a custom OIDC provider using issuer `https://oauth.telegram.org`, BotFather Client ID/Secret, scopes `openid profile`, and `email_optional = true`.
2. Keep provider PKCE enabled. Register the callback URL shown by Supabase in BotFather and allow the app callback in Supabase redirect URLs.
3. Set `SUPABASE_TELEGRAM_OIDC_PROVIDER` to that provider identifier.
4. Set the matching server-only `AUTH_V1_TELEGRAM_OIDC_CLIENT_ID` and `AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET`; leave `CLIENT_TELEGRAM_AUTH_ENABLED=false` until the provider smoke test passes.
5. Configure the Email OTP template with `{{ .Token }}` rather than `{{ .ConfirmationURL }}` so users receive a six-digit code.
6. Configure production-capable Custom SMTP in Supabase and validate SPF/DKIM/DMARC, sender identity, delivery, replay/expiry, and resend limits.
7. Enable Supabase TOTP verification and review Auth rate limits. Do not weaken CAPTCHA/rate-limit controls to make tests pass.
8. Before Phone Auth is enabled, configure a real Supabase SMS provider, validate delivery/replay/expiry/rate limits on staging, then enable both phone flags together.

## Controlled bootstrap of the existing Admin

Migration 011 does not create a bootstrap secret, Admin credential, role, or recovery bypass. The existing production/beta Admin is designated only during a future controlled migration:

1. Back up `auth.users`, `profiles`, Auth v1 tables, and current Admin mappings.
2. Resolve the exact existing Admin UUID and verify it out of band; never infer it from email, display name, or request metadata.
3. Create or link the Supabase password account through an approved operator procedure, then enroll and verify TOTP normally.
4. In one reviewed transaction, insert/update that exact `staff_auth_accounts` row as `role = 'admin'`, `status = 'active'`, `mfa_required = true`, with its real MFA verification timestamp, and set `is_bootstrap_root = true`. `invite_id` remains null.
5. Confirm an Auth v1 Admin AAL2 login can load `/admin/access`, create a non-Admin test invite, and activate a test account.
6. Create and activate a second Admin through the normal Admin invite flow before relying on last-admin protection.
7. Revoke test sessions/invites, review audit events, and only then schedule beta-code retirement as a separate change.

Any mismatch stops the cutover. Rollback revokes Auth v1 sessions and leaves beta auth available; it does not destructively drop auth tables.

## Verification matrix

Staging must cover Telegram, Email, and Phone client AAL2 (only for providers being enabled), all three staff invite roles, invite expiry/revocation/reuse/race, role substitution, existing-role escalation, pending/suspended API denial, Admin without AAL2, self-activation, Merchant/Support invite denial, immediate session revocation on suspension, and last-active-Admin update/delete protection.

Supabase does not provide MFA recovery codes. Rivant therefore adds no custom TOTP/recovery cryptography. The supported recovery posture is a separately enrolled second Supabase TOTP factor; any operator recovery path requires its own threat model and audit.
