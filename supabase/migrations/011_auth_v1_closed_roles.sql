-- Rivant Auth v1 extension: client Email OTP/TOTP and unified closed roles.
--
-- Repository artifact only. Do not apply this migration to a shared or live
-- project as part of the code change. Apply 010 and 011 to isolated staging,
-- provision the existing root Admin in a controlled operation, and verify the
-- complete Auth v1 flow before a separate production cutover.

alter table public.client_external_identities
drop constraint client_external_identities_provider_check;

alter table public.client_external_identities
add constraint client_external_identities_provider_check
check (provider in ('telegram', 'email'));

create table public.client_auth_states (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  primary_provider text not null check (primary_provider in ('telegram', 'email')),
  status text not null default 'pending_mfa' check (status in ('pending_mfa', 'active', 'suspended')),
  mfa_verified_at timestamptz,
  suspended_at timestamptz,
  suspended_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((suspended_at is null) = (suspended_by is null))
);

create trigger set_client_auth_states_updated_at
before update on public.client_auth_states
for each row execute function public.set_updated_at();

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  role text not null check (role in ('merchant', 'support', 'admin')),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.profiles(id) on delete restrict,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete restrict,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  check ((used_at is null) = (used_by is null)),
  check ((revoked_at is null) = (revoked_by is null))
);

alter table public.auth_audit_logs
add column staff_invite_id uuid references public.staff_invites(id) on delete set null;

-- Preserve any staging-only merchant invites produced while migration 010 was
-- under review. New code reads only staff_invites.
insert into public.staff_invites (
  id, token_hash, role, expires_at, used_at, used_by, revoked_at, revoked_by, created_by, created_at, metadata
)
select
  id, token_hash, 'merchant', expires_at, used_at, used_by, revoked_at, revoked_by, created_by, created_at, metadata
from public.merchant_invites;

alter table public.staff_auth_accounts
  add column role text,
  add column invite_id uuid references public.staff_invites(id) on delete restrict,
  add column status text,
  add column activated_at timestamptz,
  add column activated_by uuid references public.profiles(id) on delete restrict,
  add column suspended_at timestamptz,
  add column suspended_by uuid references public.profiles(id) on delete restrict,
  add column is_bootstrap_root boolean not null default false;

update public.staff_auth_accounts account
set
  role = profile.role,
  status = case when profile.status = 'active' then 'active' else 'suspended' end
from public.profiles profile
where profile.id = account.profile_id
  and profile.role in ('admin', 'support');

insert into public.staff_auth_accounts (
  profile_id,
  login_identifier,
  mfa_required,
  mfa_verified_at,
  created_at,
  updated_at,
  role,
  invite_id,
  status,
  activated_at,
  activated_by,
  suspended_at,
  suspended_by
)
select
  state.profile_id,
  state.login_identifier,
  true,
  state.mfa_verified_at,
  state.created_at,
  state.updated_at,
  'merchant',
  state.invite_id,
  state.status,
  state.activated_at,
  state.activated_by,
  state.suspended_at,
  state.suspended_by
from public.merchant_auth_states state
on conflict (profile_id) do nothing;

alter table public.staff_auth_accounts
  alter column role set not null,
  alter column status set not null,
  add constraint staff_auth_accounts_role_check check (role in ('merchant', 'support', 'admin')),
  add constraint staff_auth_accounts_status_check check (
    status in ('pending_mfa', 'pending_activation', 'active', 'suspended')
  ),
  add constraint staff_auth_accounts_invite_unique unique (invite_id),
  add constraint staff_auth_accounts_activation_pair_check check (
    (activated_at is null) = (activated_by is null)
  ),
  add constraint staff_auth_accounts_suspension_pair_check check (
    (suspended_at is null) = (suspended_by is null)
  ),
  add constraint staff_auth_accounts_bootstrap_check check (
    not is_bootstrap_root or (role = 'admin' and invite_id is null)
  );

-- Existing Telegram clients must enroll TOTP after 011. The old non-MFA
-- Telegram sessions are revoked; no protected request can reuse them.
insert into public.client_auth_states (profile_id, primary_provider, status)
select identity.profile_id, 'telegram', 'pending_mfa'
from public.client_external_identities identity
where identity.provider = 'telegram'
on conflict (profile_id) do nothing;

