# Deal Flow v2

## Core custody rule

`client USDT -> Rivant reserve -> merchant RUB payout -> client RUB confirmation -> admin USDT release`

USDT must never be released to the merchant before the client confirms receipt of RUB. In beta, release is a manual admin action. Merchant confirmation of USDT receipt is an optional event and is not a prerequisite for completion.

## Canonical USDT economics

- `usdt_amount` is the client USDT amount received or expected by Rivant.
- `merchant_usdt_payout_amount` is the server-defined canonical USDT amount payable to the merchant.
- `Rivant retained amount` is `usdt_amount - merchant_usdt_payout_amount`; it is derived with PostgreSQL `numeric` during release and recorded in the restricted audit payload.

These values are not interchangeable. The merchant payout amount is fixed by trusted server-side deal creation/economics logic and is never accepted by the release request. Migration 004 intentionally leaves legacy rows `NULL`; such a deal cannot be released until a future audited server-side reconciliation action explicitly confirms its economics.

Migration 005 supplies a closed service-role creation RPC for the approved
`beta_v1` model. The trusted adapter supplies only the requested RUB payout and
a fresh server-fetched Rapira rate. SQL selects one of five RUB tiers, derives
the client bonus and USDT amount, retains exactly 3.50% for Rivant, and sets the
merchant payout to the remaining USDT. Merchant percent is not subtracted from
USDT again.

Deal, payment details, public events, restricted audit rows, and the
one-to-one `deal_pricing_snapshots` record are written atomically. Snapshot and
mirrored deal economics are immutable. Public API v0 is deliberately not wired
to this RPC in Task 005.

## Canonical flow

1. A deal starts in `waiting_for_usdt`.
2. The client reports the transfer: `client_reported_usdt_sent`.
3. Admin/system verifies Rivant received USDT: `usdt_received`.
4. Admin/dispatch assigns the merchant: `executor_assigned`.
5. The assigned merchant accepts: `executor_accepted`.
6. The merchant locks a payout plan with one, two, or three parts and starts payout: `rub_payout_in_progress`.
7. Every payout part is marked sent and the plan becomes `fully_sent`; only then may the merchant mark fiat sent: `rub_sent`.
8. The client confirms RUB receipt: `usdt_release_pending`.
9. If no support case is open or in review, admin verifies the assigned merchant's active network-matched wallet, manually sends exactly `merchant_usdt_payout_amount`, records the backend-selected wallet snapshot, TXID/network/the actual released amount, writes `admin_released_usdt`, and completes the deal: `completed`.

`executor_confirmed_usdt_received` may be written later without changing the completed state.

## Canonical statuses

- `waiting_for_usdt`
- `client_reported_usdt_sent`
- `usdt_received`
- `executor_assigned`
- `executor_accepted`
- `rub_payout_in_progress`
- `rub_sent`
- `usdt_release_pending`
- `support_review`
- `completed`
- `cancelled`
- `expired`

Not every event is a deal status. `payout_part_sent`, `payout_proof_added`, and `sla_overdue` remain timeline/audit facts.

## Roles

- `client`: reports the USDT transfer, reads payout progress, confirms RUB only from `rub_sent`, and opens support cases.
- `merchant`: accepts only assigned deals, creates and completes its payout plan, and marks fiat sent only after all plan parts are sent.
- `admin`: verifies incoming USDT, assigns a merchant, records manual USDT release, and performs audited manual control.
- `support`: reviews evidence and moves a deal only along the support resolution paths; support cannot release USDT.
- `system`: may expire an unfunded deal, assist dispatch, and emit SLA events, but cannot infer client RUB receipt.

Frontend controls are UX only. Actor identity, assignment, resource ownership, transition guards, and audit writes must be enforced atomically by backend code or a controlled RPC.

## Transition matrix

