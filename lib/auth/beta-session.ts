import "server-only";

import { constantTimeEqual, createBetaAccessToken } from "@/lib/beta-access";
import {
  BETA_SESSION_MAX_AGE_SECONDS,
  BETA_SESSION_VERSION,
  betaRoleSubjects,
  betaSessionRoles,
  createBetaSessionToken,
  type BetaSessionPayload,
  type BetaSessionRole,
} from "@/lib/auth/beta-session-core";

export {
  BETA_SESSION_COOKIE,
  BETA_SESSION_MAX_AGE_SECONDS,
  type BetaSessionPayload,
  type BetaSessionRole,
} from "@/lib/auth/beta-session-core";

const roleCodeEnv: Record<BetaSessionRole, string> = {
  client: "BETA_CLIENT_ACCESS_CODE",
  merchant: "BETA_MERCHANT_ACCESS_CODE",
  admin: "BETA_ADMIN_ACCESS_CODE",
  support: "BETA_SUPPORT_ACCESS_CODE",
};

function getSessionSecret() {
  return process.env.BETA_SESSION_SECRET ?? "";
}

export function createRoleSession(role: BetaSessionRole, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload: BetaSessionPayload = {
    subjectId: betaRoleSubjects[role],
    role,
    issuedAt: nowSeconds,
    expiresAt: nowSeconds + BETA_SESSION_MAX_AGE_SECONDS,
    sessionVersion: BETA_SESSION_VERSION,
  };

  return createBetaSessionToken(payload, getSessionSecret());
}

export async function resolveRoleFromBetaCode(code: string) {
  const submittedToken = await createBetaAccessToken(code);
  const configured = await Promise.all(
    betaSessionRoles.map(async (role) => {
      const value = process.env[roleCodeEnv[role]]?.trim();
      return {
        role,
        token: value ? await createBetaAccessToken(value) : null,
      };
    }),
  );

  const matches = configured.filter(({ token }) => token !== null && constantTimeEqual(submittedToken, token));
  if (matches.length > 1) throw new Error("Beta role access codes must be unique.");
  return matches[0]?.role ?? null;
}
