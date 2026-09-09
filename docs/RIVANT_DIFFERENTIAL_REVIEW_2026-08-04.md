# Rivant release-candidate differential review — 2026-08-04

## Executive summary

**Verdict:** approve for a release-candidate commit. No critical, high, or medium security finding was identified in the accumulated backend, API, authorization, database, or UI diff.

The reviewed change replaces client-supplied actor headers and legacy direct status mutation with signed beta sessions, role-specific server adapters, constrained RPCs, payload-aware idempotency, immutable pricing snapshots, canonical merchant payout, support blocking, and an atomic admin release flow. The principal residual risk is operational: live migrations and production deployment have not been performed and remain explicitly outside this commit-preparation task.

| Severity | Count |
|---|---:|
| Critical | 0 |
| High | 0 |
| Medium | 0 |
| Low | 0 |
| Informational / maintenance | 3 |

## Reviewed scope

- Git diff from `913f7a9 feat: add transactional Deal Flow v2 core` on `master`.
- Client, merchant, admin, and support HTTP routes and server-side adapters.
- Signed beta session creation and verification.
- Migrations `004`–`009`, seed changes, SQL regressions, API smoke tests, and Playwright suites.
- Client, merchant, admin, and support UI integration.
- Package, TypeScript, Playwright, documentation, and environment-example changes.

Generated output, ignored local environment files, dependency directories, Playwright artifacts, and local runtime data were excluded from the candidate commit.

## Trust boundaries and security invariants

### Signed beta identity

Entry points are the beta login route and `requireRole` in `lib/auth/require-role.ts:8`. Tokens are HMAC-SHA256 signed, have a bounded lifetime, use constant-time signature comparison, validate a strict payload shape, and map to fixed server-side role subjects (`lib/auth/beta-session-core.ts:1-102`). The server reads actor identity from the signed cookie; request body actor identifiers and legacy `x-rivant-*` headers are not authoritative.

**Invariants**

1. A missing, malformed, forged, or expired token cannot produce an actor.
2. A valid actor cannot cross a role boundary unless the adapter explicitly permits that role.
3. State-changing browser requests must pass same-origin validation.
4. Service-role credentials remain server-only and are never returned to the browser.

Failure behavior is fail-closed: missing/invalid sessions return 401, role mismatch returns 403, and missing server configuration returns 503.

### Deal creation and pricing

The client route accepts only client input and an idempotency key, derives actor identity from the signed session, and calls `createDealInDatabase` (`lib/api/deals.ts:301`). The database wrapper in migration `006` asserts the client actor, fingerprints the business payload, returns the original result for a same-key/same-payload retry, and rejects key reuse with a different payload.

Pricing is calculated in `deal_create_with_pricing_v1` in migration `005`. It selects a server-side tier, rejects invalid or stale Rapira quotes, calculates the client rate and split, stores the canonical merchant payout, and writes an immutable pricing snapshot. Table triggers reject snapshot update/delete, and frontend roles have no pricing-table access.

**Invariants**

1. The browser cannot choose Rapira rate, tier, percentages, USDT output, Rivant retention, or merchant payout.
2. A deal has one immutable pricing snapshot.
3. `USDT total = Rivant amount + canonical merchant payout` is database-constrained.
4. Payload-aware idempotency prevents both duplicate creation and ambiguous key reuse.

### Merchant payout

Merchant reads and mutations verify that the signed merchant is assigned to the deal. Payment details remain hidden before acceptance. Payout plans are limited to one, two, or three sequential parts; database validation requires the exact RUB total. Proof references use HTTPS and an exact configured hostname allowlist. Marking fiat sent is blocked until every canonical part is sent.

**Invariants**

1. A merchant cannot read or mutate another merchant's deal.
2. Client payment details are not disclosed before acceptance.
3. A locked payout plan cannot be silently reshaped.
4. Fiat cannot be marked sent without a complete canonical payout trail.

### Support and admin release

Support review and resolution accept admin/support actors where the contract allows them, but the release wrapper asserts the admin role only (`supabase/migrations/008_admin_support_api_v1.sql:217-248`). The authoritative release function in migration `009` again asserts an admin actor (`supabase/migrations/009_release_wallet_snapshot.sql:122-145`) and performs all checks inside one database transaction.

Before completion it locks the deal and payout rows; requires `usdt_release_pending`; requires client confirmation or a reasoned admin override; rejects open support; verifies the assigned/accepted merchant, a fully sent canonical payout plan, and an active verified wallet matching the deal network; rejects a reused network/TXID; and derives the release amount from the stored canonical payout. It then records wallet snapshot, TXID, event, audit entry, and terminal status atomically. Public, anon, and authenticated execution is revoked; only service role receives execute permission (`supabase/migrations/009_release_wallet_snapshot.sql:333-336`).

**Invariants**

