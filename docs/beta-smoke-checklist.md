# Rivant Beta Smoke Checklist

This checklist verifies the current closed beta backend flow without adding new product scope.

## Required Env

Create `.env.local` locally or Vercel environment variables with:

```env
NEXT_PUBLIC_APP_NAME=Rivant
NEXT_PUBLIC_APP_MODE=mock
NEXT_PUBLIC_SUPABASE_URL=<supabase-project-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
```

`SUPABASE_SERVICE_ROLE_KEY` is server-only. Do not expose it to client components, browser code, or screenshots/logs.

## Seed Data

Apply these files manually in the target Supabase project:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/seed_beta.sql`

Temporary beta IDs:

| Role | UUID |
| --- | --- |
| Client | `00000000-0000-0000-0000-000000000001` |
| Merchant | `00000000-0000-0000-0000-000000000002` |
| Admin | `00000000-0000-0000-0000-000000000003` |
| Support | `00000000-0000-0000-0000-000000000004` |
| Merchant method | `20000000-0000-0000-0000-000000000002` |

These IDs are not production auth. They only support beta API smoke checks until Supabase Auth/RBAC is wired.

## No-Env Smoke

Run with no `.env.local` or without Supabase keys:

1. `npm run lint`
2. `npm run typecheck`
3. `npm run build`
4. `npm run dev`
5. Open `/`.
6. Open `/start-exchange?amount=1250&network=TRC20&method=sbp&bank=Beta%20Bank`.
7. Confirm the app falls back to mock/localStorage instead of showing a stack trace.
8. Open the generated `/deal/<id>`.
9. Complete the demo flow through `Я отправил USDT`, merchant accept, `RUB отправлены`, and client `Я получил RUB`.

Expected: API calls may return missing Supabase env errors in the console, but the mock flow remains usable.

## API Validation Smoke

Run against a local dev server:

```bash
curl -sS http://localhost:3000/api/health
curl -sS -X POST http://localhost:3000/api/deals \
  -H 'content-type: application/json' \
  -d '{"clientId":"00000000-0000-0000-0000-000000000001","usdtAmount":0,"paymentDetails":{"methodType":"sbp"}}'
curl -sS -X POST http://localhost:3000/api/deals/00000000-0000-0000-0000-000000000999/confirm \
  -H 'x-rivant-client-id: 00000000-0000-0000-0000-000000000001'
curl -sS -X POST http://localhost:3000/api/merchant/deals/00000000-0000-0000-0000-000000000999/mark-paid \
  -H 'x-rivant-merchant-id: 00000000-0000-0000-0000-000000000002'
```

Expected:

- `/api/health` returns `ok`.
- Bad amount is rejected with `400`.
- Confirm rejects not-found or invalid transition.
- Merchant mark-paid rejects not-found or too-early transition.
- No response includes stack traces or secret values.

## Live DB Full Flow

Use `BASE_URL=http://localhost:3000` or the beta deploy URL.

1. Create deal:

```bash
curl -sS -X POST "$BASE_URL/api/deals" \
  -H 'content-type: application/json' \
  -d '{
    "clientId":"00000000-0000-0000-0000-000000000001",
    "usdtAmount":1250,
    "network":"TRC20",
    "paymentDetails":{
      "methodType":"sbp",
      "bankName":"Beta Bank",
      "recipientName":"Beta Client",
      "recipientPhone":"+79990000001",
      "maskedRecipient":"**** 0001"
    },
    "metadata":{"smoke":"beta"}
  }'
```

2. Save the returned `deal.id` as `DEAL_ID`.
3. Read client deal:

```bash
curl -sS "$BASE_URL/api/deals/$DEAL_ID" \
  -H 'x-rivant-client-id: 00000000-0000-0000-0000-000000000001'
```

4. Confirm admin can list deals:

```bash
curl -sS "$BASE_URL/api/admin/deals"
```

5. Admin confirms USDT received:

