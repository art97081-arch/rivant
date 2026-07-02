# Deal Flow

## Flow

1. Client enters USDT amount.
2. Client selects RUB payment method.
3. Rivant fixes the client-facing rate.
4. Client creates an exchange request.
5. Rivant assigns an anonymized executor automatically.
6. Client transfers USDT to Rivant.
7. Client marks transfer sent.
8. Rivant/executor verifies the incoming USDT.
9. Executor sends RUB under Rivant control.
10. Client confirms receipt.
11. Deal completes or dispute opens.

## Statuses

- `created`
- `trader_selected`
- `waiting_for_trader_acceptance`
- `waiting_for_client_transfer`
- `client_marked_paid`
- `trader_confirming_payment`
- `rub_sent`
- `completed`
- `dispute_opened`
- `support_review`
- `cancelled`

## Status Change Side Effects

Every status change must:

- update `updatedAt`;
- create a `DealEvent`;
- create a system message in chat;
- write to audit log when the action is admin-critical or trader-critical.

Status transitions must be explicit. Do not allow arbitrary jumps without product and security justification.
