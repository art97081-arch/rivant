-- Rivant Pricing Engine Beta v1.
--
-- The approved model is RUB-payout based and uses a fresh Rapira rate. This
-- migration is intentionally not wired to the public API v0; a later adapter
-- must obtain the Rapira rate server-side and call this service-role RPC.
-- Do not apply automatically to a shared or production Supabase project.

begin;

create extension if not exists btree_gist;

alter table public.deals
  alter column rate type numeric(18, 8)
  using rate::numeric(18, 8);

create table public.pricing_platform_configs (
  pricing_version text primary key,
  pricing_source text not null,
  rivant_percent numeric(7, 4) not null check (
    rivant_percent > 0 and rivant_percent < 100
  ),
  merchant_min_percent numeric(7, 4) not null check (
    merchant_min_percent > 0 and merchant_min_percent < 100
  ),
  quote_ttl_seconds integer not null check (
    quote_ttl_seconds > 0 and quote_ttl_seconds <= 3600
  ),
  max_rate_age_seconds integer not null check (
    max_rate_age_seconds > 0 and max_rate_age_seconds <= 300
  ),
  is_active boolean not null default false,
  metadata jsonb not null default '{}'::jsonb check (
    jsonb_typeof(metadata) = 'object'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pricing_platform_version_format_check check (
    pricing_version ~ '^[a-z][a-z0-9_]{1,49}$'
  ),
  constraint pricing_platform_source_format_check check (
    pricing_source ~ '^[a-z][a-z0-9_]{1,49}$'
  )
);

create unique index pricing_platform_one_active_idx
  on public.pricing_platform_configs(is_active)
  where is_active;

create trigger set_pricing_platform_configs_updated_at
before update on public.pricing_platform_configs
for each row execute function public.set_updated_at();

create table public.pricing_tiers (
  id uuid primary key default gen_random_uuid(),
  pricing_version text not null references public.pricing_platform_configs(pricing_version) on delete restrict,
  tier_key text not null,
  display_name text not null,
  min_rub_amount numeric(18, 2) not null check (min_rub_amount >= 0),
  max_rub_amount numeric(18, 2),
  economy_percent numeric(7, 4) not null check (
    economy_percent > 0 and economy_percent < 100
  ),
  merchant_percent numeric(7, 4) not null check (
    merchant_percent > 0 and merchant_percent < 100
  ),
  is_active boolean not null default false,
  metadata jsonb not null default '{}'::jsonb check (
    jsonb_typeof(metadata) = 'object'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pricing_tiers_key_format_check check (
    tier_key ~ '^[a-z][a-z0-9_]{1,49}$'
  ),
  constraint pricing_tiers_amount_range_check check (
    max_rub_amount is null or max_rub_amount > min_rub_amount
  ),
  constraint pricing_tiers_economy_split_check check (
    economy_percent > merchant_percent
  ),
  constraint pricing_tiers_version_key_unique unique (
    pricing_version, tier_key
  ),
  constraint pricing_tiers_active_ranges_exclude exclude using gist (
    pricing_version with =,
    numrange(min_rub_amount, max_rub_amount, '[)') with &&
  ) where (is_active)
);

create trigger set_pricing_tiers_updated_at
before update on public.pricing_tiers
for each row execute function public.set_updated_at();

create index pricing_tiers_active_idx
  on public.pricing_tiers(pricing_version, is_active, min_rub_amount);

create table public.deal_pricing_snapshots (
  deal_id uuid primary key references public.deals(id) on delete restrict,
  pricing_version text not null references public.pricing_platform_configs(pricing_version) on delete restrict,
  pricing_tier_id uuid not null references public.pricing_tiers(id) on delete restrict,
  pricing_source text not null,
  rapira_rate numeric(18, 8) not null check (rapira_rate > 0),
  rapira_rate_fetched_at timestamptz not null,
  economy_percent numeric(7, 4) not null check (
    economy_percent > 0 and economy_percent < 100
  ),
  rivant_percent numeric(7, 4) not null check (
    rivant_percent > 0 and rivant_percent < 100
  ),
  merchant_percent numeric(7, 4) not null check (
    merchant_percent > 0 and merchant_percent < 100
  ),
  client_bonus_percent numeric(7, 4) not null check (
    client_bonus_percent >= 0 and client_bonus_percent < 100
  ),
  client_rate numeric(18, 8) not null check (client_rate > 0),
  rub_amount numeric(18, 2) not null check (rub_amount > 0),
  usdt_amount numeric(20, 8) not null check (usdt_amount > 0),
  rivant_usdt_amount numeric(18, 8) not null check (
    rivant_usdt_amount > 0 and rivant_usdt_amount < usdt_amount
  ),
  merchant_usdt_payout_amount numeric(18, 8) not null check (
    merchant_usdt_payout_amount > 0
    and merchant_usdt_payout_amount < usdt_amount
  ),
  quote_created_at timestamptz not null,
  quote_expires_at timestamptz not null,
  rounding_policy text not null check (
    rounding_policy = 'rate_8_usdt_8_rub_2_half_away'
  ),
  constraint deal_pricing_snapshot_split_check check (
    client_bonus_percent = round(
      economy_percent - rivant_percent - merchant_percent,
      4
    )
  ),
  constraint deal_pricing_snapshot_usdt_sum_check check (
    usdt_amount = rivant_usdt_amount + merchant_usdt_payout_amount
  ),
  constraint deal_pricing_snapshot_quote_window_check check (
    quote_expires_at > quote_created_at
  ),
  constraint deal_pricing_snapshot_rate_time_check check (
    rapira_rate_fetched_at <= quote_created_at + interval '5 seconds'
  )
);

create index deal_pricing_snapshots_tier_idx
  on public.deal_pricing_snapshots(pricing_tier_id);

comment on table public.pricing_platform_configs is
  'Versioned Pricing Engine platform settings. Beta v1 uses Rapira, 3.50% Rivant hold, 300-second quotes, and a 60-second maximum rate age.';

comment on table public.pricing_tiers is
  'Approved RUB-payout tiers for the Rivant Beta v1 economy, merchant allocation, and derived client bonus.';

comment on table public.deal_pricing_snapshots is
  'Immutable internal deal quote. Pricing percentages, Rapira data, Rivant hold, and merchant payout are never client-facing inputs.';

create or replace function public.pricing_snapshot_reject_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception using
    errcode = '55000',
    message = 'deal pricing snapshots are immutable';
end;
$$;

create trigger reject_deal_pricing_snapshot_update
before update on public.deal_pricing_snapshots
for each row execute function public.pricing_snapshot_reject_mutation();

create trigger reject_deal_pricing_snapshot_delete
before delete on public.deal_pricing_snapshots
for each row execute function public.pricing_snapshot_reject_mutation();

create or replace function public.pricing_config_reject_used_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1
    from public.deal_pricing_snapshots as snapshot
    where snapshot.pricing_version = old.pricing_version
  ) and (
    new.pricing_version is distinct from old.pricing_version
    or new.pricing_source is distinct from old.pricing_source
    or new.rivant_percent is distinct from old.rivant_percent
    or new.merchant_min_percent is distinct from old.merchant_min_percent
    or new.quote_ttl_seconds is distinct from old.quote_ttl_seconds
    or new.max_rate_age_seconds is distinct from old.max_rate_age_seconds
  ) then
    raise exception using
      errcode = '55000',
      message = 'used pricing config is immutable; create a new pricing version';
  end if;

  return new;
end;
$$;

create trigger reject_used_pricing_config_update
before update on public.pricing_platform_configs
for each row execute function public.pricing_config_reject_used_mutation();

create or replace function public.pricing_tier_reject_used_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1
    from public.deal_pricing_snapshots as snapshot
    where snapshot.pricing_tier_id = old.id
  ) and (
    new.pricing_version is distinct from old.pricing_version
    or new.tier_key is distinct from old.tier_key
    or new.display_name is distinct from old.display_name
    or new.min_rub_amount is distinct from old.min_rub_amount
    or new.max_rub_amount is distinct from old.max_rub_amount
    or new.economy_percent is distinct from old.economy_percent
    or new.merchant_percent is distinct from old.merchant_percent
  ) then
    raise exception using
      errcode = '55000',
      message = 'used pricing tier is immutable; create a new pricing version';
  end if;

  return new;
