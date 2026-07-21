-- Rivant Deal Flow v2 transactional RPC core.
--
-- Server-only migration: every public RPC is executable only by service_role.
-- Actor identity is still explicit and validated against profiles/resource ownership;
-- API adapters must derive actor IDs from the authenticated server-side session.
-- Do not apply automatically to a shared or production Supabase project.

begin;

alter table public.audit_logs
  add column if not exists request_id uuid;

alter table public.deal_events
  add column if not exists request_id uuid;

create unique index if not exists audit_logs_request_action_unique
  on public.audit_logs (request_id, action)
  where request_id is not null;

create unique index if not exists deal_events_request_type_unique
  on public.deal_events (request_id, event_type)
  where request_id is not null;

create unique index if not exists deals_release_network_tx_hash_unique
  on public.deals (usdt_release_network, lower(btrim(usdt_release_tx_hash)))
  where usdt_release_network is not null and usdt_release_tx_hash is not null;

alter table public.deals
  drop constraint if exists deals_usdt_release_network_check;

alter table public.deals
  add constraint deals_usdt_release_network_check check (
    usdt_release_network is null
    or usdt_release_network in ('TRC20', 'ERC20', 'BEP20')
  );

create table if not exists public.deal_rpc_requests (
  request_id uuid primary key,
  deal_id uuid not null references public.deals(id) on delete cascade,
  action text not null,
  actor_type text not null check (actor_type in ('client', 'merchant', 'admin', 'support', 'system')),
  actor_id uuid references public.profiles(id) on delete restrict,
  response jsonb,
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  constraint deal_rpc_requests_action_check check (nullif(btrim(action), '') is not null),
  constraint deal_rpc_requests_response_object_check check (
    response is null or jsonb_typeof(response) = 'object'
  ),
  constraint deal_rpc_requests_system_actor_check check (
    (actor_type = 'system' and actor_id is null)
    or (actor_type <> 'system' and actor_id is not null)
  )
);

alter table public.deal_rpc_requests enable row level security;

revoke all on table public.deal_rpc_requests from public;
revoke all on table public.deal_rpc_requests from anon;
revoke all on table public.deal_rpc_requests from authenticated;
grant select, insert, update on table public.deal_rpc_requests to service_role;

comment on table public.deal_rpc_requests is
  'Server-only idempotency registry. Its insert is part of the same transaction as the state change, events, and audit rows.';
comment on column public.audit_logs.request_id is
  'Caller-supplied idempotency key. A request may create multiple audit actions, unique per action.';
comment on column public.deal_events.request_id is
  'Caller-supplied idempotency key. A request may create multiple event types, unique per event type.';

create or replace function public.deal_rpc_assert_actor(
  p_actor_id uuid,
  p_allowed_roles text[]
)
returns text
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_status text;
begin
  if p_actor_id is null then
    raise exception using errcode = '22023', message = 'actor_id is required';
  end if;

  select p.role, p.status
    into v_role, v_status
  from public.profiles as p
  where p.id = p_actor_id
  for key share;

  if not found then
    raise exception using errcode = '42501', message = 'actor profile not found';
  end if;

  if v_status <> 'active' then
    raise exception using errcode = '42501', message = 'actor profile is not active';
  end if;

  if not (v_role = any (p_allowed_roles)) then
    raise exception using errcode = '42501', message = 'actor role is not authorized';
  end if;

  return v_role;
end;
$$;

