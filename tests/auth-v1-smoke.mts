import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { resolveAuthV1ClientFeatures } from "../lib/auth/auth-v1-features-core.ts";
import {
  authorizeAuthV1Actor,
  isSameOriginRequest,
  parseClientEmailOtpStart,
  parseClientEmailOtpVerify,
  parseClientPhoneOtpStart,
  parseClientPhoneOtpVerify,
  parseStaffInviteCreation,
  parseStaffRegistration,
  type AuthV1Actor,
} from "../lib/auth/auth-v1-contract.ts";
import {
  AUTH_V1_SESSION_COOKIE,
  AUTH_V1_SESSION_VERSION,
  createAuthV1SessionToken,
  createSignedPayloadToken,
  verifyAuthV1SessionToken,
  verifySignedPayloadToken,
} from "../lib/auth/auth-v1-session-core.ts";
import {
  BETA_SESSION_VERSION,
  betaRoleSubjects,
  createBetaSessionToken,
  verifyBetaSessionToken,
} from "../lib/auth/beta-session-core.ts";

const nowSeconds = 1_800_000_000;
const sessionSecret = "test-auth-v1-session-secret-with-at-least-32-bytes";

const completeClientAuthEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "https://staging.rivant.example",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  AUTH_V1_APP_ORIGIN: "https://staging.rivant.example",
  AUTH_V1_SESSION_SECRET: sessionSecret,
  AUTH_V1_LOGIN_PEPPER: "test-auth-v1-login-pepper-with-at-least-32-bytes",
};

function authActor(overrides: Partial<AuthV1Actor> = {}): AuthV1Actor {
  return {
    subjectId: "10000000-0000-4000-8000-000000000001",
    sessionId: "20000000-0000-4000-8000-000000000001",
    role: "merchant",
    sessionVersion: 1,
    authPath: "auth_v1",
    authMethod: "supabase_password_mfa",
    accountStatus: "active",
    mfaVerified: true,
    ...overrides,
  };
}

test("client auth provider flags default fail closed", () => {
  const features = resolveAuthV1ClientFeatures(completeClientAuthEnv);
  assert.deepEqual(features.email, { requested: false, available: false, missing: [] });
  assert.deepEqual(features.telegram, { requested: false, available: false, missing: [] });
  assert.deepEqual(features.phone, { requested: false, available: false, missing: [] });
  assert.equal(
    resolveAuthV1ClientFeatures({ ...completeClientAuthEnv, CLIENT_EMAIL_AUTH_ENABLED: "TRUE" }).email.available,
    false,
  );
});

test("phone provider requires both its explicit flag and confirmed SMS configuration", () => {
  const missingSms = resolveAuthV1ClientFeatures({
    ...completeClientAuthEnv,
    CLIENT_PHONE_AUTH_ENABLED: "true",
  });
  assert.equal(missingSms.phone.available, false);
  assert.deepEqual(missingSms.phone.missing, ["AUTH_V1_PHONE_SMS_CONFIGURED"]);

  const enabled = resolveAuthV1ClientFeatures({
    ...completeClientAuthEnv,
    CLIENT_PHONE_AUTH_ENABLED: "true",
    AUTH_V1_PHONE_SMS_CONFIGURED: "true",
  });
  assert.equal(enabled.phone.available, true);
});

test("email can be enabled independently while Telegram remains unavailable", () => {
  const features = resolveAuthV1ClientFeatures({
    ...completeClientAuthEnv,
    CLIENT_EMAIL_AUTH_ENABLED: "true",
    CLIENT_TELEGRAM_AUTH_ENABLED: "false",
  });
  assert.equal(features.email.available, true);
  assert.equal(features.telegram.available, false);
});

