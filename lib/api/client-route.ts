import "server-only";

import { NextResponse } from "next/server";

import type { ApiResult } from "@/lib/api/client-api-contract";
import { requireRole, type BetaActor } from "@/lib/auth/require-role";
import { AUTH_V1_SESSION_COOKIE, readAuthCookie } from "@/lib/auth/auth-v1-session-core";
import { BETA_SESSION_COOKIE } from "@/lib/auth/beta-session-core";
import { getGuestDealFeature } from "@/lib/guest/guest-features";
import { resolveGuestDealSession } from "@/lib/guest/guest-session";

export type ClientDealActor = {
  subjectId: string;
  accessMode: "registered" | "guest";
};

export async function requireClientActor(request: Request): Promise<ApiResult<BetaActor>> {
  return requireRole(request, ["client"]);
}

export async function requireClientDealActor(
  request: Request,
  requestedDealId: string,
): Promise<ApiResult<ClientDealActor>> {
  const registered = await requireClientActor(request);
  const cookieHeader = request.headers.get("cookie");
  const hasRegisteredCookie = Boolean(
    readAuthCookie(cookieHeader, AUTH_V1_SESSION_COOKIE) || readAuthCookie(cookieHeader, BETA_SESSION_COOKIE),
  );

  if (registered.ok) {
    return { ok: true, value: { subjectId: registered.value.subjectId, accessMode: "registered" } };
  }
  if (hasRegisteredCookie) return registered;

  const feature = getGuestDealFeature();
  if (!feature.available) return registered;
  const guest = await resolveGuestDealSession(request);
  if (!guest) return registered;
  if (!guest.activeDealId || guest.activeDealId !== requestedDealId) {
    return { ok: false, status: 403, error: "Guest deal access was rejected." };
  }
  return { ok: true, value: { subjectId: guest.profileId, accessMode: "guest" } };
}

export function requireSameOrigin(request: Request): ApiResult<true> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return { ok: false, status: 403, error: "Cross-origin request rejected." };
  }
  return { ok: true, value: true };
}

export function clientApiJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}
