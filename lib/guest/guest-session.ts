import "server-only";

import { createHash } from "node:crypto";
import type { NextResponse } from "next/server";

import { decryptTelegramHandle, encryptTelegramHandle, maskTelegramHandle } from "@/lib/guest/guest-contact";
import { GUEST_DEAL_SESSION_COOKIE, GUEST_DEAL_SESSION_MAX_AGE_SECONDS } from "@/lib/guest/guest-session-core";
import { generateSecureToken } from "@/lib/auth/auth-v1-server";
import { readAuthCookie } from "@/lib/auth/auth-v1-session-core";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const GUEST_SESSION_BOOTSTRAP_CONTACT = "@rivant_pending";

export type GuestDealSession = {
  sessionId: string;
  profileId: string;
  activeDealId: string | null;
  expiresAt: string;
};

export function hashGuestDealSessionToken(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function readGuestDealSessionToken(request: Request) {
  const token = readAuthCookie(request.headers.get("cookie"), GUEST_DEAL_SESSION_COOKIE);
  return token && token.length <= 256 ? token : null;
}

export function protectGuestTelegramContact(telegramHandle: string) {
  return {
    ciphertext: encryptTelegramHandle(telegramHandle),
    masked: maskTelegramHandle(telegramHandle),
  };
}

function parseSession(value: unknown): GuestDealSession | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.session_id !== "string" ||
    typeof data.profile_id !== "string" ||
    (data.active_deal_id !== null && typeof data.active_deal_id !== "string") ||
    typeof data.expires_at !== "string"
  ) {
    return null;
  }
  return {
    sessionId: data.session_id,
    profileId: data.profile_id,
    activeDealId: data.active_deal_id,
    expiresAt: data.expires_at,
  };
}

export async function resolveGuestDealSession(request: Request) {
  const token = readGuestDealSessionToken(request);
  if (!token) return null;
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("guest_deal_resolve_session", {
    p_token_hash: hashGuestDealSessionToken(token),
  });
  if (result.error) return null;
  return parseSession(result.data);
}

export async function createGuestDealSession() {
  const anonymous = createSupabaseServerClient();
  const signedIn = await anonymous.auth.signInAnonymously({ options: { data: { auth_v1_kind: "guest_deal" } } });
  if (signedIn.error || !signedIn.data.user || signedIn.data.user.is_anonymous !== true) {
    throw new Error("Anonymous Supabase identity could not be created.");
  }

  const token = generateSecureToken();
  const expiresAt = new Date(Date.now() + GUEST_DEAL_SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("guest_deal_create_session", {
    p_profile_id: signedIn.data.user.id,
    p_token_hash: hashGuestDealSessionToken(token),
    p_contact_ciphertext: encryptTelegramHandle(GUEST_SESSION_BOOTSTRAP_CONTACT),
    p_contact_masked: maskTelegramHandle(GUEST_SESSION_BOOTSTRAP_CONTACT),
    p_expires_at: expiresAt,
  });
  const session = parseSession(result.data);
  if (result.error || !session || session.profileId !== signedIn.data.user.id) {
    await supabase.auth.admin.deleteUser(signedIn.data.user.id);
    throw new Error("Guest deal session could not be created.");
  }
  return { session, token };
}

export async function readGuestTelegramContact(actorId: string, actorSessionId: string, dealId: string) {
  const supabase = createSupabaseServiceRoleClient();
  const result = await supabase.rpc("guest_deal_read_contact", {
    p_actor_id: actorId,
    p_actor_session_id: actorSessionId,
    p_deal_id: dealId,
  });
  const data = result.data as { contact_ciphertext?: unknown; contact_masked?: unknown } | null;
  if (result.error || !data || typeof data.contact_ciphertext !== "string" || typeof data.contact_masked !== "string") {
    throw new Error("Guest contact is unavailable for this deal.");
  }
  return { telegramHandle: decryptTelegramHandle(data.contact_ciphertext), masked: data.contact_masked };
}

export function setGuestDealSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(GUEST_DEAL_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GUEST_DEAL_SESSION_MAX_AGE_SECONDS,
  });
}