1. Support cannot release USDT.
2. Release cannot occur before client confirmation unless an explicit admin override reason is stored.
3. An open support case blocks release.
4. The request cannot choose release amount or wallet address.
5. Completion, release facts, event, and audit trail are committed atomically.
6. A network/TXID pair cannot be reused.

## Functional walkthrough

1. Client logs in, creates an idempotent server-priced deal, reads only the owned deal, reports USDT, can open support, and confirms RUB only after `rub_sent`.
2. Admin confirms USDT, lists eligible merchants, and assigns one.
3. Assigned merchant accepts, reveals payment details, creates and locks a one/two/three-part plan, starts payout, attaches allowed proof references, and marks fiat sent.
4. Client confirmation transitions to `usdt_release_pending`, not `completed`.
5. Admin readiness is computed from database state. Admin submits only network, TXID, optional note, and idempotency key; the database resolves payout and wallet canonically.
6. Support can review and resolve cases but cannot perform release.
7. Client and merchant UIs display `completed` only after the atomic admin release.

## Blast radius

The authorization and release changes are high sensitivity but have a deliberately narrow caller surface:

- `authorizeBetaSessionCookie` / role enforcement: beta access plus four role adapters.
- `createDealInDatabase`: client create route and its smoke tests.
- admin release adapter: one admin HTTP route and admin smoke/staging tests.
- `deal_release_usdt`: admin wrapper, SQL regression suites, and staging flow.
- merchant/admin idempotency fingerprint helpers: contained within their respective migrations.

The deleted legacy admin status route previously allowed a broad direct status operation. Its replacement exposes only named, role-authorized actions and reduces privilege and state-transition surface.

## Migration and ACL review

- The ordered chain is unique and contiguous: `001` through `009`; `001` is unchanged.
- Migrations `004`–`009` contain no embedded credential material.
- Application RPCs revoke public/anon/authenticated execution and grant service-role execution according to the server-adapter model.
- Pricing snapshots are immutable and protected from frontend roles.
- Release wallets are protected from frontend roles; runtime service-role access is read-only.
- Migration `009` intentionally does not backfill wallets. Existing merchants remain release-blocked until a verified wallet is provisioned.
- Seed upserts use stable identities and were previously validated by repeated execution in disposable staging.

## Secret and remnant audit

No private key, JWT, Supabase service credential, database credential URL, bearer token, or common provider secret pattern was found in candidate files. Local `.env.local` is ignored and excluded. A credential-shaped beta example value in `.env.example` was cleared during this audit; it was absent from Git history and did not match the current ignored local value. If that old example was ever deployed elsewhere, rotate it as a precaution.

No requested foreign-project markers or payment-admin remnants were found. Mock/localStorage paths that remain are explicitly gated by development mock mode; beta mode has no silent fallback.

## Historical context

History inspection traced legacy `x-rivant-client-id` and `x-rivant-merchant-id` trust to earlier API commits and the broad admin status endpoint to the previous admin API implementation. The current diff removes these request-controlled identity and arbitrary-status paths from the active flow. No reverted security fix was identified.

## Informational maintenance items

1. Next.js reports workspace-root inference because an unrelated `package-lock.json` existed in an ancestor directory of the audited workspace. Do not delete that unrelated file; set an explicit project root in a later focused change if desired.
2. Next.js reports the legacy `middleware` convention as deprecated. A future `proxy` migration should be behavior-tested separately because it protects beta access.
3. Node reports module-type warnings while executing TypeScript smoke tests. Adding `"type": "module"` can affect package semantics and should be handled in a separate maintenance change.

These warnings do not weaken the reviewed authorization, transaction, or release invariants and are not release-candidate commit blockers.

## Validation basis

Before this Git-audit pass, a disposable PostgreSQL/PostgREST/Next environment successfully applied migrations `001`–`009`, ran six SQL suites with 111 guarded assertions, completed real cross-role HTTP flows including one/two/three-part payouts, support blocking, SLA, canonical release, and idempotent retries, and left the database event/audit trail consistent.

The release-candidate worktree then passed a fresh `npm ci`, lint, typecheck, production build, all 32 combined API smoke tests, the dedicated 10-test merchant and 13-test admin suites, all 18 Playwright UI scenarios, `npm audit` with zero reported vulnerabilities, and both worktree and cached-diff whitespace checks. The staged set contains 110 audited files (16,557 insertions and 3,035 deletions) with no unstaged tracked or untracked candidate file.

## Review methodology

The review used a risk-first differential approach: inventory and classification, history and intent recovery, trust-boundary tracing, function-level context for authentication/deal creation/release, caller blast-radius search, adversarial failure-path review, migration/ACL inspection, secret/remnant scanning, and test-to-invariant mapping. No application code or business logic was changed as part of this review; only the environment example was sanitized and this report was added.
