# Rivant Database Schema Draft

This document describes the migration chain through
`supabase/migrations/013_guest_deal_atomic_create.sql`, including Deal Flow
v2, canonical merchant payout, Pricing Engine v1, Auth v1, Client phone identity,
and atomic guest deal creation and recovery.

The migrations are drafts for the beta backend data model. Do not apply them
automatically to a live Supabase project. Production rollout still requires a
backup, dry run, RLS policies, authenticated API identities, audit review, and
a rollback plan.

## Scope

The schema supports the beta flow:

1. Client creates a deal.
2. Deal is saved in the database.
3. Admin sees the deal.
4. Client reports USDT sent; admin/system separately confirms Rivant received it.
5. Admin or dispatch assigns a merchant.
6. Merchant accepts and gets access to payment details.
7. Merchant locks a one-to-three-part RUB payout plan and sends every part.
8. Client confirms RUB receipt.
9. Admin manually releases USDT and records TXID, network, and amount.
10. Deal completes; merchant USDT confirmation is optional in beta.
11. Events and audit logs record every critical action.

Migration 005 defines the closed service-role Pricing Engine Beta v1 contract.
Migrations 010-012 add closed Auth v1 identities and a server-only guest session
adapter without changing Pricing Engine economics. Migration 013 makes guest
creation and session binding one transaction and revokes the old post-create
attachment RPC. Real database/provider validation and production rollout remain
separate controlled work.

## Status Vocabulary

The SQL uses `text` columns with `check` constraints instead of Postgres enums. This keeps the draft easier to change before beta.

Migration 002 extends `deals.status`, `deal_events.previous_status`, and `deal_events.new_status` with the canonical v2 vocabulary:

```txt
waiting_for_usdt
client_reported_usdt_sent
usdt_received
executor_assigned
executor_accepted
rub_payout_in_progress
rub_sent
usdt_release_pending
support_review
completed
cancelled
expired
```

Existing 001 rows remain valid. The compatibility-only stored values are:

```txt
rate_locked
dispatching_executor
waiting_client_confirmation
dispute_opened
```

Historical docs/UI names that were never part of migration 001 are mapped in `docs/deal-flow.md` and `legacyDealStatusMapping`; they are not added as new persisted values. Migration 002 does not rewrite existing rows. The canonical code source is `dealTransitionMatrixV2`; current `DealStatus` remains the API/UI v0 compatibility type until the API phase.

## Current model audit (before v2 integration)

- TypeScript and migration 001 share the same 14 stored statuses, including legacy `rate_locked`, `dispatching_executor`, `waiting_client_confirmation`, and `dispute_opened`.
- The previous `docs/deal-flow.md` used a third vocabulary (`created`, `trader_selected`, `client_marked_paid`, and others) that was not accepted by SQL.
- Client UI, merchant UI, admin UI, mock data/store, and API v0 all use `DealStatus`; migration 002 therefore keeps every 001 value valid and introduces a separate `DealLifecycleStatus`/v2 matrix without changing those consumers.
- API v0 creates `waiting_for_usdt`, but client confirmation currently writes `completed` directly from `rub_sent`/`waiting_client_confirmation`. That is incompatible with v2 manual USDT release.
- The v1 transition table allows a client report to become `usdt_received`, permits assignment/acceptance ordering that can precede verified receipt, and allows admin completion from multiple states. Those paths are compatibility-only and must not enforce v2 production writes.
- Merchant API v0 can mark `rub_sent` without a payout plan. Migration 002 adds the plan/part model, but the cross-row guard belongs to the next transactional API/RPC phase.
- `deal_create_priced_v1` writes a priced deal atomically, but public deal
  creation remains API v0 and does not call it. All API v0 creation/status paths
  must migrate to authenticated controlled RPC adapters later.
- Migration 001 RLS is enabled without policies. The service-role helpers bypass RLS, so route-level actor/resource authorization remains mandatory until narrow policies/RPCs are implemented.

These findings are documented rather than fixed in API/UI because this task is limited to schema, contracts, transition design, and documentation.

## Security Notes

RLS is enabled on every table in the draft migration, but no policies are defined yet. This means the schema is intentionally not ready for application traffic until backend access policies are designed.

Security-sensitive requirements:

