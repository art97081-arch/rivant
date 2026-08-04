import "server-only";

import { authorizeBetaSessionCookie, type BetaSessionActor, type BetaSessionRole } from "@/lib/auth/beta-session-core";
import type { ApiResult } from "@/lib/api/client-api-contract";

export type BetaActor = BetaSessionActor;

export function requireRole(request: Request, allowedRoles: readonly BetaSessionRole[]): ApiResult<BetaActor> {
  return authorizeBetaSessionCookie(request.headers.get("cookie"), allowedRoles, process.env.BETA_SESSION_SECRET ?? "");
}
