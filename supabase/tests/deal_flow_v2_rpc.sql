-- Regression tests for 001_initial_schema.sql -> 002_deal_flow_v2.sql
-- -> 003_deal_flow_v2_rpc.sql, including release hardening through migration 009.
--
-- Run against a disposable database after the migration chain. The entire fixture
-- is rolled back. The bootstrap must provide Supabase roles and auth.users.

begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.deal_release_usdt(uuid,uuid,text,text,uuid)', 'EXECUTE') then
    raise exception 'anon must not execute deal_release_usdt';
  end if;
  if has_function_privilege('authenticated', 'public.deal_release_usdt(uuid,uuid,text,text,uuid)', 'EXECUTE') then
    raise exception 'authenticated must not execute deal_release_usdt';
  end if;
  if not has_function_privilege('service_role', 'public.deal_release_usdt(uuid,uuid,text,text,uuid)', 'EXECUTE') then
    raise exception 'service_role must execute deal_release_usdt';
  end if;
end;
$$;

-- The suite is also valid after the idempotent beta seed. Remove its temporary
-- actors inside this transaction; rollback restores the seeded rows afterwards.
delete from public.merchant_release_wallets
where merchant_id in (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-000000000005'
);
delete from auth.users
where id in (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-000000000005'
);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004'),
  ('00000000-0000-0000-0000-000000000005');

insert into public.profiles (id, role, display_name, status) values
  ('00000000-0000-0000-0000-000000000001', 'client', 'Client One', 'active'),
  ('00000000-0000-0000-0000-000000000002', 'merchant', 'Merchant One', 'active'),
  ('00000000-0000-0000-0000-000000000003', 'admin', 'Admin One', 'active'),
  ('00000000-0000-0000-0000-000000000004', 'support', 'Support One', 'active'),
  ('00000000-0000-0000-0000-000000000005', 'merchant', 'Merchant Two', 'active');

insert into public.merchant_profiles (
  merchant_id, public_code, status, reserve_rub, available_rub
) values
  ('00000000-0000-0000-0000-000000000002', 'MERCHANT-ONE', 'active', 10000000, 10000000),
  ('00000000-0000-0000-0000-000000000005', 'MERCHANT-TWO', 'active', 10000000, 10000000);

insert into public.merchant_release_wallets (
  merchant_id, network, address, is_active, verification_status,
  verified_at, verified_by, source
) values
  (
    '00000000-0000-0000-0000-000000000002',
    'TRC20',
    'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrQ',
    true,
    'verified',
    clock_timestamp(),
    '00000000-0000-0000-0000-000000000003',
    'merchant_profile'
  ),
  (
    '00000000-0000-0000-0000-000000000005',
    'TRC20',
    'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrR',
    true,
    'verified',
    clock_timestamp(),
    '00000000-0000-0000-0000-000000000003',
    'merchant_profile'
  );

insert into public.merchant_methods (
  id, merchant_id, method_type, display_name, is_active, min_rub, max_rub,
  daily_limit_rub, available_rub
) values
  (
    '10000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000002',
    'sbp', 'SBP One', true, 1000, 1000000, 10000000, 10000000
  ),
  (
    '10000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000005',
    'sbp', 'SBP Two', true, 1000, 1000000, 10000000, 10000000
  );

create or replace function pg_temp.make_deal(
  p_payout_amount numeric default 1000,
  p_method_id uuid default '10000000-0000-0000-0000-000000000002'
)
returns uuid
language plpgsql
as $$
declare
  v_deal_id uuid := gen_random_uuid();
begin
  insert into public.deals (
    id, client_id, status, usdt_amount, rub_amount, rate,
    rivant_percent, merchant_percent, rivant_income, merchant_income,
    merchant_usdt_payout_amount, payment_method_id, network
  ) values (
    v_deal_id,
    '00000000-0000-0000-0000-000000000001',
    'waiting_for_usdt', 1000, 100000, 100,
    1, 1, 1000, 1000, p_payout_amount, p_method_id, 'TRC20'
  );
  return v_deal_id;