end;
$$;

create trigger reject_used_pricing_tier_update
before update on public.pricing_tiers
for each row execute function public.pricing_tier_reject_used_mutation();

create or replace function public.deal_reject_fixed_pricing_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1
    from public.deal_pricing_snapshots as snapshot
    where snapshot.deal_id = old.id
  ) and (
    new.usdt_amount is distinct from old.usdt_amount
    or new.rub_amount is distinct from old.rub_amount
    or new.rate is distinct from old.rate
    or new.rivant_percent is distinct from old.rivant_percent
    or new.merchant_percent is distinct from old.merchant_percent
    or new.rivant_income is distinct from old.rivant_income
    or new.merchant_income is distinct from old.merchant_income
    or new.merchant_usdt_payout_amount is distinct from old.merchant_usdt_payout_amount
  ) then
    raise exception using
      errcode = '55000',
      message = 'fixed deal pricing is immutable';
  end if;

  return new;
end;
$$;

create trigger reject_fixed_deal_pricing_update
before update on public.deals
for each row execute function public.deal_reject_fixed_pricing_mutation();

alter table public.pricing_platform_configs enable row level security;
alter table public.pricing_tiers enable row level security;
alter table public.deal_pricing_snapshots enable row level security;

insert into public.pricing_platform_configs (
  pricing_version,
  pricing_source,
  rivant_percent,
  merchant_min_percent,
  quote_ttl_seconds,
  max_rate_age_seconds,
  is_active,
  metadata
) values (
  'beta_v1',
  'rapira',
  3.5000,
  3.8000,
  300,
  60,
  true,
  '{"approved_model":"rivant_beta_v1"}'::jsonb
);