- `payment_details` contains client payout details and must only be revealed to the accepted merchant after acceptance.
- Direct client and merchant identities must stay anonymized from each other.
- Client payment details, phone numbers, account numbers, chat bodies, audit metadata, AML results, and IP/user-agent values are sensitive.
- Role checks must be enforced by backend policies and server code, not by frontend UI state.
- The approved economics can be calculated by the service-role Pricing Engine
  v1 RPC. Public API v0 must not be treated as that adapter.
- A future adapter may accept only requested RUB, payment details, and network;
  Rapira and all pricing/economic fields are server-controlled.
- `deal_pricing_snapshots` and the mirrored fixed deal economics are immutable;
  internal snapshot fields must not be exposed to clients.
- Rate fixation and any later exception must be written to `deal_events` and `audit_logs`.
- Admin-critical and merchant-critical actions must be auditable.
- An open or in-review support case blocks USDT release.
- `completed` in v2 means admin recorded the USDT release, not merely that the client confirmed RUB.
- TypeScript types and frontend state are not validation or authorization boundaries.

## Tables

### profiles

Purpose: canonical user profile linked to Supabase Auth.

Fields:

| Column         | Type          | Required | Notes                                    |
| -------------- | ------------- | -------- | ---------------------------------------- |
| `id`           | `uuid`        | yes      | Primary key, references `auth.users(id)` |
| `role`         | `text`        | yes      | `client`, `merchant`, `admin`, `support` |
| `display_name` | `text`        | no       | Internal or masked display name          |
| `status`       | `text`        | yes      | `active`, `paused`, `blocked`            |
| `created_at`   | `timestamptz` | yes      | Defaults to `now()`                      |
| `updated_at`   | `timestamptz` | yes      | Maintained by trigger                    |
| `metadata`     | `jsonb`       | yes      | Extension field                          |

Relationships:

- One profile can own one `merchant_profiles` row if role is merchant.
- One profile can create many `deals` as `client_id`.
- One profile can be assigned many `deals` as `merchant_id`.
- One profile can author `deal_events`, `deal_messages`, `audit_logs`, and `aml_checks`.

Indexes:

- `profiles_role_idx`
- `profiles_status_idx`

### merchant_profiles

Purpose: merchant operational profile for dispatch, availability, performance, and limits.

Fields:

| Column               | Type            | Required | Notes                                         |
| -------------------- | --------------- | -------- | --------------------------------------------- |
| `id`                 | `uuid`          | yes      | Primary key                                   |
| `merchant_id`        | `uuid`          | yes      | Unique FK to `profiles(id)`                   |
| `public_code`        | `text`          | yes      | Anonymized merchant code                      |
| `status`             | `text`          | yes      | `active`, `paused`, `blocked`, `under_review` |
| `tier`               | `text`          | yes      | `standard`, `verified`, `pro`                 |
| `is_online`          | `boolean`       | yes      | Dispatch input                                |
| `reserve_rub`        | `numeric(18,2)` | yes      | Backend-maintained                            |
| `daily_limit_rub`    | `numeric(18,2)` | no       | Backend-enforced                              |
| `available_rub`      | `numeric(18,2)` | no       | Backend-enforced                              |
| `avg_payout_minutes` | `integer`       | no       | Dispatch input                                |
| `completed_deals`    | `integer`       | yes      | Non-negative                                  |
| `success_rate`       | `numeric(5,2)`  | no       | 0 to 100                                      |
| `dispute_rate`       | `numeric(5,2)`  | no       | 0 to 100                                      |
| `created_at`         | `timestamptz`   | yes      | Defaults to `now()`                           |
| `updated_at`         | `timestamptz`   | yes      | Maintained by trigger                         |
| `metadata`           | `jsonb`         | yes      | Extension field                               |

Relationships:

- Belongs to `profiles`.
- Complements `merchant_methods`.

Indexes:

- `merchant_profiles_status_idx`
- `merchant_profiles_online_idx`

### merchant_methods

Purpose: payout methods and limits offered by a merchant. A merchant can have multiple active or inactive methods.

Fields:

