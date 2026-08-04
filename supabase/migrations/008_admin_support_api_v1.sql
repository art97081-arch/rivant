-- Rivant Admin/Support API v1: payload-aware idempotency wrappers and
-- an audited support-case review transition.
-- Do not apply automatically to a shared or production project.

begin;

create table public.admin_api_request_fingerprints (
  request_id uuid primary key,
  deal_id uuid not null references public.deals(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,
  request_fingerprint text not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint admin_api_request_action_check check (nullif(btrim(action), '') is not null),
  constraint admin_api_request_fingerprint_check check (request_fingerprint ~ '^[0-9a-f]{64}$')
);

alter table public.admin_api_request_fingerprints enable row level security;
revoke all on table public.admin_api_request_fingerprints from public, anon, authenticated, service_role;

create or replace function public.admin_api_assert_request_payload_v1(
  p_request_id uuid,
  p_deal_id uuid,
  p_actor_id uuid,
  p_action text,
  p_payload jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_fingerprint text;
  v_inserted uuid;
  v_existing public.admin_api_request_fingerprints%rowtype;
begin
  if p_request_id is null or p_deal_id is null or p_actor_id is null then
    raise exception using errcode = '22023', message = 'request, deal, and actor IDs are required';
  end if;
  if nullif(btrim(p_action), '') is null or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = 'bounded action and object payload are required';
  end if;

  v_fingerprint := encode(
    digest(
      convert_to(
        jsonb_build_object(
          'deal_id', p_deal_id,
          'actor_id', p_actor_id,
          'action', p_action,
          'payload', p_payload
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  insert into public.admin_api_request_fingerprints (
    request_id, deal_id, actor_id, action, request_fingerprint
  ) values (
    p_request_id, p_deal_id, p_actor_id, p_action, v_fingerprint
  )
  on conflict (request_id) do nothing
  returning request_id into v_inserted;

  if v_inserted is not null then return; end if;

  select request.* into strict v_existing
  from public.admin_api_request_fingerprints as request
  where request.request_id = p_request_id
  for update;

  if v_existing.deal_id <> p_deal_id
    or v_existing.actor_id <> p_actor_id
    or v_existing.action <> p_action
    or v_existing.request_fingerprint <> v_fingerprint
  then
    raise exception using errcode = '23514', message = 'idempotency key payload conflict';
  end if;
end;
$$;

create or replace function public.deal_confirm_usdt_received_admin_api_v1(
  p_deal_id uuid,
  p_actor_id uuid,
  p_source text,
  p_reason text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  perform public.admin_api_assert_request_payload_v1(
    p_request_id, p_deal_id, p_actor_id, 'confirm_usdt_received',
    jsonb_build_object('source', p_source, 'reason', nullif(btrim(p_reason), ''))
  );
  return public.deal_confirm_usdt_received(
    p_deal_id, p_actor_id, 'admin', p_source, p_reason, p_request_id
  );
end;
$$;

create or replace function public.deal_assign_executor_admin_api_v1(
  p_deal_id uuid,
  p_actor_id uuid,
  p_merchant_id uuid,
  p_payment_method_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_canonical_method uuid;
  v_status text;
  v_assigned_merchant uuid;
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  perform public.admin_api_assert_request_payload_v1(
    p_request_id, p_deal_id, p_actor_id, 'assign_executor',
    jsonb_build_object('merchant_id', p_merchant_id, 'payment_method_id', p_payment_method_id)
  );

  select d.payment_method_id, d.status, d.merchant_id
  into strict v_canonical_method, v_status, v_assigned_merchant
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_canonical_method is null and p_payment_method_id is null then
    raise exception using errcode = '23514', message = 'payment method is required for assignment';
  end if;

  if v_canonical_method is null then
    if v_status <> 'usdt_received' or v_assigned_merchant is not null then
      raise exception using errcode = '23514', message = 'payment method may be selected only during assignment';
    end if;

    perform 1
    from public.merchant_methods as method
    join public.deals as deal on deal.id = p_deal_id
    where method.id = p_payment_method_id
      and method.merchant_id = p_merchant_id
      and method.is_active
      and deal.rub_amount between method.min_rub and method.max_rub
      and (method.daily_limit_rub is null or method.daily_limit_rub >= deal.rub_amount)
      and (method.available_rub is null or method.available_rub >= deal.rub_amount)
    for key share of method;
    if not found then
      raise exception using errcode = '23514', message = 'merchant payment method is incompatible with the deal';
    end if;

    update public.deals
    set payment_method_id = p_payment_method_id
    where id = p_deal_id;
  elsif p_payment_method_id is not null and v_canonical_method is distinct from p_payment_method_id then
    raise exception using errcode = '23514', message = 'payment method does not match the canonical deal method';
  end if;

  return public.deal_assign_executor(p_deal_id, p_actor_id, p_merchant_id, p_request_id);
end;
$$;

create or replace function public.deal_resolve_support_case_admin_api_v1(
  p_deal_id uuid,
  p_case_id uuid,
  p_actor_id uuid,
  p_resolution text,
  p_target_status text,
  p_reason text,
  p_admin_override boolean,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin', 'support']);
  perform public.admin_api_assert_request_payload_v1(
    p_request_id, p_deal_id, p_actor_id, 'resolve_support_case',
    jsonb_build_object(
      'case_id', p_case_id,
      'resolution', nullif(btrim(p_resolution), ''),
      'target_status', p_target_status,
      'reason', nullif(btrim(p_reason), ''),
      'admin_override', p_admin_override
    )
  );
  return public.deal_resolve_support_case(
    p_deal_id,
    p_case_id,
    p_actor_id,
    p_resolution,
    p_target_status,
    p_reason,
    p_admin_override,
    p_request_id
  );
end;
$$;

create or replace function public.deal_release_usdt_admin_api_v1(
  p_deal_id uuid,
  p_actor_id uuid,
  p_tx_hash text,
  p_network text,
  p_note text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
  v_note text := nullif(btrim(p_note), '');
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  if v_note is not null and length(v_note) > 1000 then
    raise exception using errcode = '22023', message = 'release note is too long';
  end if;
  perform public.admin_api_assert_request_payload_v1(
    p_request_id, p_deal_id, p_actor_id, 'release_usdt',
    jsonb_build_object(
      'tx_hash', nullif(btrim(p_tx_hash), ''),
      'network', p_network,
      'note', v_note
    )
  );

  v_result := public.deal_release_usdt(p_deal_id, p_actor_id, p_tx_hash, p_network, p_request_id);
  if v_note is not null then
    update public.audit_logs
    set payload = payload || jsonb_build_object('note', v_note)
    where request_id = p_request_id
      and action = 'release_usdt'
      and actor_id = p_actor_id
      and deal_id = p_deal_id;
  end if;
  return v_result;
end;
$$;

create or replace function public.deal_review_support_case_admin_api_v1(
  p_deal_id uuid,
  p_case_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text;
  v_deal public.deals%rowtype;
  v_case public.deal_support_cases%rowtype;
  v_retry jsonb;
  v_result jsonb;
begin
  v_actor_role := public.deal_rpc_assert_actor(p_actor_id, array['admin', 'support']);
  v_retry := public.deal_rpc_begin_request(
    p_request_id, p_deal_id, 'review_support_case', v_actor_role, p_actor_id
  );
  if v_retry is not null then return v_retry; end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  select c.* into strict v_case
  from public.deal_support_cases as c
  where c.id = p_case_id and c.deal_id = p_deal_id
  for update;

  if v_deal.status <> 'support_review' or v_case.status <> 'open' then
    raise exception using errcode = '23514', message = 'open support case in support_review is required';
  end if;

  update public.deal_support_cases set status = 'in_review' where id = p_case_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id,
    case when v_actor_role = 'support' then 'support' else 'admin' end,
    p_actor_id,
    'support_review_started',
    v_deal.status,
    v_deal.status,
    p_request_id,
    jsonb_build_object('support_case_id', p_case_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id
  ) values (
    v_actor_role,
    p_actor_id,
    'support_review_started',
    'deal_support_case',
    p_case_id,
    p_deal_id,
    p_request_id
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object('support_case_id', p_case_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

revoke all on function public.admin_api_assert_request_payload_v1(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_api_assert_request_payload_v1(uuid, uuid, uuid, text, jsonb) to service_role;

revoke all on function public.deal_confirm_usdt_received_admin_api_v1(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.deal_confirm_usdt_received_admin_api_v1(uuid, uuid, text, text, uuid) to service_role;

revoke all on function public.deal_assign_executor_admin_api_v1(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.deal_assign_executor_admin_api_v1(uuid, uuid, uuid, uuid, uuid) to service_role;

revoke all on function public.deal_resolve_support_case_admin_api_v1(uuid, uuid, uuid, text, text, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.deal_resolve_support_case_admin_api_v1(uuid, uuid, uuid, text, text, text, boolean, uuid) to service_role;

revoke all on function public.deal_release_usdt_admin_api_v1(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.deal_release_usdt_admin_api_v1(uuid, uuid, text, text, text, uuid) to service_role;

revoke all on function public.deal_review_support_case_admin_api_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.deal_review_support_case_admin_api_v1(uuid, uuid, uuid, uuid) to service_role;

commit;
