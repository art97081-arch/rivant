# Economy Model

## Terms

- `amount USDT`: amount the client wants to exchange.
- `rate`: fixed USDT to RUB exchange rate used for the deal.
- `gross RUB`: raw RUB value before Rivant economics are applied.
- `spread`: difference between market/reference rate and offered rate.
- `Rivant commission/hold`: Rivant's fee or retained amount.
- `trader payout`: amount or economics assigned to the trader side.
- `final client receive amount`: final RUB amount shown to and received by the client.

## Calculation Rule

All calculations are backend-side responsibilities:

- USDT amount;
- exchange rate;
- gross RUB;
- spread;
- Rivant commission or hold;
- trader payout;
- final client receive amount.

Frontend may display backend-provided values in the MVP, but it must not become the source of truth for production economics.

## Fixation

The exchange rate is fixed when the request/deal is fixed. After fixation, the rate cannot be changed without a controlled, audited product decision.

Before deal creation, the exchange form may show an indicative server-side
preview calculated from a fresh Rapira quote and the active Pricing Engine tier.
The preview accepts only the requested RUB payout and never accepts a rate or
economy value from the browser. It does not reserve or fix a quote. The final
rate and USDT amount are recalculated and fixed atomically when the deal is
created, so the interface must label the preview accordingly.

The exchange page shows the remaining lifetime of the preview and requests a
fresh server quote when the five-minute window ends. If the provider refresh
fails, the UI may retain the last verified preview with an explicit delayed
status, but it must never fabricate a rate movement or silently add/subtract a
fallback delta.

## Pricing Engine v1

Pricing version `beta_v1` uses a fresh `rapira` rate and selects a tier by the
client RUB payout amount:

| RUB payout             | Economy | Rivant | Merchant | Client bonus |
| ---------------------- | ------: | -----: | -------: | -----------: |
| `5000 ≤ RUB < 10000`   |  15.25% |  3.50% |    5.00% |        6.75% |
| `10000 ≤ RUB < 20000`  |  14.50% |  3.50% |    4.55% |        6.45% |
| `20000 ≤ RUB < 50000`  |  14.00% |  3.50% |    4.25% |        6.25% |
| `50000 ≤ RUB < 100000` |  13.50% |  3.50% |    3.95% |        6.05% |
| `RUB ≥ 100000`         |  13.25% |  3.50% |    3.80% |        5.95% |

The client bonus is always derived:

`client bonus = economy - Rivant - merchant`

The server-only RPC calculates with PostgreSQL `numeric`:

- `client rate = round(Rapira rate × (1 + client bonus / 100), 8)`;
- `USDT amount = round(RUB amount / client rate, 8)`;
- `Rivant USDT = round(USDT amount × 3.50 / 100, 8)`;
- `merchant USDT payout = USDT amount - Rivant USDT`.

Merchant percent is an economy allocation and is not subtracted from the USDT
payout a second time. The exact invariant is:

`USDT amount = Rivant USDT + merchant USDT payout`

RUB uses two decimals; rates and USDT use eight. PostgreSQL rounding for the
positive Beta values is half-away-from-zero.

Platform config fixes a 300-second quote TTL and rejects Rapira rates older than
60 seconds. Every priced deal stores the config, tier, Rapira timestamp,
percentages, calculated amounts, and quote window in an immutable snapshot.
Changing config for future quotes cannot rewrite an existing deal.

The public API v0 is not connected to this RPC in Task 005. Rapira acquisition
and a RUB-only client adapter remain a separate, authenticated API stage.