test("Telegram enabled without provider credentials or OIDC state fails closed", () => {
  const incomplete = resolveAuthV1ClientFeatures({
    ...completeClientAuthEnv,
    CLIENT_TELEGRAM_AUTH_ENABLED: "true",
  });
  assert.equal(incomplete.telegram.requested, true);
  assert.equal(incomplete.telegram.available, false);
  assert.deepEqual(incomplete.telegram.missing, [
    "AUTH_V1_OIDC_STATE_SECRET",
    "SUPABASE_TELEGRAM_OIDC_PROVIDER",
    "AUTH_V1_TELEGRAM_OIDC_CLIENT_ID",
    "AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET",
  ]);

  const complete = resolveAuthV1ClientFeatures({
    ...completeClientAuthEnv,
    CLIENT_TELEGRAM_AUTH_ENABLED: "true",
    AUTH_V1_OIDC_STATE_SECRET: "test-auth-v1-oidc-state-secret-at-least-32-bytes",
    SUPABASE_TELEGRAM_OIDC_PROVIDER: "custom:telegram",
    AUTH_V1_TELEGRAM_OIDC_CLIENT_ID: "telegram-client-id",
    AUTH_V1_TELEGRAM_OIDC_CLIENT_SECRET: "telegram-client-secret-with-at-least-32-bytes",
  });
  assert.equal(complete.telegram.available, true);
  assert.deepEqual(complete.telegram.missing, []);
});

test("Supabase Telegram PKCE flow state is signed and rejects tampering", async () => {
  const flow = {
    provider: "custom:telegram",
    redirectUri: "https://staging.rivant.example/api/auth/v1/telegram/callback",
    expiresAt: nowSeconds + 600,
    storage: { "supabase-auth-token-code-verifier": "V".repeat(43) },
  };
  const token = await createSignedPayloadToken("sbtg", flow, sessionSecret);
  assert.deepEqual(await verifySignedPayloadToken("sbtg", token, sessionSecret), flow);
  assert.equal(await verifySignedPayloadToken("sbtg", `${token}A`, sessionSecret), null);
});

test("Auth v1 session signature and expiry reject tampering and replay after expiry", async () => {
  const token = await createAuthV1SessionToken(
    {
      sessionId: "10000000-0000-4000-8000-000000000001",
      issuedAt: nowSeconds,
      expiresAt: nowSeconds + 3600,
      version: AUTH_V1_SESSION_VERSION,
    },
    sessionSecret,
  );
  assert.equal(
    (await verifyAuthV1SessionToken(token, sessionSecret, nowSeconds))?.sessionId,
    "10000000-0000-4000-8000-000000000001",
  );
  assert.equal(await verifyAuthV1SessionToken(token.replace("av1.", "av1.A"), sessionSecret, nowSeconds), null);
  assert.equal(await verifyAuthV1SessionToken(token, sessionSecret, nowSeconds + 3600), null);
  assert.equal(AUTH_V1_SESSION_COOKIE, "rivant_auth_v1_session");
});

test("pending, non-MFA, and cross-role actors are denied", () => {
  assert.equal(authorizeAuthV1Actor(authActor(), ["merchant"]).ok, true);
  assert.equal(authorizeAuthV1Actor(authActor({ accountStatus: "pending_activation" }), ["merchant"]).ok, false);
  assert.equal(authorizeAuthV1Actor(authActor({ mfaVerified: false }), ["merchant"]).ok, false);
  assert.equal(authorizeAuthV1Actor(authActor({ authMethod: "telegram_oidc" }), ["merchant"]).ok, false);
  assert.equal(authorizeAuthV1Actor(authActor(), ["admin"]).ok, false);
  assert.equal(
    authorizeAuthV1Actor(authActor({ role: "client", authMethod: "supabase_telegram_mfa", mfaVerified: true }), [
      "merchant",
    ]).ok,
    false,
  );
  assert.equal(
    authorizeAuthV1Actor(authActor({ role: "client", authMethod: "supabase_telegram_mfa", mfaVerified: true }), [
      "client",
    ]).ok,
    true,
  );
  assert.equal(
    authorizeAuthV1Actor(authActor({ role: "client", authMethod: "telegram_oidc", mfaVerified: false }), ["client"]).ok,
    false,
  );
});

test("legacy beta token remains fixed to its legacy subject and is not an Auth v1 token", async () => {
  const betaSecret = "test-beta-session-secret-with-at-least-32-bytes";
  const beta = createBetaSessionToken(
    {
      subjectId: betaRoleSubjects.admin,
      role: "admin",
      issuedAt: nowSeconds,
      expiresAt: nowSeconds + 3600,
      sessionVersion: BETA_SESSION_VERSION,
    },
    betaSecret,
  );
  assert.equal(verifyBetaSessionToken(beta, betaSecret, nowSeconds)?.subjectId, betaRoleSubjects.admin);
  assert.equal(await verifyAuthV1SessionToken(beta, sessionSecret, nowSeconds), null);
});

