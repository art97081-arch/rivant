import "server-only";

import {
  adminApiError,
  authorizeMutationOrigin,
  parseRequiredIdempotencyKey,
  type ApiResult,
} from "@/lib/api/admin-api-contract";
import { adminApiJson } from "@/lib/api/admin-route";
import { requireRole, type BetaActor } from "@/lib/auth/require-role";

export { adminApiJson as supportApiJson };

export async function requireSupportActor(request: Request): Promise<ApiResult<BetaActor>> {
  const actor = await requireRole(request, ["support", "admin"]);
  if (actor.ok) return actor;
  if (actor.status === 401) return adminApiError(401, "unauthenticated", actor.error);
  if (actor.status === 403) return adminApiError(403, "forbidden", actor.error);
  return adminApiError(500, "internal_error", "Support authorization is unavailable.");
}

export async function requireSupportMutation(
  request: Request,
): Promise<ApiResult<{ actor: BetaActor; requestId: string }>> {
  const actor = await requireSupportActor(request);
  if (!actor.ok) return actor;
  const origin = authorizeMutationOrigin(request.url, request.headers.get("origin"));
  if (!origin.ok) return origin;
  const requestId = parseRequiredIdempotencyKey(request.headers.get("idempotency-key"));
  if (!requestId.ok) return requestId;
  return { ok: true, value: { actor: actor.value, requestId: requestId.value } };
}
