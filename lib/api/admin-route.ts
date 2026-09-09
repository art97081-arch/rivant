import "server-only";

import { NextResponse } from "next/server";

import {
  adminApiError,
  authorizeMutationOrigin,
  parseRequiredIdempotencyKey,
  type AdminApiError,
  type ApiResult,
} from "@/lib/api/admin-api-contract";
import { requireRole, type BetaActor } from "@/lib/auth/require-role";
import type { AuthV1Actor } from "@/lib/auth/auth-v1-contract";

export async function requireAdminActor(request: Request): Promise<ApiResult<BetaActor>> {
  const actor = await requireRole(request, ["admin"]);
  if (actor.ok) return actor;
  if (actor.status === 401) return adminApiError(401, "unauthenticated", actor.error);
  if (actor.status === 403) return adminApiError(403, "forbidden", actor.error);
  return adminApiError(500, "internal_error", "Admin authorization is unavailable.");
}

export async function requireAuthV1AdminAal2(request: Request): Promise<ApiResult<AuthV1Actor>> {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return actor;
  if (
    actor.value.authPath !== "auth_v1" ||
    actor.value.authMethod !== "supabase_password_mfa" ||
    !actor.value.mfaVerified ||
    actor.value.accountStatus !== "active"
  ) {
    return adminApiError(403, "forbidden", "An active Auth v1 Admin AAL2 session is required.");
  }
  return { ok: true, value: actor.value };
}

export async function requireAdminMutation(
  request: Request,
): Promise<ApiResult<{ actor: BetaActor; requestId: string }>> {
  const actor = await requireAdminActor(request);
  if (!actor.ok) return actor;
  const origin = authorizeMutationOrigin(request.url, request.headers.get("origin"));
  if (!origin.ok) return origin;
  const requestId = parseRequiredIdempotencyKey(request.headers.get("idempotency-key"));
  if (!requestId.ok) return requestId;
  return { ok: true, value: { actor: actor.value, requestId: requestId.value } };
}

export function adminApiJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}

export function adminErrorJson(error: AdminApiError, status: number) {
  return adminApiJson({ error }, { status });
}
