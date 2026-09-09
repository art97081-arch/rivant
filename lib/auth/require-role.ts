import "server-only";

import { authorizeAuthV1Actor, type AuthenticatedActor } from "@/lib/auth/auth-v1-contract";
import { resolveAuthV1Session } from "@/lib/auth/auth-v1-server";
import { authorizeBetaSessionCookie, type BetaSessionRole } from "@/lib/auth/beta-session-core";
import type { ApiResult } from "@/lib/api/client-api-contract";

export type BetaActor = AuthenticatedActor;

export async function requireRole(
  request: Request,
  allowedRoles: readonly BetaSessionRole[],
): Promise<ApiResult<AuthenticatedActor>> {
  const authV1 = await resolveAuthV1Session(request);
  if (authV1.present) {
    if (!authV1.ok) return { ok: false, status: authV1.status, error: authV1.error };
    return authorizeAuthV1Actor(authV1.actor, allowedRoles);
  }

  const legacy = authorizeBetaSessionCookie(
    request.headers.get("cookie"),
    allowedRoles,
    process.env.BETA_SESSION_SECRET ?? "",
  );
  if (!legacy.ok) return legacy;

  return {
    ok: true,
    value: {
      ...legacy.value,
      authPath: "legacy_beta",
      authMethod: "signed_beta_code",
      accountStatus: "active",
      mfaVerified: false,
    },
  };
}
