# Auth v1 staging validation — 2026-08-09

> Historical full-provider gate. The Email-first beta release decision and current feature-gated manifest are recorded in `AUTH_V1_EMAIL_FIRST_RELEASE_2026-08-09.md`; Telegram real-provider validation no longer blocks the Email-first beta.

## Verdict

**BLOCKED**

The isolated Auth staging database, migrations, mandatory Supabase TOTP/AAL2, unified Merchant/Support/Admin onboarding, activation, suspension, Team Access, product API access, and legacy-beta isolation are validated.

Two required real-provider scenarios remain blocked by external inputs:

1. no accessible staging Client email inbox was supplied, so real Email OTP delivery, replay/expiry, and resend behavior cannot be completed;
2. Telegram/BotFather does not expose **Web Login** for the staging bot in the current mobile UI, so no Telegram OIDC Client ID/Secret or Supabase custom provider can be provisioned.

No production Supabase or Vercel setting was queried or changed. No deployment, commit, or push was performed. Legacy beta auth remains enabled. Client Email↔Telegram linking was not implemented; it remains a separate post-beta P1 and is not a staging gate while identities stay separate and conflicts fail closed.

## Isolation proof

- staging project fingerprint: `32a4cf0887cd`;
- production project fingerprint: `3af1256b4e80`;
- project ref, URL, anon key, service key, and database identity all differ;
- staging URL is HTTPS and matches the staging project ref;
- the database connection is the staging Session Pooler on port `5432`;
- `.env.auth-staging` is ignored by Git and mode `0600`;
- Supabase CLI was linked only to the staging project.

No raw project refs, keys, database credentials, passwords, TOTP secrets, OTPs, invite tokens, sessions, or provider credentials are recorded in this report.

## Migration result

The actual ordered chain is:

```text
001_initial_schema.sql
→ 002_deal_flow_v2.sql
→ 003_deal_flow_v2_rpc.sql
→ 004_merchant_usdt_payout_amount.sql
→ 005_pricing_engine_v1.sql
→ 006_client_api_auth_idempotency.sql
→ 007_merchant_api_v1.sql
→ 008_admin_support_api_v1.sql
→ 009_release_wallet_snapshot.sql
→ 010_auth_v1.sql
→ 011_auth_v1_closed_roles.sql
```

Staging execution:

- initial remote migration history: empty;
- dry-run: exactly `001–011`, no seed;
- push: `001–011` applied only to Auth staging;
- local/remote migration history: exact `001–011` match;
- repeated dry-run: up to date, pending `0`;
- migrations `010` and `011` have no duplicate or ambiguous object chain.

## Supabase Auth staging configuration

Applied only to staging:

- Site URL: `http://127.0.0.1:3000`;
- exact Telegram callback allowlist entry: `/api/auth/v1/telegram/callback` on that origin;
- Email provider and Client signup enabled;
- email auto-confirm disabled;
- OTP length `6`, expiry `600` seconds;
- confirmation template uses `{{ .Token }}`;
- TOTP enrollment and verification enabled;
- low-AAL MFA actions disabled;
- manual identity linking disabled;
- minimum password length `12`;
- CAPTCHA/rate limits were not weakened.

Limitations:

- Supabase default SMTP is still in use and is staging/demo-only;
- custom OAuth providers configured: `0`;
- production-capable Custom SMTP is required before production Email Auth readiness.

## Real closed-role staging E2E

`npm run test:e2e:auth-staging` passed against the isolated staging project.

Validated in a real browser with real Supabase Auth/TOTP:

- reviewed bootstrap Admin with a real verified TOTP factor and AAL2;
- active Admin AAL2 creates role-bound Merchant, Support, and Admin invites;
- raw invite appears only in the creation response;
- database stores only the expected SHA-256 invite hash;
- user-controlled `role` in registration is rejected;
- invite reuse is rejected;
- revoked invite inspection is rejected;
- wrong TOTP is rejected;
- AAL1 and `pending_activation` protected access are denied;
- existing Admin activates each MFA-verified account;
- new Admin self-activation is denied before activation;
- active Merchant reaches Merchant Cabinet/API;
- active Support reaches Support Center/API;
- active Admin reaches Control Center/Team Access API;
- Merchant and Support cannot create Admin invites;
- Support cannot release USDT;
- suspending Merchant immediately revokes the existing Rivant session;
- reactivation succeeds only through active Admin AAL2;
- legacy beta Admin still reaches the legacy Admin API;
- legacy beta session cannot call Auth v1 Admin access management;
- malformed Auth v1 cookie does not fall back to the privileged beta session.

The runner performs a staging-vs-production safety gate before starting, suppresses Playwright credential snapshots, creates unique temporary accounts, and removes their sessions, invites, profiles, Supabase users, and factors in a reviewed transaction. Post-run verification: temporary test profiles `0`; active bootstrap Admins `1`.

Visual review passed for the real Team Access screen (local review artifact; not included in Git): [team-access-real-1440x900.png](../output/playwright/auth-staging/team-access-real-1440x900.png).

## Database security verification

`tests/auth-v1-db-security.sql` passed against real Auth staging and ended with `ROLLBACK`.

Verified:

- Auth tables present: `8`;
- Auth tables with RLS enabled: `8`;
- Auth v1 functions present: `23`;
- forbidden frontend function grants: `0`;
- forbidden frontend table grants: `0`;
- recorded migrations `001–011`: `11`;
- plaintext secret columns: `0`;
- rollback left test Auth users: `0`;
- invite consumption is row-locked and single-use;
- invite/staff/profile role is immutable;
- only active Admin AAL2 can invite or activate;
- Admin self-activation is denied;
- last active Admin suspend/delete is denied;
- suspension revokes sessions immediately;
- Merchant cannot be promoted to Admin.

## Client provider status

### Email OTP — BLOCKED

Application and Supabase staging configuration are present, but no inbox is available through `AUTH_STAGING_CLIENT_EMAIL`. Therefore these required real checks are not claimed:

- message delivery;
- correct/wrong/expired/replayed OTP;
- resend cooldown and provider rate limiting;
- Email OTP → TOTP → Client UI/API.

### Telegram OIDC — BLOCKED

The current BotFather screen for the staging bot contains Modes, Groups/Channels, Privacy Policy, and Access, but no **Web Login** item. No substitute bot token was used because a bot token is not an OIDC Client Secret.

Missing external inputs:

- `AUTH_STAGING_TELEGRAM_OIDC_CLIENT_ID`;
- `AUTH_STAGING_TELEGRAM_OIDC_CLIENT_SECRET`;
- a configured Supabase custom provider matching `SUPABASE_TELEGRAM_OIDC_PROVIDER`.

Real Telegram authorization code/PKCE/state/nonce/JWKS/audience, callback replay, and Telegram → TOTP → Client UI/API are therefore not claimed.

### Identity linking — deferred post-beta P1

- automatic merge is absent;
- provider identities remain unique and separate;
- substitution/conflict fails closed;
- no role or privilege escalation path was found;
- manual linking remains disabled.

Per the staging scope, explicit Email↔Telegram linking was not implemented in this task.

## Repository checks