| Column            | Type            | Required | Notes                                      |
| ----------------- | --------------- | -------- | ------------------------------------------ |
| `id`              | `uuid`          | yes      | Primary key                                |
| `merchant_id`     | `uuid`          | yes      | FK to `profiles(id)`                       |
| `method_type`     | `text`          | yes      | `bank`, `sbp`, `card`                      |
| `bank_name`       | `text`          | no       | Bank or rail name                          |
| `display_name`    | `text`          | yes      | Merchant-facing label                      |
| `is_active`       | `boolean`       | yes      | Dispatch eligibility input                 |
| `min_rub`         | `numeric(18,2)` | yes      | Non-negative                               |
| `max_rub`         | `numeric(18,2)` | yes      | Must be greater than or equal to `min_rub` |
| `daily_limit_rub` | `numeric(18,2)` | no       | Backend-enforced                           |
| `available_rub`   | `numeric(18,2)` | no       | Backend-enforced                           |
| `metadata`        | `jsonb`         | yes      | Extension field                            |
| `created_at`      | `timestamptz`   | yes      | Defaults to `now()`                        |
| `updated_at`      | `timestamptz`   | yes      | Maintained by trigger                      |

Relationships:

- Belongs to `profiles`.
- Can be referenced by `deals.payment_method_id`.

Indexes:

- `merchant_methods_merchant_id_idx`
- `merchant_methods_type_idx`
- `merchant_methods_active_idx`

### merchant_release_wallets

Purpose: backend-controlled, network-specific USDT destinations used only for merchant release.

| Column                        | Type                   | Required         | Notes                                                       |
| ----------------------------- | ---------------------- | ---------------- | ----------------------------------------------------------- |
| `id`                          | `uuid`                 | yes              | Primary key                                                 |
| `merchant_id`                 | `uuid`                 | yes              | Assigned merchant profile owner                             |
| `network`                     | `text`                 | yes              | `TRC20`, `ERC20`, or `BEP20`                                |
| `address`                     | `text`                 | yes              | Full validated network address; identity is immutable       |
| `is_active`                   | `boolean`              | yes              | Must be true for release                                    |
| `verification_status`         | `text`                 | yes              | `pending`, `verified`, or `rejected`                        |
| `verified_at` / `verified_by` | `timestamptz` / `uuid` | verified wallets | Verification evidence                                       |
| `source`                      | `text`                 | yes              | Fixed to `merchant_profile` in v1                           |
| `metadata`                    | `jsonb`                | yes              | Internal extension data; never returned by Admin read-model |

A partial unique index permits only one active verified wallet per merchant and network. Address identity cannot be edited; rotation creates a new row and deactivates the old one. RLS has no frontend policies. Only the service-role Admin adapter may read the bounded safe projection.

### deals

Purpose: source of truth for exchange requests and lifecycle state.

Fields:

| Column                            | Type            | Required | Notes                                                               |
| --------------------------------- | --------------- | -------- | ------------------------------------------------------------------- |
| `id`                              | `uuid`          | yes      | Primary key                                                         |
| `client_id`                       | `uuid`          | yes      | FK to client `profiles(id)`                                         |
| `merchant_id`                     | `uuid`          | no       | FK to assigned merchant `profiles(id)`                              |
| `status`                          | `text`          | yes      | See status vocabulary                                               |
| `usdt_amount`                     | `numeric(20,8)` | yes      | Backend-calculated/stored                                           |
| `merchant_usdt_payout_amount`     | `numeric(18,8)` | no       | Canonical server-defined merchant USDT payout; required for release |
| `rub_amount`                      | `numeric(18,2)` | yes      | Backend-calculated/stored                                           |
| `rate`                            | `numeric(18,8)` | yes      | Fixed backend-provided client rate                                  |
| `rivant_percent`                  | `numeric(7,4)`  | yes      | Internal economics                                                  |
| `merchant_percent`                | `numeric(7,4)`  | yes      | Internal economics                                                  |
| `rivant_income`                   | `numeric(18,2)` | yes      | Internal economics                                                  |
| `merchant_income`                 | `numeric(18,2)` | yes      | Internal economics                                                  |
| `payment_method_id`               | `uuid`          | no       | FK to selected merchant method                                      |
| `network`                         | `text`          | yes      | Default `TRC20`; draft also allows `ERC20`, `BEP20`                 |
| `tx_hash`                         | `text`          | no       | Blockchain transaction hash when known                              |
| `created_at`                      | `timestamptz`   | yes      | Defaults to `now()`                                                 |
| `updated_at`                      | `timestamptz`   | yes      | Maintained by trigger                                               |
| `expires_at`                      | `timestamptz`   | no       | Deal expiry                                                         |
| `completed_at`                    | `timestamptz`   | no       | Required when status is `completed`                                 |
| `usdt_received_at`                | `timestamptz`   | no       | Admin/system confirmation time                                      |
| `merchant_assigned_at`            | `timestamptz`   | no       | Dispatch/admin assignment time                                      |
| `merchant_accepted_at`            | `timestamptz`   | no       | Merchant acceptance time                                            |
| `rub_sent_at`                     | `timestamptz`   | no       | Merchant RUB sent time                                              |
| `client_confirmed_at`             | `timestamptz`   | no       | Client confirmation time                                            |
| `cancelled_at`                    | `timestamptz`   | no       | Required when status is `cancelled`                                 |
| `dispute_opened_at`               | `timestamptz`   | no       | Required when status is `dispute_opened`                            |
| `client_reported_usdt_at`         | `timestamptz`   | no       | Client report time; not proof Rivant received funds                 |
| `payout_started_at`               | `timestamptz`   | no       | Merchant payout start time                                          |
| `payout_due_at`                   | `timestamptz`   | no       | Backend sets acceptance time + 30 minutes                           |
| `fiat_marked_sent_at`             | `timestamptz`   | no       | Set only after payout plan is fully sent                            |
| `client_confirmed_rub_at`         | `timestamptz`   | no       | Client v2 RUB confirmation time                                     |
| `usdt_release_ready_at`           | `timestamptz`   | no       | Time deal entered `usdt_release_pending`                            |
| `usdt_released_at`                | `timestamptz`   | no       | Admin-recorded USDT release time                                    |
| `usdt_release_tx_hash`            | `text`          | no       | Admin-provided release transaction identifier                       |
| `usdt_release_network`            | `text`          | no       | Network used for release; backend validates allowlist               |
| `usdt_release_amount`             | `numeric(18,8)` | no       | Positive released amount                                            |
| `usdt_release_wallet_id`          | `uuid`          | no       | Backend-selected canonical wallet captured at release               |
| `usdt_release_wallet_address`     | `text`          | no       | Full immutable address snapshot; Admin-only read-model              |
| `usdt_release_wallet_source`      | `text`          | no       | Canonical wallet source captured at release                         |
| `usdt_release_wallet_verified_at` | `timestamptz`   | no       | Verification time captured with release                             |
| `merchant_confirmed_usdt_at`      | `timestamptz`   | no       | Optional merchant confirmation                                      |
| `support_opened_at`               | `timestamptz`   | no       | First/latest support entry timestamp per backend policy             |
| `metadata`                        | `jsonb`         | yes      | Extension field                                                     |

Relationships:

- Belongs to client `profiles`.
- Optionally belongs to merchant `profiles`.
- Optionally references `merchant_methods`.
- Has one `payment_details` row.
- Has one immutable `deal_pricing_snapshots` row when created through Pricing
  Engine v1.
- Has one `deal_payout_plans` row and many `deal_payout_parts` through that plan.
- Has many `deal_support_cases`, `deal_events`, `deal_messages`, `audit_logs`, and `aml_checks`.

Indexes:

- `deals_client_id_idx`
- `deals_merchant_id_idx`
- `deals_status_idx`
- `deals_created_at_idx`
- `deals_updated_at_idx`
- `deals_payment_method_id_idx`
- Partial `deals_tx_hash_idx`

Business consequences:

- Economics columns are stored on `deals` for traceability, but must be set by backend code.
- `usdt_amount` is the client amount; `merchant_usdt_payout_amount` is the amount payable to the merchant; the Rivant retained amount is their numeric difference. Client-facing APIs must not expose the internal retained amount.
- `merchant_usdt_payout_amount` must be positive, cannot exceed `usdt_amount`, and must be non-null before release. Migration 004 performs no legacy backfill, so unresolved legacy deals fail closed.
- Migration 009 adds `merchant_release_wallets` and performs no wallet backfill. A deal cannot be released until the assigned merchant has one active verified wallet for the exact deal network. Release snapshots the selected wallet on the deal and in restricted audit metadata; the request cannot provide or override it.
- Deals created through `deal_create_priced_v1` receive the canonical merchant
  payout. Public API v0 and legacy rows remain outside this path and may have
  `NULL`, which fails closed at release. The release RPC has no amount argument
  and stores the canonical deal value in `usdt_release_amount`.
