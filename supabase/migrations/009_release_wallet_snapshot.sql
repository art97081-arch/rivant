-- Rivant canonical merchant release wallet and immutable release snapshot.
--
-- This migration deliberately does not backfill merchant wallets. Existing
-- merchants remain blocked from USDT release until an active wallet is
-- explicitly verified for the deal network.
-- Do not apply automatically to a shared or production Supabase project.

begin;

create table if not exists public.merchant_release_wallets (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.profiles(id) on delete restrict,
  network text not null check (network in ('TRC20', 'ERC20', 'BEP20')),
  address text not null,
  is_active boolean not null default false,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected')),
  verified_at timestamptz,
  verified_by uuid references public.profiles(id) on delete restrict,
  source text not null default 'merchant_profile'
    check (source = 'merchant_profile'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  metadata jsonb not null default '{}'::jsonb,
  constraint merchant_release_wallet_address_trimmed_check check (
    address = btrim(address) and length(address) between 10 and 256
  ),
  constraint merchant_release_wallet_address_shape_check check (
    (network = 'TRC20' and address ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$')
    or (
      network in ('ERC20', 'BEP20')
      and address ~ '^0x[0-9A-Fa-f]{40}$'
    )
  ),
  constraint merchant_release_wallet_verified_check check (
    verification_status <> 'verified'
    or (verified_at is not null and verified_by is not null)
  )
);

create unique index if not exists merchant_release_wallet_address_unique_idx
  on public.merchant_release_wallets (network, lower(address));

create unique index if not exists merchant_release_wallet_canonical_idx
  on public.merchant_release_wallets (merchant_id, network)
  where is_active and verification_status = 'verified';

create index if not exists merchant_release_wallets_merchant_idx
  on public.merchant_release_wallets (merchant_id, network, verification_status, is_active);

drop trigger if exists set_merchant_release_wallets_updated_at on public.merchant_release_wallets;
create trigger set_merchant_release_wallets_updated_at
before update on public.merchant_release_wallets
for each row execute function public.set_updated_at();

create or replace function public.prevent_merchant_release_wallet_identity_change()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.merchant_id is distinct from old.merchant_id
    or new.network is distinct from old.network
    or new.address is distinct from old.address
    or new.source is distinct from old.source
  then
    raise exception using
      errcode = '23514',
      message = 'merchant release wallet identity is immutable; create a new wallet record';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_merchant_release_wallet_identity_change()
  from public, anon, authenticated, service_role;

drop trigger if exists merchant_release_wallet_identity_immutable
  on public.merchant_release_wallets;
create trigger merchant_release_wallet_identity_immutable
before update on public.merchant_release_wallets
for each row execute function public.prevent_merchant_release_wallet_identity_change();

alter table public.merchant_release_wallets enable row level security;
revoke all on table public.merchant_release_wallets from public, anon, authenticated;
grant select on table public.merchant_release_wallets to service_role;

comment on table public.merchant_release_wallets is
  'Backend-controlled network-specific merchant wallets. Exactly one active verified wallet may be canonical for a merchant and network.';
comment on column public.merchant_release_wallets.address is
  'Full release address. It is exposed only by the Admin deal read-model and is never accepted by a release request.';

alter table public.deals
  add column if not exists usdt_release_wallet_id uuid
    references public.merchant_release_wallets(id) on delete restrict,
  add column if not exists usdt_release_wallet_address text,
  add column if not exists usdt_release_wallet_source text,
  add column if not exists usdt_release_wallet_verified_at timestamptz;

alter table public.deals
  drop constraint if exists deals_usdt_release_wallet_snapshot_check;
alter table public.deals
  add constraint deals_usdt_release_wallet_snapshot_check check (
    (
      usdt_release_wallet_id is null
      and usdt_release_wallet_address is null
      and usdt_release_wallet_source is null
      and usdt_release_wallet_verified_at is null
    )
    or (
      usdt_release_wallet_id is not null
      and nullif(btrim(usdt_release_wallet_address), '') is not null
      and length(usdt_release_wallet_address) <= 256
      and usdt_release_wallet_source = 'merchant_profile'
      and usdt_release_wallet_verified_at is not null
    )
  );

comment on column public.deals.usdt_release_wallet_address is
  'Immutable backend-selected merchant wallet address snapshot captured atomically with USDT release.';

create or replace function public.deal_release_usdt(
  p_deal_id uuid,
  p_actor_id uuid,
  p_tx_hash text,
  p_network text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_wallet public.merchant_release_wallets%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_has_admin_override boolean;
  v_rivant_retained_amount numeric(20, 8);
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'release_usdt', 'admin', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  if nullif(btrim(p_tx_hash), '') is null or length(p_tx_hash) > 200 then
    raise exception using errcode = '22023', message = 'bounded non-empty release TXID is required';
  end if;

  if p_network not in ('TRC20', 'ERC20', 'BEP20') then
    raise exception using errcode = '22023', message = 'unsupported release network';
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if p_network is distinct from v_deal.network then
    raise exception using errcode = '23514', message = 'release network must match the deal network';
  end if;

  if v_deal.status <> 'usdt_release_pending' then
    raise exception using errcode = '23514', message = 'deal must be usdt_release_pending';
  end if;

  if v_deal.usdt_released_at is not null
    or v_deal.usdt_release_tx_hash is not null
    or v_deal.completed_at is not null
  then
    raise exception using errcode = '23514', message = 'USDT release was already recorded';
  end if;

  if v_deal.merchant_usdt_payout_amount is null then
    raise exception using
      errcode = '23514',
      message = 'canonical merchant USDT payout amount is required before release';
  end if;

  if v_deal.merchant_usdt_payout_amount <= 0
    or v_deal.merchant_usdt_payout_amount > v_deal.usdt_amount
  then
    raise exception using
      errcode = '23514',
      message = 'canonical merchant USDT payout amount is outside the allowed range';
  end if;

  v_rivant_retained_amount := v_deal.usdt_amount - v_deal.merchant_usdt_payout_amount;

  v_has_admin_override := coalesce(v_deal.metadata ? 'rub_receipt_admin_override', false);
  if v_deal.client_confirmed_rub_at is null and not v_has_admin_override then
    raise exception using errcode = '23514', message = 'client RUB confirmation is required';
  end if;

  if v_deal.merchant_id is null or v_deal.merchant_accepted_at is null then
    raise exception using errcode = '23514', message = 'assigned and accepted merchant is required';
  end if;

  select wallet.* into v_wallet
  from public.merchant_release_wallets as wallet
  where wallet.merchant_id = v_deal.merchant_id
    and wallet.network = p_network
    and wallet.is_active
    and wallet.verification_status = 'verified'
  order by wallet.verified_at desc, wallet.id
  limit 1
  for key share;

  if not found then
    if exists (
      select 1 from public.merchant_release_wallets as wallet
      where wallet.merchant_id = v_deal.merchant_id and wallet.network = p_network
    ) then
      raise exception using errcode = '23514', message = 'merchant release wallet is not active and verified';
    elsif exists (
      select 1 from public.merchant_release_wallets as wallet
      where wallet.merchant_id = v_deal.merchant_id
    ) then
      raise exception using errcode = '23514', message = 'merchant release wallet network does not match the deal';
    else
      raise exception using errcode = '23514', message = 'merchant release wallet is required';
    end if;
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  perform 1
  from public.deal_payout_plans as p
  where p.deal_id = p_deal_id
  for update;

  perform 1
  from public.deal_payout_parts as part
  where part.deal_id = p_deal_id
  order by part.id
  for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(
    p_deal_id, v_deal.merchant_id, 'fully_sent', true
  );

  if exists (
    select 1
    from public.deals as other_deal
    where other_deal.usdt_release_network = p_network
      and lower(btrim(other_deal.usdt_release_tx_hash)) = lower(btrim(p_tx_hash))
  ) then
    raise exception using errcode = '23505', message = 'release TXID is already recorded for this network';
  end if;

  update public.deals
  set status = 'completed',
      usdt_released_at = v_now,
      usdt_release_tx_hash = btrim(p_tx_hash),
      usdt_release_network = p_network,
      usdt_release_amount = merchant_usdt_payout_amount,
      usdt_release_wallet_id = v_wallet.id,
      usdt_release_wallet_address = v_wallet.address,
      usdt_release_wallet_source = v_wallet.source,
      usdt_release_wallet_verified_at = v_wallet.verified_at,
      completed_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values
  (
    p_deal_id, 'admin', p_actor_id, 'admin_released_usdt',
    v_deal.status, 'completed', p_request_id,
    jsonb_build_object(
      'network', p_network,
      'payout_plan_id', v_plan_id,
      'admin_receipt_override', v_has_admin_override
    )
  ),
  (
    p_deal_id, 'system', null, 'deal_completed',
    v_deal.status, 'completed', p_request_id,
    jsonb_build_object('release_recorded', true)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values
  (
    'admin', p_actor_id, 'release_usdt', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'completed',
      'merchant_id', v_deal.merchant_id,
      'merchant_wallet_id', v_wallet.id,
      'merchant_wallet_address', v_wallet.address,
      'merchant_wallet_source', v_wallet.source,
      'merchant_wallet_verified_at', v_wallet.verified_at,
      'client_usdt_amount', v_deal.usdt_amount,
      'merchant_payout_amount', v_deal.merchant_usdt_payout_amount,
      'rivant_retained_amount', v_rivant_retained_amount,
      'network', p_network,
      'tx_hash', btrim(p_tx_hash),
      'payout_plan_id', v_plan_id,
      'admin_receipt_override', v_has_admin_override
    )
  ),
  (
    'admin', p_actor_id, 'complete_deal', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'release_recorded', true,
      'merchant_id', v_deal.merchant_id,
      'merchant_wallet_id', v_wallet.id,
      'merchant_wallet_address', v_wallet.address,
      'client_usdt_amount', v_deal.usdt_amount,
      'merchant_payout_amount', v_deal.merchant_usdt_payout_amount,
      'rivant_retained_amount', v_rivant_retained_amount,
      'network', p_network,
      'tx_hash', btrim(p_tx_hash)
    )
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from public;
revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from anon;
revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from authenticated;
grant execute on function public.deal_release_usdt(uuid, uuid, text, text, uuid) to service_role;

commit;
