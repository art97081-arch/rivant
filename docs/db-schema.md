# Rivant Database Schema Draft

This document describes `supabase/migrations/001_initial_schema.sql`.

The migration is a draft for the beta MVP backend data model. Do not apply it automatically. Before applying it to a real Supabase project, review status vocabulary, RLS policies, backend APIs, audit coverage, and data retention rules.

## Scope

The schema supports the beta flow:

1. Client creates a deal.
2. Deal is saved in the database.
3. Admin sees the deal.
4. Admin manually confirms USDT received.
5. Admin or dispatch v0 assigns a merchant.
6. Merchant accepts.
7. Merchant sees payment details.
8. Merchant marks RUB paid.
9. Client confirms RUB received.
10. Deal is completed.
11. Deal events and audit logs are written.

This draft does not connect the frontend to Supabase, migrate mock storage, or add business logic.

## Status Vocabulary

The SQL uses `text` columns with `check` constraints instead of Postgres enums. This keeps the draft easier to change before beta.

The `deals.status`, `deal_events.previous_status`, and `deal_events.new_status` constraints are aligned with [lib/deal-status.ts](/Users/step/Documents/Rivant/lib/deal-status.ts:1):

```txt
rate_locked
waiting_for_usdt
usdt_received
dispatching_executor
executor_assigned
executor_accepted
rub_payout_in_progress
rub_sent
waiting_client_confirmation
completed
dispute_opened
support_review
cancelled
expired
```

[docs/deal-flow.md](/Users/step/Documents/Rivant/docs/deal-flow.md:17) currently lists an older status set:

```txt
created
trader_selected
waiting_for_trader_acceptance
waiting_for_client_transfer
client_marked_paid
trader_confirming_payment
rub_sent
completed
dispute_opened
support_review
cancelled
```

Before applying the migration, synchronize `docs/deal-flow.md`, `lib/deal-status.ts`, and the database check constraints. No code was changed for this draft.

## Security Notes

RLS is enabled on every table in the draft migration, but no policies are defined yet. This means the schema is intentionally not ready for application traffic until backend access policies are designed.

Security-sensitive requirements:

- `payment_details` contains client payout details and must only be revealed to the accepted merchant after acceptance.
- Direct client and merchant identities must stay anonymized from each other.
- Client payment details, phone numbers, account numbers, chat bodies, audit metadata, AML results, and IP/user-agent values are sensitive.
- Role checks must be enforced by backend policies and server code, not by frontend UI state.
- Deal economics must be calculated by backend code. The database stores resulting values but does not calculate them.
- Rate fixation and any later exception must be written to `deal_events` and `audit_logs`.
- Admin-critical and merchant-critical actions must be auditable.

## Tables

### profiles

Purpose: canonical user profile linked to Supabase Auth.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key, references `auth.users(id)` |
| `role` | `text` | yes | `client`, `merchant`, `admin`, `support` |
| `display_name` | `text` | no | Internal or masked display name |
| `status` | `text` | yes | `active`, `paused`, `blocked` |
| `created_at` | `timestamptz` | yes | Defaults to `now()` |
| `updated_at` | `timestamptz` | yes | Maintained by trigger |
| `metadata` | `jsonb` | yes | Extension field |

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

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `merchant_id` | `uuid` | yes | Unique FK to `profiles(id)` |
| `public_code` | `text` | yes | Anonymized merchant code |
| `status` | `text` | yes | `active`, `paused`, `blocked`, `under_review` |
| `tier` | `text` | yes | `standard`, `verified`, `pro` |
| `is_online` | `boolean` | yes | Dispatch input |
| `reserve_rub` | `numeric(18,2)` | yes | Backend-maintained |
| `daily_limit_rub` | `numeric(18,2)` | no | Backend-enforced |
| `available_rub` | `numeric(18,2)` | no | Backend-enforced |
| `avg_payout_minutes` | `integer` | no | Dispatch input |
| `completed_deals` | `integer` | yes | Non-negative |
| `success_rate` | `numeric(5,2)` | no | 0 to 100 |
| `dispute_rate` | `numeric(5,2)` | no | 0 to 100 |
| `created_at` | `timestamptz` | yes | Defaults to `now()` |
| `updated_at` | `timestamptz` | yes | Maintained by trigger |
| `metadata` | `jsonb` | yes | Extension field |