end;
$$;

create or replace function pg_temp.advance_to_accepted(
  p_deal_id uuid,
  p_merchant_id uuid default '00000000-0000-0000-0000-000000000002'
)
returns void
language plpgsql
as $$
begin
  perform public.deal_report_usdt_sent(
    p_deal_id,
    '00000000-0000-0000-0000-000000000001',
    gen_random_uuid()
  );
  perform public.deal_confirm_usdt_received(
    p_deal_id,
    '00000000-0000-0000-0000-000000000003',
    'admin', 'manual_admin', 'test confirmation', gen_random_uuid()
  );
  perform public.deal_assign_executor(
    p_deal_id,
    '00000000-0000-0000-0000-000000000003',
    p_merchant_id,
    gen_random_uuid()
  );
  perform public.deal_executor_accept(p_deal_id, p_merchant_id, gen_random_uuid());
end;
$$;

create or replace function pg_temp.create_and_start_plan(
  p_deal_id uuid,
  p_parts jsonb,
  p_merchant_id uuid default '00000000-0000-0000-0000-000000000002'
)
returns uuid
language plpgsql
as $$
declare
  v_plan_id uuid;
begin
  perform public.deal_create_payout_plan(
    p_deal_id,
    p_merchant_id,
    jsonb_array_length(p_parts)::smallint,
    p_parts,
    gen_random_uuid()
  );
  perform public.deal_lock_payout_plan(p_deal_id, p_merchant_id, gen_random_uuid());
  perform public.deal_start_payout(p_deal_id, p_merchant_id, gen_random_uuid());
  select id into strict v_plan_id
  from public.deal_payout_plans
  where deal_id = p_deal_id;
  return v_plan_id;
end;
$$;

create or replace function pg_temp.send_all_parts(
  p_deal_id uuid,
  p_merchant_id uuid default '00000000-0000-0000-0000-000000000002'
)
returns void
language plpgsql
as $$
declare
  v_part record;
begin
  for v_part in
    select id, sequence_no
    from public.deal_payout_parts
    where deal_id = p_deal_id
    order by sequence_no
  loop
    perform public.deal_mark_payout_part_sent(
      p_deal_id,
      p_merchant_id,
      v_part.id,
      null,
      'proof-' || v_part.sequence_no,
      gen_random_uuid()
    );
  end loop;
end;
$$;

set local role service_role;

do $$
declare
  v_client constant uuid := '00000000-0000-0000-0000-000000000001';
  v_merchant constant uuid := '00000000-0000-0000-0000-000000000002';
  v_admin constant uuid := '00000000-0000-0000-0000-000000000003';
  v_support constant uuid := '00000000-0000-0000-0000-000000000004';
  v_other_merchant constant uuid := '00000000-0000-0000-0000-000000000005';
  v_deal uuid;
  v_plan uuid;
  v_part uuid;
  v_case uuid;
  v_request uuid;
  v_parts jsonb;
  v_response_one jsonb;
  v_response_two jsonb;
  v_failed boolean;
  v_count integer;
  v_status text;
  v_parts_count integer;
  v_amount numeric(20, 8);
  v_audit_payload jsonb;
