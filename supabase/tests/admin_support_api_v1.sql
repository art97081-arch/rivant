-- Regression tests for 008_admin_support_api_v1.sql.
-- Run only against a disposable database after migrations 001 through 009.

begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

do $$
begin
  if has_function_privilege(
    'anon',
    'public.deal_release_usdt_admin_api_v1(uuid,uuid,text,text,text,uuid)',
    'EXECUTE'
  ) then
    raise exception 'anon must not execute Admin release wrapper';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.deal_resolve_support_case_admin_api_v1(uuid,uuid,uuid,text,text,text,boolean,uuid)',
    'EXECUTE'
  ) then
    raise exception 'authenticated must not execute support resolution wrapper';
  end if;
  if not has_function_privilege(
    'service_role',
    'public.deal_confirm_usdt_received_admin_api_v1(uuid,uuid,text,text,uuid)',
    'EXECUTE'
  ) then
    raise exception 'service_role must execute Admin confirm wrapper';
  end if;
end;
$$;

insert into auth.users (id) values
  ('80000000-0000-0000-0000-000000000001'),
  ('80000000-0000-0000-0000-000000000002'),
  ('80000000-0000-0000-0000-000000000003'),
  ('80000000-0000-0000-0000-000000000004');

insert into public.profiles (id, role, display_name, status) values
  ('80000000-0000-0000-0000-000000000001', 'client', 'Admin API Client', 'active'),
  ('80000000-0000-0000-0000-000000000002', 'merchant', 'Admin API Merchant', 'active'),
  ('80000000-0000-0000-0000-000000000003', 'admin', 'Admin API Admin', 'active'),
  ('80000000-0000-0000-0000-000000000004', 'support', 'Admin API Support', 'active');

insert into public.merchant_profiles (
  merchant_id, public_code, status, reserve_rub, available_rub
) values (
  '80000000-0000-0000-0000-000000000002', 'ADMIN-API-MERCHANT', 'active', 1000000, 1000000
);

insert into public.merchant_release_wallets (
  id, merchant_id, network, address, is_active, verification_status,
  verified_at, verified_by, source
) values (
  '81500000-0000-0000-0000-000000000001',
  '80000000-0000-0000-0000-000000000002',
  'TRC20',
  'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrN',
  true,
  'verified',
  clock_timestamp(),
  '80000000-0000-0000-0000-000000000003',
  'merchant_profile'
);

insert into public.merchant_methods (
  id, merchant_id, method_type, display_name, is_active, min_rub, max_rub,
  daily_limit_rub, available_rub
) values (
  '81000000-0000-0000-0000-000000000001',
  '80000000-0000-0000-0000-000000000002',
  'sbp', 'Admin API SBP', true, 1, 1000000, 1000000, 1000000
);

create or replace function pg_temp.admin_api_make_deal()
returns uuid
language plpgsql
as $$
declare
  v_deal uuid := gen_random_uuid();
begin
  insert into public.deals (
    id, client_id, status, usdt_amount, rub_amount, rate,
    rivant_percent, merchant_percent, rivant_income, merchant_income,
    merchant_usdt_payout_amount, network
  ) values (
    v_deal,
    '80000000-0000-0000-0000-000000000001',
    'waiting_for_usdt', 100, 1000, 10,
    3.5, 5, 3.5, 5, 96.5, 'TRC20'
  );
  return v_deal;
end;
$$;

set local role service_role;

do $$
declare
  v_client constant uuid := '80000000-0000-0000-0000-000000000001';
  v_merchant constant uuid := '80000000-0000-0000-0000-000000000002';
  v_admin constant uuid := '80000000-0000-0000-0000-000000000003';
  v_support constant uuid := '80000000-0000-0000-0000-000000000004';
  v_method constant uuid := '81000000-0000-0000-0000-000000000001';
  v_deal uuid;
  v_case uuid;
  v_part uuid;
  v_request uuid;
  v_one jsonb;
  v_two jsonb;
  v_failed boolean;
  v_count integer;
  v_status text;
  v_note text;
  v_wallet_address text;
