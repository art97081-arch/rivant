# Rivant Product Rules

## Product

Rivant is a managed anonymized exchange product in the USDT to RUB direction. A client enters an amount and payout method, Rivant fixes a single client-facing rate, receives USDT, assigns an executor automatically, and controls the payout through a Deal Room.

The current product is an MVP. It may use mock data and `localStorage`, but those implementation choices must stay isolated and replaceable by backend APIs.

## Roles

- `visitor`: unauthenticated user who can inspect the landing flow and understand the offer model.
- `client`: user who creates exchange requests, sends USDT to Rivant, receives RUB through the assigned executor, confirms receipt, and opens disputes.
- `trader/merchant`: exchange performer who publishes limits/offers, accepts deals, verifies incoming USDT, sends RUB, and participates in disputes.
- `admin/support`: internal operator who reviews disputes, monitors risk, performs manual control, and audits critical events.

## Product Zones

- `client product`: public entry, exchange flow, AML Check, Deal Room, client account, client deal history, support entry points.
- `merchant product`: merchant dashboard, incoming deal queue, limits, ads/offers, payment methods, merchant profile.
- `admin system`: internal risk view, deal operations, manual status control, audit trail, support/dispute tooling.

These zones must remain separate. Do not mix admin controls into client screens, and do not expose internal trader or Rivant economics to clients.

## MVP Limits

- No real blockchain integration.
- No real escrow.
- No real KYC.
- No production payment rails.
- Mock data and `localStorage` are allowed only for MVP simulation.
- MVP flows must be written so backend replacement is straightforward.