| From                        | To                          | Actor                | Required backend guards                                               |
| --------------------------- | --------------------------- | -------------------- | --------------------------------------------------------------------- |
| `waiting_for_usdt`          | `client_reported_usdt_sent` | client               | caller owns deal                                                      |
| `waiting_for_usdt`          | `cancelled`                 | client/admin/support | cancellation policy                                                   |
| `waiting_for_usdt`          | `expired`                   | system               | expiry reached; no confirmed funds                                    |
| `client_reported_usdt_sent` | `usdt_received`             | admin/system         | incoming transfer verified                                            |
| `client_reported_usdt_sent` | `support_review`            | admin/support        | support case/review created                                           |
| `client_reported_usdt_sent` | `cancelled`                 | admin/support        | funds reconciliation completed                                        |
| `usdt_received`             | `executor_assigned`         | admin/system         | eligible merchant and limits verified                                 |
| `usdt_received`             | `support_review`            | admin/support        | case/review created                                                   |
| `executor_assigned`         | `executor_accepted`         | assigned merchant    | caller matches `merchant_id`                                          |
| `executor_assigned`         | `support_review`            | admin/support        | case/review created                                                   |
| `executor_accepted`         | `rub_payout_in_progress`    | assigned merchant    | locked valid payout plan exists                                       |
| `executor_accepted`         | `support_review`            | admin/support        | case/review created                                                   |
| `rub_payout_in_progress`    | `rub_sent`                  | assigned merchant    | plan is `fully_sent`; every required part has `sent_at`               |
| `rub_payout_in_progress`    | `support_review`            | client/admin/support | case/review created                                                   |
| `rub_sent`                  | `usdt_release_pending`      | client               | caller owns deal; client confirms RUB                                 |
| `rub_sent`                  | `support_review`            | client/admin/support | case/review created                                                   |
| `usdt_release_pending`      | `completed`                 | admin                | no open/in-review case; active verified assigned-merchant wallet matches deal network; TXID/canonical amount present; wallet snapshot and release recorded |
| `usdt_release_pending`      | `support_review`            | admin/support        | release is blocked while reviewed                                     |
| `support_review`            | `rub_payout_in_progress`    | admin/support        | resolution requires payout continuation                               |
| `support_review`            | `rub_sent`                  | admin/support        | evidence confirms all fiat sent                                       |
| `support_review`            | `usdt_release_pending`      | admin/support        | evidence confirms client received RUB; no blocking case remains       |
| `support_review`            | `cancelled`                 | admin/support        | audited resolution and funds disposition recorded                     |

`completed`, `cancelled`, and `expired` are terminal in v2. Same-status updates are not transitions; idempotency must be handled separately.

The code source of truth for this matrix is `dealTransitionMatrixV2` in `lib/deal-status.ts`. It does not replace transactional backend guards.

## Payout plans and parts

Each deal has at most one `deal_payout_plans` row. `parts_count` is limited to 1, 2, or 3. A plan starts as `draft`, becomes immutable for payout when `locked`, becomes `fully_sent` after all required parts are sent, or is `cancelled` before completion.

Each `deal_payout_parts` row has a sequence number from 1 to 3, positive RUB amount, payout method, and optional proof. Beta may use `proof_reference` without a file. `proof_status = file_uploaded` is valid only when `proof_url` is non-empty. The database deliberately does not use a CHECK constraint to compare the sum of parts to the plan total; backend/RPC must validate the count, sequence set, sum, ownership, and locked-state immutability in one transaction.

## SLA

The payout deadline is 30 minutes after merchant acceptance:

`payout_due_at = merchant_accepted_at + interval '30 minutes'`

Migration 002 adds the field but does not calculate it. The backend will set it during acceptance. Passing the deadline emits `sla_overdue`; it does not create a new deal status or authorize a release/cancellation by itself.

## Support cases

A case records opener, reason, comment, evidence references, status, and resolution. Reasons are `payment_delayed`, `partial_payment`, `payment_not_found`, `wrong_amount`, or `other`; statuses are `open`, `in_review`, `resolved`, or `rejected`.

An `open` or `in_review` case blocks USDT release. Opening/reviewing a case moves the deal to `support_review` through an authorized backend operation and writes event and audit records. Resolving a case and changing the deal status must be atomic.

## Events and audit

Every successful status change must update `updated_at`, append a `deal_events` row, add a system Deal Room message when the UI is connected, and write an `audit_logs` row for every critical client, merchant, admin, support, or system action. Blocked attempts should be audited without changing state.

The v2 events and audit action vocabularies are defined in migration 002 and `lib/types.ts` / `lib/deal-audit.ts`.

## Legacy status mapping

Migration 002 keeps existing values valid and does not rewrite rows. Mapping is explicit and must be applied only after inspecting timestamps/events:

| Legacy value                                                              | Canonical value             | Migration note                                             |
| ------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------- |
| `rate_locked`                                                             | `waiting_for_usdt`          | rate remains fixed; preserve the rate event                |
| `dispatching_executor`                                                    | `usdt_received`             | verify `usdt_received_at` before converting, then dispatch |
| `waiting_client_confirmation`                                             | `rub_sent`                  | both mean RUB was sent and client confirmation is pending  |
| `dispute_opened`                                                          | `support_review`            | create/link a support case before conversion               |
| `created`                                                                 | `waiting_for_usdt`          | historical docs/UI only                                    |
| `trader_selected` / `waiting_for_trader_acceptance` / `merchant_assigned` | `executor_assigned`         | preserve assigned merchant                                 |
| `waiting_for_client_transfer`                                             | `waiting_for_usdt`          | historical docs/UI only                                    |
| `client_marked_paid` / `trader_confirming_payment`                        | `client_reported_usdt_sent` | do not infer Rivant receipt                                |
| `merchant_accepted`                                                       | `executor_accepted`         | status-name mapping only; event/action values remain valid |

The current API/UI v0 uses `DealStatus` and legacy actions. Migration 002 only prepares storage and v2 contracts; do not deploy it as a production flow until APIs use the v2 matrix and transactional guards.
