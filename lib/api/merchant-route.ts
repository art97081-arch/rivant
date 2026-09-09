import "server-only";

import { NextResponse } from "next/server";

import {
  authorizeMerchantMutationOrigin,
  merchantApiError,
  parseRequiredIdempotencyKey,
  type ApiResult,
  type MerchantApiError,
} from "@/lib/api/merchant-api-contract";
import { requireRole, type BetaActor } from "@/lib/auth/require-role";

export async function requireMerchantActor(request: Request): Promise<ApiResult<BetaActor>> {
  const actor = await requireRole(request, ["merchant"]);
  if (actor.ok) return actor;
  if (actor.status === 401) return merchantApiError(401, "unauthenticated", actor.error);
  if (actor.status === 403) return merchantApiError(403, "forbidden", actor.error);
  return merchantApiError(500, "internal_error", "Merchant authorization is unavailable.");
}

export function requireMerchantSameOrigin(request: Request): ApiResult<true> {
  return authorizeMerchantMutationOrigin(request.url, request.headers.get("origin"));
}

export async function requireMerchantMutation(
  request: Request,
): Promise<ApiResult<{ actor: BetaActor; requestId: string }>> {
  const actor = await requireMerchantActor(request);
  if (!actor.ok) return actor;

  const sameOrigin = requireMerchantSameOrigin(request);
  if (!sameOrigin.ok) return sameOrigin;

  const requestId = parseRequiredIdempotencyKey(request.headers.get("idempotency-key"));
  if (!requestId.ok) return requestId;

  return { ok: true, value: { actor: actor.value, requestId: requestId.value } };
}

export function merchantApiJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}

export function merchantErrorJson(error: MerchantApiError, status: number) {
  return merchantApiJson({ error }, { status });
}
