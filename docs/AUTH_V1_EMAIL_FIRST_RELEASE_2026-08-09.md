# Auth v1 Email-first beta release hardening — 2026-08-09

## Verdict

**READY FOR EMAIL PROVIDER TEST**

The repository is prepared for an Email-first beta with Telegram disabled. This is not a production deployment approval: real Custom SMTP delivery and the complete Email OTP → TOTP/AAL2 staging scenario still have to pass.

No live Supabase or production environment was changed. No deployment, commit, or push was performed.

## Release behavior

- `CLIENT_EMAIL_AUTH_ENABLED` and `CLIENT_TELEGRAM_AUTH_ENABLED` default fail closed; only the exact value `true` requests a provider.
- A requested provider becomes available only when its complete server configuration is valid.
- `/login` renders Email and Telegram independently and contains no disabled or dead Telegram call to action.
- Disabled Email/Telegram routes return controlled `404` responses. A provider explicitly enabled with incomplete configuration returns controlled `503` responses before any external Auth call.
- Email remains Supabase OTP → mandatory Supabase TOTP/AAL2 → Client.
- Merchant, Support, and Admin invite, password, TOTP, activation, role, and API enforcement are unchanged.
- SMTP credentials remain only in Supabase Auth SMTP settings and never enter the application environment or browser bundle.

## Exact Email-first production environment manifest

Application runtime (Vercel or equivalent):

```env
NEXT_PUBLIC_APP_NAME=Rivant
NEXT_PUBLIC_APP_MODE=beta
NEXT_PUBLIC_SUPABASE_URL=<production Supabase HTTPS URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<production Supabase anon/publishable key>
SUPABASE_SERVICE_ROLE_KEY=<production Supabase service-role/secret key>

CLIENT_EMAIL_AUTH_ENABLED=true
CLIENT_PHONE_AUTH_ENABLED=false
AUTH_V1_PHONE_SMS_CONFIGURED=false
CLIENT_TELEGRAM_AUTH_ENABLED=false
GUEST_DEALS_ENABLED=false
GUEST_SUPABASE_ANONYMOUS_ENABLED=false
AUTH_V1_APP_ORIGIN=https://<production app host>
AUTH_V1_SESSION_SECRET=<unique random secret, at least 32 bytes>
AUTH_V1_LOGIN_PEPPER=<unique random secret, at least 32 bytes>

BETA_ACCESS_CODE=<retain during observation>
BETA_SESSION_SECRET=<retain during observation>
BETA_CLIENT_ACCESS_CODE=<retain during observation>
BETA_MERCHANT_ACCESS_CODE=<retain during observation>
BETA_ADMIN_ACCESS_CODE=<retain during observation>
BETA_SUPPORT_ACCESS_CODE=<retain during observation>
```

Keep all existing production Rivant address and evidence-host variables unchanged. Do not add SMTP password, SMTP API key, or sender credentials to the application environment.

Supabase Auth Dashboard, not application ENV:

```text
Custom SMTP host / port / username / password
Verified From address and sender name
Email provider enabled
Email template containing {{ .Token }}
OTP length = 6
Reviewed OTP expiry, resend cooldown, and Auth rate limits
Canonical Site URL and exact redirect allowlist
TOTP enrollment and verification enabled
```

Telegram variables stay absent or empty while its flag is `false`. Before a later Telegram enablement, add all of the following server-only values in the same deployment and configure the matching Supabase custom provider:

```env
CLIENT_TELEGRAM_AUTH_ENABLED=true
AUTH_V1_OIDC_STATE_SECRET=<unique random secret, at least 32 bytes>
AUTH_V1_TELEGRAM_OIDC_CLIENT_ID=<BotFather Web Login Client ID>
AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET=<BotFather Web Login Client Secret>
SUPABASE_TELEGRAM_OIDC_PROVIDER=custom:telegram
```

The Telegram Client ID/Secret must never use a `NEXT_PUBLIC_` prefix and must match the credentials stored in the Supabase custom OIDC provider.

Migration-operator variables are separate from the application runtime:

```text
SUPABASE_ACCESS_TOKEN
SUPABASE_PROJECT_REF
SUPABASE_DB_PASSWORD
```

or one separately protected `SUPABASE_DB_URL`. Remove operator credentials from the deployment context after the migration window.

## Controlled deployment order

```text
choose and configure production-capable SMTP on Auth staging
→ verify sender domain and From address
→ set staging Email=true and Telegram=false
→ run real Email delivery, correct/wrong/expired/replayed OTP and resend checks
→ run Email OTP → mandatory TOTP/AAL2 → Client UI/API
→ run existing Merchant/Support/Admin staging smoke
→ review Auth logs and confirm no SMTP or OTP secret leakage
→ only after PASS: create the reviewed Auth commit and push
→ back up production Auth/database state
→ verify production migration history is exactly 001–009
→ dry-run 010 then 011; stop on any drift
→ apply 010 then 011
→ configure production Supabase Email, Custom SMTP, URL allowlist, and TOTP
→ add the Email-first production ENV above while retaining beta auth
→ deploy once
→ smoke Client Email registration/login/TOTP and protected Client API
→ smoke Merchant, Support, Admin login/TOTP and role-specific APIs
→ observe delivery, Auth errors, sessions, and audit events
→ retire legacy beta auth only in a separate reviewed change
```

Rollback during observation disables `CLIENT_EMAIL_AUTH_ENABLED`, revokes affected Auth v1 sessions, and keeps the legacy beta path available. It must not drop Auth tables, rewrite roles, or reuse secrets between staging and production.

## Security impact

This change narrows Client authentication availability; it does not change role assignment, activation, status transitions, staff authorization, or deal business logic. UI visibility is not treated as the security boundary: every provider route repeats the server-only feature/config check. Missing provider configuration fails closed and no response exposes which secret or setting is absent.

## Repository verification

| Check                                          |                   Result |
| ---------------------------------------------- | -----------------------: |
| `npm run lint`                                 |                     PASS |
| `npm run typecheck`                            |                     PASS |
| `npm run build`                                |                     PASS |
| `npm run test:api`                             |             PASS — 48/48 |
| Auth v1 Playwright                             |             PASS — 10/10 |
| Full Playwright regression (`--timeout=60000`) |             PASS — 28/28 |
| Desktop/mobile `/login` screenshot review      |                     PASS |
| Focused provider/staff security review         |                     PASS |
| `npm audit --audit-level=high`                 | PASS — 0 vulnerabilities |
| `git diff --check`                             |                     PASS |

Non-blocking existing warnings remain: Next.js detects multiple lockfiles when inferring the workspace root, and the `middleware` filename convention is deprecated in favor of `proxy`.
