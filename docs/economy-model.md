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