Relationships:

- Belongs to `profiles`.
- Complements `merchant_methods`.

Indexes:

- `merchant_profiles_status_idx`
- `merchant_profiles_online_idx`

### merchant_methods

Purpose: payout methods and limits offered by a merchant. A merchant can have multiple active or inactive methods.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `merchant_id` | `uuid` | yes | FK to `profiles(id)` |
| `method_type` | `text` | yes | `bank`, `sbp`, `card` |
| `bank_name` | `text` | no | Bank or rail name |
| `display_name` | `text` | yes | Merchant-facing label |
| `is_active` | `boolean` | yes | Dispatch eligibility input |
| `min_rub` | `numeric(18,2)` | yes | Non-negative |
| `max_rub` | `numeric(18,2)` | yes | Must be greater than or equal to `min_rub` |
| `daily_limit_rub` | `numeric(18,2)` | no | Backend-enforced |
| `available_rub` | `numeric(18,2)` | no | Backend-enforced |
| `metadata` | `jsonb` | yes | Extension field |
| `created_at` | `timestamptz` | yes | Defaults to `now()` |
| `updated_at` | `timestamptz` | yes | Maintained by trigger |

Relationships:

- Belongs to `profiles`.
- Can be referenced by `deals.payment_method_id`.

Indexes:

- `merchant_methods_merchant_id_idx`
- `merchant_methods_type_idx`
- `merchant_methods_active_idx`

### deals

Purpose: source of truth for exchange requests and lifecycle state.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `client_id` | `uuid` | yes | FK to client `profiles(id)` |
| `merchant_id` | `uuid` | no | FK to assigned merchant `profiles(id)` |
| `status` | `text` | yes | See status vocabulary |
| `usdt_amount` | `numeric(20,8)` | yes | Backend-calculated/stored |
| `rub_amount` | `numeric(18,2)` | yes | Backend-calculated/stored |
| `rate` | `numeric(18,6)` | yes | Fixed backend-provided rate |
| `rivant_percent` | `numeric(7,4)` | yes | Internal economics |
| `merchant_percent` | `numeric(7,4)` | yes | Internal economics |
| `rivant_income` | `numeric(18,2)` | yes | Internal economics |
| `merchant_income` | `numeric(18,2)` | yes | Internal economics |
| `payment_method_id` | `uuid` | no | FK to selected merchant method |
| `network` | `text` | yes | Default `TRC20`; draft also allows `ERC20`, `BEP20` |
| `tx_hash` | `text` | no | Blockchain transaction hash when known |
| `created_at` | `timestamptz` | yes | Defaults to `now()` |
| `updated_at` | `timestamptz` | yes | Maintained by trigger |
| `expires_at` | `timestamptz` | no | Deal expiry |
| `completed_at` | `timestamptz` | no | Required when status is `completed` |
| `usdt_received_at` | `timestamptz` | no | Admin/system confirmation time |
| `merchant_assigned_at` | `timestamptz` | no | Dispatch/admin assignment time |
| `merchant_accepted_at` | `timestamptz` | no | Merchant acceptance time |
| `rub_sent_at` | `timestamptz` | no | Merchant RUB sent time |
| `client_confirmed_at` | `timestamptz` | no | Client confirmation time |
| `cancelled_at` | `timestamptz` | no | Required when status is `cancelled` |
| `dispute_opened_at` | `timestamptz` | no | Required when status is `dispute_opened` |
| `metadata` | `jsonb` | yes | Extension field |

Relationships:

- Belongs to client `profiles`.
- Optionally belongs to merchant `profiles`.
- Optionally references `merchant_methods`.
- Has one `payment_details` row.
- Has many `deal_events`, `deal_messages`, `audit_logs`, and `aml_checks`.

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
- Client-facing APIs must not expose `rivant_percent`, `merchant_percent`, `rivant_income`, or `merchant_income`.
- Status transition rules are not encoded in this draft beyond allowed vocabulary. Backend code must enforce explicit transitions.

