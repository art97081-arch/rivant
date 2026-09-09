-- Rivant Auth v1 schema.
--
-- This migration is intentionally parallel to the signed beta-session path.
-- Do not apply it to a live project as part of the repository change. Apply to
-- staging first, run Auth v1 E2E, and cut over in a separate operation.

create table public.client_external_identities (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider = 'telegram'),
  provider_subject text not null check (char_length(provider_subject) between 1 and 128),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  unique (provider, provider_subject),
  unique (provider, profile_id)
);

create table public.merchant_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  max_uses integer not null default 1 check (max_uses = 1),
  uses_count integer not null default 0 check (uses_count between 0 and max_uses),
  used_at timestamptz,
  used_by uuid references public.profiles(id) on delete restrict,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete restrict,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  check ((used_at is null) = (uses_count = 0)),
  check ((used_at is null) = (used_by is null)),
  check ((revoked_at is null) = (revoked_by is null))
);

create table public.merchant_auth_states (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  invite_id uuid not null unique references public.merchant_invites(id) on delete restrict,
  login_identifier text not null unique check (char_length(login_identifier) between 3 and 254),
  status text not null default 'pending_mfa' check (
    status in ('pending_mfa', 'pending_activation', 'active', 'suspended')
  ),
  mfa_verified_at timestamptz,
  activated_at timestamptz,
  activated_by uuid references public.profiles(id) on delete restrict,
  suspended_at timestamptz,
  suspended_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((activated_at is null) = (activated_by is null)),
  check ((suspended_at is null) = (suspended_by is null))
);

