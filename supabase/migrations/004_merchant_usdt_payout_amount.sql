-- Rivant Deal Flow v2 canonical merchant payout amount.
--
-- This migration deliberately does not backfill existing deals. A legacy deal
-- without a server-defined merchant_usdt_payout_amount must remain blocked from
-- USDT release until a future audited server-side reconciliation action exists.
-- Do not apply automatically to a shared or production Supabase project.

begin;

alter table public.deals
  add column if not exists merchant_usdt_payout_amount numeric(18, 8);

alter table public.deals
  drop constraint if exists deals_merchant_usdt_payout_amount_check;

alter table public.deals
  add constraint deals_merchant_usdt_payout_amount_check check (
    merchant_usdt_payout_amount is null
    or (
      merchant_usdt_payout_amount > 0
      and merchant_usdt_payout_amount <= usdt_amount
    )
  );

comment on column public.deals.merchant_usdt_payout_amount is
  'Canonical server-defined USDT amount payable to the assigned merchant. It is distinct from the client USDT amount and must never be accepted from frontend release input. NULL legacy deals are blocked from release.';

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
