import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  authorizeClientDealOwner,
  buildCreateDealRpcArgs,
  parseCreateDealPayload,
} from "../lib/api/client-api-contract.ts";
import { parseCreateGuestDealPayload } from "../lib/guest/guest-contract.ts";
import { resolveGuestDealFeature } from "../lib/guest/guest-features-core.ts";
import {
  GUEST_DEAL_SESSION_COOKIE,
  GUEST_DEAL_SESSION_MAX_AGE_SECONDS,
  isGuestDealsRequested,
} from "../lib/guest/guest-session-core.ts";

const completeGuestEnv = {
  GUEST_DEALS_ENABLED: "true",
  GUEST_SUPABASE_ANONYMOUS_ENABLED: "true",
  GUEST_CONTACT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  NEXT_PUBLIC_SUPABASE_URL: "https://staging.rivant.example",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
};

test("guest deals default fail closed and require every server capability", () => {
  assert.equal(isGuestDealsRequested({}), false);
  assert.deepEqual(resolveGuestDealFeature({}), { requested: false, available: false, missing: [] });
  assert.equal(resolveGuestDealFeature(completeGuestEnv).available, true);
  assert.deepEqual(resolveGuestDealFeature({ ...completeGuestEnv, GUEST_CONTACT_ENCRYPTION_KEY: "short" }).missing, [
    "GUEST_CONTACT_ENCRYPTION_KEY",
  ]);
  assert.equal(GUEST_DEAL_SESSION_COOKIE, "rivant_guest_deal_session");
  assert.equal(GUEST_DEAL_SESSION_MAX_AGE_SECONDS, 60 * 60 * 24 * 30);
});

test("guest deal input is strict and requires a bounded Telegram username", () => {
  const valid = {
    rubAmount: 25_000,
    network: "TRC20",
    paymentDetails: { methodType: "sbp", recipientPhone: "+79990001234" },
    telegramHandle: " Rivant_User ",
  };
  const parsed = parseCreateGuestDealPayload(valid);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.value.telegramHandle, "@rivant_user");
  assert.equal(parseCreateGuestDealPayload({ ...valid, telegramHandle: "@bad" }).ok, false);
  assert.equal(parseCreateGuestDealPayload({ ...valid, role: "admin" }).ok, false);
  assert.equal(parseCreateGuestDealPayload({ ...valid, rate: 1 }).ok, false);
  assert.equal(parseCreateGuestDealPayload({ ...valid, clientId: crypto.randomUUID() }).ok, false);
});

test("guest and registered deals pass identical pricing inputs", () => {
  const parsed = parseCreateDealPayload({
    rubAmount: "25000.00",
    network: "TRC20",
    paymentDetails: { methodType: "sbp", recipientPhone: "+79990001234" },
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const common = [
    parsed.value,
    "10000000-0000-4000-8000-000000000001",
    "20000000-0000-4000-8000-000000000001",
    "81.60000000",
    "2026-08-10T00:00:00.000Z",
  ] as const;
  const registered = buildCreateDealRpcArgs(...common);
  const guest = buildCreateDealRpcArgs(...common, "guest_api_v1");
  assert.deepEqual({ ...registered, p_deal_metadata: undefined }, { ...guest, p_deal_metadata: undefined });
  assert.deepEqual(guest.p_deal_metadata, { source: "guest_api_v1", access_mode: "guest" });
  assert.equal("rateAdjustment" in guest.p_deal_metadata, false);
  assert.equal("spread" in guest.p_deal_metadata, false);
});

test("guest migration keeps session/contact server-only and audits privileged reveal", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/012_client_phone_and_guest_deals.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /create table public\.guest_deal_sessions/);
  assert.match(migration, /token_hash text not null unique/);
  assert.doesNotMatch(migration, /\braw_token\b/);
  assert.match(migration, /alter table public\.guest_deal_sessions enable row level security/);
  assert.match(
    migration,
    /revoke all on table public\.guest_deal_sessions from public, anon, authenticated, service_role/,
  );
  assert.match(migration, /auth_v1_assert_internal_aal2/);
  assert.match(migration, /profile\.role in \('admin', 'support'\)/);
  assert.match(migration, /session\.auth_method = 'supabase_password_mfa'/);
  assert.match(migration, /'guest_contact_viewed'/);
  assert.match(migration, /guest session has ambiguous active deals/);
  assert.doesNotMatch(migration, /contact_ciphertext[\s\S]{0,200}insert into public\.audit_logs/);
});

