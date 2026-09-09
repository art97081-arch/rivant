-- Rivant Auth v1 extension: Client phone OTP and guest deal recovery.
--
-- Repository artifact only. Apply after 010 and 011 to isolated staging.
-- This migration does not change Pricing Engine inputs, spreads, commissions,
-- or rate calculation. Guest and registered deals use the same backend quote.

begin;

alter table public.client_external_identities
  drop constraint client_external_identities_provider_check;

alter table public.client_external_identities
  add constraint client_external_identities_provider_check
  check (provider in ('telegram', 'email', 'phone'));

alter table public.client_auth_states
  drop constraint client_auth_states_primary_provider_check;

alter table public.client_auth_states
  add constraint client_auth_states_primary_provider_check
  check (primary_provider in ('telegram', 'email', 'phone'));

alter table public.auth_v1_sessions
  drop constraint auth_v1_sessions_auth_method_check;

alter table public.auth_v1_sessions
  add constraint auth_v1_sessions_auth_method_check
  check (
    auth_method in (
      'telegram_oidc',
      'supabase_telegram_mfa',
      'supabase_email_otp_mfa',
      'supabase_phone_otp_mfa',
      'supabase_password_mfa'
    )
  );

alter table public.auth_audit_logs
  drop constraint auth_audit_logs_event_type_check;

alter table public.auth_audit_logs
  add constraint auth_audit_logs_event_type_check
  check (
    event_type in (
      'client_telegram_account_created',
      'client_email_account_created',
      'client_phone_account_created',
      'client_registered',
      'client_mfa_enabled',
      'client_login',
      'guest_session_created',
      'merchant_invite_created',
      'merchant_invite_revoked',
      'merchant_invite_consumed',
      'merchant_registered',
      'merchant_activated',
      'merchant_suspended',
      'mfa_enrolled',
      'mfa_verified',
      'merchant_login',
      'staff_login',
      'staff_invite_created',
      'staff_invite_revoked',
      'staff_invite_consumed',
      'staff_registered',
      'staff_mfa_enabled',
      'staff_activated',
      'staff_suspended',
      'staff_reactivated',
      'session_revoked',
      'recovery_security_action'
    )
  );

alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;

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
      'complete_deal',
      'guest_contact_viewed'
    )
  );

create table public.guest_deal_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  profile_id uuid not null unique references public.profiles(id) on delete cascade,
  contact_ciphertext text not null check (char_length(contact_ciphertext) between 16 and 512),
  contact_masked text not null check (char_length(contact_masked) between 3 and 64),
  active_deal_id uuid unique references public.deals(id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at)
);

create index guest_deal_sessions_active_idx
on public.guest_deal_sessions(expires_at)
where revoked_at is null;

alter table public.guest_deal_sessions enable row level security;

revoke all on table public.guest_deal_sessions from public, anon, authenticated, service_role;

