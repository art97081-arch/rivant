-- Regression tests for 006_client_api_auth_idempotency.sql.
-- Run after migrations 001 -> 006 in a disposable Supabase PostgreSQL database.
-- The entire fixture is rolled back.

begin;

do $$
begin
  if has_function_privilege(
    'anon',
    'public.deal_create_priced_idempotent_v1(uuid,uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) or has_function_privilege(
    'authenticated',
    'public.deal_create_priced_idempotent_v1(uuid,uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'browser roles must not execute idempotent priced create';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.deal_create_priced_idempotent_v1(uuid,uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'service_role must execute idempotent priced create';
  end if;

  if has_table_privilege('service_role', 'public.deal_create_requests', 'SELECT')
    or has_table_privilege('authenticated', 'public.deal_create_requests', 'SELECT')
  then
    raise exception 'idempotency registry must be accessible only through its definer RPC';
  end if;
end;
$$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000081'),
  ('00000000-0000-0000-0000-000000000082');

insert into public.profiles (id, role, display_name, status) values
  ('00000000-0000-0000-0000-000000000081', 'client', 'Create Client One', 'active'),
  ('00000000-0000-0000-0000-000000000082', 'client', 'Create Client Two', 'active');

set local role service_role;

do $$
declare
  v_request constant uuid := '80000000-0000-0000-0000-000000000001';
  v_client constant uuid := '00000000-0000-0000-0000-000000000081';
  v_other_client constant uuid := '00000000-0000-0000-0000-000000000082';
  v_payment constant jsonb := jsonb_build_object(
    'methodType', 'sbp',
    'bankName', 'Test bank',
    'maskedRecipient', '**** 0081',
    'recipientPhone', '+70000000081',
    'metadata', '{}'::jsonb
  );
  v_metadata constant jsonb := jsonb_build_object('source', 'client_api_v1');
  v_deal_one uuid;
  v_deal_two uuid;
  v_count integer;
  v_failed boolean;
begin
  v_deal_one := public.deal_create_priced_idempotent_v1(
    v_request, v_client, 25000, 81.60, clock_timestamp(),
    v_payment, 'TRC20', null, v_metadata
  );

  -- A retry may contain a newer server-fetched quote. Its client actor and
  -- business payload are identical, so it must return the original deal even
  -- when the adapter deliberately omits the quote during retry lookup.
  v_deal_two := public.deal_create_priced_idempotent_v1(
    v_request, v_client, 25000.00, null, null,
    v_payment, 'TRC20', null, v_metadata
  );

  if v_deal_one <> v_deal_two then
    raise exception 'retry returned a different deal';
  end if;

  select count(*) into v_count from public.deals where client_id = v_client;
  if v_count <> 1 then raise exception 'retry created duplicate deals'; end if;

  select count(*) into v_count from public.payment_details where deal_id = v_deal_one;
  if v_count <> 1 then raise exception 'retry created duplicate payment details'; end if;

  select count(*) into v_count from public.deal_pricing_snapshots where deal_id = v_deal_one;
  if v_count <> 1 then raise exception 'retry created duplicate snapshots'; end if;

  select count(*) into v_count from public.deal_events where deal_id = v_deal_one;
  if v_count <> 2 then raise exception 'retry created duplicate events'; end if;

  select count(*) into v_count from public.audit_logs where deal_id = v_deal_one;
  if v_count <> 2 then raise exception 'retry created duplicate audit rows'; end if;

  v_failed := false;
  begin
    perform public.deal_create_priced_idempotent_v1(
      v_request, v_client, 26000, 81.60, clock_timestamp(),
      v_payment, 'TRC20', null, v_metadata
    );
  exception when check_violation then
    v_failed := true;
  end;
  if not v_failed then raise exception 'changed payload reused request_id'; end if;

  v_failed := false;
  begin
    perform public.deal_create_priced_idempotent_v1(
      v_request, v_other_client, 25000, 81.60, clock_timestamp(),
      v_payment, 'TRC20', null, v_metadata
    );
  exception when check_violation then
    v_failed := true;
  end;
  if not v_failed then raise exception 'different actor reused request_id'; end if;
end;
$$;

rollback;