begin
  if to_regprocedure('public.deal_release_usdt(uuid,uuid,text,text,numeric,uuid)') is not null then
    raise exception 'release RPC must not expose a caller-controlled amount parameter';
  end if;

  -- Positive: complete flows with one, two, and three payout parts.
  for v_parts_count in 1..3 loop
    v_deal := pg_temp.make_deal(
      case
        when v_parts_count = 1 then 975
        when v_parts_count = 2 then 1000
        else 999.5
      end
    );

    if v_parts_count = 1 then
      -- Same request ID must return the original response without duplicate writes.
      v_request := gen_random_uuid();
      v_response_one := public.deal_report_usdt_sent(v_deal, v_client, v_request);
      v_response_two := public.deal_report_usdt_sent(v_deal, v_client, v_request);
      if v_response_one <> v_response_two then
        raise exception 'idempotent response mismatch';
      end if;
      select count(*) into v_count from public.deal_events where request_id = v_request;
      if v_count <> 1 then
        raise exception 'retry created duplicate event';
      end if;
      select count(*) into v_count from public.audit_logs where request_id = v_request;
      if v_count <> 1 then
        raise exception 'retry created duplicate audit';
      end if;

      perform public.deal_confirm_usdt_received(
        v_deal, v_admin, 'admin', 'manual_admin', 'test confirmation', gen_random_uuid()
      );
      perform public.deal_assign_executor(v_deal, v_admin, v_merchant, gen_random_uuid());
      perform public.deal_executor_accept(v_deal, v_merchant, gen_random_uuid());
    else
      perform pg_temp.advance_to_accepted(v_deal);
    end if;

    select jsonb_agg(
      jsonb_build_object(
        'sequence_no', seq,
        'amount_rub', case
          when seq = v_parts_count then 100000 - trunc(100000::numeric / v_parts_count, 2) * (v_parts_count - 1)
          else trunc(100000::numeric / v_parts_count, 2)
        end,
        'method_type', 'sbp'
      ) order by seq
    ) into v_parts
    from generate_series(1, v_parts_count) as seq;

    v_plan := pg_temp.create_and_start_plan(v_deal, v_parts);
    if v_parts_count = 1 then
      select id into strict v_part
      from public.deal_payout_parts
      where plan_id = v_plan;
      v_request := gen_random_uuid();
      v_response_one := public.deal_mark_payout_part_sent(
        v_deal, v_merchant, v_part, null, 'proof-retry', v_request
      );
      v_response_two := public.deal_mark_payout_part_sent(
        v_deal, v_merchant, v_part, null, 'proof-retry', v_request
      );
      if v_response_one <> v_response_two then
        raise exception 'idempotent payout-part response mismatch';
      end if;
      select count(*) into v_count from public.deal_events where request_id = v_request;
      if v_count <> 1 then
        raise exception 'payout-part retry created duplicate event';
      end if;
      select count(*) into v_count from public.audit_logs where request_id = v_request;
      if v_count <> 1 then
        raise exception 'payout-part retry created duplicate audit';
      end if;
    else
      perform pg_temp.send_all_parts(v_deal);
    end if;
    perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
    perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());
    if v_parts_count = 1 then
      v_request := gen_random_uuid();
      v_response_one := public.deal_release_usdt(
        v_deal, v_admin, 'tx-full-1', 'TRC20', v_request
      );
      v_response_two := public.deal_release_usdt(
        v_deal, v_admin, 'tx-full-1', 'TRC20', v_request
      );
      if v_response_one <> v_response_two then
        raise exception 'idempotent release response mismatch';
      end if;
      select count(*) into v_count from public.deal_events where request_id = v_request;
      if v_count <> 2 then
        raise exception 'release retry changed event cardinality';
      end if;
      select count(*) into v_count from public.audit_logs where request_id = v_request;
      if v_count <> 2 then
        raise exception 'release retry changed audit cardinality';
      end if;
    else
      perform public.deal_release_usdt(
        v_deal, v_admin, 'tx-full-' || v_parts_count, 'TRC20', gen_random_uuid()
      );
    end if;
    perform public.deal_executor_confirm_usdt_received(v_deal, v_merchant, gen_random_uuid());

    select status into v_status from public.deals where id = v_deal;
    if v_status <> 'completed' then
      raise exception 'full flow with % parts did not complete', v_parts_count;
    end if;

    select usdt_release_amount into v_amount from public.deals where id = v_deal;
    if v_amount <> (case
      when v_parts_count = 1 then 975
      when v_parts_count = 2 then 1000
      else 999.5
    end) then
      raise exception 'release did not store canonical merchant payout for % parts', v_parts_count;
    end if;

    if v_parts_count = 1 then
      select payload into strict v_audit_payload
      from public.audit_logs
      where request_id = v_request
        and action = 'release_usdt';
      if (v_audit_payload ->> 'client_usdt_amount')::numeric <> 1000
        or (v_audit_payload ->> 'merchant_payout_amount')::numeric <> 975
        or (v_audit_payload ->> 'rivant_retained_amount')::numeric <> 25
        or v_audit_payload ->> 'network' <> 'TRC20'
        or v_audit_payload ->> 'tx_hash' <> 'tx-full-1'
      then
        raise exception 'release audit payload does not contain canonical economics';
      end if;

      v_failed := false;
      begin
        perform public.deal_release_usdt(
          v_deal, v_admin, 'tx-duplicate-release', 'TRC20', gen_random_uuid()
        );
      exception when others then v_failed := true; end;
      if not v_failed then raise exception 'duplicate release with a new request ID succeeded'; end if;
    end if;
  end loop;

  -- Invalid canonical economics are rejected by schema constraints.
  v_failed := false;
  begin
    perform pg_temp.make_deal(0);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'zero merchant payout amount was accepted'; end if;

  v_failed := false;
  begin
    perform pg_temp.make_deal(1000.00000001);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'merchant payout above client amount was accepted'; end if;

  -- A legacy deal without the new canonical amount reaches release_pending but
  -- remains blocked from release. No blind migration backfill is assumed.
  v_deal := pg_temp.make_deal(null);
  perform pg_temp.advance_to_accepted(v_deal);
  v_plan := pg_temp.create_and_start_plan(
    v_deal,
    '[{"sequence_no":1,"amount_rub":100000,"method_type":"sbp"}]'
  );
  perform pg_temp.send_all_parts(v_deal);
  perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());
  v_failed := false;
  begin
    perform public.deal_release_usdt(
      v_deal, v_admin, 'tx-legacy-null-payout', 'TRC20', gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'legacy deal without canonical payout was released'; end if;

  -- Negative setup: accepted deal for plan validation and ownership checks.
  v_deal := pg_temp.make_deal();
  perform pg_temp.advance_to_accepted(v_deal);

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(v_deal, v_merchant, 0::smallint, '[]', gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'zero-part plan was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(
      v_deal, v_merchant, 4::smallint,
      '[{"sequence_no":1,"amount_rub":25000,"method_type":"sbp"},{"sequence_no":2,"amount_rub":25000,"method_type":"sbp"},{"sequence_no":3,"amount_rub":25000,"method_type":"sbp"},{"sequence_no":4,"amount_rub":25000,"method_type":"sbp"}]',
      gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'four-part plan was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(
      v_deal, v_merchant, 2::smallint,
      '[{"sequence_no":1,"amount_rub":40000,"method_type":"sbp"},{"sequence_no":2,"amount_rub":40000,"method_type":"sbp"}]',
      gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'underfunded plan was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(
      v_deal, v_merchant, 2::smallint,
      '[{"sequence_no":1,"amount_rub":60000,"method_type":"sbp"},{"sequence_no":2,"amount_rub":60000,"method_type":"sbp"}]',
      gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'overfunded plan was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(
      v_deal, v_merchant, 2::smallint,
      '[{"sequence_no":1,"amount_rub":50000,"method_type":"sbp"},{"sequence_no":1,"amount_rub":50000,"method_type":"sbp"}]',
      gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'duplicate sequence was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_create_payout_plan(
      v_deal, v_other_merchant, 1::smallint,
      '[{"sequence_no":1,"amount_rub":100000,"method_type":"sbp"}]',
      gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'foreign merchant created a payout plan'; end if;

  v_failed := false;
  begin
    perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'client confirmed before rub_sent'; end if;

  -- Valid locked plan, then proof, completion, and locked-immutability negatives.
  v_plan := pg_temp.create_and_start_plan(
    v_deal,
    '[{"sequence_no":1,"amount_rub":100000,"method_type":"sbp"}]'
  );
  select id into strict v_part from public.deal_payout_parts where plan_id = v_plan;

  v_failed := false;
  begin
    perform public.deal_mark_payout_part_sent(
      v_deal, v_merchant, v_part, null, null, gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'part without proof was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'fiat was marked sent before all parts'; end if;

  v_failed := false;
  begin
    update public.deal_payout_parts set amount_rub = 99999 where id = v_part;
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'locked payout amount was changed'; end if;

  perform public.deal_mark_payout_part_sent(
    v_deal, v_merchant, v_part, null, 'proof-negative', gen_random_uuid()
  );
  perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());

  v_failed := false;
  begin
    perform public.deal_release_usdt(v_deal, v_admin, 'tx-too-early', 'TRC20', gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'release succeeded before client confirmation'; end if;

  perform public.deal_confirm_rub_received(v_deal, v_client, gen_random_uuid());

  v_failed := false;
  begin
    perform public.deal_release_usdt(v_deal, v_admin, '   ', 'TRC20', gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'empty TXID was accepted'; end if;

  v_failed := false;
  begin
    perform public.deal_release_usdt(v_deal, v_admin, 'tx-full-2', 'TRC20', gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'duplicate network/TXID was accepted'; end if;

  -- Open support blocks confirmation and release. A privileged setup forces pending
  -- only to exercise the release guard against a still-open case.
  v_deal := pg_temp.make_deal();
  perform pg_temp.advance_to_accepted(v_deal);
  v_plan := pg_temp.create_and_start_plan(
    v_deal,
    '[{"sequence_no":1,"amount_rub":100000,"method_type":"sbp"}]'
  );
  perform pg_temp.send_all_parts(v_deal);
  perform public.deal_mark_fiat_sent(v_deal, v_merchant, gen_random_uuid());
  perform public.deal_open_support_case(
    v_deal, v_client, 'payment_not_found', 'test case', '[]', gen_random_uuid()
  );
  select id into strict v_case from public.deal_support_cases where deal_id = v_deal;

  v_failed := false;
  begin
    perform public.deal_resolve_support_case(
      v_deal, v_case, v_support, 'resolved', 'rub_sent', '', false, gen_random_uuid()
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'support resolution without reason was accepted'; end if;

  update public.deals
  set status = 'usdt_release_pending',
      client_confirmed_rub_at = clock_timestamp(),
      usdt_release_ready_at = clock_timestamp()
  where id = v_deal;

  v_failed := false;
  begin
    perform public.deal_release_usdt(v_deal, v_admin, 'tx-support-blocked', 'TRC20', gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'release succeeded with open support case'; end if;

  -- Foreign merchant cannot accept an assigned deal.
  v_deal := pg_temp.make_deal();
  perform public.deal_report_usdt_sent(v_deal, v_client, gen_random_uuid());
  perform public.deal_confirm_usdt_received(
    v_deal, v_admin, 'admin', 'manual_admin', 'test confirmation', gen_random_uuid()
  );
  perform public.deal_assign_executor(v_deal, v_admin, v_merchant, gen_random_uuid());
  v_failed := false;
  begin
    perform public.deal_executor_accept(v_deal, v_other_merchant, gen_random_uuid());
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'foreign merchant accepted deal'; end if;

  -- One request ID cannot be reused for a different operation.
  v_deal := pg_temp.make_deal();
  v_request := gen_random_uuid();
  perform public.deal_report_usdt_sent(v_deal, v_client, v_request);
  v_failed := false;
  begin
    perform public.deal_confirm_usdt_received(
      v_deal, v_admin, 'admin', 'manual_admin', 'test confirmation', v_request
    );
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'request ID was reused across operations'; end if;

  -- SLA is computed server-side without changing status.
  update public.deals
  set merchant_accepted_at = clock_timestamp() - interval '31 minutes',
      payout_due_at = clock_timestamp() - interval '1 minute',
      status = 'executor_accepted'
  where id = v_deal;
  if not public.is_payout_overdue(v_deal) then
    raise exception 'overdue SLA was not detected';
  end if;
  select status into v_status from public.deals where id = v_deal;
  if v_status <> 'executor_accepted' then
    raise exception 'SLA calculation changed deal status';
  end if;
end;
$$;

reset role;
rollback;
