-- Rivant beta MVP initial schema draft.
--
-- Draft only: do not apply automatically. Review status vocabulary, RLS policies,
-- audit requirements, and backend calculation boundaries before running this
-- migration against any shared or production Supabase project.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('client', 'merchant', 'admin', 'support')),
  display_name text,
  status text not null default 'active' check (status in ('active', 'paused', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create table public.merchant_profiles (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null unique references public.profiles(id) on delete cascade,
  public_code text not null unique,
  status text not null default 'active' check (status in ('active', 'paused', 'blocked', 'under_review')),
  tier text not null default 'standard' check (tier in ('standard', 'verified', 'pro')),
  is_online boolean not null default false,
  reserve_rub numeric(18, 2) not null default 0 check (reserve_rub >= 0),
  daily_limit_rub numeric(18, 2) check (daily_limit_rub is null or daily_limit_rub >= 0),
  available_rub numeric(18, 2) check (available_rub is null or available_rub >= 0),
  avg_payout_minutes integer check (avg_payout_minutes is null or avg_payout_minutes >= 0),
  completed_deals integer not null default 0 check (completed_deals >= 0),
  success_rate numeric(5, 2) check (success_rate is null or (success_rate >= 0 and success_rate <= 100)),
  dispute_rate numeric(5, 2) check (dispute_rate is null or (dispute_rate >= 0 and dispute_rate <= 100)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create table public.merchant_methods (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.profiles(id) on delete cascade,
  method_type text not null check (method_type in ('bank', 'sbp', 'card')),
  bank_name text,
  display_name text not null,
  is_active boolean not null default true,
  min_rub numeric(18, 2) not null check (min_rub >= 0),
  max_rub numeric(18, 2) not null check (max_rub >= min_rub),
  daily_limit_rub numeric(18, 2) check (daily_limit_rub is null or daily_limit_rub >= 0),
  available_rub numeric(18, 2) check (available_rub is null or available_rub >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete restrict,
  merchant_id uuid references public.profiles(id) on delete restrict,
  status text not null check (
    status in (
      'rate_locked',
      'waiting_for_usdt',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  ),
  usdt_amount numeric(20, 8) not null check (usdt_amount > 0),
  rub_amount numeric(18, 2) not null check (rub_amount > 0),
  rate numeric(18, 6) not null check (rate > 0),
  rivant_percent numeric(7, 4) not null check (rivant_percent >= 0),
  merchant_percent numeric(7, 4) not null check (merchant_percent >= 0),
  rivant_income numeric(18, 2) not null check (rivant_income >= 0),
  merchant_income numeric(18, 2) not null check (merchant_income >= 0),
  payment_method_id uuid references public.merchant_methods(id) on delete restrict,
  network text not null default 'TRC20' check (network in ('TRC20', 'ERC20', 'BEP20')),
  tx_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  completed_at timestamptz,
  usdt_received_at timestamptz,
  merchant_assigned_at timestamptz,
  merchant_accepted_at timestamptz,
  rub_sent_at timestamptz,
  client_confirmed_at timestamptz,
  cancelled_at timestamptz,
  dispute_opened_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  constraint deals_terminal_timestamp_check check (
    (status <> 'completed' or completed_at is not null)
    and (status <> 'cancelled' or cancelled_at is not null)
    and (status <> 'dispute_opened' or dispute_opened_at is not null)
  )
);

create table public.payment_details (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null unique references public.deals(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete restrict,
  method_type text not null check (method_type in ('bank', 'sbp', 'card')),
  bank_name text,
  masked_recipient text not null,
  recipient_name text,
  recipient_account text,
  recipient_phone text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  revealed_to_merchant_at timestamptz
);

create table public.deal_events (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  actor text not null check (actor in ('client', 'trader', 'admin', 'system')),
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null check (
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
      'deal_cancelled'
    )
  ),
  previous_status text check (
    previous_status is null or previous_status in (
      'rate_locked',
      'waiting_for_usdt',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  ),
  new_status text check (
    new_status is null or new_status in (
      'rate_locked',
      'waiting_for_usdt',
      'usdt_received',
      'dispatching_executor',
      'executor_assigned',
      'executor_accepted',
      'rub_payout_in_progress',
      'rub_sent',
      'waiting_client_confirmation',
      'completed',
      'dispute_opened',
      'support_review',
      'cancelled',
      'expired'
    )
  ),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.deal_messages (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  sender_role text not null check (sender_role in ('client', 'trader', 'admin', 'system')),
  sender_id uuid references public.profiles(id) on delete set null,
  body text not null,
  is_system boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_type text not null check (actor_type in ('client', 'merchant', 'admin', 'support', 'system')),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (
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
      'aml_check_created'
    )
  ),
  entity_type text not null check (
    entity_type in (
      'profile',
      'merchant_profile',
      'merchant_method',
      'deal',
      'payment_detail',
      'deal_event',
      'deal_message',
      'aml_check'
    )
  ),
  entity_id uuid,
  deal_id uuid references public.deals(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create table public.aml_checks (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references public.deals(id) on delete set null,
  client_id uuid references public.profiles(id) on delete set null,
  check_type text not null check (check_type in ('wallet', 'transaction')),
  subject text not null,
  provider text,
  status text not null default 'pending' check (status in ('pending', 'clear', 'warning', 'blocked', 'failed')),
  risk_score numeric(5, 2) check (risk_score is null or (risk_score >= 0 and risk_score <= 100)),
  risk_level text check (risk_level is null or risk_level in ('low', 'medium', 'high')),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create trigger set_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger set_merchant_profiles_updated_at
before update on public.merchant_profiles
for each row execute function public.set_updated_at();

create trigger set_merchant_methods_updated_at
before update on public.merchant_methods
for each row execute function public.set_updated_at();

create trigger set_deals_updated_at
before update on public.deals
for each row execute function public.set_updated_at();

create index profiles_role_idx on public.profiles(role);
create index profiles_status_idx on public.profiles(status);

create index merchant_profiles_status_idx on public.merchant_profiles(status);
create index merchant_profiles_online_idx on public.merchant_profiles(is_online);

create index merchant_methods_merchant_id_idx on public.merchant_methods(merchant_id);
create index merchant_methods_type_idx on public.merchant_methods(method_type);
create index merchant_methods_active_idx on public.merchant_methods(is_active);

create index deals_client_id_idx on public.deals(client_id);
create index deals_merchant_id_idx on public.deals(merchant_id);
create index deals_status_idx on public.deals(status);
create index deals_created_at_idx on public.deals(created_at);
create index deals_updated_at_idx on public.deals(updated_at);
create index deals_payment_method_id_idx on public.deals(payment_method_id);
create index deals_tx_hash_idx on public.deals(tx_hash) where tx_hash is not null;

create index payment_details_client_id_idx on public.payment_details(client_id);
create index payment_details_revealed_idx on public.payment_details(revealed_to_merchant_at);

create index deal_events_deal_id_idx on public.deal_events(deal_id);
create index deal_events_actor_idx on public.deal_events(actor);
create index deal_events_actor_id_idx on public.deal_events(actor_id);
create index deal_events_event_type_idx on public.deal_events(event_type);
create index deal_events_created_at_idx on public.deal_events(created_at);

create index deal_messages_deal_id_idx on public.deal_messages(deal_id);
create index deal_messages_sender_id_idx on public.deal_messages(sender_id);
create index deal_messages_created_at_idx on public.deal_messages(created_at);

create index audit_logs_actor_idx on public.audit_logs(actor_type, actor_id);
create index audit_logs_action_idx on public.audit_logs(action);
create index audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
create index audit_logs_deal_id_idx on public.audit_logs(deal_id);
create index audit_logs_created_at_idx on public.audit_logs(created_at);

create index aml_checks_deal_id_idx on public.aml_checks(deal_id);
create index aml_checks_client_id_idx on public.aml_checks(client_id);
create index aml_checks_status_idx on public.aml_checks(status);
create index aml_checks_created_at_idx on public.aml_checks(created_at);

alter table public.profiles enable row level security;
alter table public.merchant_profiles enable row level security;
alter table public.merchant_methods enable row level security;
alter table public.deals enable row level security;
alter table public.payment_details enable row level security;
alter table public.deal_events enable row level security;
alter table public.deal_messages enable row level security;
alter table public.audit_logs enable row level security;
alter table public.aml_checks enable row level security;