| Check | Result |
| --- | ---: |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run build` | PASS |
| `npm run test:api` | PASS — 44/44 |
| `npm run test:merchant-api` | PASS — 10/10 |
| `npm run test:admin-api` | PASS — 13/13 |
| `npm run test:auth` | PASS — 12/12 |
| `npm run test:e2e` | PASS — 27/27 |
| `npm run test:e2e:auth-staging` | PASS — 1/1 real staging scenario |
| DB security suite | PASS |
| Supabase migration/history validation | PASS |
| `npm audit` | PASS — 0 vulnerabilities |
| `git diff --check` | PASS |

Non-blocking warnings: Next.js workspace-root inference sees multiple lockfiles, and the `middleware` filename convention is deprecated in favor of `proxy`.

## Production environment manifest

Names only; values must be unique per environment.

### App/runtime

```text
NEXT_PUBLIC_APP_NAME
NEXT_PUBLIC_APP_MODE
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
AUTH_V1_SESSION_SECRET
AUTH_V1_LOGIN_PEPPER
AUTH_V1_OIDC_STATE_SECRET
AUTH_V1_APP_ORIGIN
SUPABASE_TELEGRAM_OIDC_PROVIDER
```

### Legacy beta retained during observation

```text
BETA_ACCESS_CODE
BETA_SESSION_SECRET
BETA_CLIENT_ACCESS_CODE
BETA_MERCHANT_ACCESS_CODE
BETA_ADMIN_ACCESS_CODE
BETA_SUPPORT_ACCESS_CODE
```

### Migration operator only

```text
SUPABASE_ACCESS_TOKEN
SUPABASE_PROJECT_REF
SUPABASE_DB_PASSWORD
```

or a separately protected, percent-encoded:

```text
SUPABASE_DB_URL
```

### Auth staging runner only

```text
AUTH_STAGING_SUPABASE_PROJECT_REF
AUTH_STAGING_SUPABASE_URL
AUTH_STAGING_SUPABASE_ANON_KEY
AUTH_STAGING_SUPABASE_SERVICE_ROLE_KEY
AUTH_STAGING_DB_URL
AUTH_STAGING_CLIENT_EMAIL
AUTH_STAGING_TELEGRAM_OIDC_CLIENT_ID
AUTH_STAGING_TELEGRAM_OIDC_CLIENT_SECRET
```

## Dashboard-only configuration

Supabase Dashboard:

1. canonical Site URL and exact environment callback allowlist;
2. Email OTP provider, token template/expiry, resend and rate-limit policy;
3. production Custom SMTP and sender-domain configuration;
4. TOTP MFA enrollment/verification policy;
5. Telegram custom OIDC provider: issuer `https://oauth.telegram.org`, discovery, Client ID/Secret, `openid profile`, PKCE, nonce validation, email optional;
6. manual identity linking remains off until the separate linking task is implemented and reviewed;
7. Auth logs and attack-protection/CAPTCHA review.

Telegram/BotFather:

1. separate staging and production bots/OIDC clients;
2. **Bot Settings → Web Login**;
3. exact approved app URL and Supabase provider callback;
4. Client Secret stored only in Supabase/provider configuration;
5. no `phone` or `telegram:bot_access` scope without a separate review.

## Controlled cutover plan

```text
obtain staging Email inbox
→ complete Email OTP → TOTP real E2E
→ obtain Telegram Web Login Client ID/Secret
→ configure staging Telegram custom OIDC provider
→ complete Telegram → TOTP real E2E and negative callback tests
→ obtain READY FOR AUTH COMMIT
→ create reviewed Auth commit and push
→ take production database/Auth backup
→ compare production migration history 001–009
→ dry-run and apply 010 then 011
→ provision/link the exact existing production Admin and establish AAL2
→ create and activate a second production Admin
→ configure production Auth secrets, Custom SMTP, Email and Telegram OIDC
→ deploy with beta auth still enabled
→ run Client Email, Client Telegram, Merchant, Support and Admin smoke tests
→ observe session/audit/error metrics
→ disable legacy beta codes only in a separate reviewed deploy
```

Rollback during observation revokes Auth v1 sessions and returns traffic to the still-enabled beta path. It must not drop Auth tables or rewrite roles.

## Primary references

- Supabase migrations: https://supabase.com/docs/guides/deployment/database-migrations
- Supabase database connections: https://supabase.com/docs/guides/database/connecting-to-postgres
- Supabase custom OIDC: https://supabase.com/docs/guides/auth/custom-oauth-providers
- Supabase TOTP MFA: https://supabase.com/docs/guides/auth/auth-mfa/totp
- Supabase Custom SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Telegram Login/OIDC: https://core.telegram.org/bots/telegram-login