begin
  -- Confirm and assign wrappers are payload-aware and preserve base idempotency.
  v_deal := pg_temp.admin_api_make_deal();
  perform public.deal_report_usdt_sent(v_deal, v_client, gen_random_uuid());

  v_request := gen_random_uuid();
  v_one := public.deal_confirm_usdt_received_admin_api_v1(
    v_deal, v_admin, 'manual_admin', 'wallet verified', v_request
  );
  v_two := public.deal_confirm_usdt_received_admin_api_v1(
    v_deal, v_admin, 'manual_admin', 'wallet verified', v_request
  );
  if v_one <> v_two then raise exception 'confirm retry response mismatch'; end if;
  v_failed := false;
  begin
    perform public.deal_confirm_usdt_received_admin_api_v1(
      v_deal, v_admin, 'manual_admin', 'changed reason', v_request
    );
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'changed confirm payload reused request ID'; end if;

  v_request := gen_random_uuid();
  v_one := public.deal_assign_executor_admin_api_v1(v_deal, v_admin, v_merchant, v_method, v_request);
  v_two := public.deal_assign_executor_admin_api_v1(v_deal, v_admin, v_merchant, v_method, v_request);
  if v_one <> v_two then raise exception 'assign retry response mismatch'; end if;
  v_failed := false;
  begin
    perform public.deal_assign_executor_admin_api_v1(v_deal, v_admin, v_merchant, null, v_request);
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'changed assignment payload reused request ID'; end if;

  -- Support review and resolution are atomic, audited, and support cannot override.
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
  perform public.deal_open_support_case(
    v_deal, v_client, 'payment_delayed', 'review requested', '[]'::jsonb, gen_random_uuid()
  );
  select id into strict v_case from public.deal_support_cases where deal_id = v_deal;
  v_request := gen_random_uuid();
  v_one := public.deal_review_support_case_admin_api_v1(v_deal, v_case, v_support, v_request);
  v_two := public.deal_review_support_case_admin_api_v1(v_deal, v_case, v_support, v_request);
  if v_one <> v_two then raise exception 'support review retry response mismatch'; end if;

  v_failed := false;
  begin
    perform public.deal_resolve_support_case_admin_api_v1(
      v_deal, v_case, v_support, 'cancel after review', 'cancelled', 'funds reconciled', true, gen_random_uuid()
    );
  exception when insufficient_privilege then v_failed := true; end;
  if not v_failed then raise exception 'support used admin override'; end if;

  v_request := gen_random_uuid();
  v_one := public.deal_resolve_support_case_admin_api_v1(
    v_deal, v_case, v_support, 'cancel after review', 'cancelled', 'funds reconciled', false, v_request
  );
  v_two := public.deal_resolve_support_case_admin_api_v1(
    v_deal, v_case, v_support, 'cancel after review', 'cancelled', 'funds reconciled', false, v_request
  );
  if v_one <> v_two then raise exception 'support resolution retry response mismatch'; end if;
  select status into strict v_status from public.deals where id = v_deal;
  if v_status <> 'cancelled' then raise exception 'support resolution did not update deal atomically'; end if;

  -- Complete a second deal and verify canonical release, note, retry, and role guard.
  v_deal := pg_temp.admin_api_make_deal();
  perform public.deal_report_usdt_sent(v_deal, v_client, gen_random_uuid());
  perform public.deal_confirm_usdt_received_admin_api_v1(
    v_deal, v_admin, 'manual_admin', 'wallet verified', gen_random_uuid()
  );
  perform public.deal_assign_executor_admin_api_v1(v_deal, v_admin, v_merchant, v_method, gen_random_uuid());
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
  perform public.deal_mark_payout_part_sent(v_deal, v_merchant, v_part, null, 'proof', gen_random_uuid());
  perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());

  v_failed := false;
  begin
    perform public.deal_release_usdt_admin_api_v1(
      v_deal, v_support, 'tx-support-forbidden', 'TRC20', null, gen_random_uuid()
    );
  exception when insufficient_privilege then v_failed := true; end;
  if not v_failed then raise exception 'support actor recorded USDT release'; end if;

  v_request := gen_random_uuid();
  v_one := public.deal_release_usdt_admin_api_v1(
    v_deal, v_admin, 'tx-admin-api-1', 'TRC20', 'manual beta release', v_request
  );
  v_two := public.deal_release_usdt_admin_api_v1(
    v_deal, v_admin, 'tx-admin-api-1', 'TRC20', 'manual beta release', v_request
  );
  if v_one <> v_two then raise exception 'release retry response mismatch'; end if;

  select status into strict v_status from public.deals where id = v_deal;
  if v_status <> 'completed' then raise exception 'release did not complete deal'; end if;
  select payload ->> 'note' into strict v_note
  from public.audit_logs where request_id = v_request and action = 'release_usdt';
  if v_note <> 'manual beta release' then raise exception 'release note was not written to restricted audit'; end if;
  select usdt_release_wallet_address into strict v_wallet_address
  from public.deals where id = v_deal;
  if v_wallet_address <> 'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrN' then
    raise exception 'release wallet snapshot does not match canonical merchant wallet';
  end if;
  select payload ->> 'merchant_wallet_address' into strict v_wallet_address
  from public.audit_logs where request_id = v_request and action = 'release_usdt';
  if v_wallet_address <> 'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrN' then
    raise exception 'release audit does not contain canonical merchant wallet';
  end if;
  select count(*) into v_count from public.deal_events where request_id = v_request;
  if v_count <> 2 then raise exception 'release retry duplicated events'; end if;

  v_failed := false;
  begin
    perform public.deal_release_usdt_admin_api_v1(
      v_deal, v_admin, 'tx-admin-api-1', 'TRC20', 'changed note', v_request
    );
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'changed release payload reused request ID'; end if;
end;
$$;

rollback;
