-- Regression tests for corrected Pricing Engine Beta v1.
--
-- Run after migrations 001 -> 002 -> 003 -> 004 -> 005 in a disposable
-- PostgreSQL database with Supabase roles and auth.users. Everything rolls back.

begin;

do $$
begin
  if has_function_privilege(
    'anon',
    'public.deal_create_priced_v1(uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'anon must not execute deal_create_priced_v1';
  end if;

  if has_function_privilege(
    'authenticated',
    'public.deal_create_priced_v1(uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'authenticated must not execute deal_create_priced_v1';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.deal_create_priced_v1(uuid,numeric,numeric,timestamptz,jsonb,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'service_role must execute deal_create_priced_v1';
  end if;

  if has_table_privilege('authenticated', 'public.pricing_platform_configs', 'SELECT')
    or has_table_privilege('authenticated', 'public.pricing_tiers', 'SELECT')
    or has_table_privilege('authenticated', 'public.deal_pricing_snapshots', 'SELECT')
  then
    raise exception 'authenticated must not read internal pricing data';
  end if;

  if has_table_privilege('service_role', 'public.pricing_platform_configs', 'INSERT')
    or has_table_privilege('service_role', 'public.pricing_platform_configs', 'UPDATE')
    or has_table_privilege('service_role', 'public.pricing_platform_configs', 'DELETE')
    or has_table_privilege('service_role', 'public.pricing_platform_configs', 'TRUNCATE')
    or has_table_privilege('service_role', 'public.pricing_tiers', 'INSERT')
    or has_table_privilege('service_role', 'public.pricing_tiers', 'UPDATE')
    or has_table_privilege('service_role', 'public.pricing_tiers', 'DELETE')
    or has_table_privilege('service_role', 'public.pricing_tiers', 'TRUNCATE')
    or has_table_privilege('service_role', 'public.deal_pricing_snapshots', 'INSERT')
    or has_table_privilege('service_role', 'public.deal_pricing_snapshots', 'UPDATE')
    or has_table_privilege('service_role', 'public.deal_pricing_snapshots', 'DELETE')
    or has_table_privilege('service_role', 'public.deal_pricing_snapshots', 'TRUNCATE')
  then
    raise exception 'service role must not mutate pricing config or snapshots';
  end if;
end;
$$;

insert into auth.users (id)
values ('00000000-0000-0000-0000-000000000091');

insert into public.profiles (id, role, display_name, status)
values (
  '00000000-0000-0000-0000-000000000091',
  'client',
  'Pricing Test Client',
  'active'
);

create or replace function pg_temp.make_priced_deal(p_rub_amount numeric)
returns uuid
language sql
as $$
  select public.deal_create_priced_v1(
    '00000000-0000-0000-0000-000000000091',
    p_rub_amount,
    81.60,
    clock_timestamp(),
    jsonb_build_object(
      'methodType', 'sbp',
      'bankName', 'Test bank',
      'maskedRecipient', '**** 0091',
      'recipientPhone', '+70000000091',
      'metadata', jsonb_build_object('fixture', true)
    ),
    'TRC20',
    null,
    jsonb_build_object('fixture', 'pricing_engine_beta_v1')
  );
$$;

do $$
declare
  v_config public.pricing_platform_configs%rowtype;
  v_amounts numeric[] := array[
    5000,
    9999.99,
    10000,
    19999.99,
    20000,
    49999.99,
    50000,
    99999.99,
    100000
  ];
  v_tier_keys text[] := array[
    'beta_micro',
    'beta_micro',
    'beta_small',
    'beta_small',
    'beta_medium',
    'beta_medium',
    'beta_large',
    'beta_large',
    'beta_volume'
  ];
  v_economy numeric[] := array[
    15.2500,
    15.2500,
    14.5000,
    14.5000,
    14.0000,
    14.0000,
    13.5000,
    13.5000,
    13.2500
  ];
  v_merchant numeric[] := array[
    5.0000,
    5.0000,
    4.5500,
    4.5500,
    4.2500,
    4.2500,
    3.9500,
    3.9500,
    3.8000
  ];
  v_bonus numeric[] := array[
    6.7500,
    6.7500,
    6.4500,
    6.4500,
    6.2500,
    6.2500,
    6.0500,
    6.0500,
    5.9500
  ];
  v_rate numeric[] := array[
    87.10800000,
    87.10800000,
    86.86320000,
    86.86320000,
    86.70000000,
    86.70000000,
    86.53680000,
    86.53680000,
    86.45520000
  ];
  v_index integer;
  v_deal uuid;
  v_first_deal uuid;
  v_snapshot public.deal_pricing_snapshots%rowtype;
  v_tier_key text;
  v_deal_rate numeric;
  v_deal_rub numeric;
  v_deal_usdt numeric;
  v_deal_payout numeric;
  v_expected_rivant numeric;
  v_count integer;
  v_failed boolean;
  v_original_rate numeric;
begin
  select * into strict v_config
  from public.pricing_platform_configs
  where is_active;

  if v_config.pricing_version <> 'beta_v1'
    or v_config.pricing_source <> 'rapira'
    or v_config.rivant_percent <> 3.5000
    or v_config.merchant_min_percent <> 3.8000
    or v_config.quote_ttl_seconds <> 300
    or v_config.max_rate_age_seconds <> 60
  then
    raise exception 'platform config does not match approved beta_v1 values';
  end if;

  select count(*) into v_count
  from public.pricing_tiers
  where pricing_version = 'beta_v1'
    and is_active;
  if v_count <> 5 then
    raise exception 'beta_v1 must have exactly five active tiers';
  end if;

  for v_index in 1..array_length(v_amounts, 1) loop
    v_deal := pg_temp.make_priced_deal(v_amounts[v_index]);
    if v_index = 1 then
      v_first_deal := v_deal;
    end if;

    select * into strict v_snapshot
    from public.deal_pricing_snapshots
    where deal_id = v_deal;

    select tier_key into strict v_tier_key
    from public.pricing_tiers
    where id = v_snapshot.pricing_tier_id;

    if v_tier_key <> v_tier_keys[v_index]
      or v_snapshot.pricing_version <> 'beta_v1'
      or v_snapshot.pricing_source <> 'rapira'
      or v_snapshot.rapira_rate <> 81.60000000
      or v_snapshot.economy_percent <> v_economy[v_index]
      or v_snapshot.rivant_percent <> 3.5000
      or v_snapshot.merchant_percent <> v_merchant[v_index]
      or v_snapshot.client_bonus_percent <> v_bonus[v_index]
      or v_snapshot.client_rate <> v_rate[v_index]
      or v_snapshot.rub_amount <> v_amounts[v_index]
    then
      raise exception 'pricing mismatch at boundary amount %', v_amounts[v_index];
    end if;

    v_expected_rivant := round(v_snapshot.usdt_amount * 0.035, 8);
    if v_snapshot.rivant_usdt_amount <> v_expected_rivant
      or v_snapshot.merchant_usdt_payout_amount
        <> v_snapshot.usdt_amount - v_expected_rivant
      or v_snapshot.usdt_amount
        <> v_snapshot.rivant_usdt_amount + v_snapshot.merchant_usdt_payout_amount
    then
      raise exception 'canonical payout invariant failed for amount %', v_amounts[v_index];
    end if;

    if extract(epoch from (
      v_snapshot.quote_expires_at - v_snapshot.quote_created_at
    )) <> 300 then
      raise exception 'quote TTL is not 300 seconds';
    end if;

    select rate, rub_amount, usdt_amount, merchant_usdt_payout_amount
      into strict v_deal_rate, v_deal_rub, v_deal_usdt, v_deal_payout
    from public.deals
    where id = v_deal;

    if v_deal_rate <> v_snapshot.client_rate
      or v_deal_rub <> v_snapshot.rub_amount
      or v_deal_usdt <> v_snapshot.usdt_amount
      or v_deal_payout <> v_snapshot.merchant_usdt_payout_amount
    then
      raise exception 'deal economics diverge from snapshot';
    end if;
  end loop;

  select client_rate into strict v_original_rate
  from public.deal_pricing_snapshots
  where deal_id = v_first_deal;

  update public.pricing_platform_configs
  set metadata = metadata || '{"test_note":"changed after quote"}'::jsonb
  where pricing_version = 'beta_v1';

  if (
    select client_rate
    from public.deal_pricing_snapshots
    where deal_id = v_first_deal
  ) <> v_original_rate then
    raise exception 'non-economic config metadata changed an existing quote';
  end if;

  v_failed := false;
  begin
    update public.pricing_platform_configs
    set rivant_percent = 4
    where pricing_version = 'beta_v1';
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'used platform economics were updated in place';
  end if;

  v_failed := false;
  begin
    update public.pricing_tiers
    set merchant_percent = 4.9
    where id = '51000000-0000-0000-0000-000000000001';
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'used tier economics were updated in place';
  end if;

  v_failed := false;
  begin
    update public.deal_pricing_snapshots
    set client_rate = 1
    where deal_id = v_first_deal;
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'pricing snapshot update succeeded';
  end if;

  v_failed := false;
  begin
    delete from public.deal_pricing_snapshots
    where deal_id = v_first_deal;
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'pricing snapshot delete succeeded';
  end if;

  v_failed := false;
  begin
    update public.deals
    set merchant_usdt_payout_amount = usdt_amount
    where id = v_first_deal;
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'fixed canonical payout was changed on deal';
  end if;

  v_failed := false;
  begin
    insert into public.pricing_tiers (
      pricing_version,
      tier_key,
      display_name,
      min_rub_amount,
      max_rub_amount,
      economy_percent,
      merchant_percent,
      is_active
    ) values (
      'beta_v1',
      'beta_overlap',
      'Overlap',
      9000,
      11000,
      15,
      5,
      true
    );
  exception when exclusion_violation then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'overlapping active tier was accepted';
  end if;

  v_failed := false;
  begin
    perform public.deal_create_priced_v1(
      '00000000-0000-0000-0000-000000000091',
      4999.99,
      81.60,
      clock_timestamp(),
      '{"methodType":"sbp","maskedRecipient":"**** 0091"}'::jsonb,
      'TRC20',
      null,
      '{}'::jsonb
    );
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'RUB amount below 5000 was accepted';
  end if;

  v_failed := false;
  begin
    perform public.deal_create_priced_v1(
      '00000000-0000-0000-0000-000000000091',
      5000,
      81.60,
      clock_timestamp() - interval '61 seconds',
      '{"methodType":"sbp","maskedRecipient":"**** 0091"}'::jsonb,
      'TRC20',
      null,
      '{}'::jsonb
    );
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'stale Rapira rate was accepted';
  end if;
end;
$$;

rollback;