test("closed-role registration rejects malformed invite, weak password, and every user-controlled role field", () => {
  const valid = {
    inviteToken: "A".repeat(43),
    login: "merchant.one",
    password: "correct-horse-battery-staple",
    confirmPassword: "correct-horse-battery-staple",
  };
  assert.equal(parseStaffRegistration(valid).ok, true);
  assert.equal(parseStaffRegistration({ ...valid, inviteToken: "raw-short-token" }).ok, false);
  assert.equal(parseStaffRegistration({ ...valid, password: "short", confirmPassword: "short" }).ok, false);
  for (const role of ["merchant", "support", "admin"]) {
    assert.equal(parseStaffRegistration({ ...valid, role }).ok, false);
  }
});

test("email OTP inputs and Admin-only invite creation use strict payloads", () => {
  assert.deepEqual(parseClientEmailOtpStart({ email: " Client@Example.com " }), {
    ok: true,
    value: { email: "client@example.com" },
  });
  assert.equal(parseClientEmailOtpStart({ email: "client@example.com", role: "admin" }).ok, false);
  assert.equal(parseClientEmailOtpVerify({ email: "client@example.com", code: "123456" }).ok, true);
  assert.equal(parseClientEmailOtpVerify({ email: "client@example.com", code: "12345" }).ok, false);
  assert.deepEqual(parseStaffInviteCreation({ role: "admin", lifetimeHours: 72 }), {
    ok: true,
    value: { role: "admin", lifetimeHours: 72 },
  });
  assert.equal(parseStaffInviteCreation({ role: "client", lifetimeHours: 72 }).ok, false);
});

test("phone OTP accepts normalized E.164 input and rejects role injection", () => {
  assert.deepEqual(parseClientPhoneOtpStart({ phone: "+7 (900) 000-00-00" }), {
    ok: true,
    value: { phone: "+79000000000" },
  });
  assert.equal(parseClientPhoneOtpStart({ phone: "+79000000000", role: "admin" }).ok, false);
  assert.equal(parseClientPhoneOtpVerify({ phone: "+79000000000", code: "123456" }).ok, true);
  assert.equal(parseClientPhoneOtpVerify({ phone: "+79000000000", code: "12345" }).ok, false);
  assert.equal(
    authorizeAuthV1Actor(authActor({ role: "client", authMethod: "supabase_phone_otp_mfa", mfaVerified: true }), [
      "client",
    ]).ok,
    true,
  );
});

test("state-changing Auth v1 requests use the canonical origin", () => {
  const previousOrigin = process.env.AUTH_V1_APP_ORIGIN;
  process.env.AUTH_V1_APP_ORIGIN = "https://staging.rivant.example";
  try {
    assert.equal(
      isSameOriginRequest(
        new Request("https://staging.rivant.example/api/auth/v1/logout", {
          method: "POST",
          headers: { origin: "https://staging.rivant.example" },
        }),
      ),
      true,
    );
    assert.equal(
      isSameOriginRequest(
        new Request("https://attacker.example/api/auth/v1/logout", {
          method: "POST",
          headers: { origin: "https://attacker.example" },
        }),
      ),
      false,
    );
    assert.equal(
      isSameOriginRequest(
        new Request("https://staging.rivant.example/api/auth/v1/logout", {
          method: "POST",
          headers: {
            referer: "https://staging.rivant.example/control/login",
            "sec-fetch-site": "same-origin",
          },
        }),
      ),
      true,
    );
    assert.equal(
      isSameOriginRequest(
        new Request("https://staging.rivant.example/api/auth/v1/logout", {
          method: "POST",
          headers: { referer: "https://attacker.example/", "sec-fetch-site": "cross-site" },
        }),
      ),
      false,
    );
    assert.equal(
      isSameOriginRequest(
        new Request("https://staging.rivant.example/api/auth/v1/logout", {
          method: "POST",
        }),
      ),
      false,
    );
  } finally {
    if (previousOrigin === undefined) delete process.env.AUTH_V1_APP_ORIGIN;
    else process.env.AUTH_V1_APP_ORIGIN = previousOrigin;
  }
});

