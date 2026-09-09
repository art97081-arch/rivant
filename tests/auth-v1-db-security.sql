-- Run only against an isolated database after migrations 001-011.
-- Every mutation is rolled back.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'admin@test.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'merchant@test.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'client@test.invalid');

insert into public.profiles (id, role, display_name, status, metadata)
values (
  '00000000-0000-4000-8000-000000000001',
  'admin',
  'root-admin',
  'active',
  '{"auth_version":"v1"}'::jsonb
);

insert into public.staff_auth_accounts (
  profile_id, login_identifier, role, status, mfa_required, mfa_verified_at, is_bootstrap_root
) values (
  '00000000-0000-4000-8000-000000000001',
  'root-admin',
  'admin',
  'active',
  true,
  now(),
  true
);

select public.auth_v1_create_session(
  '10000000-0000-4000-8000-000000000001',
  repeat('a', 64),
  '00000000-0000-4000-8000-000000000001',
  'supabase_password_mfa',
  now(),
  now() + interval '1 hour',
  null
);

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.auth_v1_create_staff_invite(
      '00000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000099',
      repeat('b', 64),
      'admin',
      now() + interval '1 hour'
    );
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'Admin without its valid AAL2 session was accepted'; end if;
end;
$$;

select public.auth_v1_create_staff_invite(
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  repeat('c', 64),
  'merchant',
  now() + interval '1 hour'
);

select public.auth_v1_register_staff(
  repeat('c', 64),
  '00000000-0000-4000-8000-000000000002',
  'merchant-test'
);

do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.staff_invites set role = 'admin' where token_hash = repeat('c', 64);
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'consumed invite role was changed'; end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from public.staff_auth_accounts
    where profile_id = '00000000-0000-4000-8000-000000000002'
      and role = 'merchant'
      and status = 'pending_mfa'
  ) then
    raise exception 'merchant invite did not produce the server-side merchant role';
  end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.auth_v1_register_staff(
      repeat('c', 64),
      '00000000-0000-4000-8000-000000000003',
      'second-use'
    );
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'single-use invite was consumed twice'; end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.auth_v1_activate_staff(
      '00000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002'
    );
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'account without MFA was activated'; end if;
end;
$$;

select public.auth_v1_mark_mfa_verified('00000000-0000-4000-8000-000000000002');
select public.auth_v1_activate_staff(
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
);

select public.auth_v1_create_session(
  '10000000-0000-4000-8000-000000000002',
  repeat('d', 64),
  '00000000-0000-4000-8000-000000000002',
  'supabase_password_mfa',
  now(),
  now() + interval '1 hour',
  null
);

select public.auth_v1_suspend_staff(
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
);

do $$
begin
  if exists (
    select 1 from public.auth_v1_sessions
    where profile_id = '00000000-0000-4000-8000-000000000002' and revoked_at is null
  ) then
    raise exception 'suspended account retained an active session';
  end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.profiles
    set role = 'admin'
    where id = '00000000-0000-4000-8000-000000000002';
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'Merchant was promoted through a profile update'; end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.auth_v1_activate_staff(
      '00000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000001'
    );
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'Admin self-activation was accepted'; end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.staff_auth_accounts
    set status = 'suspended'
    where profile_id = '00000000-0000-4000-8000-000000000001';
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'last active Admin was suspended'; end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    delete from public.staff_auth_accounts
    where profile_id = '00000000-0000-4000-8000-000000000001';
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'last active Admin was deleted'; end if;
end;
$$;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    delete from public.profiles
    where id = '00000000-0000-4000-8000-000000000001';
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then raise exception 'last active Admin profile cascade was deleted'; end if;
end;
$$;

rollback;