-- Staff credentials are provisioned explicitly on staging/live after a
-- corresponding Supabase Auth user and profile exist. User-editable Auth
-- metadata is never an authorization source.
create table public.staff_auth_accounts (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  login_identifier text not null unique check (char_length(login_identifier) between 3 and 254),
  mfa_required boolean not null default true check (mfa_required),
  mfa_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.auth_v1_sessions (
  id uuid primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  auth_method text not null check (auth_method in ('telegram_oidc', 'supabase_password_mfa')),
  mfa_verified_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip_address inet,
  user_agent_hash text check (user_agent_hash is null or user_agent_hash ~ '^[0-9a-f]{64}$'),
  check (expires_at > created_at),
  check (auth_method <> 'supabase_password_mfa' or mfa_verified_at is not null)
);

create table public.auth_audit_logs (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in (
      'client_telegram_account_created',
      'client_login',
      'merchant_invite_created',
      'merchant_invite_revoked',
      'merchant_invite_consumed',
      'merchant_registered',
      'mfa_enrolled',
      'mfa_verified',
      'merchant_login',
      'staff_login',
      'merchant_activated',
      'merchant_suspended',
      'session_revoked',
      'recovery_security_action'
    )
  ),
  actor_profile_id uuid references public.profiles(id) on delete set null,
  subject_profile_id uuid references public.profiles(id) on delete set null,
  invite_id uuid references public.merchant_invites(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent_hash text check (user_agent_hash is null or user_agent_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create trigger set_merchant_auth_states_updated_at
before update on public.merchant_auth_states
for each row execute function public.set_updated_at();

create trigger set_staff_auth_accounts_updated_at
before update on public.staff_auth_accounts
for each row execute function public.set_updated_at();

create index client_external_identities_profile_idx on public.client_external_identities(profile_id);
create index merchant_invites_created_by_idx on public.merchant_invites(created_by, created_at desc);
create index merchant_invites_pending_idx on public.merchant_invites(expires_at)
where used_at is null and revoked_at is null;
create index merchant_auth_states_status_idx on public.merchant_auth_states(status, created_at);
create index auth_v1_sessions_profile_idx on public.auth_v1_sessions(profile_id, expires_at desc);
create index auth_v1_sessions_active_idx on public.auth_v1_sessions(expires_at)
where revoked_at is null;
create index auth_audit_logs_subject_idx on public.auth_audit_logs(subject_profile_id, created_at desc);
create index auth_audit_logs_event_idx on public.auth_audit_logs(event_type, created_at desc);

alter table public.client_external_identities enable row level security;
alter table public.merchant_invites enable row level security;
alter table public.merchant_auth_states enable row level security;
alter table public.staff_auth_accounts enable row level security;
alter table public.auth_v1_sessions enable row level security;
alter table public.auth_audit_logs enable row level security;

revoke all on table public.client_external_identities from public, anon, authenticated;
revoke all on table public.merchant_invites from public, anon, authenticated;
revoke all on table public.merchant_auth_states from public, anon, authenticated;
revoke all on table public.staff_auth_accounts from public, anon, authenticated;
revoke all on table public.auth_v1_sessions from public, anon, authenticated;
revoke all on table public.auth_audit_logs from public, anon, authenticated;

grant select, insert, update, delete on table public.client_external_identities to service_role;
grant select, insert, update, delete on table public.merchant_invites to service_role;
grant select, insert, update, delete on table public.merchant_auth_states to service_role;
grant select, insert, update, delete on table public.staff_auth_accounts to service_role;
grant select, insert, update, delete on table public.auth_v1_sessions to service_role;
grant select, insert on table public.auth_audit_logs to service_role;

create or replace function public.auth_v1_assert_active_role(p_profile_id uuid, p_roles text[])
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
begin
  select * into v_profile
  from public.profiles
  where id = p_profile_id
  for update;

  if not found or v_profile.status <> 'active' or not (v_profile.role = any(p_roles)) then
    raise exception using errcode = '42501', message = 'actor is not authorized';
  end if;

  return v_profile;
end;
$$;

create or replace function public.auth_v1_create_merchant_invite(
  p_admin_id uuid,
  p_token_hash text,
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
  perform public.auth_v1_assert_active_role(p_admin_id, array['admin']);

  if p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at <= now() or p_expires_at > now() + interval '30 days' then
    raise exception using errcode = '22023', message = 'invalid invite parameters';
  end if;

  insert into public.merchant_invites (token_hash, expires_at, created_by, metadata)
  values (p_token_hash, p_expires_at, p_admin_id, coalesce(p_metadata, '{}'::jsonb))
  returning id into v_invite_id;

  insert into public.auth_audit_logs (event_type, actor_profile_id, invite_id)
  values ('merchant_invite_created', p_admin_id, v_invite_id);

  return v_invite_id;
end;
$$;

create or replace function public.auth_v1_revoke_merchant_invite(p_admin_id uuid, p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.auth_v1_assert_active_role(p_admin_id, array['admin']);

  update public.merchant_invites
  set revoked_at = now(), revoked_by = p_admin_id
  where id = p_invite_id
    and revoked_at is null
    and used_at is null;

  if not found then
    raise exception using errcode = 'P0002', message = 'active invite not found';
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, invite_id)
  values ('merchant_invite_revoked', p_admin_id, p_invite_id);
end;
$$;

create or replace function public.auth_v1_register_merchant(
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
  v_invite public.merchant_invites;
  v_login text := lower(trim(p_login_identifier));
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or char_length(v_login) not between 3 and 254 then
    raise exception using errcode = '22023', message = 'invalid registration parameters';
  end if;

  select * into v_invite
  from public.merchant_invites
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
  if v_invite.used_at is not null or v_invite.uses_count >= v_invite.max_uses then
    raise exception using errcode = '23505', message = 'invite already used';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception using errcode = '23503', message = 'auth user not found';
  end if;

  insert into public.profiles (id, role, display_name, status, metadata)
  values (p_user_id, 'merchant', v_login, 'paused', '{"auth_version":"v1"}'::jsonb);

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

  update public.merchant_invites
  set uses_count = 1, used_at = now(), used_by = p_user_id
  where id = v_invite.id;

  insert into public.merchant_auth_states (profile_id, invite_id, login_identifier, status)
  values (p_user_id, v_invite.id, v_login, 'pending_mfa');

  insert into public.auth_audit_logs (event_type, subject_profile_id, invite_id)
  values
    ('merchant_invite_consumed', p_user_id, v_invite.id),
    ('merchant_registered', p_user_id, v_invite.id);

  return jsonb_build_object(
    'profile_id', p_user_id,
    'status', 'pending_mfa',
    'invite_id', v_invite.id
  );
end;
$$;

create or replace function public.auth_v1_upsert_telegram_client(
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
  v_profile_id uuid;
  v_created boolean := false;
  v_display_name text := nullif(left(trim(coalesce(p_display_name, '')), 120), '');
begin
  if char_length(p_provider_subject) not between 1 and 128 then
    raise exception using errcode = '22023', message = 'invalid Telegram subject';
  end if;

  -- A transaction-scoped lock makes first-login races deterministic before the
  -- unique(provider, provider_subject) constraint is reached.
  perform pg_advisory_xact_lock(hashtextextended('telegram:' || p_provider_subject, 0));

  select profile_id into v_profile_id
  from public.client_external_identities
  where provider = 'telegram' and provider_subject = p_provider_subject
  for update;

  if found then
    update public.client_external_identities
    set last_login_at = now()
    where provider = 'telegram' and provider_subject = p_provider_subject;
  else
    if not exists (select 1 from auth.users where id = p_auth_user_id) then
      raise exception using errcode = '23503', message = 'auth user not found';
    end if;

    v_profile_id := p_auth_user_id;
    v_created := true;

    insert into public.profiles (id, role, display_name, status, metadata)
    values (v_profile_id, 'client', v_display_name, 'active', '{"auth_version":"v1"}'::jsonb);

    insert into public.client_external_identities (provider, provider_subject, profile_id)
    values ('telegram', p_provider_subject, v_profile_id);

    insert into public.auth_audit_logs (event_type, subject_profile_id, metadata)
    values (
      'client_telegram_account_created',
      v_profile_id,
      jsonb_build_object('provider', 'telegram')
    );
  end if;

  return jsonb_build_object('profile_id', v_profile_id, 'created', v_created);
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
  v_event_type text;
begin
  select * into v_profile
  from public.profiles
  where id = p_profile_id
  for update;

  if not found or p_token_hash !~ '^[0-9a-f]{64}$' or p_expires_at <= now() then
    raise exception using errcode = '42501', message = 'session cannot be created';
  end if;

  if v_profile.role = 'client' then
    if v_profile.status <> 'active'
      or p_auth_method <> 'telegram_oidc'
      or p_mfa_verified_at is not null
      or not exists (
        select 1 from public.client_external_identities
        where profile_id = p_profile_id and provider = 'telegram'
      )
    then
      raise exception using errcode = '42501', message = 'client session is not authorized';
    end if;
    v_event_type := 'client_login';
  elsif v_profile.role = 'merchant' then
    if p_auth_method <> 'supabase_password_mfa'
      or p_mfa_verified_at is null
      or not exists (
        select 1 from public.merchant_auth_states
        where profile_id = p_profile_id
          and status in ('pending_activation', 'active')
          and mfa_verified_at is not null
      )
    then
      raise exception using errcode = '42501', message = 'merchant session is not authorized';
    end if;
    v_event_type := 'merchant_login';
  elsif v_profile.role in ('admin', 'support') then
    if v_profile.status <> 'active'
      or p_auth_method <> 'supabase_password_mfa'
      or p_mfa_verified_at is null
      or not exists (
        select 1 from public.staff_auth_accounts
        where profile_id = p_profile_id
          and mfa_required
          and mfa_verified_at is not null
      )
    then
      raise exception using errcode = '42501', message = 'staff session is not authorized';
    end if;
    v_event_type := 'staff_login';
  else
    raise exception using errcode = '42501', message = 'profile role is not authorized';
  end if;

  insert into public.auth_v1_sessions (
    id,
    token_hash,
    profile_id,
    auth_method,
    mfa_verified_at,
    expires_at,
    user_agent_hash
  ) values (
    p_session_id,
    p_token_hash,
    p_profile_id,
    p_auth_method,
    p_mfa_verified_at,
    p_expires_at,
    p_user_agent_hash
  );

  insert into public.auth_audit_logs (
    event_type,
    actor_profile_id,
    subject_profile_id,
    user_agent_hash,
    metadata
  ) values (
    v_event_type,
    p_profile_id,
    p_profile_id,
    p_user_agent_hash,
    jsonb_build_object('auth_method', p_auth_method)
  );
end;
$$;

create or replace function public.auth_v1_revoke_session(
  p_session_id uuid,
  p_token_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile_id uuid;
begin
  update public.auth_v1_sessions
  set revoked_at = now()
  where id = p_session_id
    and token_hash = p_token_hash
    and revoked_at is null
  returning profile_id into v_profile_id;

  if v_profile_id is null then
    return false;
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id)
  values ('session_revoked', v_profile_id, v_profile_id);

  return true;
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
  if not found or v_profile.role not in ('merchant', 'admin', 'support') then
    raise exception using errcode = '42501', message = 'profile cannot enroll mandatory MFA';
  end if;

  if v_profile.role = 'merchant' then
    update public.merchant_auth_states
    set
      mfa_verified_at = coalesce(mfa_verified_at, now()),
      status = case when status = 'pending_mfa' then 'pending_activation' else status end
    where profile_id = p_profile_id
      and status in ('pending_mfa', 'pending_activation', 'active')
    returning status into v_status;
  else
    update public.staff_auth_accounts
    set mfa_verified_at = coalesce(mfa_verified_at, now())
    where profile_id = p_profile_id
    returning 'active' into v_status;
  end if;

  if v_status is null then
    raise exception using errcode = '42501', message = 'MFA state cannot be updated';
  end if;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id)
  values ('mfa_verified', p_profile_id, p_profile_id);

  return v_status;
end;
$$;

create or replace function public.auth_v1_activate_merchant(p_admin_id uuid, p_merchant_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state public.merchant_auth_states;
begin
  perform public.auth_v1_assert_active_role(p_admin_id, array['admin']);

  select * into v_state
  from public.merchant_auth_states
  where profile_id = p_merchant_id
  for update;

  if not found or v_state.status <> 'pending_activation' or v_state.mfa_verified_at is null then
    raise exception using errcode = '42501', message = 'merchant is not eligible for activation';
  end if;
  if not exists (
    select 1 from public.merchant_invites
    where id = v_state.invite_id
      and used_by = p_merchant_id
      and used_at is not null
      and revoked_at is null
  ) then
    raise exception using errcode = '42501', message = 'merchant invite is not valid';
  end if;

  update public.merchant_auth_states
  set status = 'active', activated_at = now(), activated_by = p_admin_id
  where profile_id = p_merchant_id;

  update public.profiles set status = 'active' where id = p_merchant_id and role = 'merchant';
  update public.merchant_profiles set status = 'active' where merchant_id = p_merchant_id;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id, invite_id)
  values ('merchant_activated', p_admin_id, p_merchant_id, v_state.invite_id);
end;
$$;

create or replace function public.auth_v1_suspend_merchant(p_admin_id uuid, p_merchant_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.auth_v1_assert_active_role(p_admin_id, array['admin']);

  update public.merchant_auth_states
  set status = 'suspended', suspended_at = now(), suspended_by = p_admin_id
  where profile_id = p_merchant_id and status in ('pending_activation', 'active');

  if not found then
    raise exception using errcode = 'P0002', message = 'merchant auth state not found';
  end if;

  update public.profiles set status = 'paused' where id = p_merchant_id and role = 'merchant';
  update public.merchant_profiles set status = 'paused' where merchant_id = p_merchant_id;
  update public.auth_v1_sessions set revoked_at = now() where profile_id = p_merchant_id and revoked_at is null;

  insert into public.auth_audit_logs (event_type, actor_profile_id, subject_profile_id)
  values ('merchant_suspended', p_admin_id, p_merchant_id);
end;
$$;

revoke all on function public.auth_v1_assert_active_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public.auth_v1_create_merchant_invite(uuid, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.auth_v1_revoke_merchant_invite(uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_register_merchant(text, uuid, text) from public, anon, authenticated;
revoke all on function public.auth_v1_upsert_telegram_client(text, uuid, text) from public, anon, authenticated;
revoke all on function public.auth_v1_create_session(uuid, text, uuid, text, timestamptz, timestamptz, text) from public, anon, authenticated;
revoke all on function public.auth_v1_revoke_session(uuid, text) from public, anon, authenticated;
revoke all on function public.auth_v1_mark_mfa_verified(uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_activate_merchant(uuid, uuid) from public, anon, authenticated;
revoke all on function public.auth_v1_suspend_merchant(uuid, uuid) from public, anon, authenticated;

grant execute on function public.auth_v1_create_merchant_invite(uuid, text, timestamptz, jsonb) to service_role;
grant execute on function public.auth_v1_revoke_merchant_invite(uuid, uuid) to service_role;
grant execute on function public.auth_v1_register_merchant(text, uuid, text) to service_role;
grant execute on function public.auth_v1_upsert_telegram_client(text, uuid, text) to service_role;
grant execute on function public.auth_v1_create_session(uuid, text, uuid, text, timestamptz, timestamptz, text) to service_role;
grant execute on function public.auth_v1_revoke_session(uuid, text) to service_role;
grant execute on function public.auth_v1_mark_mfa_verified(uuid) to service_role;
grant execute on function public.auth_v1_activate_merchant(uuid, uuid) to service_role;
grant execute on function public.auth_v1_suspend_merchant(uuid, uuid) to service_role;