create or replace function public.auth_v1_assert_internal_aal2(
  p_actor_id uuid,
  p_actor_session_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  select profile.role into v_role
  from public.auth_v1_sessions session
  join public.profiles profile on profile.id = session.profile_id
  join public.staff_auth_accounts account on account.profile_id = profile.id
  where session.id = p_actor_session_id
    and session.profile_id = p_actor_id
    and session.auth_method = 'supabase_password_mfa'
    and session.mfa_verified_at is not null
    and session.revoked_at is null
    and session.expires_at > now()
    and profile.role in ('admin', 'support')
    and profile.status = 'active'
    and account.role = profile.role
    and account.status = 'active'
    and account.mfa_required
    and account.mfa_verified_at is not null
  for update of session, profile, account;

  if v_role is null then
    raise exception using errcode = '42501', message = 'active Admin or Support AAL2 session is required';
  end if;

  return v_role;
end;
$$;

create or replace function public.auth_v1_upsert_client_identity(
  p_provider text,
  p_provider_subject text,
  p_auth_user_id uuid,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_profile_id uuid;
  v_created boolean := false;
  v_display_name text := nullif(left(trim(coalesce(p_display_name, '')), 120), '');
  v_created_event text;
begin
  if p_provider not in ('telegram', 'email', 'phone')
    or char_length(p_provider_subject) not between 1 and 128
    or not exists (select 1 from auth.users where id = p_auth_user_id)
  then
    raise exception using errcode = '22023', message = 'invalid client identity';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_provider_subject, 0));

  select profile_id into v_profile_id
  from public.client_external_identities
  where provider = p_provider and provider_subject = p_provider_subject
  for update;

  if found then
    if v_profile_id <> p_auth_user_id then
      raise exception using errcode = '42501', message = 'identity substitution rejected';
    end if;
    update public.client_external_identities
    set last_login_at = now()
    where provider = p_provider and provider_subject = p_provider_subject;
  else
    select * into v_profile from public.profiles where id = p_auth_user_id for update;
    if found and v_profile.role <> 'client' then
      raise exception using errcode = '42501', message = 'staff profile cannot become a client';
    end if;
    if found and v_profile.metadata ->> 'access_mode' = 'guest' then
      raise exception using errcode = '42501', message = 'guest identity conversion requires a dedicated recovery flow';
    end if;

    v_profile_id := p_auth_user_id;
    if not found then
      v_created := true;
      insert into public.profiles (id, role, display_name, status, metadata)
      values (v_profile_id, 'client', v_display_name, 'paused', '{"auth_version":"v1"}'::jsonb);
    end if;

    insert into public.client_external_identities (provider, provider_subject, profile_id)
    values (p_provider, p_provider_subject, v_profile_id);

    insert into public.client_auth_states (profile_id, primary_provider, status)
    values (v_profile_id, p_provider, 'pending_mfa')
    on conflict (profile_id) do update
      set primary_provider = public.client_auth_states.primary_provider;

    v_created_event := case p_provider
      when 'telegram' then 'client_telegram_account_created'
      when 'email' then 'client_email_account_created'
      else 'client_phone_account_created'
    end;

    insert into public.auth_audit_logs (event_type, subject_profile_id, metadata)
    values (v_created_event, v_profile_id, jsonb_build_object('provider', p_provider));
  end if;

  insert into public.auth_audit_logs (event_type, subject_profile_id, metadata)
  values ('client_registered', v_profile_id, jsonb_build_object('provider', p_provider, 'created', v_created));

  return jsonb_build_object(
    'profile_id', v_profile_id,
    'provider', p_provider,
    'created', v_created
  );
end;
$$;

