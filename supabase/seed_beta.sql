-- Rivant beta MVP seed data.
--
-- Apply manually after supabase/migrations/001_initial_schema.sql in the target
-- Supabase project. This seed is for closed beta verification only.
--
-- Temporary beta identities used by the current API/frontend:
-- - client:   00000000-0000-0000-0000-000000000001
-- - merchant: 00000000-0000-0000-0000-000000000002
-- - admin:    00000000-0000-0000-0000-000000000003
-- - support:  00000000-0000-0000-0000-000000000004
--
-- These UUIDs are not production auth. Replace temporary identity headers with
-- real Supabase Auth/RBAC before public launch.

create extension if not exists pgcrypto;

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  (
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'beta-client@rivant.local',
    crypt('rivant-beta-client-not-for-login', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"seed":"rivant_beta"}'::jsonb,
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'beta-merchant@rivant.local',
    crypt('rivant-beta-merchant-not-for-login', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"seed":"rivant_beta"}'::jsonb,
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    'beta-admin@rivant.local',
    crypt('rivant-beta-admin-not-for-login', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"seed":"rivant_beta"}'::jsonb,
    now(),
    now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-0000-0000-000000000004',
    'authenticated',
    'authenticated',
    'beta-support@rivant.local',
    crypt('rivant-beta-support-not-for-login', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"seed":"rivant_beta"}'::jsonb,
    now(),
    now()
  )
on conflict (id) do update
set
  email = excluded.email,
  updated_at = now(),
  raw_user_meta_data = excluded.raw_user_meta_data;

insert into public.profiles (id, role, display_name, status, metadata)
values
  (
    '00000000-0000-0000-0000-000000000001',
    'client',
    'Beta Client',
    'active',
    '{"seed":"rivant_beta","temporaryIdentity":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000002',
    'merchant',
    'Beta Merchant',
    'active',
    '{"seed":"rivant_beta","temporaryIdentity":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000003',
    'admin',
    'Beta Admin',
    'active',
    '{"seed":"rivant_beta","temporaryIdentity":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000004',
    'support',
    'Beta Support',
    'active',
    '{"seed":"rivant_beta","temporaryIdentity":true}'::jsonb
  )
on conflict (id) do update
set
  role = excluded.role,
  display_name = excluded.display_name,
  status = excluded.status,
  metadata = public.profiles.metadata || excluded.metadata;

insert into public.merchant_profiles (
  id,
  merchant_id,
  public_code,
  status,
  tier,
  is_online,
  reserve_rub,
  daily_limit_rub,
  available_rub,
  avg_payout_minutes,
  completed_deals,
  success_rate,
  dispute_rate,
  metadata
)
values (
  '10000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000002',
  'R-204',
  'active',
  'pro',
  true,
  500000.00,
  300000.00,
  300000.00,
  9,
  1284,
  98.70,
  0.80,
  '{"seed":"rivant_beta"}'::jsonb
)
on conflict (merchant_id) do update
set
  public_code = excluded.public_code,
  status = excluded.status,
  tier = excluded.tier,
  is_online = excluded.is_online,
  reserve_rub = excluded.reserve_rub,
  daily_limit_rub = excluded.daily_limit_rub,
  available_rub = excluded.available_rub,
  avg_payout_minutes = excluded.avg_payout_minutes,
  completed_deals = excluded.completed_deals,
  success_rate = excluded.success_rate,
  dispute_rate = excluded.dispute_rate,
  metadata = public.merchant_profiles.metadata || excluded.metadata;

insert into public.merchant_release_wallets (
  id,
  merchant_id,
  network,
  address,
  is_active,
  verification_status,
  verified_at,
  verified_by,
  source,
  metadata
)
values (
  '15000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000002',
  'TRC20',
  'TJRyWwFs9wTFGZg3JbrVriFbNfCAGvQXrM',
  true,
  'verified',
  now(),
  '00000000-0000-0000-0000-000000000003',
  'merchant_profile',
  '{"seed":"rivant_beta"}'::jsonb
)
on conflict (id) do update
set
  is_active = excluded.is_active,
  verification_status = excluded.verification_status,
  verified_at = excluded.verified_at,
  verified_by = excluded.verified_by,
  metadata = public.merchant_release_wallets.metadata || excluded.metadata;

insert into public.merchant_methods (
  id,
  merchant_id,
  method_type,
  bank_name,
  display_name,
  is_active,
  min_rub,
  max_rub,
  daily_limit_rub,
  available_rub,
  metadata
)
values (
  '20000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000002',
  'sbp',
  'Beta Bank',
  'SBP beta route',
  true,
  1000.00,
  300000.00,
  300000.00,
  300000.00,
  '{"seed":"rivant_beta"}'::jsonb
)
on conflict (id) do update
set
  method_type = excluded.method_type,
  bank_name = excluded.bank_name,
  display_name = excluded.display_name,
  is_active = excluded.is_active,
  min_rub = excluded.min_rub,
  max_rub = excluded.max_rub,
  daily_limit_rub = excluded.daily_limit_rub,
  available_rub = excluded.available_rub,
  metadata = public.merchant_methods.metadata || excluded.metadata;