insert into public.pricing_tiers (
  id,
  pricing_version,
  tier_key,
  display_name,
  min_rub_amount,
  max_rub_amount,
  economy_percent,
  merchant_percent,
  is_active
) values
  (
    '51000000-0000-0000-0000-000000000001',
    'beta_v1', 'beta_micro', 'Beta 5k–10k',
    5000, 10000, 15.2500, 5.0000, true
  ),
  (
    '51000000-0000-0000-0000-000000000002',
    'beta_v1', 'beta_small', 'Beta 10k–20k',
    10000, 20000, 14.5000, 4.5500, true
  ),
  (
    '51000000-0000-0000-0000-000000000003',
    'beta_v1', 'beta_medium', 'Beta 20k–50k',
    20000, 50000, 14.0000, 4.2500, true
  ),
  (
    '51000000-0000-0000-0000-000000000004',
    'beta_v1', 'beta_large', 'Beta 50k–100k',
    50000, 100000, 13.5000, 3.9500, true
  ),
  (
    '51000000-0000-0000-0000-000000000005',
    'beta_v1', 'beta_volume', 'Beta 100k+',
    100000, null, 13.2500, 3.8000, true
  );

create or replace function public.deal_create_priced_v1(
  p_client_id uuid,
  p_rub_amount numeric,
  p_rapira_rate numeric,
  p_rapira_rate_fetched_at timestamptz,
  p_payment_details jsonb,
  p_network text,
  p_tx_hash text,
  p_deal_metadata jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_config public.pricing_platform_configs%rowtype;
  v_tier public.pricing_tiers%rowtype;
  v_deal_id uuid := gen_random_uuid();
  v_request_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_quote_expires_at timestamptz;
  v_client_bonus_percent numeric(7, 4);
  v_client_rate numeric(18, 8);
  v_usdt_amount numeric(20, 8);
  v_rivant_usdt_amount numeric(18, 8);
  v_merchant_usdt_payout_amount numeric(18, 8);
  v_rivant_income_rub numeric(18, 2);
  v_merchant_income_rub numeric(18, 2);
  v_method_type text;
  v_bank_name text;
  v_masked_recipient text;
  v_recipient_name text;
  v_recipient_account text;
  v_recipient_phone text;
  v_payment_metadata jsonb;
begin
  perform public.deal_rpc_assert_actor(p_client_id, array['client']);

  if p_rub_amount is null
    or p_rub_amount < 5000
    or p_rub_amount > 1000000000000
    or p_rub_amount <> round(p_rub_amount, 2)
  then
    raise exception using
      errcode = '22023',
      message = 'RUB amount must be at least 5000 and have at most 2 decimals';
  end if;

  if p_rapira_rate is null
    or p_rapira_rate <= 0
    or p_rapira_rate > 1000000
    or p_rapira_rate <> round(p_rapira_rate, 8)
  then
    raise exception using
      errcode = '22023',
      message = 'Rapira rate must be positive, bounded, and have at most 8 decimals';
  end if;

  select config.* into strict v_config
  from public.pricing_platform_configs as config
  where config.is_active
  for key share;

  if p_rapira_rate_fetched_at is null
    or p_rapira_rate_fetched_at > v_now + interval '5 seconds'
    or p_rapira_rate_fetched_at < v_now - make_interval(secs => v_config.max_rate_age_seconds)
  then
    raise exception using errcode = '22023', message = 'Rapira rate is stale or has an invalid timestamp';
  end if;

  if p_network is null or p_network not in ('TRC20', 'ERC20', 'BEP20') then
    raise exception using errcode = '22023', message = 'unsupported network';
  end if;

  if p_tx_hash is not null and (
    nullif(btrim(p_tx_hash), '') is null or length(p_tx_hash) > 200
  ) then
    raise exception using errcode = '22023', message = 'invalid transaction hash';
  end if;

  if p_deal_metadata is null
    or jsonb_typeof(p_deal_metadata) <> 'object'
    or octet_length(p_deal_metadata::text) > 16384
  then
    raise exception using errcode = '22023', message = 'invalid deal metadata';
  end if;

  if p_payment_details is null
    or jsonb_typeof(p_payment_details) <> 'object'
    or octet_length(p_payment_details::text) > 16384
  then
    raise exception using errcode = '22023', message = 'invalid payment details';
  end if;

  if coalesce(jsonb_typeof(p_payment_details -> 'methodType'), '') <> 'string'
    or coalesce(p_payment_details ->> 'methodType', '') not in ('bank', 'sbp', 'card')
  then
    raise exception using errcode = '22023', message = 'invalid payment method type';
  end if;

  if coalesce(jsonb_typeof(p_payment_details -> 'maskedRecipient'), '') <> 'string'
    or nullif(btrim(p_payment_details ->> 'maskedRecipient'), '') is null
    or length(p_payment_details ->> 'maskedRecipient') > 200
  then
    raise exception using errcode = '22023', message = 'invalid masked recipient';
  end if;

  if exists (
    select 1
    from jsonb_each(p_payment_details) as item
    where item.key in (
      'bankName', 'recipientName', 'recipientAccount', 'recipientPhone'
    )
      and item.value <> 'null'::jsonb
      and jsonb_typeof(item.value) <> 'string'
  ) then
    raise exception using errcode = '22023', message = 'invalid payment detail field';
  end if;

  if length(coalesce(p_payment_details ->> 'bankName', '')) > 200
    or length(coalesce(p_payment_details ->> 'recipientName', '')) > 200
    or length(coalesce(p_payment_details ->> 'recipientAccount', '')) > 300
    or length(coalesce(p_payment_details ->> 'recipientPhone', '')) > 100
  then
    raise exception using errcode = '22023', message = 'payment detail field is too long';
  end if;

  v_payment_metadata := coalesce(p_payment_details -> 'metadata', '{}'::jsonb);
  if jsonb_typeof(v_payment_metadata) <> 'object'
    or octet_length(v_payment_metadata::text) > 8192
  then
    raise exception using errcode = '22023', message = 'invalid payment metadata';
  end if;

  select tier.* into v_tier
  from public.pricing_tiers as tier
  where tier.pricing_version = v_config.pricing_version
    and tier.is_active
    and p_rub_amount >= tier.min_rub_amount
    and (tier.max_rub_amount is null or p_rub_amount < tier.max_rub_amount)
  for key share;

  if not found then
    raise exception using errcode = 'P0001', message = 'no active pricing tier for RUB amount';
  end if;

  if v_tier.merchant_percent < v_config.merchant_min_percent then
    raise exception using errcode = '23514', message = 'merchant percent is below platform minimum';
  end if;

  v_client_bonus_percent := round(
    v_tier.economy_percent - v_config.rivant_percent - v_tier.merchant_percent,
    4
  );

  if v_client_bonus_percent < 0 then
    raise exception using errcode = '23514', message = 'pricing split produces a negative client bonus';
  end if;

  v_client_rate := round(
    p_rapira_rate * (1 + v_client_bonus_percent / 100),
    8
  );
  v_usdt_amount := round(p_rub_amount / v_client_rate, 8);
  v_rivant_usdt_amount := round(
    v_usdt_amount * v_config.rivant_percent / 100,
    8
  );
  v_merchant_usdt_payout_amount := v_usdt_amount - v_rivant_usdt_amount;
  v_quote_expires_at := v_now + make_interval(secs => v_config.quote_ttl_seconds);

  if v_client_rate <= 0
    or v_usdt_amount <= 0
    or v_rivant_usdt_amount <= 0
    or v_merchant_usdt_payout_amount <= 0
    or v_rivant_usdt_amount + v_merchant_usdt_payout_amount <> v_usdt_amount
  then
    raise exception using errcode = '22003', message = 'pricing result is outside supported bounds';
  end if;

  -- Compatibility mirrors for legacy internal columns. Snapshot fields are
  -- canonical; merchant_percent is never subtracted from USDT payout.
  v_rivant_income_rub := round(p_rub_amount * v_config.rivant_percent / 100, 2);
  v_merchant_income_rub := round(p_rub_amount * v_tier.merchant_percent / 100, 2);

  v_method_type := p_payment_details ->> 'methodType';
  v_bank_name := nullif(btrim(p_payment_details ->> 'bankName'), '');
  v_masked_recipient := btrim(p_payment_details ->> 'maskedRecipient');
  v_recipient_name := nullif(btrim(p_payment_details ->> 'recipientName'), '');
  v_recipient_account := nullif(btrim(p_payment_details ->> 'recipientAccount'), '');
  v_recipient_phone := nullif(btrim(p_payment_details ->> 'recipientPhone'), '');

  insert into public.deals (
    id,
    client_id,
    status,
    usdt_amount,
    merchant_usdt_payout_amount,
    rub_amount,
    rate,
    rivant_percent,
    merchant_percent,
    rivant_income,
    merchant_income,
    network,
    tx_hash,
    expires_at,
    metadata
  ) values (
    v_deal_id,
    p_client_id,
    'waiting_for_usdt',
    v_usdt_amount,
    v_merchant_usdt_payout_amount,
    p_rub_amount,
    v_client_rate,
    v_config.rivant_percent,
    v_tier.merchant_percent,
    v_rivant_income_rub,
    v_merchant_income_rub,
    p_network,
    nullif(btrim(p_tx_hash), ''),
    v_quote_expires_at,
    p_deal_metadata || jsonb_build_object(
      'source', 'pricing_engine_beta_v1',
      'pricing_version', v_config.pricing_version
    )
  );

  insert into public.deal_pricing_snapshots (
    deal_id,
    pricing_version,
    pricing_tier_id,
    pricing_source,
    rapira_rate,
    rapira_rate_fetched_at,
    economy_percent,
    rivant_percent,
    merchant_percent,
    client_bonus_percent,
    client_rate,
    rub_amount,
    usdt_amount,
    rivant_usdt_amount,
    merchant_usdt_payout_amount,
    quote_created_at,
    quote_expires_at,
    rounding_policy
  ) values (
    v_deal_id,
    v_config.pricing_version,
    v_tier.id,
    v_config.pricing_source,
    p_rapira_rate,
    p_rapira_rate_fetched_at,
    v_tier.economy_percent,
    v_config.rivant_percent,
    v_tier.merchant_percent,
    v_client_bonus_percent,
    v_client_rate,
    p_rub_amount,
    v_usdt_amount,
    v_rivant_usdt_amount,
    v_merchant_usdt_payout_amount,
    v_now,
    v_quote_expires_at,
    'rate_8_usdt_8_rub_2_half_away'
  );

  insert into public.payment_details (
    deal_id,
    client_id,
    method_type,
    bank_name,
    masked_recipient,
    recipient_name,
    recipient_account,
    recipient_phone,
    metadata
  ) values (
    v_deal_id,
    p_client_id,
    v_method_type,
    v_bank_name,
    v_masked_recipient,
    v_recipient_name,
    v_recipient_account,
    v_recipient_phone,
    v_payment_metadata
  );

  insert into public.deal_events (
    deal_id,
    actor,
    actor_id,
    event_type,
    previous_status,
    new_status,
    request_id,
    payload
  ) values
  (
    v_deal_id,
    'client',
    p_client_id,
    'deal_created',
    null,
    'waiting_for_usdt',
    v_request_id,
    jsonb_build_object(
      'title', 'Заявка создана',
      'description', 'Client created a priced beta deal.'
    )
  ),
  (
    v_deal_id,
    'system',
    null,
    'rate_locked',
    null,
    'waiting_for_usdt',
    v_request_id,
    jsonb_build_object(
      'title', 'Курс зафиксирован',
      'rate', v_client_rate,
      'rub_amount', p_rub_amount,
      'usdt_amount', v_usdt_amount,
      'quote_expires_at', v_quote_expires_at
    )
  );

  insert into public.audit_logs (
    actor_type,
    actor_id,
    action,
    entity_type,
    entity_id,
    deal_id,
    request_id,
    payload
  ) values
  (
    'client',
    p_client_id,
    'deal_created',
    'deal',
    v_deal_id,
    v_deal_id,
    v_request_id,
    jsonb_build_object(
      'source', 'pricing_engine_beta_v1',
      'rub_amount', p_rub_amount,
      'usdt_amount', v_usdt_amount
    )
  ),
  (
    'system',
    null,
    'rate_fixed',
    'deal',
    v_deal_id,
    v_deal_id,
    v_request_id,
    jsonb_build_object(
      'pricing_version', v_config.pricing_version,
      'pricing_tier_id', v_tier.id,
      'pricing_source', v_config.pricing_source,
      'rapira_rate', p_rapira_rate,
      'rapira_rate_fetched_at', p_rapira_rate_fetched_at,
      'economy_percent', v_tier.economy_percent,
      'rivant_percent', v_config.rivant_percent,
      'merchant_percent', v_tier.merchant_percent,
      'client_bonus_percent', v_client_bonus_percent,
      'client_rate', v_client_rate,
      'rub_amount', p_rub_amount,
      'usdt_amount', v_usdt_amount,
      'rivant_usdt_amount', v_rivant_usdt_amount,
      'merchant_usdt_payout_amount', v_merchant_usdt_payout_amount,
      'quote_created_at', v_now,
      'quote_expires_at', v_quote_expires_at,
      'rounding_policy', 'rate_8_usdt_8_rub_2_half_away'
    )
  );

  return v_deal_id;
end;
$$;

revoke all on table public.pricing_platform_configs from public, anon, authenticated;
revoke all on table public.pricing_tiers from public, anon, authenticated;
revoke all on table public.deal_pricing_snapshots from public, anon, authenticated;

revoke insert, update, delete, truncate on table public.pricing_platform_configs from service_role;
revoke insert, update, delete, truncate on table public.pricing_tiers from service_role;
revoke insert, update, delete, truncate on table public.deal_pricing_snapshots from service_role;
grant select on table public.pricing_platform_configs to service_role;
grant select on table public.pricing_tiers to service_role;
grant select on table public.deal_pricing_snapshots to service_role;

revoke all on function public.deal_create_priced_v1(
  uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) from public;
revoke all on function public.deal_create_priced_v1(
  uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) from anon;
revoke all on function public.deal_create_priced_v1(
  uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) from authenticated;
grant execute on function public.deal_create_priced_v1(
  uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) to service_role;

commit;
