# Dispatch System

Rivant uses automatic executor dispatch in the client product.

## Current MVP

The client does not manually select a trader from a public offer list. Rivant fixes a single client-facing rate, starts dispatch after request creation, and shows only an anonymized assigned executor in the Deal Room.

## Future Inputs

Trader recommendation and dispatch may consider:

- recommendation score;
- merchant limits;
- current availability;
- online/offline state;
- reserve/liquidity;
- expected speed;
- success rate;
- previous client-trader experience;
- whether the requested amount fits the trader's limits.

## Rules

- Dispatch logic must be explainable internally.
- Client-facing copy should stay simple and not expose sensitive internal scoring.
- Merchant limits and availability must be enforced backend-side.
- A trader must not receive a deal that is outside active limits or disabled payment methods.