- Client-facing APIs must not expose `rivant_percent`, `merchant_percent`, `rivant_income`, or `merchant_income`.
- SQL constraints validate vocabulary and local field shape, not the state machine. Backend/RPC must lock the deal, authorize actor/resource ownership, enforce `dealTransitionMatrixV2`, validate cross-row guards, and write state/event/audit atomically.
- Existing completed rows are not forced to have v2 release fields; migration/backfill must classify them before v2 production rollout.

### pricing_platform_configs

Purpose: versioned platform-level Pricing Engine configuration.

Active `beta_v1` fixes source `rapira`, Rivant `3.5000%`, merchant minimum
`3.8000%`, quote TTL `300` seconds, and maximum Rapira age `60` seconds. A
partial unique index permits only one active platform config.

Used economic config cannot be edited in place. Application `service_role` has
read-only access; config changes are migration-controlled until an audited
admin operation exists.

### pricing_tiers

Purpose: approved versioned pricing configuration selected by RUB payout.

Beta v1 contains exactly five half-open active ranges: `5000–10000`,
`10000–20000`, `20000–50000`, `50000–100000`, and `100000+`. Each stores
economy and merchant percentages. Rivant `3.50%` comes from platform config;
client bonus is derived as `economy - Rivant - merchant`.

An exclusion constraint prevents overlapping active ranges for the same pricing
version. Used tier boundaries and percentages cannot be edited; changed
economics require a new pricing version.

### deal_pricing_snapshots

Purpose: immutable one-to-one record of the exact pricing inputs, selected tier,
rounding policy, and outputs fixed at deal creation.

The snapshot stores pricing version/tier/source, Rapira rate and fetch time,
economy/Rivant/merchant/client-bonus percentages, client rate, requested RUB,
calculated USDT, Rivant USDT, merchant payout, and quote timestamps.

Rivant USDT is `round(usdt_amount × 3.50 / 100, 8)`. Merchant payout is the
remainder; merchant percent is not deducted again. The payout invariant is
enforced exactly.

`UPDATE` and `DELETE` are rejected by triggers; fixed economics mirrored on the
associated `deals` row are protected by a second trigger. Direct client access
is revoked, and client-facing queries intentionally do not select this table.
Creation occurs only inside `deal_create_priced_v1`, in the same transaction as
the deal, payment details, events, and audit rows. The public API adapter is out
of scope for migration 005.

### deal_payout_plans

Purpose: one payout plan per deal, containing one, two, or three RUB parts.

| Column                       | Type            | Required | Notes                                        |
| ---------------------------- | --------------- | -------- | -------------------------------------------- |
| `id`                         | `uuid`          | yes      | Primary key                                  |
| `deal_id`                    | `uuid`          | yes      | Unique FK to `deals`; cascade delete         |
| `merchant_id`                | `uuid`          | yes      | FK to assigned merchant profile              |
| `parts_count`                | `smallint`      | yes      | Between 1 and 3                              |
| `total_rub_amount`           | `numeric(18,2)` | yes      | Positive; backend verifies against deal      |
| `status`                     | `text`          | yes      | `draft`, `locked`, `fully_sent`, `cancelled` |
| `created_at` / `updated_at`  | `timestamptz`   | yes      | `updated_at` maintained by trigger           |
| `locked_at` / `completed_at` | `timestamptz`   | no       | Lifecycle timestamps                         |
| `metadata`                   | `jsonb`         | yes      | Object extension field                       |

Indexes cover merchant and status; unique `deal_id` enforces one plan per deal. Backend must verify `merchant_id = deals.merchant_id`, total amount, exact part count, and locked-plan immutability.

### deal_payout_parts

Purpose: the individual transfers in a payout plan.