### payment_details

Purpose: store client RUB payout details separately from `deals`.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `deal_id` | `uuid` | yes | Unique FK to `deals(id)` |
| `client_id` | `uuid` | yes | FK to `profiles(id)` |
| `method_type` | `text` | yes | `bank`, `sbp`, `card` |
| `bank_name` | `text` | no | Bank name |
| `masked_recipient` | `text` | yes | Safe masked preview |
| `recipient_name` | `text` | no | Sensitive |
| `recipient_account` | `text` | no | Sensitive |
| `recipient_phone` | `text` | no | Sensitive |
| `metadata` | `jsonb` | yes | Extension field |
| `created_at` | `timestamptz` | yes | Defaults to `now()` |
| `revealed_to_merchant_at` | `timestamptz` | no | Set after merchant accepts |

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

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `deal_id` | `uuid` | yes | FK to `deals(id)` |
| `actor` | `text` | yes | `client`, `trader`, `admin`, `system` |
| `actor_id` | `uuid` | no | FK to `profiles(id)` |
| `event_type` | `text` | yes | Check-constrained event vocabulary |
| `previous_status` | `text` | no | Status before transition |
| `new_status` | `text` | no | Status after transition |
| `payload` | `jsonb` | yes | Structured details |
| `created_at` | `timestamptz` | yes | Event time |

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

### deal_messages

Purpose: deal room chat and system messages for traceability.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `deal_id` | `uuid` | yes | FK to `deals(id)` |
| `sender_role` | `text` | yes | `client`, `trader`, `admin`, `system` |
| `sender_id` | `uuid` | no | FK to `profiles(id)` |
| `body` | `text` | yes | Message body |
| `is_system` | `boolean` | yes | System message marker |
| `metadata` | `jsonb` | yes | Extension field |
| `created_at` | `timestamptz` | yes | Message time |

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

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `actor_type` | `text` | yes | `client`, `merchant`, `admin`, `support`, `system` |
| `actor_id` | `uuid` | no | FK to `profiles(id)` |
| `action` | `text` | yes | Check-constrained action vocabulary |
| `entity_type` | `text` | yes | Target entity type |
| `entity_id` | `uuid` | no | Target entity id |
| `deal_id` | `uuid` | no | FK to `deals(id)` for deal-related actions |
| `payload` | `jsonb` | yes | Additional context |
| `ip_address` | `inet` | no | Request IP |
| `user_agent` | `text` | no | Request user-agent |
| `created_at` | `timestamptz` | yes | Audit time |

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

### aml_checks

Purpose: AML/risk checks linked to deals or clients.

Fields:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | yes | Primary key |
| `deal_id` | `uuid` | no | FK to `deals(id)` |
| `client_id` | `uuid` | no | FK to `profiles(id)` |
| `check_type` | `text` | yes | `wallet`, `transaction` |
| `subject` | `text` | yes | Wallet, tx hash, or other checked value |
| `provider` | `text` | no | AML provider |
| `status` | `text` | yes | `pending`, `clear`, `warning`, `blocked`, `failed` |
| `risk_score` | `numeric(5,2)` | no | 0 to 100 |
| `risk_level` | `text` | no | `low`, `medium`, `high` |
| `result` | `jsonb` | yes | Provider result |
| `created_at` | `timestamptz` | yes | Check creation time |
| `completed_at` | `timestamptz` | no | Provider completion time |

Relationships:

- Optionally belongs to `deals`.
- Optionally belongs to client `profiles`.

Indexes:

- `aml_checks_deal_id_idx`
- `aml_checks_client_id_idx`
- `aml_checks_status_idx`
- `aml_checks_created_at_idx`

## Future Work Before Applying

1. Decide whether `merchant_id` and `payment_method_id` should become required after assignment.
2. Add Supabase RLS policies for client, merchant, admin/support, and server-only access.
3. Add backend functions/API handlers that calculate amounts, rates, commissions, spreads, and holds.
4. Add explicit transition validation outside the database or via a controlled database function.
5. Add retention and redaction policy for payment details, AML results, chat messages, and audit metadata.
6. Synchronize status docs and runtime status vocabulary.
