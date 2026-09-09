# Guest Deals v1

## Product contract

A visitor may start one active exchange without registration. Before creation,
the visitor provides a Telegram username so Rivant Support can contact them if
the active deal needs attention.

There is no guest price penalty. Guest and registered Client requests call the
same `pricing_engine_create_deal` path with the same RUB amount, fresh Rapira
quote, tier selection, spread, commission, and hold rules. The only difference
in deal metadata is the server-controlled access mode.

Registered Clients additionally receive:

- AML;
- account and order history;
- recovery on other devices through Email, Telegram, or Phone login plus TOTP.

Guests receive:

- the Exchange screen;
- the one active Deal Room;
- automatic return to that Deal Room on the same browser while the guest cookie
  remains valid.

## Recovery model

The server creates a Supabase anonymous user and an active Client-shaped profile
used only by guarded deal RPCs. Anonymous Supabase tokens are never returned to
the browser. The browser receives a random opaque HttpOnly cookie; only its
SHA-256 hash is stored in `guest_deal_sessions`.

The public `/deal/{uuid}` address is not sufficient to read a deal. API access
also requires the matching guest cookie, an active unexpired session, and exact
backend ownership. The cookie lasts 30 days and restores only a non-terminal
active deal. A terminal deal is not exposed as guest history.

This recovery works on the same browser/device. Cross-device recovery requires
a registered Client account and is intentionally outside Guest Deals v1.

## Guest contact

Telegram is normalized and validated server-side, encrypted with AES-256-GCM,
and stored separately from public deal data. Client and Merchant responses never
contain it. Only active Auth v1 Admin/Support sessions with password + TOTP/AAL2
may reveal it through a guarded internal route; every reveal writes the
`guest_contact_viewed` audit action without plaintext contact data.

## Feature flags

Guest deals are available only when all of the following are valid:

```text
GUEST_DEALS_ENABLED=true
GUEST_SUPABASE_ANONYMOUS_ENABLED=true
GUEST_CONTACT_ENCRYPTION_KEY=<base64 32-byte key>
NEXT_PUBLIC_SUPABASE_URL=<staging project>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<staging anon key>
SUPABASE_SERVICE_ROLE_KEY=<staging service-role key>
```

Phone registration is independent and remains unavailable until both flags are
true and Supabase Phone Auth has a tested SMS provider:

```text
CLIENT_PHONE_AUTH_ENABLED=true
AUTH_V1_PHONE_SMS_CONFIGURED=true
```

Secrets never belong in the browser bundle. Production must not be enabled until
migrations `012_client_phone_and_guest_deals.sql` and
`013_guest_deal_atomic_create.sql`, negative authorization tests, and real
provider tests have passed on staging. A fresh database requires the complete
`001–013` chain in numeric order. Migration 013 creates and binds a guest deal
in one transaction and revokes the former post-create attachment RPC; omitting
it leaves the current application without its required atomic creation path.
