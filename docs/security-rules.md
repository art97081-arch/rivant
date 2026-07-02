# Security Rules

These rules are mandatory for Rivant.

- If an escrow model is used, the client's USDT must not be released to the trader before RUB payout is confirmed.
- In the MVP, escrow may only be simulated with a mock flow.
- Client payment details are shown to the trader only after the trader accepts the deal.
- Client and trader are anonymized from each other.
- Telegram handles, phone numbers, email addresses, and direct contact details must not be shown.
- Chat must filter attempts to exchange direct contacts.
- Deal statuses must not be changed arbitrarily.
- Admin actions must be written to an audit log.
- Every exchange-rate change must be recorded.
- The rate cannot be changed after the request is fixed.
- Deal access is limited to deal participants and admins.
- A trader must not see other traders' private data.
- A client must not see Rivant's internal math or trader-side economics.
- All calculations for amount, rate, spread, commission, and Rivant hold are backend-side responsibilities.
- Frontend role checks are not a security boundary.

Security-sensitive changes require a security review before completion.
