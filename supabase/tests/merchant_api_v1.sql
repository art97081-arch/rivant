-- Regression tests for 007_merchant_api_v1.sql.
-- Run against a disposable database after migrations 001 through 007.

begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

do $$
begin
  if has_function_privilege(
    'anon',
    'public.deal_create_payout_plan_merchant_api_v1(uuid,uuid,smallint,jsonb,uuid)',
    'EXECUTE'
  ) then
    raise exception 'anon must not execute merchant payout plan wrapper';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.deal_mark_payout_part_sent_merchant_api_v1(uuid,uuid,uuid,text,text,uuid)',
    'EXECUTE'
  ) then
    raise exception 'authenticated must not execute merchant payout part wrapper';
  end if;
  if not has_function_privilege(
    'service_role',
    'public.deal_create_payout_plan_merchant_api_v1(uuid,uuid,smallint,jsonb,uuid)',
    'EXECUTE'
  ) then
    raise exception 'service_role must execute merchant payout plan wrapper';
  end if;
end;
$$;

insert into auth.users (id) values
  ('70000000-0000-0000-0000-000000000001'),
  ('70000000-0000-0000-0000-000000000002');

insert into public.profiles (id, role, display_name, status) values
  ('70000000-0000-0000-0000-000000000001', 'client', 'Merchant API Client', 'active'),
  ('70000000-0000-0000-0000-000000000002', 'merchant', 'Merchant API Merchant', 'active');

insert into public.deals (
  id,
  client_id,
  merchant_id,
  status,
  usdt_amount,
  rub_amount,
  rate,
  rivant_percent,
  merchant_percent,
  rivant_income,
  merchant_income,
  merchant_usdt_payout_amount,
  network,
  merchant_assigned_at,
  merchant_accepted_at,
  payout_due_at
) values (
  '71000000-0000-0000-0000-000000000001',
  '70000000-0000-0000-0000-000000000001',
  '70000000-0000-0000-0000-000000000002',
  'executor_accepted',
  1000,
  1000,
  100,
  1,
  1,
  10,
  10,
  975,
  'TRC20',
  clock_timestamp(),
  clock_timestamp(),
  clock_timestamp() + interval '30 minutes'
);

set local role service_role;

do $$
declare
  v_deal constant uuid := '71000000-0000-0000-0000-000000000001';
  v_merchant constant uuid := '70000000-0000-0000-0000-000000000002';
  v_plan_request constant uuid := '72000000-0000-0000-0000-000000000001';
  v_part_request constant uuid := '72000000-0000-0000-0000-000000000002';
  v_parts jsonb := '[{"sequence_no":1,"amount_rub":"1000.00","method_type":"sbp","bank_name":null}]'::jsonb;
  v_response_one jsonb;
  v_response_two jsonb;
  v_part uuid;
  v_failed boolean;
  v_count integer;
begin
  v_response_one := public.deal_create_payout_plan_merchant_api_v1(
    v_deal, v_merchant, 1::smallint, v_parts, v_plan_request
  );
  v_response_two := public.deal_create_payout_plan_merchant_api_v1(
    v_deal, v_merchant, 1::smallint, v_parts, v_plan_request
  );
  if v_response_one <> v_response_two then
    raise exception 'same payout-plan retry must return the original response';
  end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan_merchant_api_v1(
      v_deal,
      v_merchant,
      1::smallint,
      '[{"sequence_no":1,"amount_rub":"999.00","method_type":"sbp","bank_name":null}]'::jsonb,
      v_plan_request
    );
  exception when check_violation then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'changed payout-plan payload must conflict for the same request ID';
  end if;

  select count(*) into v_count from public.deal_payout_plans where deal_id = v_deal;
  if v_count <> 1 then
    raise exception 'payout-plan retry created a duplicate plan';
  end if;
  select count(*) into v_count from public.deal_events where request_id = v_plan_request;
  if v_count <> 1 then
    raise exception 'payout-plan retry created duplicate events';
  end if;
  select count(*) into v_count from public.audit_logs where request_id = v_plan_request;
  if v_count <> 1 then
    raise exception 'payout-plan retry created duplicate audit rows';
  end if;

  perform public.deal_lock_payout_plan(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_start_payout(v_deal, v_merchant, gen_random_uuid());
  select id into strict v_part from public.deal_payout_parts where deal_id = v_deal;

  v_response_one := public.deal_mark_payout_part_sent_merchant_api_v1(
    v_deal, v_merchant, v_part, null, 'proof-1', v_part_request
  );
  v_response_two := public.deal_mark_payout_part_sent_merchant_api_v1(
    v_deal, v_merchant, v_part, null, 'proof-1', v_part_request
  );
  if v_response_one <> v_response_two then
    raise exception 'same payout-part retry must return the original response';
  end if;

  v_failed := false;
  begin
    perform public.deal_mark_payout_part_sent_merchant_api_v1(
      v_deal, v_merchant, v_part, null, 'different-proof', v_part_request
    );
  exception when check_violation then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'changed payout proof must conflict for the same request ID';
  end if;

  select count(*) into v_count from public.deal_events where request_id = v_part_request;
  if v_count <> 1 then
    raise exception 'payout-part retry created duplicate events';
  end if;
  select count(*) into v_count from public.audit_logs where request_id = v_part_request;
  if v_count <> 1 then
    raise exception 'payout-part retry created duplicate audit rows';
  end if;
end;
$$;

rollback;