test("migration enforces hashed single-use invites, identity uniqueness, RLS, and activation guards", () => {
  const migration = readFileSync(new URL("../supabase/migrations/010_auth_v1.sql", import.meta.url), "utf8");
  assert.match(migration, /token_hash text not null unique/);
  assert.doesNotMatch(migration, /\braw_token\b/);
  assert.match(migration, /unique \(provider, provider_subject\)/);
  assert.match(migration, /from public\.merchant_invites[\s\S]{0,160}for update;/);
  assert.match(migration, /v_invite\.revoked_at is not null/);
  assert.match(migration, /v_invite\.expires_at <= now\(\)/);
  assert.match(migration, /v_invite\.used_at is not null/);
  assert.match(migration, /mfa_verified_at is null[\s\S]{0,160}not eligible for activation/);
  assert.match(migration, /create or replace function public\.auth_v1_create_session/);
  assert.match(migration, /insert into public\.auth_v1_sessions[\s\S]+insert into public\.auth_audit_logs/);
  assert.match(migration, /create or replace function public\.auth_v1_revoke_session/);
  for (const table of [
    "client_external_identities",
    "merchant_invites",
    "merchant_auth_states",
    "staff_auth_accounts",
    "auth_v1_sessions",
    "auth_audit_logs",
  ]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(migration, new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated`));
  }
});

test("011 unifies Merchant, Support, and Admin invites with database-enforced role and AAL2 activation", () => {
  const migration = readFileSync(
    new URL("../supabase/migrations/011_auth_v1_closed_roles.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /create table public\.staff_invites/);
  assert.match(migration, /token_hash text not null unique/);
  assert.doesNotMatch(migration, /\braw_token\b/);
  assert.match(migration, /role text not null check \(role in \('merchant', 'support', 'admin'\)\)/);
  assert.match(migration, /from public\.staff_invites[\s\S]{0,180}for update;/);
  assert.match(migration, /v_invite\.role/);
  assert.doesNotMatch(migration, /p_role text[\s\S]{0,400}auth_v1_register_staff/);
  assert.match(migration, /existing profile cannot consume a staff invite/);
  assert.match(migration, /identity substitution rejected/);
  assert.match(migration, /active Admin AAL2 session is required/);
  assert.match(migration, /self-activation is forbidden/);
  assert.match(migration, /last active Admin cannot be suspended or deleted/);
  assert.match(migration, /create trigger protect_last_active_admin/);
  assert.match(migration, /staff role is immutable/);
  assert.match(migration, /staff invite role is immutable/);
  assert.match(migration, /Auth v1 profile role is immutable/);
  assert.match(
    migration,
    /update public\.auth_v1_sessions set revoked_at = now\(\)[\s\S]{0,100}profile_id = p_subject_id/,
  );
  for (const event of [
    "staff_invite_created",
    "staff_invite_revoked",
    "staff_invite_consumed",
    "staff_registered",
    "staff_mfa_enabled",
    "staff_activated",
    "staff_suspended",
    "staff_reactivated",
  ]) {
    assert.match(migration, new RegExp(`'${event}'`));
  }
  for (const table of ["client_auth_states", "staff_invites"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(migration, new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated`));
  }
});

