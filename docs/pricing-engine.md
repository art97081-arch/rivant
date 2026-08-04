# Pricing Engine Beta v1

## Approved contract

`pricing_version = beta_v1`

`pricing_source = rapira`

`rivant_percent = 3.5000`

`merchant_min_percent = 3.8000`

`quote_ttl_seconds = 300`

`max_rate_age_seconds = 60`

The active RUB payout tiers are:

| Key           | RUB range              | Economy | Rivant | Merchant | Client bonus |
| ------------- | ---------------------- | ------: | -----: | -------: | -----------: |
| `beta_micro`  | `5000 ≤ RUB < 10000`   |  15.25% |  3.50% |    5.00% |        6.75% |
| `beta_small`  | `10000 ≤ RUB < 20000`  |  14.50% |  3.50% |    4.55% |        6.45% |
| `beta_medium` | `20000 ≤ RUB < 50000`  |  14.00% |  3.50% |    4.25% |        6.25% |
| `beta_large`  | `50000 ≤ RUB < 100000` |  13.50% |  3.50% |    3.95% |        6.05% |
| `beta_volume` | `RUB ≥ 100000`         |  13.25% |  3.50% |    3.80% |        5.95% |

Names are descriptive; range boundaries and percentages are authoritative.
Active ranges cannot overlap.

## Calculation

All calculation is performed with PostgreSQL `numeric` inside
`deal_create_priced_v1`.

```text
client_bonus_percent =
  economy_percent - rivant_percent - merchant_percent

client_rate =
  round(rapira_rate × (1 + client_bonus_percent / 100), 8)

usdt_amount =
  round(rub_amount / client_rate, 8)

rivant_usdt_amount =
  round(usdt_amount × 3.50 / 100, 8)

merchant_usdt_payout_amount =
  usdt_amount - rivant_usdt_amount
```

Merchant percent is not deducted from USDT. It describes the approved economy
allocation only.

At Rapira `81.60`, exact client rates are:

| RUB tier       | Client rate |
| -------------- | ----------: |
| `5000–10000`   | 87.10800000 |
| `10000–20000`  | 86.86320000 |
| `20000–50000`  | 86.70000000 |
| `50000–100000` | 86.53680000 |
| `100000+`      | 86.45520000 |

The rounding policy is `rate_8_usdt_8_rub_2_half_away`. Canonical payout always
satisfies:

`usdt_amount = rivant_usdt_amount + merchant_usdt_payout_amount`

## Quote and snapshot

Rapira must be fetched no more than 60 seconds before pricing. Future timestamps
beyond a five-second clock-skew allowance are rejected. The quote expires 300
seconds after creation.

Every priced deal stores an immutable snapshot with:

- pricing version, tier, and source;
- Rapira rate and fetch time;
- economy, Rivant, merchant, and client bonus percentages;
- client rate and requested RUB;
- calculated USDT, Rivant USDT, and merchant USDT payout;
- quote creation and expiry timestamps.

Snapshot updates/deletes and changes to mirrored deal economics are rejected.
Used config/tier economics require a new version instead of in-place editing.

## API boundary

Task 005 does not change public API routes. The attempted early adapter was
rolled back because API v0 still accepts `usdtAmount`, trusts a caller-provided
temporary Beta `clientId`, and does not fetch Rapira server-side.

The existing mock path remains unchanged. A later API adapter must:

- authenticate the client rather than trust a supplied profile UUID;
- accept only requested RUB, payment details, and network;
- fetch and timestamp Rapira server-side;
- call only the service-role pricing RPC;
- never return internal percentages, Rivant hold, or merchant payout to clients.

Migration 005 has not been applied to live Supabase.
