-- Regression tests for 009_release_wallet_snapshot.sql.
-- Run only against a disposable database after migrations 001 through 009.

begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

do $$
begin
  if has_table_privilege('anon', 'public.merchant_release_wallets', 'SELECT') then
    raise exception 'anon must not read merchant release wallets';
  end if;
  if has_table_privilege('authenticated', 'public.merchant_release_wallets', 'SELECT') then
    raise exception 'authenticated must not read merchant release wallets';
  end if;
  if not has_table_privilege('service_role', 'public.merchant_release_wallets', 'SELECT') then
    raise exception 'service_role must read merchant release wallets for Admin read-model';
  end if;
  if has_function_privilege(
    'anon',
    'public.prevent_merchant_release_wallet_identity_change()',
    'EXECUTE'
  ) or has_function_privilege(
    'authenticated',
    'public.prevent_merchant_release_wallet_identity_change()',
    'EXECUTE'
  ) or has_function_privilege(
    'service_role',
    'public.prevent_merchant_release_wallet_identity_change()',
    'EXECUTE'
  ) then
    raise exception 'frontend and adapter roles must not execute wallet trigger helpers';
  end if;
end;
$$;

insert into auth.users (id) values
  ('90000000-0000-0000-0000-000000000001'),
  ('90000000-0000-0000-0000-000000000002'),
  ('90000000-0000-0000-0000-000000000003');

insert into public.profiles (id, role, display_name, status) values
  ('90000000-0000-0000-0000-000000000001', 'client', 'Wallet Client', 'active'),
  ('90000000-0000-0000-0000-000000000002', 'merchant', 'Wallet Merchant', 'active'),
  ('90000000-0000-0000-0000-000000000003', 'admin', 'Wallet Admin', 'active');

insert into public.merchant_profiles (
  merchant_id, public_code, status, reserve_rub, available_rub
) values (
  '90000000-0000-0000-0000-000000000002', 'WALLET-MERCHANT', 'active', 1000000, 1000000
);

insert into public.merchant_methods (
  id, merchant_id, method_type, display_name, is_active, min_rub, max_rub,
  daily_limit_rub, available_rub
) values (
  '91000000-0000-0000-0000-000000000001',
  '90000000-0000-0000-0000-000000000002',
  'sbp', 'Wallet test SBP', true, 1, 1000000, 1000000, 1000000
);

create or replace function pg_temp.wallet_make_ready_deal()
returns uuid
language plpgsql
as $$
declare
  v_client constant uuid := '90000000-0000-0000-0000-000000000001';
  v_merchant constant uuid := '90000000-0000-0000-0000-000000000002';
  v_admin constant uuid := '90000000-0000-0000-0000-000000000003';
  v_method constant uuid := '91000000-0000-0000-0000-000000000001';
  v_deal uuid := gen_random_uuid();
  v_part uuid;
begin
  insert into public.deals (
    id, client_id, status, usdt_amount, rub_amount, rate,
    rivant_percent, merchant_percent, rivant_income, merchant_income,
    merchant_usdt_payout_amount, network
  ) values (
    v_deal, v_client, 'waiting_for_usdt', 100, 1000, 10,
    3.5, 5, 3.5, 5, 96.5, 'TRC20'
  );
  perform public.deal_report_usdt_sent(v_deal, v_client, gen_random_uuid());
  perform public.deal_confirm_usdt_received_admin_api_v1(
    v_deal, v_admin, 'manual_admin', 'reserve checked', gen_random_uuid()
  );
  perform public.deal_assign_executor_admin_api_v1(
    v_deal, v_admin, v_merchant, v_method, gen_random_uuid()
  );
  perform public.deal_executor_accept(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_create_payout_plan(
    v_deal,
    v_merchant,
    1::smallint,
    '[{"sequence_no":1,"amount_rub":"1000.00","method_type":"sbp"}]'::jsonb,
    gen_random_uuid()
  );
  perform public.deal_lock_payout_plan(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_start_payout(v_deal, v_merchant, gen_random_uuid());
  select id into strict v_part from public.deal_payout_parts where deal_id = v_deal;
  perform public.deal_mark_payout_part_sent(
    v_deal, v_merchant, v_part, null, 'wallet-proof', gen_random_uuid()
  );
  perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());
  return v_deal;
end;
$$;

set local role service_role;

do $$
declare
  v_merchant constant uuid := '90000000-0000-0000-0000-000000000002';
  v_admin constant uuid := '90000000-0000-0000-0000-000000000003';
  v_deal uuid := pg_temp.wallet_make_ready_deal();
  v_wallet uuid;
  v_failed boolean;
  v_address text;
  v_audit_address text;
begin
  v_failed := false;
  begin
    perform public.deal_release_usdt_admin_api_v1(
      v_deal, v_admin, 'tx-wallet-missing', 'TRC20', null, gen_random_uuid()
    );
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'release succeeded without merchant wallet'; end if;

  insert into public.merchant_release_wallets (
    merchant_id, network, address, is_active, verification_status,
    verified_at, verified_by
  ) values (
    v_merchant,
    'ERC20',
    '0x1111111111111111111111111111111111111111',
    true,
    'verified',
    clock_timestamp(),
    v_admin
  );
  v_failed := false;
  begin
    perform public.deal_release_usdt_admin_api_v1(
      v_deal, v_admin, 'tx-wallet-mismatch', 'TRC20', null, gen_random_uuid()
    );
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'release succeeded with wallet from another network'; end if;

  insert into public.merchant_release_wallets (
    merchant_id, network, address, is_active, verification_status
  ) values (
    v_merchant,
    'TRC20',
    'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrP',
    false,
    'pending'
  ) returning id into v_wallet;
  v_failed := false;
  begin
    perform public.deal_release_usdt_admin_api_v1(
      v_deal, v_admin, 'tx-wallet-unverified', 'TRC20', null, gen_random_uuid()
    );
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'release succeeded with inactive unverified wallet'; end if;

  update public.merchant_release_wallets
  set is_active = true,
      verification_status = 'verified',
      verified_at = clock_timestamp(),
      verified_by = v_admin
  where id = v_wallet;

  perform public.deal_release_usdt_admin_api_v1(
    v_deal, v_admin, 'tx-wallet-canonical', 'TRC20', 'wallet snapshot test', gen_random_uuid()
  );

  select usdt_release_wallet_address into strict v_address
  from public.deals where id = v_deal and status = 'completed';
  if v_address <> 'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrP' then
    raise exception 'canonical release wallet snapshot is incorrect';
  end if;

  select payload ->> 'merchant_wallet_address' into strict v_audit_address
  from public.audit_logs
  where deal_id = v_deal and action = 'release_usdt';
  if v_audit_address <> v_address then
    raise exception 'release audit wallet does not match the deal snapshot';
  end if;

  v_failed := false;
  begin
    update public.merchant_release_wallets set address = 'TQ8nRivantTRC20xK7p4Yz92Lp6A' where id = v_wallet;
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'verified wallet identity was mutable'; end if;
end;
$$;

rollback;