| Column                                | Type            | Required | Notes                                                                         |
| ------------------------------------- | --------------- | -------- | ----------------------------------------------------------------------------- |
| `id`                                  | `uuid`          | yes      | Primary key                                                                   |
| `plan_id` / `deal_id` / `merchant_id` | `uuid`          | yes      | Composite FK guarantees the part belongs to the same plan/deal/merchant       |
| `sequence_no`                         | `smallint`      | yes      | 1 to 3; unique within plan                                                    |
| `amount_rub`                          | `numeric(18,2)` | yes      | Positive                                                                      |
| `method_type`                         | `text`          | yes      | Non-empty payout rail identifier                                              |
| `bank_name`                           | `text`          | no       | Bank/rail label                                                               |
| `proof_url` / `proof_reference`       | `text`          | no       | Beta may use reference without upload                                         |
| `proof_status`                        | `text`          | yes      | `not_provided`, `reference_provided`, `file_uploaded`, `verified`, `rejected` |
| `sent_at`                             | `timestamptz`   | no       | Backend-authorized send time                                                  |
| `created_at` / `updated_at`           | `timestamptz`   | yes      | `updated_at` maintained by trigger                                            |
| `metadata`                            | `jsonb`         | yes      | Object extension field                                                        |

`file_uploaded` requires a non-empty `proof_url`; `reference_provided` requires a non-empty reference. The sum of parts and equality to plan/deal totals are intentionally backend/RPC checks, not a CHECK constraint.

### deal_support_cases

Purpose: structured support/dispute review without overloading deal status.

| Column                            | Type                   | Required        | Notes                                                                              |
| --------------------------------- | ---------------------- | --------------- | ---------------------------------------------------------------------------------- |
| `id`                              | `uuid`                 | yes             | Primary key                                                                        |
| `deal_id`                         | `uuid`                 | yes             | FK to deals; cascade delete                                                        |
| `opened_by_type` / `opened_by_id` | `text` / `uuid`        | type yes, id no | Actor role and optional profile FK                                                 |
| `reason`                          | `text`                 | yes             | `payment_delayed`, `partial_payment`, `payment_not_found`, `wrong_amount`, `other` |
| `comment`                         | `text`                 | no              | User/support explanation                                                           |
| `evidence_urls`                   | `jsonb`                | yes             | JSON array; URLs must be validated by backend                                      |
| `status`                          | `text`                 | yes             | `open`, `in_review`, `resolved`, `rejected`                                        |
| `resolution` / `resolved_at`      | `text` / `timestamptz` | no              | Terminal case state requires timestamp                                             |
| `created_at` / `updated_at`       | `timestamptz`          | yes             | Indexed/trigger-maintained                                                         |
| `metadata`                        | `jsonb`                | yes             | Object extension field                                                             |

Indexes: `deal_id`, `status`, `created_at`, and `(deal_id, status)`. Backend must validate evidence URL scheme/host, limit count/size, prevent cross-deal access, and block release while any case is `open` or `in_review`.

### payment_details

Purpose: store client RUB payout details separately from `deals`.

Fields:

| Column                    | Type          | Required | Notes                      |
| ------------------------- | ------------- | -------- | -------------------------- |
| `id`                      | `uuid`        | yes      | Primary key                |
| `deal_id`                 | `uuid`        | yes      | Unique FK to `deals(id)`   |
| `client_id`               | `uuid`        | yes      | FK to `profiles(id)`       |
| `method_type`             | `text`        | yes      | `bank`, `sbp`, `card`      |
| `bank_name`               | `text`        | no       | Bank name                  |
| `masked_recipient`        | `text`        | yes      | Safe masked preview        |
| `recipient_name`          | `text`        | no       | Sensitive                  |
| `recipient_account`       | `text`        | no       | Sensitive                  |
| `recipient_phone`         | `text`        | no       | Sensitive                  |
| `metadata`                | `jsonb`       | yes      | Extension field            |
| `created_at`              | `timestamptz` | yes      | Defaults to `now()`        |
| `revealed_to_merchant_at` | `timestamptz` | no       | Set after merchant accepts |

Relationships:

- Belongs to `deals`.
- Belongs to client `profiles`.

Indexes:

- Unique index from `deal_id`
- `payment_details_client_id_idx`
- `payment_details_revealed_idx`

Security:

These fields are sensitive. RLS and backend policies must prevent merchants from reading payment details until they are the accepted merchant on the deal and `revealed_to_merchant_at` is set. Clients should only access their own payment details. Admin/support access must be logged.

### deal_events

Purpose: append-only event history that can reconstruct the deal timeline.

Fields:

| Column            | Type          | Required | Notes                                            |
| ----------------- | ------------- | -------- | ------------------------------------------------ |
| `id`              | `uuid`        | yes      | Primary key                                      |
| `deal_id`         | `uuid`        | yes      | FK to `deals(id)`                                |
| `actor`           | `text`        | yes      | `client`, `trader`, `admin`, `support`, `system` |
| `actor_id`        | `uuid`        | no       | FK to `profiles(id)`                             |
| `event_type`      | `text`        | yes      | Check-constrained event vocabulary               |
| `previous_status` | `text`        | no       | Status before transition                         |
| `new_status`      | `text`        | no       | Status after transition                          |
| `payload`         | `jsonb`       | yes      | Structured details                               |
| `created_at`      | `timestamptz` | yes      | Event time                                       |

Relationships:

- Belongs to `deals`.
- Optionally belongs to actor `profiles`.

Indexes:

- `deal_events_deal_id_idx`
- `deal_events_actor_idx`
- `deal_events_actor_id_idx`
- `deal_events_event_type_idx`
- `deal_events_created_at_idx`

Notes:

- `payload` should include human-readable title/description when needed by UI timeline views.
- Status changes should always write a `deal_events` row and a system chat message.
- Client RUB receipt confirmation writes `client_confirmed_rub_received`.
- Payout-part/proof/SLA facts are events, not deal statuses.
- V2 release writes `usdt_release_ready` and `admin_released_usdt`; completion is a separate event/action in the same controlled transaction.

### deal_messages

Purpose: deal room chat and system messages for traceability.

Fields:

| Column        | Type          | Required | Notes                                 |
| ------------- | ------------- | -------- | ------------------------------------- |
| `id`          | `uuid`        | yes      | Primary key                           |
| `deal_id`     | `uuid`        | yes      | FK to `deals(id)`                     |
| `sender_role` | `text`        | yes      | `client`, `trader`, `admin`, `system` |
| `sender_id`   | `uuid`        | no       | FK to `profiles(id)`                  |
| `body`        | `text`        | yes      | Message body                          |
| `is_system`   | `boolean`     | yes      | System message marker                 |
| `metadata`    | `jsonb`       | yes      | Extension field                       |
| `created_at`  | `timestamptz` | yes      | Message time                          |

Relationships:

- Belongs to `deals`.
- Optionally belongs to sender `profiles`.

Indexes:

- `deal_messages_deal_id_idx`
- `deal_messages_sender_id_idx`
- `deal_messages_created_at_idx`

Security:

Chat must be limited to deal participants and admins. Direct contact filtering belongs in backend/API validation, not only frontend code.

### audit_logs

Purpose: immutable audit trail for critical actions.

Fields:

| Column        | Type          | Required | Notes                                              |
| ------------- | ------------- | -------- | -------------------------------------------------- |
| `id`          | `uuid`        | yes      | Primary key                                        |
| `actor_type`  | `text`        | yes      | `client`, `merchant`, `admin`, `support`, `system` |
| `actor_id`    | `uuid`        | no       | FK to `profiles(id)`                               |
| `action`      | `text`        | yes      | Check-constrained action vocabulary                |
| `entity_type` | `text`        | yes      | Target entity type                                 |
| `entity_id`   | `uuid`        | no       | Target entity id                                   |
| `deal_id`     | `uuid`        | no       | FK to `deals(id)` for deal-related actions         |
| `payload`     | `jsonb`       | yes      | Additional context                                 |
| `ip_address`  | `inet`        | no       | Request IP                                         |
| `user_agent`  | `text`        | no       | Request user-agent                                 |
| `created_at`  | `timestamptz` | yes      | Audit time                                         |

Relationships:

- Optionally belongs to actor `profiles`.
- Optionally belongs to `deals`.

Indexes:

- `audit_logs_actor_idx`
- `audit_logs_action_idx`
- `audit_logs_entity_idx`
- `audit_logs_deal_id_idx`
- `audit_logs_created_at_idx`

Required audited actions:

- Rate fixed.
- Client creates deal.
- Admin confirms USDT received.
- Dispatch/admin assigns merchant.
- Merchant accepts.
- Payment details are revealed.
- Merchant marks RUB sent.
- Client confirms RUB received via `confirm_rub_received`.
- Dispute/support/admin manual actions.
- Blocked status transition attempts.
- Payout plan creation/locking, part updates/sends, support case open/resolve, USDT release, and optional merchant receipt confirmation.

### aml_checks

Purpose: AML/risk checks linked to deals or clients.

Fields:

| Column         | Type           | Required | Notes                                              |
| -------------- | -------------- | -------- | -------------------------------------------------- |
| `id`           | `uuid`         | yes      | Primary key                                        |
| `deal_id`      | `uuid`         | no       | FK to `deals(id)`                                  |
| `client_id`    | `uuid`         | no       | FK to `profiles(id)`                               |
| `check_type`   | `text`         | yes      | `wallet`, `transaction`                            |
| `subject`      | `text`         | yes      | Wallet, tx hash, or other checked value            |
| `provider`     | `text`         | no       | AML provider                                       |
| `status`       | `text`         | yes      | `pending`, `clear`, `warning`, `blocked`, `failed` |
| `risk_score`   | `numeric(5,2)` | no       | 0 to 100                                           |
| `risk_level`   | `text`         | no       | `low`, `medium`, `high`                            |
| `result`       | `jsonb`        | yes      | Provider result                                    |
| `created_at`   | `timestamptz`  | yes      | Check creation time                                |
| `completed_at` | `timestamptz`  | no       | Provider completion time                           |

Relationships:

- Optionally belongs to `deals`.
- Optionally belongs to client `profiles`.

Indexes:

- `aml_checks_deal_id_idx`
- `aml_checks_client_id_idx`
- `aml_checks_status_idx`
- `aml_checks_created_at_idx`

### guest_deal_sessions

Purpose: server-only recovery record for one active guest deal on the same browser.

- Stores only a SHA-256 hash of the opaque browser token.
- Links a Supabase anonymous user/profile to at most one current deal.
- Stores the Telegram contact as AES-256-GCM ciphertext plus a masked display value.
- Expires after 30 days and is never readable directly by browser roles.
- Contact reveal requires an active Admin/Support Auth v1 AAL2 session and writes `guest_contact_viewed` to `audit_logs`.
- Migration 013 serializes creation for each guest session and binds the deal in the same transaction. Resolution can recover one historical unbound non-terminal deal; ambiguous recovery fails closed.

Guest profiles intentionally have no `client_auth_states` row, so they cannot enter AML, account, or order-history APIs. Their deal creation calls the same Pricing Engine RPC and differs only by server-controlled metadata (`entrypoint=guest_api_v1`, `access_mode=guest`).

## RLS draft

RLS is enabled on the three v2 tables, with no policies in migration 002. Until policies exist, direct application access should fail closed.

- Client: read own deal/events/parts/cases; create a case for own deal; cannot assign merchant, confirm Rivant receipt, edit payout plan, or release USDT.
- Merchant: read only assigned deals; read payment details only after acceptance; read/write own plan/parts through guarded backend operations; cannot change client confirmation or release USDT.
- Admin/support: read payout parts/proofs and manage cases; admin alone records release. Support resolution cannot bypass the no-open-case and client-confirmation guards.
- Service role: use only in server-only code with explicit actor/resource authorization and immutable audit writes.

## Migration and backend rollout

1. Reconstruct a fresh isolated database from the complete 001–013 chain in numeric order. Validate the legacy, Pricing Engine, Auth, and guest invariants before enabling features; file-chain completeness alone does not prove successful execution.
2. Back up and inventory production status/event/action values before any shared rollout.
3. Deploy v2 transactional API/RPC and RLS policies before exposing the new schema to application traffic.
4. Backfill legacy rows only after inspecting their timestamps/events and creating support cases where needed.
5. Switch reads/writes to canonical statuses, monitor, then retire compatibility values in a later migration.

## Future Work Before Production

1. Decide whether `merchant_id` and `payment_method_id` should become required after assignment.
2. Add Supabase RLS policies for client, merchant, admin/support, and server-only access.
3. Add an authenticated API adapter that fetches Rapira server-side, accepts requested RUB/payment details/network only, and calls `deal_create_priced_v1`.
4. Implement explicit v2 transition validation in a controlled transaction/RPC, including row locks and idempotency.
5. Add retention and redaction policy for payment details, AML results, chat messages, and audit metadata.
6. Validate payout part count/sum, plan lock immutability, merchant assignment, SLA timestamp, support release block, and release TX fields backend-side.
7. Add network-specific TXID validation and evidence URL/file validation/scanning.
8. Migrate API/UI v0 from `DealStatus` to canonical v2 contracts, then remove legacy status storage in a later migration.
