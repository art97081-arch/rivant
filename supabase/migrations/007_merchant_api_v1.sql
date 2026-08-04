-- Rivant Merchant API v1: payload-aware idempotency wrappers.
--
-- The Deal Flow v2 registry already protects action/deal/actor reuse. These
-- wrappers add the missing payload fingerprint for merchant actions whose body
-- can change. Do not apply automatically to a shared or production project.

begin;

create table public.merchant_api_request_fingerprints (
  request_id uuid primary key,
  deal_id uuid not null references public.deals(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,
  request_fingerprint text not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint merchant_api_request_action_check check (nullif(btrim(action), '') is not null),
  constraint merchant_api_request_fingerprint_check check (request_fingerprint ~ '^[0-9a-f]{64}$')
);

alter table public.merchant_api_request_fingerprints enable row level security;
revoke all on table public.merchant_api_request_fingerprints from public, anon, authenticated, service_role;

comment on table public.merchant_api_request_fingerprints is
  'Server-only payload fingerprints for merchant RPC retries. It commits atomically with the underlying Deal Flow v2 request.';

create or replace function public.merchant_api_assert_request_payload_v1(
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
  v_existing public.merchant_api_request_fingerprints%rowtype;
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

  insert into public.merchant_api_request_fingerprints (
    request_id, deal_id, actor_id, action, request_fingerprint
  ) values (
    p_request_id, p_deal_id, p_actor_id, p_action, v_fingerprint
  )
  on conflict (request_id) do nothing
  returning request_id into v_inserted;

  if v_inserted is not null then
    return;
  end if;

  select request.* into strict v_existing
  from public.merchant_api_request_fingerprints as request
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

create or replace function public.deal_create_payout_plan_merchant_api_v1(
  p_deal_id uuid,
  p_actor_id uuid,
  p_parts_count smallint,
  p_parts jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  perform public.merchant_api_assert_request_payload_v1(
    p_request_id,
    p_deal_id,
    p_actor_id,
    'create_payout_plan',
    jsonb_build_object('parts_count', p_parts_count, 'parts', p_parts)
  );

  return public.deal_create_payout_plan(
    p_deal_id, p_actor_id, p_parts_count, p_parts, p_request_id
  );
end;
$$;

create or replace function public.deal_mark_payout_part_sent_merchant_api_v1(
  p_deal_id uuid,
  p_actor_id uuid,
  p_part_id uuid,
  p_proof_url text,
  p_proof_reference text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  perform public.merchant_api_assert_request_payload_v1(
    p_request_id,
    p_deal_id,
    p_actor_id,
    'mark_payout_part_sent',
    jsonb_build_object(
      'part_id', p_part_id,
      'proof_url', nullif(btrim(p_proof_url), ''),
      'proof_reference', nullif(btrim(p_proof_reference), '')
    )
  );

  return public.deal_mark_payout_part_sent(
    p_deal_id,
    p_actor_id,
    p_part_id,
    p_proof_url,
    p_proof_reference,
    p_request_id
  );
end;
$$;

revoke all on function public.merchant_api_assert_request_payload_v1(
  uuid, uuid, uuid, text, jsonb
) from public, anon, authenticated;
grant execute on function public.merchant_api_assert_request_payload_v1(
  uuid, uuid, uuid, text, jsonb
) to service_role;

revoke all on function public.deal_create_payout_plan_merchant_api_v1(
  uuid, uuid, smallint, jsonb, uuid
) from public, anon, authenticated;
grant execute on function public.deal_create_payout_plan_merchant_api_v1(
  uuid, uuid, smallint, jsonb, uuid
) to service_role;

revoke all on function public.deal_mark_payout_part_sent_merchant_api_v1(
  uuid, uuid, uuid, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.deal_mark_payout_part_sent_merchant_api_v1(
  uuid, uuid, uuid, text, text, uuid
) to service_role;

commit;
