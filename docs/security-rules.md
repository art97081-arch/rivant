# Security Rules

These rules are mandatory for Rivant.

- The client's USDT must not be released to the merchant before the client confirms RUB receipt and the deal reaches `usdt_release_pending`.
- In the MVP, escrow may only be simulated with a mock flow.
- Client payment details are shown to the trader only after the trader accepts the deal.
- Client and trader are anonymized from each other.
- Telegram handles, phone numbers, email addresses, and direct contact details must not be shown.
- Chat must filter attempts to exchange direct contacts.
- Deal statuses must not be changed arbitrarily.
- Admin actions must be written to an audit log.
- Every exchange-rate change must be recorded.
- The rate cannot be changed after the request is fixed.
- Deal access is limited to deal participants and admins.
- A trader must not see other traders' private data.
- A client must not see Rivant's internal math or trader-side economics.
- All calculations for amount, rate, spread, commission, and Rivant hold are backend-side responsibilities.
- `usdt_amount`, `merchant_usdt_payout_amount`, and the derived Rivant retained amount are distinct values. Frontend input must never select or override the merchant payout amount.
- Client-facing creation input must never accept a Rapira rate/timestamp, pricing version, tier, economy split, client rate, USDT calculation, Rivant hold, or merchant payout.
- A future Pricing Engine adapter may accept only the requested RUB payout, payment details, and network. It must fetch Rapira server-side and call the service-role RPC.
- Pricing Engine Beta v1 must reject Rapira rates older than 60 seconds and quotes expire after 300 seconds.
- Rivant retains exactly 3.50% of calculated USDT. Merchant percent must not be deducted from USDT a second time.
- Every newly priced deal must have exactly one immutable pricing snapshot written atomically with the deal, payment details, public events, and restricted audit rows.
- Active pricing tier ranges must not overlap. Economics of a tier already referenced by a deal snapshot require a new version rather than an in-place edit.
- Fixed pricing columns on a snapshotted deal and the snapshot itself must reject updates and deletes.
- Internal snapshot and pricing audit fields must not be exposed through client-facing APIs.
- Frontend role checks are not a security boundary.

## Auth v1 invariants

- Registered Client access requires Telegram OIDC, Email OTP, or Phone OTP followed by mandatory Supabase TOTP/AAL2.
- Merchant, Support, and Admin registration is invite-only; the locked invite row is the only role source.
- Registration input must never select or override a closed role.
- Access-management mutations require an active Auth v1 Admin AAL2 session; legacy beta Admin sessions are insufficient.
- Admin self-activation is forbidden. The final active Admin cannot be suspended or deleted.
- Auth v1 roles are immutable. Existing Client, Merchant, Support, or Admin identities cannot consume another role's invite.
- Suspending an account revokes its active Rivant sessions immediately.
- Passwords, TOTP secrets, Supabase tokens, and Rivant session secrets must never appear in Admin access responses or audit metadata.

## Guest deal invariants

- A guest may create and operate only the single active deal bound to an opaque, random, HttpOnly recovery cookie.
- A deal UUID is not a bearer credential. The matching guest session cookie and backend ownership check are always required.
- Guest profiles have no `client_auth_states` row and cannot access AML, account, deal history, or registered Client APIs.
- Guest Telegram contact is encrypted with AES-256-GCM before database storage. It is never returned through Client or Merchant APIs.
- Only an active Auth v1 Admin or Support AAL2 session may reveal a guest contact; every reveal is audit logged without the plaintext contact.
- Guest and registered deals use the same server-side Pricing Engine calculation. Access mode must not alter rate, spread, commission, Rivant hold, or merchant payout.
- Anonymous Supabase access and guest deals are separate fail-closed flags. Browser code never receives or persists the anonymous Supabase session.
- A public pricing preview accepts only RUB amount, fetches Rapira server-side, and reads active Pricing Engine configuration through the service role. Browser input cannot provide rate, tier, percentages, spread, commission, hold, or merchant payout. Preview values are indicative and never mutate or reserve a deal quote.
- Pricing refresh may retain a visibly marked last verified quote during a provider outage, but must never fabricate a movement, apply a synthetic `0.1` fallback, or present an unverified rate as live.

## Deal-flow v2 invariants