create or replace function public.deal_rpc_begin_request(
  p_request_id uuid,
  p_deal_id uuid,
  p_action text,
  p_actor_type text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_inserted uuid;
  v_request public.deal_rpc_requests%rowtype;
begin
  if p_request_id is null then
    raise exception using errcode = '22023', message = 'request_id is required';
  end if;

  insert into public.deal_rpc_requests (
    request_id,
    deal_id,
    action,
    actor_type,
    actor_id
  )
  values (
    p_request_id,
    p_deal_id,
    p_action,
    p_actor_type,
    p_actor_id
  )
  on conflict (request_id) do nothing
  returning request_id into v_inserted;

  if v_inserted is not null then
    return null;
  end if;

  select r.*
    into strict v_request
  from public.deal_rpc_requests as r
  where r.request_id = p_request_id;

  if v_request.deal_id <> p_deal_id
    or v_request.action <> p_action
    or v_request.actor_type <> p_actor_type
    or v_request.actor_id is distinct from p_actor_id
  then
    raise exception using
      errcode = '22023',
      message = 'request_id was already used for a different operation';
  end if;

  if v_request.completed_at is null or v_request.response is null then
    raise exception using errcode = '40001', message = 'idempotent request is not complete';
  end if;

  return v_request.response;
end;
$$;

create or replace function public.deal_rpc_finish_request(
  p_request_id uuid,
  p_response jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
begin
  if jsonb_typeof(p_response) <> 'object' then
    raise exception using errcode = '22023', message = 'RPC response must be a JSON object';
  end if;

  update public.deal_rpc_requests
  set response = p_response,
      completed_at = clock_timestamp()
  where request_id = p_request_id
    and completed_at is null;

  if not found then
    raise exception using errcode = 'P0002', message = 'idempotency request reservation not found';
  end if;

  return p_response;
end;
$$;

create or replace function public.is_payout_overdue(p_deal_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(
    d.merchant_accepted_at is not null
    and d.payout_due_at < now()
    and d.status not in (
      'rub_sent',
      'usdt_release_pending',
      'completed',
      'cancelled',
      'expired'
    ),
    false
  )
  from public.deals as d
  where d.id = p_deal_id;
$$;

create or replace function public.deal_rpc_result(p_deal_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select jsonb_strip_nulls(
    jsonb_build_object(
      'deal_id', d.id,
      'status', d.status,
      'merchant_id', d.merchant_id,
      'client_reported_usdt_at', d.client_reported_usdt_at,
      'usdt_received_at', d.usdt_received_at,
      'merchant_assigned_at', d.merchant_assigned_at,
      'merchant_accepted_at', d.merchant_accepted_at,
      'payout_started_at', d.payout_started_at,
      'payout_due_at', d.payout_due_at,
      'fiat_marked_sent_at', d.fiat_marked_sent_at,
      'client_confirmed_rub_at', d.client_confirmed_rub_at,
      'usdt_release_ready_at', d.usdt_release_ready_at,
      'usdt_released_at', d.usdt_released_at,
      'merchant_confirmed_usdt_at', d.merchant_confirmed_usdt_at,
      'completed_at', d.completed_at,
      'is_payout_overdue', public.is_payout_overdue(d.id)
    )
  )
  from public.deals as d
  where d.id = p_deal_id;
$$;

create or replace function public.deal_rpc_assert_no_blocking_support(p_deal_id uuid)
returns void
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1
    from public.deal_support_cases as c
    where c.deal_id = p_deal_id
      and c.status in ('open', 'in_review')
  ) then
    raise exception using errcode = '23514', message = 'an open or in-review support case blocks this action';
  end if;
end;
$$;

create or replace function public.deal_rpc_validate_payout_plan(
  p_deal_id uuid,
  p_merchant_id uuid,
  p_required_status text,
  p_require_sent boolean
)
returns uuid
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_plan public.deal_payout_plans%rowtype;
  v_deal_rub numeric(18, 2);
  v_count integer;
  v_sum numeric(18, 2);
  v_min_sequence integer;
  v_max_sequence integer;
  v_sent_count integer;
  v_proof_count integer;
begin
  select d.rub_amount
    into strict v_deal_rub
  from public.deals as d
  where d.id = p_deal_id
    and d.merchant_id = p_merchant_id;

  select p.*
    into strict v_plan
  from public.deal_payout_plans as p
  where p.deal_id = p_deal_id
    and p.merchant_id = p_merchant_id;

  if p_required_status is not null and v_plan.status <> p_required_status then
    raise exception using errcode = '23514', message = 'payout plan has an invalid status';
  end if;

  select
    count(*)::integer,
    coalesce(sum(part.amount_rub), 0)::numeric(18, 2),
    min(part.sequence_no)::integer,
    max(part.sequence_no)::integer,
    count(*) filter (where part.sent_at is not null)::integer,
    count(*) filter (
      where nullif(btrim(part.proof_url), '') is not null
         or nullif(btrim(part.proof_reference), '') is not null
    )::integer
  into v_count, v_sum, v_min_sequence, v_max_sequence, v_sent_count, v_proof_count
  from public.deal_payout_parts as part
  where part.plan_id = v_plan.id
    and part.deal_id = p_deal_id
    and part.merchant_id = p_merchant_id;

  if v_plan.parts_count not between 1 and 3
    or v_count <> v_plan.parts_count
    or v_min_sequence <> 1
    or v_max_sequence <> v_plan.parts_count
  then
    raise exception using errcode = '23514', message = 'payout plan must contain a continuous sequence of one to three parts';
  end if;

  if v_plan.total_rub_amount <> v_deal_rub or v_sum <> v_deal_rub then
    raise exception using errcode = '23514', message = 'payout part sum must exactly equal the canonical deal RUB amount';
  end if;

  if p_require_sent and (v_sent_count <> v_count or v_proof_count <> v_count) then
    raise exception using errcode = '23514', message = 'all payout parts must be sent and include proof';
  end if;

  return v_plan.id;
exception
  when no_data_found then
    raise exception using errcode = '23514', message = 'valid payout plan not found';
end;
$$;

create or replace function public.deal_rpc_protect_locked_plan()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' and old.status in ('locked', 'fully_sent') then
    raise exception using errcode = '55000', message = 'locked payout plan cannot be deleted';
  end if;

  if tg_op = 'UPDATE' and old.status in ('locked', 'fully_sent') then
    if new.deal_id is distinct from old.deal_id
      or new.merchant_id is distinct from old.merchant_id
      or new.parts_count is distinct from old.parts_count
      or new.total_rub_amount is distinct from old.total_rub_amount
      or new.created_at is distinct from old.created_at
    then
      raise exception using errcode = '55000', message = 'locked payout plan structure is immutable';
    end if;

    if old.status = 'fully_sent' and new.status <> 'fully_sent' then
      raise exception using errcode = '55000', message = 'fully sent payout plan cannot be reopened';
    end if;

    if old.status = 'locked' and new.status not in ('locked', 'fully_sent') then
      raise exception using errcode = '55000', message = 'locked payout plan has an invalid status transition';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create or replace function public.deal_rpc_protect_locked_part()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_plan_id uuid;
  v_status text;
begin
  v_plan_id := case when tg_op = 'INSERT' then new.plan_id else old.plan_id end;

  select p.status
    into strict v_status
  from public.deal_payout_plans as p
  where p.id = v_plan_id;

  if v_status in ('locked', 'fully_sent') then
    if tg_op in ('INSERT', 'DELETE') then
      raise exception using errcode = '55000', message = 'parts cannot be added to or removed from a locked payout plan';
    end if;

    if new.plan_id is distinct from old.plan_id
      or new.deal_id is distinct from old.deal_id
      or new.merchant_id is distinct from old.merchant_id
      or new.sequence_no is distinct from old.sequence_no
      or new.amount_rub is distinct from old.amount_rub
      or new.method_type is distinct from old.method_type
      or new.bank_name is distinct from old.bank_name
      or new.created_at is distinct from old.created_at
    then
      raise exception using errcode = '55000', message = 'locked payout part structure is immutable';
    end if;

    if old.sent_at is not null and (
      new.sent_at is distinct from old.sent_at
      or new.proof_url is distinct from old.proof_url
      or new.proof_reference is distinct from old.proof_reference
      or new.proof_status is distinct from old.proof_status
    ) then
      raise exception using errcode = '55000', message = 'sent payout part cannot be changed';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists protect_locked_payout_plan on public.deal_payout_plans;
create trigger protect_locked_payout_plan
before update or delete on public.deal_payout_plans
for each row execute function public.deal_rpc_protect_locked_plan();

drop trigger if exists protect_locked_payout_part on public.deal_payout_parts;
create trigger protect_locked_payout_part
before insert or update or delete on public.deal_payout_parts
for each row execute function public.deal_rpc_protect_locked_part();

create or replace function public.deal_report_usdt_sent(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['client']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'report_usdt_sent', 'client', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.client_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'client does not own this deal';
  end if;

  if v_deal.status <> 'waiting_for_usdt' then
    raise exception using errcode = '23514', message = 'deal must be waiting_for_usdt';
  end if;

  update public.deals
  set status = 'client_reported_usdt_sent',
      client_reported_usdt_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id
  ) values (
    p_deal_id, 'client', p_actor_id, 'client_reported_usdt_sent',
    v_deal.status, 'client_reported_usdt_sent', p_request_id
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'client', p_actor_id, 'report_usdt_sent', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object('previous_status', v_deal.status, 'new_status', 'client_reported_usdt_sent')
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_confirm_rub_received(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['client']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'confirm_rub_received', 'client', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.client_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'client does not own this deal';
  end if;

  if v_deal.status <> 'rub_sent' then
    raise exception using errcode = '23514', message = 'deal must be rub_sent';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  perform 1
  from public.deal_payout_plans as p
  where p.deal_id = p_deal_id
  for update;

  perform 1
  from public.deal_payout_parts as part
  where part.deal_id = p_deal_id
  order by part.id
  for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(
    p_deal_id, v_deal.merchant_id, 'fully_sent', true
  );

  update public.deals
  set status = 'usdt_release_pending',
      client_confirmed_rub_at = v_now,
      client_confirmed_at = coalesce(client_confirmed_at, v_now),
      usdt_release_ready_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values
  (
    p_deal_id, 'client', p_actor_id, 'client_confirmed_rub_received',
    v_deal.status, 'usdt_release_pending', p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id)
  ),
  (
    p_deal_id, 'system', null, 'usdt_release_ready',
    v_deal.status, 'usdt_release_pending', p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'client', p_actor_id, 'confirm_rub_received', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'usdt_release_pending',
      'payout_plan_id', v_plan_id
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object('payout_plan_id', v_plan_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_open_support_case(
  p_deal_id uuid,
  p_actor_id uuid,
  p_reason text,
  p_comment text,
  p_evidence_urls jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_case_id uuid;
  v_evidence jsonb;
  v_evidence_text text;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['client']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'open_support_case', 'client', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  if p_reason not in ('payment_delayed', 'partial_payment', 'payment_not_found', 'wrong_amount', 'other') then
    raise exception using errcode = '22023', message = 'invalid support reason';
  end if;

  if p_comment is not null and length(p_comment) > 2000 then
    raise exception using errcode = '22023', message = 'support comment is too long';
  end if;

  if p_evidence_urls is null or jsonb_typeof(p_evidence_urls) <> 'array' or jsonb_array_length(p_evidence_urls) > 5 then
    raise exception using errcode = '22023', message = 'evidence_urls must be an array with at most five items';
  end if;

  for v_evidence in select value from jsonb_array_elements(p_evidence_urls)
  loop
    if jsonb_typeof(v_evidence) <> 'string' then
      raise exception using errcode = '22023', message = 'every evidence URL must be a string';
    end if;
    v_evidence_text := v_evidence #>> '{}';
    if length(v_evidence_text) > 2048 or v_evidence_text !~ '^https://[^[:space:]]+$' then
      raise exception using errcode = '22023', message = 'evidence URLs must be bounded HTTPS URLs';
    end if;
  end loop;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.client_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'client does not own this deal';
  end if;

  if v_deal.status not in ('rub_payout_in_progress', 'rub_sent') then
    raise exception using errcode = '23514', message = 'support may be opened only during or after RUB payout';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  insert into public.deal_support_cases (
    deal_id, opened_by_type, opened_by_id, reason, comment, evidence_urls,
    status
  ) values (
    p_deal_id, 'client', p_actor_id, p_reason, nullif(btrim(p_comment), ''),
    p_evidence_urls, 'open'
  ) returning id into v_case_id;

  update public.deals
  set status = 'support_review',
      support_opened_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'client', p_actor_id, 'support_requested',
    v_deal.status, 'support_review', p_request_id,
    jsonb_build_object('support_case_id', v_case_id, 'reason', p_reason)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'client', p_actor_id, 'open_support_case', 'deal_support_case', v_case_id,
    p_deal_id, p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'support_review',
      'reason', p_reason
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object('support_case_id', v_case_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_confirm_usdt_received(
  p_deal_id uuid,
  p_actor_id uuid,
  p_actor_type text,
  p_source text,
  p_reason text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_event_actor text;
  v_now timestamptz := clock_timestamp();
begin
  if p_actor_type = 'system' then
    if p_actor_id is not null then
      raise exception using errcode = '22023', message = 'system actor_id must be null';
    end if;
    v_event_actor := 'system';
  elsif p_actor_type = 'admin' then
    perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
    v_event_actor := 'admin';
  else
    raise exception using errcode = '42501', message = 'only admin or system may confirm USDT receipt';
  end if;

  if p_source not in ('manual_admin', 'blockchain_watcher') then
    raise exception using errcode = '22023', message = 'invalid USDT confirmation source';
  end if;

  if (p_actor_type = 'admin' and p_source <> 'manual_admin')
    or (p_actor_type = 'system' and p_source <> 'blockchain_watcher')
  then
    raise exception using errcode = '42501', message = 'confirmation source does not match actor type';
  end if;

  if nullif(btrim(p_reason), '') is null or length(p_reason) > 500 then
    raise exception using errcode = '22023', message = 'bounded confirmation reason is required';
  end if;

  v_retry := public.deal_rpc_begin_request(
    p_request_id, p_deal_id, 'confirm_usdt_received', p_actor_type, p_actor_id
  );
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status not in ('client_reported_usdt_sent', 'waiting_for_usdt') then
    raise exception using errcode = '23514', message = 'deal cannot be confirmed as USDT received from its current status';
  end if;

  update public.deals
  set status = 'usdt_received',
      usdt_received_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, v_event_actor, p_actor_id, 'admin_confirmed_usdt_received',
    v_deal.status, 'usdt_received', p_request_id,
    jsonb_build_object('source', p_source, 'reason', p_reason)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    p_actor_type, p_actor_id, 'confirm_usdt_received', 'deal', p_deal_id,
    p_deal_id, p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'usdt_received',
      'source', p_source,
      'reason', p_reason
    )
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_assign_executor(
  p_deal_id uuid,
  p_actor_id uuid,
  p_merchant_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_merchant_ok boolean;
  v_method_ok boolean;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'assign_executor', 'admin', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'usdt_received' then
    raise exception using errcode = '23514', message = 'deal must be usdt_received';
  end if;

  if v_deal.merchant_id is not null then
    raise exception using errcode = '23514', message = 'deal is already assigned';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  select true into v_merchant_ok
  from public.profiles as profile
  join public.merchant_profiles as merchant on merchant.merchant_id = profile.id
  where profile.id = p_merchant_id
    and profile.role = 'merchant'
    and profile.status = 'active'
    and merchant.status = 'active'
    and merchant.reserve_rub >= v_deal.rub_amount
    and (merchant.available_rub is null or merchant.available_rub >= v_deal.rub_amount)
  for key share of profile, merchant;

  if not coalesce(v_merchant_ok, false) then
    raise exception using errcode = '23514', message = 'merchant is missing, inactive, or outside available liquidity';
  end if;

  if v_deal.payment_method_id is null then
    raise exception using errcode = '23514', message = 'deal has no canonical merchant payment method';
  end if;

  select true into v_method_ok
  from public.merchant_methods as method
  where method.id = v_deal.payment_method_id
    and method.merchant_id = p_merchant_id
    and method.is_active
    and v_deal.rub_amount between method.min_rub and method.max_rub
    and (method.daily_limit_rub is null or method.daily_limit_rub >= v_deal.rub_amount)
    and (method.available_rub is null or method.available_rub >= v_deal.rub_amount)
  for key share of method;

  if not coalesce(v_method_ok, false) then
    raise exception using errcode = '23514', message = 'merchant payment method is incompatible with the deal';
  end if;

  update public.deals
  set merchant_id = p_merchant_id,
      status = 'executor_assigned',
      merchant_assigned_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'admin', p_actor_id, 'executor_assigned',
    v_deal.status, 'executor_assigned', p_request_id,
    jsonb_build_object('merchant_id', p_merchant_id, 'payment_method_id', v_deal.payment_method_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'admin', p_actor_id, 'assign_executor', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'executor_assigned',
      'merchant_id', p_merchant_id,
      'payment_method_id', v_deal.payment_method_id
    )
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_resolve_support_case(
  p_deal_id uuid,
  p_case_id uuid,
  p_actor_id uuid,
  p_resolution text,
  p_target_status text,
  p_reason text,
  p_admin_override boolean,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text;
  v_deal public.deals%rowtype;
  v_case public.deal_support_cases%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_new_metadata jsonb;
  v_now timestamptz := clock_timestamp();
begin
  v_actor_role := public.deal_rpc_assert_actor(p_actor_id, array['admin', 'support']);
  v_retry := public.deal_rpc_begin_request(
    p_request_id, p_deal_id, 'resolve_support_case', v_actor_role, p_actor_id
  );
  if v_retry is not null then
    return v_retry;
  end if;

  if nullif(btrim(p_resolution), '') is null or length(p_resolution) > 2000 then
    raise exception using errcode = '22023', message = 'bounded resolution is required';
  end if;

  if nullif(btrim(p_reason), '') is null or length(p_reason) > 500 then
    raise exception using errcode = '22023', message = 'bounded resolution reason is required';
  end if;

  if p_target_status not in (
    'rub_payout_in_progress', 'rub_sent', 'usdt_release_pending', 'cancelled'
  ) then
    raise exception using errcode = '22023', message = 'invalid support resolution target status';
  end if;

  if p_admin_override and v_actor_role <> 'admin' then
    raise exception using errcode = '42501', message = 'only admin may use a RUB receipt override';
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'support_review' then
    raise exception using errcode = '23514', message = 'deal must be in support_review';
  end if;

  perform 1
  from public.deal_support_cases as c
  where c.deal_id = p_deal_id
  order by c.id
  for update;

  select c.* into strict v_case
  from public.deal_support_cases as c
  where c.id = p_case_id
    and c.deal_id = p_deal_id;

  if v_case.status not in ('open', 'in_review') then
    raise exception using errcode = '23514', message = 'support case is already closed';
  end if;

  if p_target_status in ('rub_payout_in_progress', 'rub_sent', 'usdt_release_pending') then
    if v_deal.merchant_id is null or v_deal.merchant_accepted_at is null then
      raise exception using errcode = '23514', message = 'accepted merchant is required to resume payout';
    end if;

    perform 1
    from public.deal_payout_plans as p
    where p.deal_id = p_deal_id
    for update;

    perform 1
    from public.deal_payout_parts as part
    where part.deal_id = p_deal_id
    order by part.id
    for update;

    if p_target_status = 'rub_payout_in_progress' then
      v_plan_id := public.deal_rpc_validate_payout_plan(
        p_deal_id, v_deal.merchant_id, 'locked', false
      );
    else
      v_plan_id := public.deal_rpc_validate_payout_plan(
        p_deal_id, v_deal.merchant_id, 'fully_sent', true
      );
    end if;
  end if;

  if p_target_status = 'usdt_release_pending'
    and v_deal.client_confirmed_rub_at is null
    and not p_admin_override
  then
    raise exception using errcode = '23514', message = 'client confirmation or explicit admin override is required';
  end if;

  update public.deal_support_cases
  set status = 'resolved',
      resolution = p_resolution,
      resolved_at = v_now,
      metadata = metadata || jsonb_build_object('resolution_reason', p_reason)
  where id = p_case_id;

  if exists (
    select 1
    from public.deal_support_cases as c
    where c.deal_id = p_deal_id
      and c.status in ('open', 'in_review')
  ) then
    raise exception using errcode = '23514', message = 'another blocking support case remains open';
  end if;

  v_new_metadata := v_deal.metadata;
  if p_target_status = 'usdt_release_pending'
    and v_deal.client_confirmed_rub_at is null
    and p_admin_override
  then
    v_new_metadata := jsonb_set(
      v_new_metadata,
      '{rub_receipt_admin_override}',
      jsonb_build_object(
        'request_id', p_request_id,
        'actor_id', p_actor_id,
        'reason', p_reason,
        'created_at', v_now
      ),
      true
    );
  end if;

  update public.deals
  set status = p_target_status,
      payout_started_at = case
        when p_target_status = 'rub_payout_in_progress' then coalesce(payout_started_at, v_now)
        else payout_started_at
      end,
      fiat_marked_sent_at = case
        when p_target_status = 'rub_sent' then coalesce(fiat_marked_sent_at, v_now)
        else fiat_marked_sent_at
      end,
      rub_sent_at = case
        when p_target_status = 'rub_sent' then coalesce(rub_sent_at, v_now)
        else rub_sent_at
      end,
      usdt_release_ready_at = case
        when p_target_status = 'usdt_release_pending' then coalesce(usdt_release_ready_at, v_now)
        else usdt_release_ready_at
      end,
      cancelled_at = case
        when p_target_status = 'cancelled' then coalesce(cancelled_at, v_now)
        else cancelled_at
      end,
      metadata = v_new_metadata
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id,
    case when v_actor_role = 'support' then 'support' else 'admin' end,
    p_actor_id,
    'support_resolved',
    v_deal.status,
    p_target_status,
    p_request_id,
    jsonb_build_object(
      'support_case_id', p_case_id,
      'target_status', p_target_status,
      'reason', p_reason,
      'admin_override', p_admin_override
    )
  );

  if p_target_status = 'usdt_release_pending' then
    insert into public.deal_events (
      deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
      payload
    ) values (
      p_deal_id, 'system', null, 'usdt_release_ready',
      v_deal.status, p_target_status, p_request_id,
      jsonb_build_object(
        'support_case_id', p_case_id,
        'admin_override', p_admin_override
      )
    );
  end if;

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    v_actor_role, p_actor_id, 'resolve_support_case', 'deal_support_case', p_case_id,
    p_deal_id, p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', p_target_status,
      'reason', p_reason,
      'admin_override', p_admin_override,
      'payout_plan_id', v_plan_id
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object('support_case_id', p_case_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_release_usdt(
  p_deal_id uuid,
  p_actor_id uuid,
  p_tx_hash text,
  p_network text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_has_admin_override boolean;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['admin']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'release_usdt', 'admin', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  if nullif(btrim(p_tx_hash), '') is null or length(p_tx_hash) > 200 then
    raise exception using errcode = '22023', message = 'bounded non-empty release TXID is required';
  end if;

  if p_network not in ('TRC20', 'ERC20', 'BEP20') then
    raise exception using errcode = '22023', message = 'unsupported release network';
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'usdt_release_pending' then
    raise exception using errcode = '23514', message = 'deal must be usdt_release_pending';
  end if;

  if v_deal.usdt_released_at is not null
    or v_deal.usdt_release_tx_hash is not null
    or v_deal.completed_at is not null
  then
    raise exception using errcode = '23514', message = 'USDT release was already recorded';
  end if;

  v_has_admin_override := coalesce(v_deal.metadata ? 'rub_receipt_admin_override', false);
  if v_deal.client_confirmed_rub_at is null and not v_has_admin_override then
    raise exception using errcode = '23514', message = 'client RUB confirmation is required';
  end if;

  if v_deal.merchant_id is null or v_deal.merchant_accepted_at is null then
    raise exception using errcode = '23514', message = 'assigned and accepted merchant is required';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  perform 1
  from public.deal_payout_plans as p
  where p.deal_id = p_deal_id
  for update;

  perform 1
  from public.deal_payout_parts as part
  where part.deal_id = p_deal_id
  order by part.id
  for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(
    p_deal_id, v_deal.merchant_id, 'fully_sent', true
  );

  if exists (
    select 1
    from public.deals as other_deal
    where other_deal.usdt_release_network = p_network
      and lower(btrim(other_deal.usdt_release_tx_hash)) = lower(btrim(p_tx_hash))
  ) then
    raise exception using errcode = '23505', message = 'release TXID is already recorded for this network';
  end if;

  update public.deals
  set status = 'completed',
      usdt_released_at = v_now,
      usdt_release_tx_hash = btrim(p_tx_hash),
      usdt_release_network = p_network,
      usdt_release_amount = usdt_amount,
      completed_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values
  (
    p_deal_id, 'admin', p_actor_id, 'admin_released_usdt',
    v_deal.status, 'completed', p_request_id,
    jsonb_build_object(
      'network', p_network,
      'canonical_amount', v_deal.usdt_amount,
      'payout_plan_id', v_plan_id,
      'admin_receipt_override', v_has_admin_override
    )
  ),
  (
    p_deal_id, 'system', null, 'deal_completed',
    v_deal.status, 'completed', p_request_id,
    jsonb_build_object('release_recorded', true)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values
  (
    'admin', p_actor_id, 'release_usdt', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'completed',
      'network', p_network,
      'canonical_amount', v_deal.usdt_amount,
      'payout_plan_id', v_plan_id,
      'admin_receipt_override', v_has_admin_override
    )
  ),
  (
    'admin', p_actor_id, 'complete_deal', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object('release_recorded', true, 'network', p_network)
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_executor_accept(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'accept_deal', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'executor_assigned' then
    raise exception using errcode = '23514', message = 'deal must be executor_assigned';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may accept this deal';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  update public.deals
  set status = 'executor_accepted',
      merchant_accepted_at = v_now,
      payout_due_at = v_now + interval '30 minutes'
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id
  ) values (
    p_deal_id, 'trader', p_actor_id, 'executor_accepted',
    v_deal.status, 'executor_accepted', p_request_id
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'merchant', p_actor_id, 'accept_deal', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'executor_accepted',
      'payout_due_at', v_now + interval '30 minutes'
    )
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_create_payout_plan(
  p_deal_id uuid,
  p_actor_id uuid,
  p_parts_count smallint,
  p_parts jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_part jsonb;
  v_plan_id uuid;
  v_sequence smallint;
  v_amount numeric(18, 2);
  v_method_type text;
  v_bank_name text;
  v_retry jsonb;
  v_result jsonb;
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'create_payout_plan', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  if p_parts_count not between 1 and 3 then
    raise exception using errcode = '22023', message = 'parts_count must be one, two, or three';
  end if;

  if p_parts is null
    or jsonb_typeof(p_parts) <> 'array'
    or jsonb_array_length(p_parts) <> p_parts_count
  then
    raise exception using errcode = '22023', message = 'parts array must match parts_count';
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'executor_accepted' then
    raise exception using errcode = '23514', message = 'deal must be executor_accepted';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may create the payout plan';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  if exists (select 1 from public.deal_payout_plans as p where p.deal_id = p_deal_id) then
    raise exception using errcode = '23505', message = 'payout plan already exists';
  end if;

  insert into public.deal_payout_plans (
    deal_id, merchant_id, parts_count, total_rub_amount, status
  ) values (
    p_deal_id, p_actor_id, p_parts_count, v_deal.rub_amount, 'draft'
  ) returning id into v_plan_id;

  for v_part in select value from jsonb_array_elements(p_parts)
  loop
    if jsonb_typeof(v_part) <> 'object' then
      raise exception using errcode = '22023', message = 'each payout part must be an object';
    end if;

    begin
      v_sequence := (v_part ->> 'sequence_no')::smallint;
      v_amount := (v_part ->> 'amount_rub')::numeric(18, 2);
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        raise exception using errcode = '22023', message = 'invalid payout part sequence or amount';
    end;

    v_method_type := nullif(btrim(v_part ->> 'method_type'), '');
    v_bank_name := nullif(btrim(v_part ->> 'bank_name'), '');

    if v_sequence is null or v_sequence not between 1 and 3 then
      raise exception using errcode = '22023', message = 'payout part sequence must be between one and three';
    end if;

    if v_amount is null or v_amount <= 0 then
      raise exception using errcode = '22023', message = 'payout part amount must be positive';
    end if;

    if v_method_type is null or length(v_method_type) > 64 then
      raise exception using errcode = '22023', message = 'bounded payout method_type is required';
    end if;

    if v_bank_name is not null and length(v_bank_name) > 128 then
      raise exception using errcode = '22023', message = 'payout bank_name is too long';
    end if;

    insert into public.deal_payout_parts (
      plan_id, deal_id, merchant_id, sequence_no, amount_rub, method_type,
      bank_name, proof_status
    ) values (
      v_plan_id, p_deal_id, p_actor_id, v_sequence, v_amount, v_method_type,
      v_bank_name, 'not_provided'
    );
  end loop;

  perform public.deal_rpc_validate_payout_plan(p_deal_id, p_actor_id, 'draft', false);

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'trader', p_actor_id, 'payout_plan_created',
    v_deal.status, v_deal.status, p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id, 'parts_count', p_parts_count)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'merchant', p_actor_id, 'create_payout_plan', 'deal_payout_plan', v_plan_id,
    p_deal_id, p_request_id,
    jsonb_build_object('parts_count', p_parts_count, 'canonical_total_rub', v_deal.rub_amount)
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object(
    'payout_plan_id', v_plan_id,
    'payout_plan_status', 'draft',
    'parts_count', p_parts_count
  );
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_lock_payout_plan(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'lock_payout_plan', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'executor_accepted' then
    raise exception using errcode = '23514', message = 'deal must be executor_accepted';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may lock the payout plan';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  perform 1 from public.deal_payout_plans as p where p.deal_id = p_deal_id for update;
  perform 1
  from public.deal_payout_parts as part
  where part.deal_id = p_deal_id
  order by part.id
  for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(p_deal_id, p_actor_id, 'draft', false);

  update public.deal_payout_plans
  set status = 'locked',
      locked_at = v_now
  where id = v_plan_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'trader', p_actor_id, 'payout_plan_locked',
    v_deal.status, v_deal.status, p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id
  ) values (
    'merchant', p_actor_id, 'lock_payout_plan', 'deal_payout_plan', v_plan_id,
    p_deal_id, p_request_id
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object(
    'payout_plan_id', v_plan_id,
    'payout_plan_status', 'locked'
  );
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_start_payout(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'start_payout', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'executor_accepted' then
    raise exception using errcode = '23514', message = 'deal must be executor_accepted';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may start payout';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);
  perform 1 from public.deal_payout_plans as p where p.deal_id = p_deal_id for update;
  perform 1 from public.deal_payout_parts as part where part.deal_id = p_deal_id order by part.id for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(p_deal_id, p_actor_id, 'locked', false);

  update public.deals
  set status = 'rub_payout_in_progress',
      payout_started_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'trader', p_actor_id, 'executor_started_payout',
    v_deal.status, 'rub_payout_in_progress', p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'merchant', p_actor_id, 'start_payout', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'rub_payout_in_progress',
      'payout_plan_id', v_plan_id
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object('payout_plan_id', v_plan_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_mark_payout_part_sent(
  p_deal_id uuid,
  p_actor_id uuid,
  p_part_id uuid,
  p_proof_url text,
  p_proof_reference text,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_part public.deal_payout_parts%rowtype;
  v_plan public.deal_payout_plans%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_proof_status text;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'mark_payout_part_sent', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  if nullif(btrim(p_proof_url), '') is null and nullif(btrim(p_proof_reference), '') is null then
    raise exception using errcode = '22023', message = 'proof_url or proof_reference is required';
  end if;

  if nullif(btrim(p_proof_url), '') is not null
    and (length(p_proof_url) > 2048 or btrim(p_proof_url) !~ '^https://[^[:space:]]+$')
  then
    raise exception using errcode = '22023', message = 'proof_url must be a bounded HTTPS URL';
  end if;

  if nullif(btrim(p_proof_reference), '') is not null and length(p_proof_reference) > 500 then
    raise exception using errcode = '22023', message = 'proof_reference is too long';
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'rub_payout_in_progress' then
    raise exception using errcode = '23514', message = 'deal must be rub_payout_in_progress';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may mark payout parts sent';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);

  select p.* into strict v_plan
  from public.deal_payout_plans as p
  where p.deal_id = p_deal_id
    and p.merchant_id = p_actor_id
  for update;

  if v_plan.status <> 'locked' then
    raise exception using errcode = '23514', message = 'payout plan must be locked';
  end if;

  select part.* into strict v_part
  from public.deal_payout_parts as part
  where part.id = p_part_id
    and part.plan_id = v_plan.id
    and part.deal_id = p_deal_id
    and part.merchant_id = p_actor_id
  for update;

  if v_part.sent_at is not null then
    raise exception using errcode = '23514', message = 'payout part was already sent';
  end if;

  v_proof_status := case
    when nullif(btrim(p_proof_url), '') is not null then 'file_uploaded'
    else 'reference_provided'
  end;

  update public.deal_payout_parts
  set sent_at = v_now,
      proof_url = nullif(btrim(p_proof_url), ''),
      proof_reference = nullif(btrim(p_proof_reference), ''),
      proof_status = v_proof_status
  where id = p_part_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'trader', p_actor_id, 'payout_part_sent',
    v_deal.status, v_deal.status, p_request_id,
    jsonb_build_object(
      'payout_plan_id', v_plan.id,
      'payout_part_id', p_part_id,
      'sequence_no', v_part.sequence_no,
      'amount_rub', v_part.amount_rub,
      'proof_status', v_proof_status
    )
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'merchant', p_actor_id, 'mark_payout_part_sent', 'deal_payout_part', p_part_id,
    p_deal_id, p_request_id,
    jsonb_build_object(
      'payout_plan_id', v_plan.id,
      'sequence_no', v_part.sequence_no,
      'amount_rub', v_part.amount_rub,
      'proof_status', v_proof_status
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object(
    'payout_plan_id', v_plan.id,
    'payout_part_id', p_part_id,
    'sequence_no', v_part.sequence_no,
    'sent_at', v_now,
    'proof_status', v_proof_status
  );
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_mark_fiat_sent(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_plan_id uuid;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(p_request_id, p_deal_id, 'mark_fiat_sent', 'merchant', p_actor_id);
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'rub_payout_in_progress' then
    raise exception using errcode = '23514', message = 'deal must be rub_payout_in_progress';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may mark fiat sent';
  end if;

  perform public.deal_rpc_assert_no_blocking_support(p_deal_id);
  perform 1 from public.deal_payout_plans as p where p.deal_id = p_deal_id for update;
  perform 1 from public.deal_payout_parts as part where part.deal_id = p_deal_id order by part.id for update;

  v_plan_id := public.deal_rpc_validate_payout_plan(p_deal_id, p_actor_id, 'locked', true);

  update public.deal_payout_plans
  set status = 'fully_sent',
      completed_at = v_now
  where id = v_plan_id;

  update public.deals
  set status = 'rub_sent',
      fiat_marked_sent_at = v_now,
      rub_sent_at = coalesce(rub_sent_at, v_now)
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id,
    payload
  ) values (
    p_deal_id, 'trader', p_actor_id, 'fiat_marked_sent',
    v_deal.status, 'rub_sent', p_request_id,
    jsonb_build_object('payout_plan_id', v_plan_id)
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id,
    payload
  ) values (
    'merchant', p_actor_id, 'mark_fiat_sent', 'deal', p_deal_id, p_deal_id,
    p_request_id,
    jsonb_build_object(
      'previous_status', v_deal.status,
      'new_status', 'rub_sent',
      'payout_plan_id', v_plan_id
    )
  );

  v_result := public.deal_rpc_result(p_deal_id) || jsonb_build_object(
    'payout_plan_id', v_plan_id,
    'payout_plan_status', 'fully_sent'
  );
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

create or replace function public.deal_executor_confirm_usdt_received(
  p_deal_id uuid,
  p_actor_id uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deal public.deals%rowtype;
  v_retry jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
begin
  perform public.deal_rpc_assert_actor(p_actor_id, array['merchant']);
  v_retry := public.deal_rpc_begin_request(
    p_request_id, p_deal_id, 'confirm_usdt_received_by_executor', 'merchant', p_actor_id
  );
  if v_retry is not null then
    return v_retry;
  end if;

  select d.* into strict v_deal
  from public.deals as d
  where d.id = p_deal_id
  for update;

  if v_deal.status <> 'completed'
    or v_deal.usdt_released_at is null
    or v_deal.usdt_release_tx_hash is null
  then
    raise exception using errcode = '23514', message = 'USDT release must be completed first';
  end if;

  if v_deal.merchant_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'only the assigned merchant may confirm USDT receipt';
  end if;

  if v_deal.merchant_confirmed_usdt_at is not null then
    raise exception using errcode = '23514', message = 'merchant USDT confirmation was already recorded';
  end if;

  update public.deals
  set merchant_confirmed_usdt_at = v_now
  where id = p_deal_id;

  insert into public.deal_events (
    deal_id, actor, actor_id, event_type, previous_status, new_status, request_id
  ) values (
    p_deal_id, 'trader', p_actor_id, 'executor_confirmed_usdt_received',
    v_deal.status, v_deal.status, p_request_id
  );

  insert into public.audit_logs (
    actor_type, actor_id, action, entity_type, entity_id, deal_id, request_id
  ) values (
    'merchant', p_actor_id, 'confirm_usdt_received_by_executor', 'deal', p_deal_id,
    p_deal_id, p_request_id
  );

  v_result := public.deal_rpc_result(p_deal_id);
  return public.deal_rpc_finish_request(p_request_id, v_result);
end;
$$;

-- Helper functions are server-only as well. Trigger functions do not need direct EXECUTE.
revoke all on function public.deal_rpc_assert_actor(uuid, text[]) from public;
revoke all on function public.deal_rpc_assert_actor(uuid, text[]) from anon;
revoke all on function public.deal_rpc_assert_actor(uuid, text[]) from authenticated;
grant execute on function public.deal_rpc_assert_actor(uuid, text[]) to service_role;

revoke all on function public.deal_rpc_begin_request(uuid, uuid, text, text, uuid) from public;
revoke all on function public.deal_rpc_begin_request(uuid, uuid, text, text, uuid) from anon;
revoke all on function public.deal_rpc_begin_request(uuid, uuid, text, text, uuid) from authenticated;
grant execute on function public.deal_rpc_begin_request(uuid, uuid, text, text, uuid) to service_role;

revoke all on function public.deal_rpc_finish_request(uuid, jsonb) from public;
revoke all on function public.deal_rpc_finish_request(uuid, jsonb) from anon;
revoke all on function public.deal_rpc_finish_request(uuid, jsonb) from authenticated;
grant execute on function public.deal_rpc_finish_request(uuid, jsonb) to service_role;

revoke all on function public.deal_rpc_result(uuid) from public;
revoke all on function public.deal_rpc_result(uuid) from anon;
revoke all on function public.deal_rpc_result(uuid) from authenticated;
grant execute on function public.deal_rpc_result(uuid) to service_role;

revoke all on function public.deal_rpc_assert_no_blocking_support(uuid) from public;
revoke all on function public.deal_rpc_assert_no_blocking_support(uuid) from anon;
revoke all on function public.deal_rpc_assert_no_blocking_support(uuid) from authenticated;
grant execute on function public.deal_rpc_assert_no_blocking_support(uuid) to service_role;

revoke all on function public.deal_rpc_validate_payout_plan(uuid, uuid, text, boolean) from public;
revoke all on function public.deal_rpc_validate_payout_plan(uuid, uuid, text, boolean) from anon;
revoke all on function public.deal_rpc_validate_payout_plan(uuid, uuid, text, boolean) from authenticated;
grant execute on function public.deal_rpc_validate_payout_plan(uuid, uuid, text, boolean) to service_role;

revoke all on function public.deal_rpc_protect_locked_plan() from public;
revoke all on function public.deal_rpc_protect_locked_plan() from anon;
revoke all on function public.deal_rpc_protect_locked_plan() from authenticated;
revoke all on function public.deal_rpc_protect_locked_part() from public;
revoke all on function public.deal_rpc_protect_locked_part() from anon;
revoke all on function public.deal_rpc_protect_locked_part() from authenticated;

revoke all on function public.is_payout_overdue(uuid) from public;
revoke all on function public.is_payout_overdue(uuid) from anon;
revoke all on function public.is_payout_overdue(uuid) from authenticated;
grant execute on function public.is_payout_overdue(uuid) to service_role;

-- Client RPC grants.
revoke all on function public.deal_report_usdt_sent(uuid, uuid, uuid) from public;
revoke all on function public.deal_report_usdt_sent(uuid, uuid, uuid) from anon;
revoke all on function public.deal_report_usdt_sent(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_report_usdt_sent(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_confirm_rub_received(uuid, uuid, uuid) from public;
revoke all on function public.deal_confirm_rub_received(uuid, uuid, uuid) from anon;
revoke all on function public.deal_confirm_rub_received(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_confirm_rub_received(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_open_support_case(uuid, uuid, text, text, jsonb, uuid) from public;
revoke all on function public.deal_open_support_case(uuid, uuid, text, text, jsonb, uuid) from anon;
revoke all on function public.deal_open_support_case(uuid, uuid, text, text, jsonb, uuid) from authenticated;
grant execute on function public.deal_open_support_case(uuid, uuid, text, text, jsonb, uuid) to service_role;

-- Admin/support/system RPC grants.
revoke all on function public.deal_confirm_usdt_received(uuid, uuid, text, text, text, uuid) from public;
revoke all on function public.deal_confirm_usdt_received(uuid, uuid, text, text, text, uuid) from anon;
revoke all on function public.deal_confirm_usdt_received(uuid, uuid, text, text, text, uuid) from authenticated;
grant execute on function public.deal_confirm_usdt_received(uuid, uuid, text, text, text, uuid) to service_role;

revoke all on function public.deal_assign_executor(uuid, uuid, uuid, uuid) from public;
revoke all on function public.deal_assign_executor(uuid, uuid, uuid, uuid) from anon;
revoke all on function public.deal_assign_executor(uuid, uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_assign_executor(uuid, uuid, uuid, uuid) to service_role;

revoke all on function public.deal_resolve_support_case(uuid, uuid, uuid, text, text, text, boolean, uuid) from public;
revoke all on function public.deal_resolve_support_case(uuid, uuid, uuid, text, text, text, boolean, uuid) from anon;
revoke all on function public.deal_resolve_support_case(uuid, uuid, uuid, text, text, text, boolean, uuid) from authenticated;
grant execute on function public.deal_resolve_support_case(uuid, uuid, uuid, text, text, text, boolean, uuid) to service_role;

revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from public;
revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from anon;
revoke all on function public.deal_release_usdt(uuid, uuid, text, text, uuid) from authenticated;
grant execute on function public.deal_release_usdt(uuid, uuid, text, text, uuid) to service_role;

-- Merchant RPC grants.
revoke all on function public.deal_executor_accept(uuid, uuid, uuid) from public;
revoke all on function public.deal_executor_accept(uuid, uuid, uuid) from anon;
revoke all on function public.deal_executor_accept(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_executor_accept(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_create_payout_plan(uuid, uuid, smallint, jsonb, uuid) from public;
revoke all on function public.deal_create_payout_plan(uuid, uuid, smallint, jsonb, uuid) from anon;
revoke all on function public.deal_create_payout_plan(uuid, uuid, smallint, jsonb, uuid) from authenticated;
grant execute on function public.deal_create_payout_plan(uuid, uuid, smallint, jsonb, uuid) to service_role;

revoke all on function public.deal_lock_payout_plan(uuid, uuid, uuid) from public;
revoke all on function public.deal_lock_payout_plan(uuid, uuid, uuid) from anon;
revoke all on function public.deal_lock_payout_plan(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_lock_payout_plan(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_start_payout(uuid, uuid, uuid) from public;
revoke all on function public.deal_start_payout(uuid, uuid, uuid) from anon;
revoke all on function public.deal_start_payout(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_start_payout(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_mark_payout_part_sent(uuid, uuid, uuid, text, text, uuid) from public;
revoke all on function public.deal_mark_payout_part_sent(uuid, uuid, uuid, text, text, uuid) from anon;
revoke all on function public.deal_mark_payout_part_sent(uuid, uuid, uuid, text, text, uuid) from authenticated;
grant execute on function public.deal_mark_payout_part_sent(uuid, uuid, uuid, text, text, uuid) to service_role;

revoke all on function public.deal_mark_fiat_sent(uuid, uuid, uuid) from public;
revoke all on function public.deal_mark_fiat_sent(uuid, uuid, uuid) from anon;
revoke all on function public.deal_mark_fiat_sent(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_mark_fiat_sent(uuid, uuid, uuid) to service_role;

revoke all on function public.deal_executor_confirm_usdt_received(uuid, uuid, uuid) from public;
revoke all on function public.deal_executor_confirm_usdt_received(uuid, uuid, uuid) from anon;
revoke all on function public.deal_executor_confirm_usdt_received(uuid, uuid, uuid) from authenticated;
grant execute on function public.deal_executor_confirm_usdt_received(uuid, uuid, uuid) to service_role;

commit;