```bash
curl -sS -X POST "$BASE_URL/api/admin/deals/$DEAL_ID/status" \
  -H 'content-type: application/json' \
  -d '{"status":"usdt_received","note":"beta smoke"}'
```

6. Admin assigns beta merchant:

```bash
curl -sS -X POST "$BASE_URL/api/admin/deals/$DEAL_ID/assign" \
  -H 'content-type: application/json' \
  -d '{"merchantId":"00000000-0000-0000-0000-000000000002","paymentMethodId":"20000000-0000-0000-0000-000000000002"}'
```

7. Merchant sees assigned deal:

```bash
curl -sS "$BASE_URL/api/merchant/deals" \
  -H 'x-rivant-merchant-id: 00000000-0000-0000-0000-000000000002'
```

8. Merchant accepts:

```bash
curl -sS -X POST "$BASE_URL/api/merchant/deals/$DEAL_ID/accept" \
  -H 'x-rivant-merchant-id: 00000000-0000-0000-0000-000000000002'
```

9. Merchant reads payment details after accept:

```bash
curl -sS "$BASE_URL/api/merchant/deals/$DEAL_ID" \
  -H 'x-rivant-merchant-id: 00000000-0000-0000-0000-000000000002'
```

Expected: `paymentDetails.revealed` is true and full recipient fields are present only in merchant backend response after accept.

10. Merchant marks RUB paid:

```bash
curl -sS -X POST "$BASE_URL/api/merchant/deals/$DEAL_ID/mark-paid" \
  -H 'x-rivant-merchant-id: 00000000-0000-0000-0000-000000000002'
```

11. Client confirms RUB received:

```bash
curl -sS -X POST "$BASE_URL/api/deals/$DEAL_ID/confirm" \
  -H 'x-rivant-client-id: 00000000-0000-0000-0000-000000000001'
```

12. Verify final read:

```bash
curl -sS "$BASE_URL/api/deals/$DEAL_ID" \
  -H 'x-rivant-client-id: 00000000-0000-0000-0000-000000000001'
```

Expected:

- `deal.status` is `completed`.
- `clientConfirmedAt` and `completedAt` are non-null.
- `events` include create, admin USDT received, merchant assigned, merchant accepted, merchant marked RUB sent, and client confirmed RUB received.

## DB Verification Queries

Run in Supabase SQL editor after the full flow:

```sql
select id, client_id, merchant_id, status, usdt_received_at, merchant_assigned_at,
       merchant_accepted_at, rub_sent_at, client_confirmed_at, completed_at
from public.deals
order by created_at desc
limit 5;

select event_type, actor, previous_status, new_status, created_at
from public.deal_events
where deal_id = '<DEAL_ID>'
order by created_at asc;

select action, actor_type, entity_type, entity_id, created_at
from public.audit_logs
where deal_id = '<DEAL_ID>'
order by created_at asc;
```

Critical audit actions expected:

- `deal_created`
- `admin_confirmed_usdt_received`
- `merchant_assigned`
- `merchant_accepted`
- `payment_details_revealed`
- `merchant_marked_rub_sent`
- `confirm_rub_received`

## Deploy Readiness Checks

- `.env.local` remains untracked.
- `.env.example` has public Supabase URL/anon key and server-only service role placeholders.
- `SUPABASE_SERVICE_ROLE_KEY` appears only in server-only helpers/API paths.
- `npm run lint`, `npm run typecheck`, and `npm run build` pass.
- `next.config.ts` `allowedDevOrigins` does not block build.
- No real auth/RBAC/RLS is claimed for beta v0.

## Blockers Before Closed Beta Deploy

- Apply schema and seed manually to the target Supabase project.
- Configure Vercel/Supabase env values.
- Run the live DB full flow above against the deploy URL.
- Confirm service role key is only configured as a server-side env variable.
- Accept temporary header-based beta identities as a closed-beta-only risk.