create or replace function public.guest_deal_create_session(
  p_profile_id uuid,
  p_token_hash text,
  p_contact_ciphertext text,
  p_contact_masked text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.guest_deal_sessions;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$'
    or char_length(p_contact_ciphertext) not between 16 and 512
    or char_length(p_contact_masked) not between 3 and 64
    or p_expires_at <= now()
    or p_expires_at > now() + interval '30 days 5 minutes'
  then
    raise exception using errcode = '22023', message = 'invalid guest session parameters';
  end if;

  if not exists (
    select 1
    from auth.users
    where id = p_profile_id
      and email is null
      and phone is null
      and raw_user_meta_data ->> 'auth_v1_kind' = 'guest_deal'
  ) then
    raise exception using errcode = '42501', message = 'anonymous guest identity is required';
  end if;

  if exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception using errcode = '23505', message = 'guest profile already exists';
  end if;

  insert into public.profiles (id, role, display_name, status, metadata)
  values (
    p_profile_id,
    'client',
    null,
    'active',
    '{"auth_version":"guest_v1","access_mode":"guest"}'::jsonb
  );

  insert into public.guest_deal_sessions (
    token_hash, profile_id, contact_ciphertext, contact_masked, expires_at
  ) values (
    p_token_hash, p_profile_id, p_contact_ciphertext, p_contact_masked, p_expires_at
  ) returning * into v_session;

  insert into public.auth_audit_logs (event_type, subject_profile_id, metadata)
  values ('guest_session_created', p_profile_id, '{"access_mode":"guest"}'::jsonb);

  return jsonb_build_object(
    'session_id', v_session.id,
    'profile_id', v_session.profile_id,
    'active_deal_id', v_session.active_deal_id,
    'expires_at', v_session.expires_at
  );
end;
$$;

create or replace function public.guest_deal_resolve_session(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.guest_deal_sessions;
  v_recovery_deal_id uuid;
  v_recovery_deal_count integer;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'invalid guest session token';
  end if;

  select * into v_session
  from public.guest_deal_sessions
  where token_hash = p_token_hash
    and revoked_at is null
    and expires_at > now()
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
    select deal.id, count(*) over ()
    into v_recovery_deal_id, v_recovery_deal_count
    from public.deals deal
    where deal.client_id = v_session.profile_id
      and deal.metadata ->> 'source' = 'guest_api_v1'
      and deal.metadata ->> 'access_mode' = 'guest'
      and deal.status not in ('completed', 'cancelled', 'expired')
    order by deal.created_at, deal.id
    limit 1;

    v_recovery_deal_count := coalesce(v_recovery_deal_count, 0);

    if v_recovery_deal_count > 1 then
      raise exception using errcode = '23505', message = 'guest session has ambiguous active deals';
    end if;
    if v_recovery_deal_count = 1 then
      v_session.active_deal_id := v_recovery_deal_id;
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

create or replace function public.guest_deal_update_contact(
  p_session_id uuid,
  p_profile_id uuid,
  p_contact_ciphertext text,
  p_contact_masked text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if char_length(p_contact_ciphertext) not between 16 and 512
    or char_length(p_contact_masked) not between 3 and 64
  then
    raise exception using errcode = '22023', message = 'invalid guest contact';
  end if;

  update public.guest_deal_sessions
  set
    contact_ciphertext = p_contact_ciphertext,
    contact_masked = p_contact_masked,
    last_seen_at = now()
  where id = p_session_id
    and profile_id = p_profile_id
    and revoked_at is null
    and expires_at > now();

  if not found then
    raise exception using errcode = 'P0002', message = 'guest session not found';
  end if;
end;
$$;

create or replace function public.guest_deal_attach(
  p_session_id uuid,
  p_profile_id uuid,
  p_deal_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.deals deal
    where deal.id = p_deal_id
      and deal.client_id = p_profile_id
      and deal.metadata ->> 'source' = 'guest_api_v1'
      and deal.metadata ->> 'access_mode' = 'guest'
  ) then
    raise exception using errcode = '42501', message = 'guest deal ownership rejected';
  end if;

  update public.guest_deal_sessions
  set active_deal_id = p_deal_id, last_seen_at = now()
  where id = p_session_id
    and profile_id = p_profile_id
    and revoked_at is null
    and expires_at > now()
    and (
      active_deal_id is null
      or active_deal_id = p_deal_id
      or exists (
        select 1 from public.deals previous_deal
        where previous_deal.id = active_deal_id
          and previous_deal.status in ('completed', 'cancelled', 'expired')
      )
    );

  if not found then
    raise exception using errcode = '23505', message = 'guest session already has another active deal';
  end if;
end;
$$;

create or replace function public.guest_deal_read_contact(
  p_actor_id uuid,
  p_actor_session_id uuid,
  p_deal_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_session public.guest_deal_sessions;
begin
  v_role := public.auth_v1_assert_internal_aal2(p_actor_id, p_actor_session_id);

  select session.* into v_session
  from public.guest_deal_sessions session
  join public.deals deal
    on deal.id = p_deal_id
   and deal.id = session.active_deal_id
   and deal.client_id = session.profile_id
  where session.revoked_at is null
    and session.expires_at > now();

  if not found then
    raise exception using errcode = 'P0002', message = 'guest contact not found';
  end if;

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, payload
  ) values (
    v_role,
    p_actor_id,
    'guest_contact_viewed',
    'deal',
    p_deal_id,
    p_deal_id,
    '{"access_mode":"guest","contact_channel":"telegram"}'::jsonb
  );

  return jsonb_build_object(
    'contact_ciphertext', v_session.contact_ciphertext,
    'contact_masked', v_session.contact_masked
  );
end;
$$;

revoke all on function public.auth_v1_assert_internal_aal2(uuid, uuid) from public, anon, authenticated;
revoke all on function public.guest_deal_create_session(uuid, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.guest_deal_resolve_session(text) from public, anon, authenticated;
revoke all on function public.guest_deal_update_contact(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.guest_deal_attach(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.guest_deal_read_contact(uuid, uuid, uuid) from public, anon, authenticated;

grant execute on function public.auth_v1_assert_internal_aal2(uuid, uuid) to service_role;
grant execute on function public.guest_deal_create_session(uuid, text, text, text, timestamptz) to service_role;
grant execute on function public.guest_deal_resolve_session(text) to service_role;
grant execute on function public.guest_deal_update_contact(uuid, uuid, text, text) to service_role;
grant execute on function public.guest_deal_attach(uuid, uuid, uuid) to service_role;
grant execute on function public.guest_deal_read_contact(uuid, uuid, uuid) to service_role;

commit;
