-- Rivant Client API v1: atomic idempotency for priced deal creation.
--
-- Server-only migration. Do not apply automatically to a shared or production
-- Supabase project. The wrapper preserves Pricing Engine v1 as the only writer
-- of deal economics and snapshots.

begin;

create table public.deal_create_requests (
  request_id uuid primary key,
  client_id uuid not null references public.profiles(id) on delete restrict,
  request_fingerprint text not null,
  deal_id uuid unique references public.deals(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  constraint deal_create_requests_fingerprint_check check (
    request_fingerprint ~ '^[0-9a-f]{64}$'
  ),
  constraint deal_create_requests_completion_check check (
    (deal_id is null and completed_at is null)
    or (deal_id is not null and completed_at is not null)
  )
);

alter table public.deal_create_requests enable row level security;

revoke all on table public.deal_create_requests from public, anon, authenticated, service_role;

comment on table public.deal_create_requests is
  'Server-only create-deal idempotency registry. Reservation, priced deal, snapshot, events, audit rows, and completion commit atomically.';
comment on column public.deal_create_requests.request_fingerprint is
  'SHA-256 of the canonical client actor and create payload. Server-fetched quote fields are intentionally excluded from retry identity.';

create or replace function public.deal_create_priced_idempotent_v1(
  p_request_id uuid,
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
  v_fingerprint text;
  v_inserted_request uuid;
  v_existing public.deal_create_requests%rowtype;
  v_deal_id uuid;
begin
  perform public.deal_rpc_assert_actor(p_client_id, array['client']);

  if p_request_id is null then
    raise exception using errcode = '22023', message = 'request_id is required';
  end if;

  -- jsonb text has deterministic key ordering. Numeric JSON normalization makes
  -- semantically equal RUB values (for example 5000 and 5000.00) the same
  -- request. Rapira quote data is server-fetched and must not break a retry.
  v_fingerprint := encode(
    digest(
      convert_to(
        jsonb_build_object(
          'client_id', p_client_id,
          'rub_amount', trim_scale(p_rub_amount),
          'payment_details', p_payment_details,
          'network', p_network
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  -- A retry lookup is allowed to omit the server-fetched quote. This keeps a
  -- completed idempotent response available even while Rapira is unavailable.
  select request.* into v_existing
  from public.deal_create_requests as request
  where request.request_id = p_request_id
  for update;

  if found then
    if v_existing.client_id <> p_client_id
      or v_existing.request_fingerprint <> v_fingerprint
    then
      raise exception using
        errcode = '23514',
        message = 'request_id was already used with different deal parameters';
    end if;

    if v_existing.deal_id is null or v_existing.completed_at is null then
      raise exception using
        errcode = '40001',
        message = 'idempotent deal creation is not complete';
    end if;

    return v_existing.deal_id;
  end if;

  if p_rapira_rate is null or p_rapira_rate_fetched_at is null then
    raise exception using
      errcode = 'P0002',
      message = 'idempotent deal creation request was not found';
  end if;

  insert into public.deal_create_requests (
    request_id,
    client_id,
    request_fingerprint
  ) values (
    p_request_id,
    p_client_id,
    v_fingerprint
  )
  on conflict (request_id) do nothing
  returning request_id into v_inserted_request;

  if v_inserted_request is null then
    -- INSERT .. ON CONFLICT waits for a concurrent owner of this key. Once it
    -- returns, a successful original transaction is complete and readable.
    select request.* into strict v_existing
    from public.deal_create_requests as request
    where request.request_id = p_request_id
    for update;

    if v_existing.client_id <> p_client_id
      or v_existing.request_fingerprint <> v_fingerprint
    then
      raise exception using
        errcode = '23514',
        message = 'request_id was already used with different deal parameters';
    end if;

    if v_existing.deal_id is null or v_existing.completed_at is null then
      raise exception using
        errcode = '40001',
        message = 'idempotent deal creation is not complete';
    end if;

    return v_existing.deal_id;
  end if;

  v_deal_id := public.deal_create_priced_v1(
    p_client_id,
    p_rub_amount,
    p_rapira_rate,
    p_rapira_rate_fetched_at,
    p_payment_details,
    p_network,
    p_tx_hash,
    p_deal_metadata
  );

  update public.deal_create_requests
  set deal_id = v_deal_id,
      completed_at = clock_timestamp()
  where request_id = p_request_id
    and deal_id is null
    and completed_at is null;

  if not found then
    raise exception using
      errcode = '40001',
      message = 'deal creation idempotency reservation was lost';
  end if;

  return v_deal_id;
end;
$$;

revoke all on function public.deal_create_priced_idempotent_v1(
  uuid, uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.deal_create_priced_idempotent_v1(
  uuid, uuid, numeric, numeric, timestamptz, jsonb, text, text, jsonb
) to service_role;

commit;