- Client reporting USDT sent is not proof that Rivant received it. Only admin/system verification may move `client_reported_usdt_sent` to `usdt_received`.
- Merchant assignment may occur only after `usdt_received`; acceptance may be performed only by the assigned merchant.
- `payout_due_at` is backend-set to `merchant_accepted_at + 30 minutes`. An SLA event never authorizes an automatic release or cancellation.
- Merchant may enter `rub_sent` only when its locked payout plan is `fully_sent`, the exact expected one-to-three parts exist, and every required part has `sent_at`.
- Client may confirm RUB only from `rub_sent`. Confirmation moves to `usdt_release_pending`, not directly to `completed`.
- Admin may release USDT only from `usdt_release_pending`, with release TXID, network, positive canonical `merchant_usdt_payout_amount`, timestamp, event, and audit action recorded atomically.
- Release must fail when `merchant_usdt_payout_amount` is null, zero, or greater than `usdt_amount`. Legacy rows are not backfilled from percentages or income fields because no approved conversion formula exists.
- `usdt_release_amount` must be copied from `merchant_usdt_payout_amount`, never from request input or unconditionally from `usdt_amount`. Restricted release audit metadata records the client amount, merchant payout, Rivant retained amount, network, and TXID.
- Release requires exactly one active, verified `merchant_release_wallets` record owned by the assigned merchant for the deal network. Missing, mismatched, inactive, ambiguous, or unverified wallets fail closed.
- Merchant wallet address and release amount are backend-controlled. The release request accepts neither an address nor an amount.
- Release atomically stores the canonical wallet ID, full address, source, and verification timestamp on the deal and in restricted audit metadata. Public/client/support responses must not expose this address.
- Any support case in `open` or `in_review` blocks release. Case resolution and the resulting deal transition must be one authorized transaction.
- Support may resolve a review but cannot perform the admin-only USDT release.
- Merchant confirmation that USDT was received is optional in beta and cannot gate or reverse `completed`.
- `completed`, `cancelled`, and `expired` are terminal v2 statuses. Same-status requests require explicit idempotency handling and are not transitions.

The TypeScript matrix is a shared contract, not a security boundary. Backend/RPC must lock the current deal row, reload related plan/parts/cases, validate actor and transition, write timestamps/state, append the event and audit row, and commit atomically. Direct arbitrary status updates must not be available to client or merchant roles.

## Payout proof and support evidence

- `proof_reference` is allowed during beta when upload is unavailable.
- `proof_status = file_uploaded` must never be accepted without a non-empty `proof_url`.
- Backend must validate proof/evidence URL schemes and allowed storage hosts, cap item count and payload size, and never fetch arbitrary user URLs server-side.
- Future uploads require server-side MIME/content validation, size limits, generated object names, private storage, authorized download, and malware scanning where appropriate.
- Proofs, payment details, support evidence, TXIDs, and audit metadata are sensitive and must not be exposed across deals.

## RLS and authorization draft

Migration 002 enables RLS on new tables but intentionally adds no policies. This fails closed for direct application access until policies are reviewed.

### Client

May read its own deal, events, payout parts, and support cases. May report its own transfer, confirm RUB only at the allowed state, and open a case through guarded backend operations.

Cannot assign merchants, confirm Rivant USDT receipt, modify payout plans/parts, resolve cases, or release USDT.

### Merchant

May read only assigned deals, see payment details only after acceptance, and manage only the plan/parts for a deal assigned to that merchant through guarded backend operations.

Cannot read other merchants' deals, change client confirmation, resolve its own support review unilaterally, or release USDT.

### Admin and support

May inspect payout parts/proofs and manage support cases. Admin may confirm incoming USDT, assign a merchant, and record release. Support access and every manual status decision must be audited. Only admin may perform `release_usdt`.

### Audit requirements

Every report/confirmation, assignment/acceptance, payout plan/part mutation, fiat-send mark, support open/resolve, blocked transition, release, and completion must include actor, deal, prior/new state where relevant, timestamp, and bounded structured metadata. Audit rows must not contain secrets or unnecessary full payment details.

## Rollout boundary

Migration 002 prepares schema and vocabularies only. Current API/UI v0 still uses legacy completion semantics and must not be treated as a production v2 enforcement layer. Before live rollout, implement canonical API/RPC transitions, RLS policies, runtime input validation, atomic event/audit writes, idempotency, and legacy backfill verification.

Security-sensitive changes require a security review before completion.