update public.profiles profile
set status = 'paused'
where profile.role = 'client'
  and exists (
    select 1 from public.client_auth_states state
    where state.profile_id = profile.id and state.status = 'pending_mfa'
  );

update public.auth_v1_sessions
set revoked_at = now()
where auth_method = 'telegram_oidc' and revoked_at is null;

alter table public.auth_v1_sessions
drop constraint auth_v1_sessions_auth_method_check;

alter table public.auth_v1_sessions
add constraint auth_v1_sessions_auth_method_check
check (
  auth_method in (
    'telegram_oidc',
    'supabase_telegram_mfa',
    'supabase_email_otp_mfa',
    'supabase_password_mfa'
  )
);

alter table public.auth_v1_sessions
add constraint auth_v1_sessions_aal2_check
check (
  auth_method = 'telegram_oidc'
  or mfa_verified_at is not null
);

alter table public.auth_audit_logs
drop constraint auth_audit_logs_event_type_check;

alter table public.auth_audit_logs
add constraint auth_audit_logs_event_type_check
check (
  event_type in (
    'client_telegram_account_created',
    'client_email_account_created',
    'client_registered',
    'client_mfa_enabled',
    'client_login',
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

alter table public.client_auth_states enable row level security;
alter table public.staff_invites enable row level security;

revoke all on table public.client_auth_states from public, anon, authenticated;
revoke all on table public.staff_invites from public, anon, authenticated;
revoke insert, update, delete on table public.client_external_identities from service_role;
revoke insert, update, delete on table public.client_auth_states from service_role;
revoke insert, update, delete on table public.staff_invites from service_role;
revoke insert, update, delete on table public.staff_auth_accounts from service_role;
grant select on table public.client_auth_states to service_role;
grant select on table public.staff_invites to service_role;

create index client_auth_states_status_idx on public.client_auth_states(status, created_at);
create index staff_invites_role_created_idx on public.staff_invites(role, created_at desc);
create index staff_invites_pending_idx on public.staff_invites(role, expires_at)
where used_at is null and revoked_at is null;
create index auth_audit_logs_staff_invite_idx on public.auth_audit_logs(staff_invite_id, created_at desc);
create index staff_auth_accounts_role_status_idx on public.staff_auth_accounts(role, status, created_at);

create or replace function public.auth_v1_assert_admin_aal2(
  p_admin_id uuid,
  p_admin_session_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
  from public.auth_v1_sessions session
  join public.profiles profile on profile.id = session.profile_id
  join public.staff_auth_accounts account on account.profile_id = profile.id
  where session.id = p_admin_session_id
    and session.profile_id = p_admin_id
    and session.auth_method = 'supabase_password_mfa'
    and session.mfa_verified_at is not null
    and session.revoked_at is null
    and session.expires_at > now()
    and profile.role = 'admin'
    and profile.status = 'active'
    and account.role = 'admin'
    and account.status = 'active'
    and account.mfa_required
    and account.mfa_verified_at is not null
  for update of session, profile, account;

  if not found then
    raise exception using errcode = '42501', message = 'active Admin AAL2 session is required';
  end if;
end;
$$;

create or replace function public.auth_v1_inspect_staff_invite(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite public.staff_invites;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'invalid invite token';
  end if;

  select * into v_invite
  from public.staff_invites
  where token_hash = p_token_hash;

  if not found
    or v_invite.revoked_at is not null
    or v_invite.used_at is not null
    or v_invite.expires_at <= now()
  then
    raise exception using errcode = '42501', message = 'invite is unavailable';
  end if;

  return jsonb_build_object('role', v_invite.role, 'expires_at', v_invite.expires_at);
end;
$$;

create or replace function public.auth_v1_create_staff_invite(
  p_admin_id uuid,
  p_admin_session_id uuid,
  p_token_hash text,
  p_role text,
  p_expires_at timestamptz,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite_id uuid;
begin
  perform public.auth_v1_assert_admin_aal2(p_admin_id, p_admin_session_id);

  if p_role not in ('merchant', 'support', 'admin')
    or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_expires_at <= now()
    or p_expires_at > now() + interval '30 days'
  then
    raise exception using errcode = '22023', message = 'invalid invite parameters';
  end if;

  insert into public.staff_invites (token_hash, role, expires_at, created_by, metadata)
  values (p_token_hash, p_role, p_expires_at, p_admin_id, coalesce(p_metadata, '{}'::jsonb))
  returning id into v_invite_id;

  insert into public.auth_audit_logs (event_type, actor_profile_id, staff_invite_id, metadata)
  values ('staff_invite_created', p_admin_id, v_invite_id, jsonb_build_object('role', p_role));

  return v_invite_id;
end;
$$;

create or replace function public.auth_v1_revoke_staff_invite(
  p_admin_id uuid,
  p_admin_session_id uuid,
  p_invite_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  perform public.auth_v1_assert_admin_aal2(p_admin_id, p_admin_session_id);

  update public.staff_invites
  set revoked_at = now(), revoked_by = p_admin_id
  where id = p_invite_id and used_at is null and revoked_at is null
  returning role into v_role;

  if v_role is null then
    raise exception using errcode = 'P0002', message = 'active invite not found';
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, staff_invite_id, metadata)
  values ('staff_invite_revoked', p_admin_id, p_invite_id, jsonb_build_object('role', v_role));
end;
$$;

create or replace function public.auth_v1_register_staff(
  p_token_hash text,
  p_user_id uuid,
  p_login_identifier text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite public.staff_invites;
  v_login text := lower(trim(p_login_identifier));
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or char_length(v_login) not between 3 and 254 then
    raise exception using errcode = '22023', message = 'invalid registration parameters';
  end if;

  select * into v_invite
  from public.staff_invites
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'invite not found';
  end if;
  if v_invite.revoked_at is not null then
    raise exception using errcode = '42501', message = 'invite revoked';
  end if;
  if v_invite.expires_at <= now() then
    raise exception using errcode = '42501', message = 'invite expired';
  end if;
  if v_invite.used_at is not null then
    raise exception using errcode = '23505', message = 'invite already used';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception using errcode = '23503', message = 'auth user not found';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception using errcode = '23505', message = 'existing profile cannot consume a staff invite';
  end if;

  insert into public.profiles (id, role, display_name, status, metadata)
  values (p_user_id, v_invite.role, v_login, 'paused', '{"auth_version":"v1"}'::jsonb);

  if v_invite.role = 'merchant' then
    insert into public.merchant_profiles (
      merchant_id, public_code, status, tier, is_online, reserve_rub, completed_deals, metadata
    ) values (
      p_user_id,
      'RV-' || upper(replace(p_user_id::text, '-', '')),
      'under_review',
      'standard',
      false,
      0,
      0,
      '{"auth_version":"v1"}'::jsonb
    );
  end if;

  update public.staff_invites
  set used_at = now(), used_by = p_user_id
  where id = v_invite.id and used_at is null;

  if not found then
    raise exception using errcode = '23505', message = 'invite already used';
  end if;

  insert into public.staff_auth_accounts (
    profile_id, login_identifier, role, invite_id, status, mfa_required
  ) values (
    p_user_id, v_login, v_invite.role, v_invite.id, 'pending_mfa', true
  );

  insert into public.auth_audit_logs (event_type, subject_profile_id, staff_invite_id, metadata)
  values
    ('staff_invite_consumed', p_user_id, v_invite.id, jsonb_build_object('role', v_invite.role)),
    ('staff_registered', p_user_id, v_invite.id, jsonb_build_object('role', v_invite.role));

  return jsonb_build_object(
    'profile_id', p_user_id,
    'role', v_invite.role,
    'status', 'pending_mfa',
    'invite_id', v_invite.id
  );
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
begin
  if p_provider not in ('telegram', 'email')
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

    insert into public.auth_audit_logs (event_type, subject_profile_id, metadata)
    values (
      case when p_provider = 'telegram' then 'client_telegram_account_created' else 'client_email_account_created' end,
      v_profile_id,
      jsonb_build_object('provider', p_provider)
    );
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

create or replace function public.auth_v1_mark_mfa_verified(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_status text;
begin
  select * into v_profile from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'profile cannot enable MFA';
  end if;

  if v_profile.role = 'client' then
    update public.client_auth_states
    set mfa_verified_at = coalesce(mfa_verified_at, now()), status = 'active'
    where profile_id = p_profile_id and status in ('pending_mfa', 'active')
    returning status into v_status;
    update public.profiles set status = 'active' where id = p_profile_id and role = 'client';
    insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id)
    values ('client_mfa_enabled', p_profile_id, p_profile_id);
  elsif v_profile.role in ('merchant', 'support', 'admin') then
    update public.staff_auth_accounts
    set
      mfa_verified_at = coalesce(mfa_verified_at, now()),
      status = case when status = 'pending_mfa' then 'pending_activation' else status end
    where profile_id = p_profile_id and role = v_profile.role
      and status in ('pending_mfa', 'pending_activation', 'active')
    returning status into v_status;
    insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id, metadata)
    values ('staff_mfa_enabled', p_profile_id, p_profile_id, jsonb_build_object('role', v_profile.role));
  else
    raise exception using errcode = '42501', message = 'profile cannot enable MFA';
  end if;

  if v_status is null then
    raise exception using errcode = '42501', message = 'MFA state cannot be updated';
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id)
  values ('mfa_verified', p_profile_id, p_profile_id);
  return v_status;
end;
$$;

create or replace function public.auth_v1_activate_staff(
  p_admin_id uuid,
  p_admin_session_id uuid,
  p_subject_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.staff_auth_accounts;
begin
  perform public.auth_v1_assert_admin_aal2(p_admin_id, p_admin_session_id);
  if p_admin_id = p_subject_id then
    raise exception using errcode = '42501', message = 'self-activation is forbidden';
  end if;

  select * into v_account
  from public.staff_auth_accounts
  where profile_id = p_subject_id
  for update;

  if not found or v_account.status <> 'pending_activation' or v_account.mfa_verified_at is null then
    raise exception using errcode = '42501', message = 'account is not eligible for activation';
  end if;
  if v_account.invite_id is null or not exists (
    select 1 from public.staff_invites
    where id = v_account.invite_id
      and role = v_account.role
      and used_by = p_subject_id
      and used_at is not null
      and revoked_at is null
  ) then
    raise exception using errcode = '42501', message = 'staff invite is invalid';
  end if;

  update public.staff_auth_accounts
  set status = 'active', activated_at = now(), activated_by = p_admin_id,
      suspended_at = null, suspended_by = null
  where profile_id = p_subject_id;
  update public.profiles set status = 'active' where id = p_subject_id and role = v_account.role;
  if v_account.role = 'merchant' then
    update public.merchant_profiles set status = 'active' where merchant_id = p_subject_id;
  end if;

  insert into public.auth_audit_logs (
    event_type, actor_profile_id, subject_profile_id, staff_invite_id, metadata
  )
  values (
    'staff_activated', p_admin_id, p_subject_id, v_account.invite_id, jsonb_build_object('role', v_account.role)
  );
end;
$$;

create or replace function public.auth_v1_suspend_staff(
  p_admin_id uuid,
  p_admin_session_id uuid,
  p_subject_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.staff_auth_accounts;
  v_active_admins integer;
begin
  perform public.auth_v1_assert_admin_aal2(p_admin_id, p_admin_session_id);
  if p_admin_id = p_subject_id then
    raise exception using errcode = '42501', message = 'Admin cannot suspend their own account';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('rivant:last-active-admin', 0));
  select * into v_account
  from public.staff_auth_accounts
  where profile_id = p_subject_id
  for update;

  if not found or v_account.status not in ('pending_activation', 'active') then
    raise exception using errcode = 'P0002', message = 'active staff account not found';
  end if;
  if v_account.role = 'admin' and v_account.status = 'active' then
    select count(*) into v_active_admins
    from public.staff_auth_accounts
    where role = 'admin' and status = 'active';
    if v_active_admins <= 1 then
      raise exception using errcode = '42501', message = 'last active Admin cannot be suspended';
    end if;
  end if;

  update public.staff_auth_accounts
  set status = 'suspended', suspended_at = now(), suspended_by = p_admin_id
  where profile_id = p_subject_id;
  update public.profiles set status = 'paused' where id = p_subject_id and role = v_account.role;
  if v_account.role = 'merchant' then
    update public.merchant_profiles set status = 'paused' where merchant_id = p_subject_id;
  end if;
  update public.auth_v1_sessions set revoked_at = now()
  where profile_id = p_subject_id and revoked_at is null;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id, metadata)
  values ('staff_suspended', p_admin_id, p_subject_id, jsonb_build_object('role', v_account.role));
end;
$$;

create or replace function public.auth_v1_reactivate_staff(
  p_admin_id uuid,
  p_admin_session_id uuid,
  p_subject_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.staff_auth_accounts;
begin
  perform public.auth_v1_assert_admin_aal2(p_admin_id, p_admin_session_id);
  select * into v_account
  from public.staff_auth_accounts
  where profile_id = p_subject_id and status = 'suspended' and mfa_verified_at is not null
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'suspended staff account not found';
  end if;

  update public.staff_auth_accounts
  set status = 'active', suspended_at = null, suspended_by = null
  where profile_id = p_subject_id;
  update public.profiles set status = 'active' where id = p_subject_id and role = v_account.role;
  if v_account.role = 'merchant' then
    update public.merchant_profiles set status = 'active' where merchant_id = p_subject_id;
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id, metadata)
  values ('staff_reactivated', p_admin_id, p_subject_id, jsonb_build_object('role', v_account.role));
end;
$$;

create or replace function public.auth_v1_create_session(
  p_session_id uuid,
  p_token_hash text,
  p_profile_id uuid,
  p_auth_method text,
  p_mfa_verified_at timestamptz,
  p_expires_at timestamptz,
  p_user_agent_hash text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_client public.client_auth_states;
  v_staff public.staff_auth_accounts;
  v_event_type text;
begin
  select * into v_profile from public.profiles where id = p_profile_id for update;
  if not found or p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at <= now() or p_mfa_verified_at is null then
    raise exception using errcode = '42501', message = 'session cannot be created';
  end if;

  if v_profile.role = 'client' then
    select * into v_client from public.client_auth_states where profile_id = p_profile_id for update;
    if not found or v_profile.status <> 'active' or v_client.status <> 'active' or v_client.mfa_verified_at is null
      or p_auth_method not in ('supabase_telegram_mfa', 'supabase_email_otp_mfa')
      or not exists (
        select 1 from public.client_external_identities identity
        where identity.profile_id = p_profile_id
          and identity.provider = case
            when p_auth_method = 'supabase_telegram_mfa' then 'telegram'
            else 'email'
          end
      )
    then
      raise exception using errcode = '42501', message = 'client AAL2 session is not authorized';
    end if;
    v_event_type := 'client_login';
  elsif v_profile.role in ('merchant', 'support', 'admin') then
    select * into v_staff from public.staff_auth_accounts where profile_id = p_profile_id for update;
    if not found or v_staff.role <> v_profile.role or v_staff.status not in ('pending_activation', 'active')
      or not v_staff.mfa_required or v_staff.mfa_verified_at is null
      or p_auth_method <> 'supabase_password_mfa'
    then
      raise exception using errcode = '42501', message = 'staff AAL2 session is not authorized';
    end if;
    v_event_type := case when v_profile.role = 'merchant' then 'merchant_login' else 'staff_login' end;
  else
    raise exception using errcode = '42501', message = 'profile role is not authorized';
  end if;

  insert into public.auth_v1_sessions (
    id, token_hash, profile_id, auth_method, mfa_verified_at, expires_at, user_agent_hash
  ) values (
    p_session_id, p_token_hash, p_profile_id, p_auth_method, p_mfa_verified_at, p_expires_at, p_user_agent_hash
  );

  insert into public.auth_audit_logs (
    event_type, actor_profile_id, subject_profile_id, user_agent_hash, metadata
  ) values (
    v_event_type, p_profile_id, p_profile_id, p_user_agent_hash, jsonb_build_object('auth_method', p_auth_method)
  );
end;
$$;

create or replace function public.auth_v1_protect_staff_role()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.role <> old.role then
    raise exception using errcode = '42501', message = 'staff role is immutable';
  end if;
  return new;
end;
$$;

create trigger protect_staff_role
before update of role on public.staff_auth_accounts
for each row execute function public.auth_v1_protect_staff_role();

create or replace function public.auth_v1_protect_staff_invite_role()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role <> old.role then
    raise exception using errcode = '42501', message = 'staff invite role is immutable';
  end if;
  return new;
end;
$$;

create trigger protect_staff_invite_role
before update of role on public.staff_invites
for each row execute function public.auth_v1_protect_staff_invite_role();

create or replace function public.auth_v1_protect_profile_role()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role <> old.role and (
    exists (select 1 from public.staff_auth_accounts where profile_id = old.id)
    or exists (select 1 from public.client_auth_states where profile_id = old.id)
  ) then
    raise exception using errcode = '42501', message = 'Auth v1 profile role is immutable';
  end if;
  return new;
end;
$$;

create trigger protect_auth_v1_profile_role
before update of role on public.profiles
for each row execute function public.auth_v1_protect_profile_role();

create or replace function public.auth_v1_protect_last_admin()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_active_admins integer;
begin
  if old.role = 'admin' and old.status = 'active'
    and (tg_op = 'DELETE' or new.status <> 'active')
  then
    perform pg_advisory_xact_lock(hashtextextended('rivant:last-active-admin', 0));
    select count(*) into v_active_admins
    from public.staff_auth_accounts
    where role = 'admin' and status = 'active';
    if v_active_admins <= 1 then
      raise exception using errcode = '42501', message = 'last active Admin cannot be suspended or deleted';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger protect_last_active_admin
before update of status or delete on public.staff_auth_accounts
for each row execute function public.auth_v1_protect_last_admin();

revoke execute on function public.auth_v1_create_merchant_invite(uuid, text, timestamptz, jsonb) from service_role;
revoke execute on function public.auth_v1_revoke_merchant_invite(uuid, uuid) from service_role;
revoke execute on function public.auth_v1_register_merchant(text, uuid, text) from service_role;
revoke execute on function public.auth_v1_activate_merchant(uuid, uuid) from service_role;
revoke execute on function public.auth_v1_suspend_merchant(uuid, uuid) from service_role;

revoke all on function public.auth_v1_assert_admin_aal2(uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_inspect_staff_invite(text) from public, anon, authenticated;
revoke all on function public.auth_v1_create_staff_invite(uuid, uuid, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.auth_v1_revoke_staff_invite(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_register_staff(text, uuid, text) from public, anon, authenticated;
revoke all on function public.auth_v1_upsert_client_identity(text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.auth_v1_activate_staff(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_suspend_staff(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_reactivate_staff(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_protect_staff_role() from public, anon, authenticated;
revoke all on function public.auth_v1_protect_staff_invite_role() from public, anon, authenticated;
revoke all on function public.auth_v1_protect_profile_role() from public, anon, authenticated;
revoke all on function public.auth_v1_protect_last_admin() from public, anon, authenticated;

grant execute on function public.auth_v1_inspect_staff_invite(text) to service_role;
grant execute on function public.auth_v1_create_staff_invite(uuid, uuid, text, text, timestamptz, jsonb) to service_role;
grant execute on function public.auth_v1_revoke_staff_invite(uuid, uuid, uuid) to service_role;
grant execute on function public.auth_v1_register_staff(text, uuid, text) to service_role;
grant execute on function public.auth_v1_upsert_client_identity(text, text, uuid, text) to service_role;
grant execute on function public.auth_v1_activate_staff(uuid, uuid, uuid) to service_role;
grant execute on function public.auth_v1_suspend_staff(uuid, uuid, uuid) to service_role;
grant execute on function public.auth_v1_reactivate_staff(uuid, uuid, uuid) to service_role;
