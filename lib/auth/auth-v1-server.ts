import "server-only";

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { NextResponse } from "next/server";

import {
  type AuthV1AccountStatus,
  type AuthV1Actor,
  type AuthV1Method,
  type AuthenticatedActor,
  isEmailLogin,
  normalizeLoginIdentifier,
} from "@/lib/auth/auth-v1-contract";
import {
  AUTH_V1_CLIENT_SESSION_MAX_AGE_SECONDS,
  AUTH_V1_PRIVILEGED_SESSION_MAX_AGE_SECONDS,
  AUTH_V1_SESSION_COOKIE,
  AUTH_V1_SESSION_VERSION,
  createAuthV1SessionToken,
  readAuthCookie,
  verifyAuthV1SessionToken,
} from "@/lib/auth/auth-v1-session-core";
import type { BetaSessionRole } from "@/lib/auth/beta-session-core";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

type SessionResolution =
  | { present: false }
  | { present: true; ok: false; status: 401 | 503; error: string }
  | { present: true; ok: true; actor: AuthV1Actor };

type ProfileRow = { id: string; role: BetaSessionRole; status: string };
type SessionRow = {
  id: string;
  token_hash: string;
  profile_id: string;
  auth_method: AuthV1Method;
  mfa_verified_at: string | null;
  expires_at: string;
  revoked_at: string | null;
};