test("guest contact and anonymous Supabase tokens do not enter client responses", () => {
  const clientReader = readFileSync(new URL("../lib/api/deals.ts", import.meta.url), "utf8");
  const guestRoute = readFileSync(new URL("../app/api/guest/deals/route.ts", import.meta.url), "utf8");
  const session = readFileSync(new URL("../lib/guest/guest-session.ts", import.meta.url), "utf8");
  assert.doesNotMatch(clientReader, /\.select\([^)]*contact_ciphertext/);
  assert.doesNotMatch(clientReader, /telegramHandle/);
  assert.doesNotMatch(guestRoute, /access_token|refresh_token/);
  assert.doesNotMatch(session, /setCookie[\s\S]{0,120}(access_token|refresh_token)/);
});

test("two concurrent guest creates are serialized at the database boundary", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/013_guest_deal_atomic_create.sql", import.meta.url),
    "utf8",
  );
  const route = readFileSync(new URL("../app/api/guest/deals/route.ts", import.meta.url), "utf8");
  const sessionRoute = readFileSync(new URL("../app/api/guest/session/route.ts", import.meta.url), "utf8");
  assert.match(migration, /guest_deal_create_atomic_v1/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /from public\.guest_deal_sessions session[\s\S]*for update/);
  assert.match(migration, /deal_create_priced_idempotent_v1[\s\S]*set active_deal_id = v_deal_id/);
  assert.match(migration, /revoke execute on function public\.guest_deal_attach[\s\S]*from service_role/);
  assert.match(route, /createGuestDealInDatabase/);
  assert.match(route, /Guest session is not initialized/);
  assert.doesNotMatch(route, /createGuestDealSession/);
  assert.match(sessionRoute, /createGuestDealSession/);
  assert.doesNotMatch(sessionRoute, /createGuestDealInDatabase/);
  assert.doesNotMatch(route, /attachGuestDeal|createDealInDatabase/);
});

test("five concurrent guest creates share the same session lock and active-deal check", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/013_guest_deal_atomic_create.sql", import.meta.url),
    "utf8",
  );
  const lockIndex = migration.indexOf("pg_advisory_xact_lock");
  const activeIndex = migration.indexOf("v_session.active_deal_id is not null", lockIndex);
  const createIndex = migration.lastIndexOf("v_deal_id := public.deal_create_priced_idempotent_v1");
  assert.ok(lockIndex > 0);
  assert.ok(activeIndex > lockIndex);
  assert.ok(createIndex > activeIndex);
  assert.match(migration, /array_agg\(deal\.id order by deal\.created_at, deal\.id\)/);
  assert.match(migration, /guest session has ambiguous active deals/);
});

test("guest idempotency retries return the same deal and reject a changed payload", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/013_guest_deal_atomic_create.sql", import.meta.url),
    "utf8",
  );
  const idempotency = readFileSync(
    new URL("../supabase/migrations/006_client_api_auth_idempotency.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /'result', 'idempotent_retry'/);
  assert.match(idempotency, /request_id was already used with different deal parameters/);
  assert.match(idempotency, /request_fingerprint <> v_fingerprint/);
});

test("existing active guest deal is returned and a terminal old deal allows a new create", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/013_guest_deal_atomic_create.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /v_deal\.status not in \('completed', 'cancelled', 'expired'\)[\s\S]*'active_deal'/);
  assert.match(
    migration,
    /v_deal\.status not in[\s\S]*set active_deal_id = null[\s\S]*guest deal creation requires a pricing quote/,
  );
});

test("foreign guest cannot access another guest deal", () => {
  const owner = "10000000-0000-4000-8000-000000000001";
  const foreignGuest = "10000000-0000-4000-8000-000000000002";
  assert.deepEqual(authorizeClientDealOwner(owner, foreignGuest), {
    ok: false,
    status: 403,
    error: "Client does not own this deal.",
  });
  const migration = readFileSync(
    new URL("../supabase/migrations/013_guest_deal_atomic_create.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /deal\.client_id = v_session\.profile_id/);
  const clientRoute = readFileSync(new URL("../lib/api/client-route.ts", import.meta.url), "utf8");
  assert.match(clientRoute, /guest\.activeDealId !== requestedDealId/);
});

test("public deal errors never return raw database messages", () => {
  const deals = readFileSync(new URL("../lib/api/deals.ts", import.meta.url), "utf8");
  const mapper = deals.slice(
    deals.indexOf("function databaseError"),
    deals.indexOf("function guestCreateDatabaseError"),
  );
  assert.doesNotMatch(mapper, /error\.message/);
  assert.match(mapper, /Deal request conflicts with existing state/);
});
