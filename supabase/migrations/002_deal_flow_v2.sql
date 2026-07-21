-- Rivant deal-flow v2 schema preparation.
--
-- This migration is intentionally backward compatible with 001_initial_schema.sql:
-- legacy status/event/action values remain valid and existing rows are not rewritten.
-- Do not apply automatically to a shared or production Supabase project.

begin;

alter table public.deals
  add column if not exists client_reported_usdt_at timestamptz,
  add column if not exists payout_started_at timestamptz,
  add column if not exists payout_due_at timestamptz,
  add column if not exists fiat_marked_sent_at timestamptz,
  add column if not exists client_confirmed_rub_at timestamptz,
  add column if not exists usdt_release_ready_at timestamptz,
  add column if not exists usdt_released_at timestamptz,
  add column if not exists usdt_release_tx_hash text,
  add column if not exists usdt_release_network text,
  add column if not exists usdt_release_amount numeric(18, 8),
  add column if not exists merchant_confirmed_usdt_at timestamptz,
  add column if not exists support_opened_at timestamptz;

alter table public.deals
  drop constraint if exists deals_status_check;

alter table public.deals
  add constraint deals_status_check check (
    status in (
      'rate_locked',
      'waiting_for_usdt',
      'client_reported_usdt_sent',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'usdt_release_pending',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  );

alter table public.deals
  drop constraint if exists deals_usdt_release_amount_check;

alter table public.deals
  add constraint deals_usdt_release_amount_check check (
    usdt_release_amount is null or usdt_release_amount > 0
  );

alter table public.deals
  drop constraint if exists deals_usdt_release_tx_hash_check;

alter table public.deals
  add constraint deals_usdt_release_tx_hash_check check (
    usdt_release_tx_hash is null or nullif(btrim(usdt_release_tx_hash), '') is not null
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.deals'::regclass
      and conname = 'deals_id_merchant_id_unique'
  ) then
    alter table public.deals
      add constraint deals_id_merchant_id_unique unique (id, merchant_id);
  end if;
end
$$;

alter table public.deal_events
  drop constraint if exists deal_events_actor_check,
  drop constraint if exists deal_events_event_type_check,
  drop constraint if exists deal_events_previous_status_check,
  drop constraint if exists deal_events_new_status_check;

alter table public.deal_events
  add constraint deal_events_actor_check check (
    actor in ('client', 'trader', 'admin', 'support', 'system')
  ),
  add constraint deal_events_event_type_check check (
    event_type in (
      'deal_created',
      'rate_locked',
      'dispatch_started',
      'executor_assigned',
      'executor_accepted',
      'usdt_received',
      'rub_payout_started',
      'rub_sent',
      'client_confirmation_requested',
      'status_changed',
      'status_transition_blocked',
      'dispute_opened',
      'admin_note_added',
      'admin_status_changed',
      'client_marked_usdt_sent',
      'client_confirmed_rub_received',
      'merchant_accepted',
      'merchant_marked_rub_sent',
      'merchant_uploaded_proof',
      'support_review_started',
      'deal_completed',
      'deal_cancelled',
      'client_reported_usdt_sent',
      'admin_confirmed_usdt_received',
      'executor_started_payout',
      'payout_plan_created',
      'payout_plan_locked',
      'payout_part_sent',
      'payout_proof_added',
      'fiat_marked_sent',
      'support_requested',
      'support_resolved',
      'usdt_release_ready',
      'admin_released_usdt',
      'executor_confirmed_usdt_received',
      'sla_overdue'
    )
  ),
  add constraint deal_events_previous_status_check check (
    previous_status is null or previous_status in (
      'rate_locked',
      'waiting_for_usdt',
      'client_reported_usdt_sent',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'usdt_release_pending',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  ),
  add constraint deal_events_new_status_check check (
    new_status is null or new_status in (
      'rate_locked',
      'waiting_for_usdt',
      'client_reported_usdt_sent',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'usdt_release_pending',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  );

alter table public.audit_logs
  drop constraint if exists audit_logs_action_check,
  drop constraint if exists audit_logs_entity_type_check;

alter table public.audit_logs
  add constraint audit_logs_action_check check (
    action in (
      'deal_created',
      'status_changed',
      'status_transition_blocked',
      'client_marked_usdt_sent',
      'admin_confirmed_usdt_received',
      'dispatch_started',
      'merchant_assigned',
      'merchant_accepted',
      'merchant_marked_rub_sent',
      'merchant_uploaded_proof',
      'client_confirmed_rub_received',
      'confirm_rub_received',
      'dispute_opened',
      'support_review_started',
      'admin_status_changed',
      'admin_note_added',
      'deal_completed',
      'deal_cancelled',
      'payment_details_revealed',
      'rate_fixed',
      'aml_check_created',
      'report_usdt_sent',
      'confirm_usdt_received',
      'assign_executor',
      'accept_deal',
      'start_payout',
      'create_payout_plan',
      'lock_payout_plan',
      'update_payout_part',
      'mark_payout_part_sent',
      'mark_fiat_sent',
      'open_support_case',
      'resolve_support_case',
      'release_usdt',
      'confirm_usdt_received_by_executor',
      'complete_deal'
    )
  ),
  add constraint audit_logs_entity_type_check check (
    entity_type in (
      'profile',
      'merchant_profile',
      'merchant_method',
      'deal',
      'payment_detail',
      'deal_event',
      'deal_message',
      'aml_check',
      'deal_payout_plan',
      'deal_payout_part',
      'deal_support_case'
    )
  );

create table if not exists public.deal_payout_plans (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null unique,
  merchant_id uuid not null references public.profiles(id) on delete restrict,
  parts_count smallint not null check (parts_count between 1 and 3),
  total_rub_amount numeric(18, 2) not null check (total_rub_amount > 0),
  status text not null default 'draft' check (status in ('draft', 'locked', 'fully_sent', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  locked_at timestamptz,
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  constraint deal_payout_plans_deal_merchant_fk
    foreign key (deal_id, merchant_id)
    references public.deals(id, merchant_id)
    on delete cascade,
  constraint deal_payout_plans_identity_unique unique (id, deal_id, merchant_id),
  constraint deal_payout_plans_metadata_object_check check (jsonb_typeof(metadata) = 'object')
);

create table if not exists public.deal_payout_parts (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  deal_id uuid not null,
  merchant_id uuid not null,
  sequence_no smallint not null check (sequence_no between 1 and 3),
  amount_rub numeric(18, 2) not null check (amount_rub > 0),
  method_type text not null check (nullif(btrim(method_type), '') is not null),
  bank_name text,
  proof_url text,
  proof_reference text,
  proof_status text not null default 'not_provided' check (
    proof_status in ('not_provided', 'reference_provided', 'file_uploaded', 'verified', 'rejected')
  ),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint deal_payout_parts_plan_identity_fk
    foreign key (plan_id, deal_id, merchant_id)
    references public.deal_payout_plans(id, deal_id, merchant_id)
    on delete cascade,
  constraint deal_payout_parts_plan_sequence_unique unique (plan_id, sequence_no),
  constraint deal_payout_parts_file_proof_check check (
    proof_status <> 'file_uploaded' or nullif(btrim(proof_url), '') is not null
  ),
  constraint deal_payout_parts_reference_proof_check check (
    proof_status <> 'reference_provided' or nullif(btrim(proof_reference), '') is not null
  ),
  constraint deal_payout_parts_metadata_object_check check (jsonb_typeof(metadata) = 'object')
);

create table if not exists public.deal_support_cases (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  opened_by_type text not null check (opened_by_type in ('client', 'merchant', 'admin', 'support', 'system')),
  opened_by_id uuid references public.profiles(id) on delete set null,
  reason text not null check (
    reason in ('payment_delayed', 'partial_payment', 'payment_not_found', 'wrong_amount', 'other')
  ),
  comment text,
  evidence_urls jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'rejected')),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  constraint deal_support_cases_evidence_array_check check (jsonb_typeof(evidence_urls) = 'array'),
  constraint deal_support_cases_metadata_object_check check (jsonb_typeof(metadata) = 'object'),
  constraint deal_support_cases_resolution_timestamp_check check (
    status not in ('resolved', 'rejected') or resolved_at is not null
  )
);

drop trigger if exists set_deal_payout_plans_updated_at on public.deal_payout_plans;
create trigger set_deal_payout_plans_updated_at
before update on public.deal_payout_plans
for each row execute function public.set_updated_at();

drop trigger if exists set_deal_payout_parts_updated_at on public.deal_payout_parts;
create trigger set_deal_payout_parts_updated_at
before update on public.deal_payout_parts
for each row execute function public.set_updated_at();

drop trigger if exists set_deal_support_cases_updated_at on public.deal_support_cases;
create trigger set_deal_support_cases_updated_at
before update on public.deal_support_cases
for each row execute function public.set_updated_at();

create index if not exists deal_payout_plans_merchant_id_idx on public.deal_payout_plans(merchant_id);
create index if not exists deal_payout_plans_status_idx on public.deal_payout_plans(status);
create index if not exists deal_payout_parts_plan_id_idx on public.deal_payout_parts(plan_id);
create index if not exists deal_payout_parts_deal_id_idx on public.deal_payout_parts(deal_id);
create index if not exists deal_payout_parts_merchant_id_idx on public.deal_payout_parts(merchant_id);
create index if not exists deal_payout_parts_proof_status_idx on public.deal_payout_parts(proof_status);
create index if not exists deal_support_cases_deal_id_idx on public.deal_support_cases(deal_id);
create index if not exists deal_support_cases_status_idx on public.deal_support_cases(status);
create index if not exists deal_support_cases_created_at_idx on public.deal_support_cases(created_at);
create index if not exists deal_support_cases_deal_status_idx on public.deal_support_cases(deal_id, status);

alter table public.deal_payout_plans enable row level security;
alter table public.deal_payout_parts enable row level security;
alter table public.deal_support_cases enable row level security;

comment on column public.deals.payout_due_at is
  'Backend sets this to merchant_accepted_at + 30 minutes when the merchant accepts.';
comment on column public.deals.usdt_release_tx_hash is
  'Admin-provided release transaction identifier; backend must validate network-specific format.';
comment on table public.deal_payout_plans is
  'One locked payout plan per deal. Backend must verify total_rub_amount and part totals transactionally.';
comment on table public.deal_payout_parts is
  'One to three RUB payout parts. file_uploaded requires a non-empty proof_url.';
comment on table public.deal_support_cases is
  'Support cases block USDT release while status is open or in_review; enforced by backend/RPC later.';

commit;
