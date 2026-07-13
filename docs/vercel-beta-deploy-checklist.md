# Vercel Closed Beta Deploy Checklist

This checklist prepares Rivant for a closed beta deployment without claiming production authentication, authorization, payment rails, or escrow.

## 1. Pre-deploy repository checks

- [ ] Confirm the working tree contains only intended changes: `git status --short`.
- [ ] Review recent commits: `git log --oneline -8`.
- [ ] Confirm `.env.local` is ignored and untracked.
- [ ] Confirm no secret values are present in tracked files or commit history.
- [ ] Run `npm run lint`.
- [ ] Run `npm run typecheck`.
- [ ] Run `npm run build`.
- [ ] Review the closed beta gate changes before committing.

## 2. Create the GitHub remote and push master

- [ ] Create a private GitHub repository for Rivant.
- [ ] Add it as the repository remote:

  ```bash
  git remote add origin <private-github-repository-url>
  git remote -v
  ```

- [ ] Commit only reviewed application and documentation files. Never add `.env.local`.
- [ ] Push the current `master` branch:

  ```bash
  git push -u origin master
  ```

- [ ] Confirm the GitHub repository does not contain `.env.local`, Supabase keys, or the beta access code.

## 3. Connect the Vercel project

- [ ] In Vercel, create a new project from the private GitHub repository.
- [ ] Select the Next.js framework preset.
- [ ] Keep the repository root as the project root.
- [ ] Use the default Next.js build command (`npm run build`).
- [ ] Restrict GitHub and Vercel project access to the beta team.

## 4. Configure Vercel environment variables

Configure these variables in Vercel. Do not paste their values into GitHub issues, logs, screenshots, or documentation.

| Variable | Value or source | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_NAME` | `Rivant` | Browser-visible |
| `NEXT_PUBLIC_APP_MODE` | `mock` | Browser-visible |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Browser-visible |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | Browser-visible |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | Server-only secret |
| `BETA_ACCESS_CODE` | Strong shared beta access code | Server-only secret |

- [ ] Add all six variables to the Vercel Production environment.
- [ ] Add them to Preview only if preview deployments must use the live beta backend.
- [ ] Do not prefix `SUPABASE_SERVICE_ROLE_KEY` or `BETA_ACCESS_CODE` with `NEXT_PUBLIC_`.
- [ ] Confirm the service role value is stored as a sensitive server-side Vercel variable.
- [ ] Use a strong, unique beta code that is not reused for any other system.
- [ ] Redeploy after adding or changing environment variables.

The gate is fail-closed: if `BETA_ACCESS_CODE` is absent or empty, protected UI and API routes remain blocked and the access endpoint returns `503`.

## 5. Deploy

- [ ] Trigger the production deployment from `master`.
- [ ] Confirm the build completes successfully.
- [ ] Record the production URL as `BASE_URL` for smoke checks.
- [ ] Check Vercel function logs for errors without printing request cookies, access codes, payment details, or Supabase secrets.

## 6. Immediate post-deploy checks

- [ ] `GET $BASE_URL/api/health` returns HTTP `200` without beta access.
- [ ] `GET $BASE_URL/` without a beta cookie redirects to `/beta-access`.
- [ ] An incorrect beta code shows an error and does not grant access.
- [ ] The correct beta code grants access and opens `/`.
- [ ] The browser receives an `HttpOnly`, `Secure`, `SameSite=Lax` cookie named `rivant_beta_access`.
- [ ] `GET $BASE_URL/api/admin/deals` without the beta cookie returns HTTP `401`.
- [ ] `GET $BASE_URL/api/merchant/deals` without the beta cookie returns HTTP `401`.
- [ ] `GET $BASE_URL/api/deals/<deal-id>` without the beta cookie returns HTTP `401`.
- [ ] `/admin` and `/merchant` redirect unauthenticated beta visitors to `/beta-access`.

## 7. Full Vercel backend-flow

Complete the live DB flow from `docs/beta-smoke-checklist.md` against the Vercel production URL. Requests to protected APIs must include a valid `rivant_beta_access` cookie.

- [ ] Authenticate through `POST /api/beta-access` and store the cookie in a temporary cookie jar.
- [ ] Create a deal through `POST /api/deals`.
- [ ] Read the created client deal.
- [ ] Confirm the admin deal list contains the deal.
- [ ] Confirm USDT receipt as admin.
- [ ] Assign the seeded beta merchant.
- [ ] Confirm the merchant sees the assigned deal.
- [ ] Accept the deal as merchant.
- [ ] Confirm full payment details are revealed only after merchant acceptance.
- [ ] Mark RUB as paid by the merchant.
- [ ] Confirm RUB receipt as the client.
- [ ] Confirm the final deal status is `completed`.
- [ ] Delete the temporary local cookie jar after verification.

Do not print the beta code, cookie value, service role key, or full payment details in CI output or shared logs.

## 8. Supabase verification

Using the completed Vercel smoke deal ID, verify the target Supabase project:

- [ ] `deals` contains the deal with status `completed` and all lifecycle timestamps.
- [ ] `payment_details` contains one row for the deal and `revealed_to_merchant_at` is set only after acceptance.
- [ ] `deal_events` contains creation, rate fixation, admin confirmation, assignment, acceptance, RUB sent, and client confirmation events.
- [ ] `audit_logs` contains the critical admin, merchant, payment reveal, and client confirmation actions.
- [ ] Client-facing responses do not expose Rivant or merchant internal economics.

## 9. Closed beta risks accepted for this deploy

- The beta access code is shared and is not user authentication or RBAC.
- Client and merchant identities still use temporary header-based beta IDs.
- Admin endpoints have no independent admin identity after the shared beta gate.
- Server API routes use the Supabase service role and bypass RLS; route coverage is therefore a critical security boundary.
- The beta access endpoint has no application-level rate limiting; configure Vercel Firewall or rate limiting before distributing the code broadly.
- Anyone with the shared code or a copied valid cookie can enter the beta until the code is rotated or the cookie expires.
- The beta cookie lasts seven days. Rotating `BETA_ACCESS_CODE` invalidates existing cookies.
- The application remains an MVP with mock mode and without real escrow, KYC, payment rails, or production authorization.
- Next.js currently supports `middleware.ts` but reports that the convention is deprecated in favor of `proxy.ts`.

## 10. After-deploy actions

- [ ] Share the beta URL and access code through separate approved private channels.
- [ ] Monitor Vercel errors, Supabase usage, failed beta access attempts, and unexpected API traffic.
- [ ] Keep the beta audience small until real authentication, RBAC, RLS policies, and rate limiting are implemented.
- [ ] Rotate `BETA_ACCESS_CODE` immediately if it is exposed.
- [ ] Rotate `SUPABASE_SERVICE_ROLE_KEY` immediately if it is exposed and redeploy with the new value.
- [ ] Re-run the health, gate, API denial, full deal-flow, event, and audit checks after every deployment that touches routing, middleware, API, schema, or environment configuration.
