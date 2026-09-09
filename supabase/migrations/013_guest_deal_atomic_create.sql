-- Rivant Guest Deals v1: atomic create, recovery, and session binding.
--
-- Repository artifact only. Apply after 012 to an isolated environment first.
-- The RPC keeps Pricing Engine v1 as the only writer of deal economics while
-- serializing every create attempt for one opaque guest session.

begin;

create or replace function public.guest_deal_resolve_session(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.guest_deal_sessions;
  v_recovery_deal_ids uuid[];
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'invalid guest session token';
  end if;

  select session.* into v_session
  from public.guest_deal_sessions session
  where session.token_hash = p_token_hash
    and session.revoked_at is null
    and session.expires_at > now()
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'guest session not found';
  end if;

  if not exists (
    select 1
    from public.profiles profile
    where profile.id = v_session.profile_id
      and profile.role = 'client'
      and profile.status = 'active'
      and profile.metadata ->> 'access_mode' = 'guest'
  ) or exists (
    select 1 from public.client_auth_states state where state.profile_id = v_session.profile_id
  ) then
    raise exception using errcode = '42501', message = 'guest profile is unavailable';
  end if;

  if v_session.active_deal_id is not null and exists (
    select 1 from public.deals active_deal
    where active_deal.id = v_session.active_deal_id
      and active_deal.status in ('completed', 'cancelled', 'expired')
  ) then
    v_session.active_deal_id := null;
  end if;

  if v_session.active_deal_id is null then
    select array_agg(deal.id order by deal.created_at, deal.id)
    into v_recovery_deal_ids
    from public.deals deal
    where deal.client_id = v_session.profile_id
      and deal.metadata ->> 'access_mode' = 'guest'
      and deal.status not in ('completed', 'cancelled', 'expired');

    if cardinality(coalesce(v_recovery_deal_ids, '{}'::uuid[])) > 1 then
      raise exception using errcode = '23505', message = 'guest session has ambiguous active deals';
    end if;
    if cardinality(coalesce(v_recovery_deal_ids, '{}'::uuid[])) = 1 then
      v_session.active_deal_id := v_recovery_deal_ids[1];
    end if;
  end if;

  update public.guest_deal_sessions
  set last_seen_at = now(), active_deal_id = v_session.active_deal_id
  where id = v_session.id;

  return jsonb_build_object(
    'session_id', v_session.id,
    'profile_id', v_session.profile_id,
    'active_deal_id', v_session.active_deal_id,
    'expires_at', v_session.expires_at
  );
end;
$$;

create or replace function public.guest_deal_create_atomic_v1(
  p_token_hash text,
  p_request_id uuid,
  p_rub_amount numeric,
  p_rapira_rate numeric,
  p_rapira_rate_fetched_at timestamptz,
  p_payment_details jsonb,
  p_network text,
  p_contact_ciphertext text,
  p_contact_masked text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_session public.guest_deal_sessions%rowtype;
  v_deal public.deals%rowtype;
  v_deal_id uuid;
  v_active_deal_ids uuid[];
begin
  if p_token_hash !~ '^[0-9a-f]{64}$'
    or p_request_id is null
    or char_length(p_contact_ciphertext) not between 16 and 512
    or char_length(p_contact_masked) not between 3 and 64
  then
    raise exception using errcode = '22023', message = 'invalid guest deal parameters';
  end if;

  -- The advisory lock gives one stable serialization key even if a future
  -- schema change moves the session row. The row lock protects current state.
  perform pg_advisory_xact_lock(hashtextextended('guest-deal:' || p_token_hash, 0));

  select session.* into v_session
  from public.guest_deal_sessions session
  where session.token_hash = p_token_hash
    and session.revoked_at is null
    and session.expires_at > now()
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'guest session not found';
  end if;

  if not exists (
    select 1
    from public.profiles profile
    where profile.id = v_session.profile_id
      and profile.role = 'client'
      and profile.status = 'active'
      and profile.metadata ->> 'access_mode' = 'guest'
  ) or exists (
    select 1 from public.client_auth_states state where state.profile_id = v_session.profile_id
  ) then
    raise exception using errcode = '42501', message = 'guest profile is unavailable';
  end if;

  update public.guest_deal_sessions
  set contact_ciphertext = p_contact_ciphertext,
      contact_masked = p_contact_masked,
      last_seen_at = now()
  where id = v_session.id;

  -- Check this key before the active-deal shortcut. A retry with a changed
  -- payload must fail rather than silently returning a different response.
  begin
    v_deal_id := public.deal_create_priced_idempotent_v1(
      p_request_id,
      v_session.profile_id,
      p_rub_amount,
      null,
      null,
      p_payment_details,
      p_network,
      null,
      jsonb_build_object(
        'access_mode', 'guest',
        'entrypoint', 'guest_api_v1',
        'guest_session_id', v_session.id
      )
    );
  exception
    when no_data_found then
      v_deal_id := null;
  end;

  if v_deal_id is not null then
    select deal.* into v_deal
    from public.deals deal
    where deal.id = v_deal_id
      and deal.client_id = v_session.profile_id
      and deal.metadata ->> 'access_mode' = 'guest';

    if not found then
      raise exception using errcode = '42501', message = 'guest deal ownership rejected';
    end if;

    return jsonb_build_object(
      'deal_id', v_deal.id,
      'profile_id', v_session.profile_id,
      'created', false,
      'result', 'idempotent_retry'
    );
  end if;

  if v_session.active_deal_id is not null then
    select deal.* into v_deal
    from public.deals deal
    where deal.id = v_session.active_deal_id
      and deal.client_id = v_session.profile_id
      and deal.metadata ->> 'access_mode' = 'guest';

    if not found then
      raise exception using errcode = '42501', message = 'guest active deal ownership rejected';
    end if;

    if v_deal.status not in ('completed', 'cancelled', 'expired') then
      return jsonb_build_object(
        'deal_id', v_deal.id,
        'profile_id', v_session.profile_id,
        'created', false,
        'result', 'active_deal'
      );
    end if;

    update public.guest_deal_sessions
    set active_deal_id = null
    where id = v_session.id;
    v_session.active_deal_id := null;
  end if;

  -- Recover a historical unbound active deal before creating anything. This
  -- also fails closed if data from the old non-atomic path is ambiguous.
  select array_agg(deal.id order by deal.created_at, deal.id)
  into v_active_deal_ids
  from public.deals deal
  where deal.client_id = v_session.profile_id
    and deal.metadata ->> 'access_mode' = 'guest'
    and deal.status not in ('completed', 'cancelled', 'expired');

  if cardinality(coalesce(v_active_deal_ids, '{}'::uuid[])) > 1 then
    raise exception using errcode = '23505', message = 'guest session has ambiguous active deals';
  end if;

  if cardinality(coalesce(v_active_deal_ids, '{}'::uuid[])) = 1 then
    v_deal_id := v_active_deal_ids[1];
    update public.guest_deal_sessions
    set active_deal_id = v_deal_id
    where id = v_session.id;
    return jsonb_build_object(
      'deal_id', v_deal_id,
      'profile_id', v_session.profile_id,
      'created', false,
      'result', 'recovered_active_deal'
    );
  end if;

  if p_rapira_rate is null or p_rapira_rate_fetched_at is null then
    raise exception using errcode = 'P0002', message = 'guest deal creation requires a pricing quote';
  end if;

  v_deal_id := public.deal_create_priced_idempotent_v1(
    p_request_id,
    v_session.profile_id,
    p_rub_amount,
    p_rapira_rate,
    p_rapira_rate_fetched_at,
    p_payment_details,
    p_network,
    null,
    jsonb_build_object(
      'access_mode', 'guest',
      'entrypoint', 'guest_api_v1',
      'guest_session_id', v_session.id
    )
  );

  select deal.* into v_deal
  from public.deals deal
  where deal.id = v_deal_id
    and deal.client_id = v_session.profile_id
    and deal.metadata ->> 'access_mode' = 'guest';

  if not found then
    raise exception using errcode = '42501', message = 'guest deal ownership rejected';
  end if;

  update public.guest_deal_sessions
  set active_deal_id = v_deal_id,
      last_seen_at = now()
  where id = v_session.id
    and active_deal_id is null;

  if not found then
    raise exception using errcode = '40001', message = 'guest session binding was lost';
  end if;

  return jsonb_build_object(
    'deal_id', v_deal_id,
    'profile_id', v_session.profile_id,
    'created', true,
    'result', 'created'
  );
end;
$$;

-- The application no longer performs post-create attachment. Keeping execute
-- revoked prevents a future adapter from accidentally restoring that race.
revoke execute on function public.guest_deal_attach(uuid, uuid, uuid) from service_role;

revoke all on function public.guest_deal_create_atomic_v1(
  text, uuid, numeric, numeric, timestamptz, jsonb, text, text, text
) from public, anon, authenticated, service_role;
grant execute on function public.guest_deal_create_atomic_v1(
  text, uuid, numeric, numeric, timestamptz, jsonb, text, text, text
) to service_role;

revoke all on function public.guest_deal_resolve_session(text) from public, anon, authenticated, service_role;
grant execute on function public.guest_deal_resolve_session(text) to service_role;

commit;
