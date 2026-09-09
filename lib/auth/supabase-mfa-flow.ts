import "server-only";

import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";

import { readAuthCookie } from "@/lib/auth/auth-v1-session-core";
import type { AuthV1Method } from "@/lib/auth/auth-v1-contract";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const FLOW_ACCESS_COOKIE = "rivant_auth_v1_flow_access";
const FLOW_REFRESH_COOKIE = "rivant_auth_v1_flow_refresh";
const FLOW_FACTOR_COOKIE = "rivant_auth_v1_flow_factor";
const FLOW_MODE_COOKIE = "rivant_auth_v1_flow_mode";
const FLOW_AUTH_METHOD_COOKIE = "rivant_auth_v1_flow_auth_method";
const FLOW_MAX_AGE_SECONDS = 15 * 60;
const FLOW_COOKIE_PATH = "/api/auth/v1";

export type MfaFlowMode = "enroll" | "login";

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: FLOW_COOKIE_PATH,
    maxAge,
  };
}

export function setSupabaseFlowSession(response: NextResponse, session: Session, authMethod: AuthV1Method) {
  response.cookies.set(FLOW_ACCESS_COOKIE, session.access_token, cookieOptions(FLOW_MAX_AGE_SECONDS));
  response.cookies.set(FLOW_REFRESH_COOKIE, session.refresh_token, cookieOptions(FLOW_MAX_AGE_SECONDS));
  response.cookies.set(FLOW_AUTH_METHOD_COOKIE, authMethod, cookieOptions(FLOW_MAX_AGE_SECONDS));
}

export function setSupabaseMfaFactor(response: NextResponse, factorId: string, mode: MfaFlowMode) {
  response.cookies.set(FLOW_FACTOR_COOKIE, factorId, cookieOptions(FLOW_MAX_AGE_SECONDS));
  response.cookies.set(FLOW_MODE_COOKIE, mode, cookieOptions(FLOW_MAX_AGE_SECONDS));
}

export function clearSupabaseFlow(response: NextResponse) {
  for (const name of [
    FLOW_ACCESS_COOKIE,
    FLOW_REFRESH_COOKIE,
    FLOW_FACTOR_COOKIE,
    FLOW_MODE_COOKIE,
    FLOW_AUTH_METHOD_COOKIE,
  ]) {
    response.cookies.set(name, "", cookieOptions(0));
  }
}

export async function loadSupabaseMfaFlow(request: Request): Promise<{
  supabase: SupabaseClient;
  session: Session;
  user: User;
  factorId: string | null;
  mode: MfaFlowMode | null;
  authMethod: Exclude<AuthV1Method, "telegram_oidc">;
}> {
  const cookieHeader = request.headers.get("cookie");
  const accessToken = readAuthCookie(cookieHeader, FLOW_ACCESS_COOKIE);
  const refreshToken = readAuthCookie(cookieHeader, FLOW_REFRESH_COOKIE);
  const factorId = readAuthCookie(cookieHeader, FLOW_FACTOR_COOKIE);
  const rawMode = readAuthCookie(cookieHeader, FLOW_MODE_COOKIE);
  const rawAuthMethod = readAuthCookie(cookieHeader, FLOW_AUTH_METHOD_COOKIE);
  const mode = rawMode === "enroll" || rawMode === "login" ? rawMode : null;
  const authMethod =
    rawAuthMethod === "supabase_telegram_mfa" ||
    rawAuthMethod === "supabase_email_otp_mfa" ||
    rawAuthMethod === "supabase_phone_otp_mfa" ||
    rawAuthMethod === "supabase_password_mfa"
      ? rawAuthMethod
      : null;
  if (!accessToken || !refreshToken || !authMethod) throw new Error("MFA flow session is missing.");

  const supabase = createSupabaseServerClient();
  const sessionResult = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (sessionResult.error || !sessionResult.data.session || !sessionResult.data.user) {
    throw new Error("MFA flow session is invalid.");
  }

  const verifiedUser = await supabase.auth.getUser(sessionResult.data.session.access_token);
  if (verifiedUser.error || !verifiedUser.data.user || verifiedUser.data.user.id !== sessionResult.data.user.id) {
    throw new Error("MFA flow user could not be verified.");
  }

  return {
    supabase,
    session: sessionResult.data.session,
    user: verifiedUser.data.user,
    factorId,
    mode,
    authMethod,
  };
}