export function hashAuthToken(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateSecureToken() {
  return randomBytes(32).toString("base64url");
}

function getSessionSecret() {
  return process.env.AUTH_V1_SESSION_SECRET ?? "";
}

function getLoginPepper() {
  const pepper = process.env.AUTH_V1_LOGIN_PEPPER ?? "";
  if (Buffer.byteLength(pepper, "utf8") < 32) {
    throw new Error("AUTH_V1_LOGIN_PEPPER must contain at least 32 bytes.");
  }
  return pepper;
}

export function authEmailForLogin(identifier: string) {
  const normalized = normalizeLoginIdentifier(identifier);
  if (isEmailLogin(normalized)) return normalized;
  const digest = createHmac("sha256", getLoginPepper()).update(normalized, "utf8").digest("hex");
  return `m-${digest.slice(0, 48)}@login.rivant.invalid`;
}

export function authEmailForTelegramSubject(subject: string) {
  const digest = createHmac("sha256", getLoginPepper()).update(`telegram:${subject}`, "utf8").digest("hex");
  return `tg-${digest.slice(0, 48)}@login.rivant.invalid`;
}

function isRole(value: string): value is BetaSessionRole {
  return ["client", "merchant", "admin", "support"].includes(value);
}

export async function readProfileAuthState(profileId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const profileResult = await supabase.from("profiles").select("id, role, status").eq("id", profileId).maybeSingle();
  if (profileResult.error || !profileResult.data) return null;
  const profile = profileResult.data as ProfileRow;
  if (!isRole(profile.role)) return null;

  if (profile.role === "merchant" || profile.role === "admin" || profile.role === "support") {
    const staffResult = await supabase
      .from("staff_auth_accounts")
      .select("login_identifier, role, status, mfa_required, mfa_verified_at")
      .eq("profile_id", profileId)
      .maybeSingle();
    if (staffResult.error || !staffResult.data) return null;
    const state = staffResult.data as {
      login_identifier: string;
      role: BetaSessionRole;
      status: AuthV1AccountStatus;
      mfa_required: boolean;
      mfa_verified_at: string | null;
    };
    if (!state.mfa_required || state.role !== profile.role) return null;
    return {
      profile,
      accountStatus: state.status,
      mfaVerified: Boolean(state.mfa_verified_at),
      loginIdentifier: state.login_identifier,
      primaryProvider: null,
    };
  }

  const clientResult = await supabase
    .from("client_auth_states")
    .select("primary_provider, status, mfa_verified_at")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (clientResult.error || !clientResult.data) return null;
  const clientState = clientResult.data as {
    primary_provider: "telegram" | "email" | "phone";
    status: AuthV1AccountStatus;
    mfa_verified_at: string | null;
  };
  return {
    profile,
    accountStatus: clientState.status,
    mfaVerified: Boolean(clientState.mfa_verified_at),
    loginIdentifier: null,
    primaryProvider: clientState.primary_provider,
  };
}

export async function resolveAuthV1Session(request: Request): Promise<SessionResolution> {
  const token = readAuthCookie(request.headers.get("cookie"), AUTH_V1_SESSION_COOKIE);
  if (!token) return { present: false };

  const payload = await verifyAuthV1SessionToken(token, getSessionSecret());
  if (!payload) return { present: true, ok: false, status: 401, error: "Invalid or expired Auth v1 session." };

  let supabase: ReturnType<typeof createSupabaseServiceRoleClient>;
  try {
    supabase = createSupabaseServiceRoleClient();
  } catch {
    return { present: true, ok: false, status: 503, error: "Auth v1 authorization is not configured." };
  }

  const sessionResult = await supabase
    .from("auth_v1_sessions")
    .select("id, token_hash, profile_id, auth_method, mfa_verified_at, expires_at, revoked_at")
    .eq("id", payload.sessionId)
    .eq("token_hash", hashAuthToken(token))
    .maybeSingle();
  if (sessionResult.error || !sessionResult.data) {
    return { present: true, ok: false, status: 401, error: "Auth v1 session was not found." };
  }

  const session = sessionResult.data as SessionRow;
  if (session.revoked_at || Date.parse(session.expires_at) <= Date.now()) {
    return { present: true, ok: false, status: 401, error: "Auth v1 session is no longer active." };
  }

  const state = await readProfileAuthState(session.profile_id);
  if (!state || !isRole(state.profile.role)) {
    return { present: true, ok: false, status: 401, error: "Auth v1 profile is invalid." };
  }

  const role = state.profile.role;
  const mfaVerified = Boolean(session.mfa_verified_at) && state.mfaVerified;
  if (
    role === "client" &&
    ((session.auth_method !== "supabase_telegram_mfa" &&
      session.auth_method !== "supabase_email_otp_mfa" &&
      session.auth_method !== "supabase_phone_otp_mfa") ||
      !mfaVerified)
  ) {
    return { present: true, ok: false, status: 401, error: "Auth v1 client session is invalid." };
  }
  if (role !== "client" && (session.auth_method !== "supabase_password_mfa" || !mfaVerified)) {
    return { present: true, ok: false, status: 401, error: "Auth v1 privileged session is invalid." };
  }

  return {
    present: true,
    ok: true,
    actor: {
      subjectId: state.profile.id,
      sessionId: session.id,
      role,
      sessionVersion: AUTH_V1_SESSION_VERSION,
      authPath: "auth_v1",
      authMethod: session.auth_method,
      accountStatus: state.accountStatus,
      mfaVerified,
    },
  };
}

export async function createPersistedAuthV1Session(
  actor: { profileId: string; role: BetaSessionRole; authMethod: AuthV1Method; mfaVerified: boolean },
  request: Request,
) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const maxAge =
    actor.role === "client" ? AUTH_V1_CLIENT_SESSION_MAX_AGE_SECONDS : AUTH_V1_PRIVILEGED_SESSION_MAX_AGE_SECONDS;
  const sessionId = randomUUID();
  const token = await createAuthV1SessionToken(
    {
      sessionId,
      issuedAt: nowSeconds,
      expiresAt: nowSeconds + maxAge,
      version: AUTH_V1_SESSION_VERSION,
    },
    getSessionSecret(),
  );
  const userAgent = request.headers.get("user-agent");
  const userAgentHash = userAgent ? hashAuthToken(userAgent.slice(0, 1024)) : null;
  const supabase = createSupabaseServiceRoleClient();
  const inserted = await supabase.rpc("auth_v1_create_session", {
    p_session_id: sessionId,
    p_token_hash: hashAuthToken(token),
    p_profile_id: actor.profileId,
    p_auth_method: actor.authMethod,
    p_mfa_verified_at: actor.mfaVerified ? new Date().toISOString() : null,
    p_expires_at: new Date((nowSeconds + maxAge) * 1000).toISOString(),
    p_user_agent_hash: userAgentHash,
  });
  if (inserted.error) throw new Error("Failed to create Auth v1 session.");

  return { token, maxAge };
}

export function setAuthV1SessionCookie(response: NextResponse, session: { token: string; maxAge: number }) {
  response.cookies.set(AUTH_V1_SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: session.maxAge,
  });
}

export function clearAuthV1SessionCookie(response: NextResponse) {
  response.cookies.set(AUTH_V1_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function revokeAuthV1Session(request: Request) {
  const token = readAuthCookie(request.headers.get("cookie"), AUTH_V1_SESSION_COOKIE);
  if (!token) return;
  const payload = await verifyAuthV1SessionToken(token, getSessionSecret());
  if (!payload) return;
  const supabase = createSupabaseServiceRoleClient();
  const revoked = await supabase.rpc("auth_v1_revoke_session", {
    p_session_id: payload.sessionId,
    p_token_hash: hashAuthToken(token),
  });
  if (revoked.error) throw new Error("Auth v1 session could not be revoked.");
}

export function asAuthenticatedActor(actor: AuthV1Actor): AuthenticatedActor {
  return actor;
}
