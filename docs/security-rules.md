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
- Frontend role checks are not a security boundary.

## Deal-flow v2 invariants

- Client reporting USDT sent is not proof that Rivant received it. Only admin/system verification may move `client_reported_usdt_sent` to `usdt_received`.
- Merchant assignment may occur only after `usdt_received`; acceptance may be performed only by the assigned merchant.
- `payout_due_at` is backend-set to `merchant_accepted_at + 30 minutes`. An SLA event never authorizes an automatic release or cancellation.
- Merchant may enter `rub_sent` only when its locked payout plan is `fully_sent`, the exact expected one-to-three parts exist, and every required part has `sent_at`.
- Client may confirm RUB only from `rub_sent`. Confirmation moves to `usdt_release_pending`, not directly to `completed`.
- Admin may release USDT only from `usdt_release_pending`, with release TXID, network, positive amount, timestamp, event, and audit action recorded atomically.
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