test("Admin access routes reject legacy or non-AAL2 actors before staff mutations", () => {
  const helper = readFileSync(new URL("../lib/api/admin-route.ts", import.meta.url), "utf8");
  assert.match(helper, /actor\.value\.authPath !== "auth_v1"/);
  assert.match(helper, /actor\.value\.authMethod !== "supabase_password_mfa"/);
  assert.match(helper, /!actor\.value\.mfaVerified/);
  const createRoute = readFileSync(new URL("../app/api/auth/v1/admin/access/route.ts", import.meta.url), "utf8");
  assert.match(createRoute, /requireAuthV1AdminAal2/);
  assert.match(createRoute, /actor\.value\.sessionId/);
  const registrationRoute = readFileSync(
    new URL("../app/api/auth/v1/staff/register/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(registrationRoute, /parseStaffRegistration/);
  assert.doesNotMatch(registrationRoute, /payload\.role|searchParams.*role/);
});

test("client provider flags do not gate staff registration, password login, or MFA", () => {
  for (const path of [
    "../app/api/auth/v1/staff/register/route.ts",
    "../app/api/auth/v1/password/login/route.ts",
    "../app/api/auth/v1/mfa/enroll/route.ts",
    "../app/api/auth/v1/mfa/verify/route.ts",
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /CLIENT_EMAIL_AUTH_ENABLED|CLIENT_PHONE_AUTH_ENABLED|CLIENT_TELEGRAM_AUTH_ENABLED|getAuthV1ClientFeatures/,
    );
  }
});

test("client Telegram, Email, and Phone establish Supabase AAL1 before mandatory TOTP/AAL2", () => {
  const telegramStart = readFileSync(new URL("../lib/auth/supabase-telegram-oauth.ts", import.meta.url), "utf8");
  assert.match(telegramStart, /signInWithOAuth/);
  assert.match(telegramStart, /flowType: "pkce"/);
  assert.match(telegramStart, /exchangeCodeForSession/);
  assert.match(telegramStart, /auth\.getUser/);
  const emailStart = readFileSync(new URL("../app/api/auth/v1/client/email/start/route.ts", import.meta.url), "utf8");
  const emailVerify = readFileSync(new URL("../app/api/auth/v1/client/email/verify/route.ts", import.meta.url), "utf8");
  assert.match(emailStart, /auth\.signInWithOtp/);
  assert.match(emailVerify, /auth\.verifyOtp/);
  assert.match(emailVerify, /supabase_email_otp_mfa/);
  const phoneStart = readFileSync(new URL("../app/api/auth/v1/client/phone/start/route.ts", import.meta.url), "utf8");
  const phoneVerify = readFileSync(new URL("../app/api/auth/v1/client/phone/verify/route.ts", import.meta.url), "utf8");
  assert.match(phoneStart, /auth\.signInWithOtp/);
  assert.match(phoneVerify, /auth\.verifyOtp/);
  assert.match(phoneVerify, /supabase_phone_otp_mfa/);
  const mfaVerify = readFileSync(new URL("../app/api/auth/v1/mfa/verify/route.ts", import.meta.url), "utf8");
  assert.match(mfaVerify, /currentLevel !== "aal2"/);
  assert.match(mfaVerify, /state\.profile\.role === "client"/);
});

test("TOTP is delegated to Supabase and client code contains no server secrets", () => {
  const verifyRoute = readFileSync(new URL("../app/api/auth/v1/mfa/verify/route.ts", import.meta.url), "utf8");
  assert.match(verifyRoute, /auth\.mfa\.challengeAndVerify/);
  assert.match(verifyRoute, /currentLevel !== "aal2"/);
  assert.doesNotMatch(verifyRoute, /otplib|speakeasy|createHmac\(.+totp/is);

  const clientFiles = [
    "../components/auth/auth-surface.tsx",
    "../components/auth/credential-login-form.tsx",
    "../components/auth/mfa-setup.tsx",
    "../components/auth/mfa-verify.tsx",
    "../components/auth/client-email-otp.tsx",
    "../components/auth/staff-register.tsx",
    "../app/login/page.tsx",
    "../app/merchant/register/page.tsx",
  ];
  const forbidden =
    /TELEGRAM_OIDC_CLIENT_SECRET|AUTH_V1_SESSION_SECRET|AUTH_V1_LOGIN_PEPPER|SUPABASE_SERVICE_ROLE_KEY|SMTP_(?:PASSWORD|PASS|TOKEN)|RESEND_API_KEY/;
  for (const path of clientFiles) {
    assert.doesNotMatch(readFileSync(new URL(path, import.meta.url), "utf8"), forbidden);
  }

  const digest = createHash("sha256").update("A".repeat(43)).digest("hex");
  assert.equal(digest.length, 64);
  assert.equal(digest.includes("A".repeat(20)), false);
});
