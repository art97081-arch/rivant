import { createHmac, timingSafeEqual } from "node:crypto";

export const BETA_SESSION_COOKIE = "rivant_beta_session";
export const BETA_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export const BETA_SESSION_VERSION = 1;

export const betaSessionRoles = ["client", "merchant", "admin", "support"] as const;

export type BetaSessionRole = (typeof betaSessionRoles)[number];

export type BetaSessionPayload = {
  subjectId: string;
  role: BetaSessionRole;
  issuedAt: number;
  expiresAt: number;
  sessionVersion: typeof BETA_SESSION_VERSION;
};

export type BetaSessionActor = Pick<BetaSessionPayload, "subjectId" | "role" | "sessionVersion">;

export type BetaSessionAuthorization =
  | { ok: true; value: BetaSessionActor }
  | { ok: false; status: 401 | 403 | 503; error: string };

export const betaRoleSubjects: Record<BetaSessionRole, string> = {
  client: "00000000-0000-0000-0000-000000000001",
  merchant: "00000000-0000-0000-0000-000000000002",
  admin: "00000000-0000-0000-0000-000000000003",
  support: "00000000-0000-0000-0000-000000000004",
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const PAYLOAD_KEYS = ["expiresAt", "issuedAt", "role", "sessionVersion", "subjectId"];

function hasValidSecret(secret: string) {
  return Buffer.byteLength(secret, "utf8") >= 32;
}

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value, "utf8").digest();
}

function isSessionRole(value: unknown): value is BetaSessionRole {
  return typeof value === "string" && betaSessionRoles.includes(value as BetaSessionRole);
}

function isValidPayload(value: unknown, nowSeconds: number): value is BetaSessionPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;

  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).sort().join(",") !== PAYLOAD_KEYS.join(",")) return false;
  if (typeof payload.subjectId !== "string" || !UUID_PATTERN.test(payload.subjectId)) return false;
  if (!isSessionRole(payload.role)) return false;
  if (betaRoleSubjects[payload.role] !== payload.subjectId) return false;
  if (payload.sessionVersion !== BETA_SESSION_VERSION) return false;
  if (!Number.isSafeInteger(payload.issuedAt) || !Number.isSafeInteger(payload.expiresAt)) return false;

  const issuedAt = payload.issuedAt as number;
  const expiresAt = payload.expiresAt as number;
  if (issuedAt > nowSeconds + 30 || expiresAt <= nowSeconds || expiresAt <= issuedAt) return false;
  if (expiresAt - issuedAt > BETA_SESSION_MAX_AGE_SECONDS) return false;

  return true;
}

export function createBetaSessionToken(payload: BetaSessionPayload, secret: string) {
  if (!hasValidSecret(secret)) throw new Error("BETA_SESSION_SECRET must contain at least 32 bytes.");

  const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signedValue = `v1.${payloadPart}`;
  const signaturePart = sign(signedValue, secret).toString("base64url");
  return `${signedValue}.${signaturePart}`;
}

export function verifyBetaSessionToken(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!hasValidSecret(secret) || token.length > 2048) return null;

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;

  const payloadPart = parts[1];
  const signaturePart = parts[2];
  if (
    !payloadPart ||
    !signaturePart ||
    !BASE64URL_PATTERN.test(payloadPart) ||
    !BASE64URL_PATTERN.test(signaturePart)
  ) {
    return null;
  }

  let suppliedSignature: Buffer;
  try {
    suppliedSignature = Buffer.from(signaturePart, "base64url");
  } catch {
    return null;
  }

  const expectedSignature = sign(`v1.${payloadPart}`, secret);
  if (suppliedSignature.length !== expectedSignature.length) return null;
  if (!timingSafeEqual(suppliedSignature, expectedSignature)) return null;

  try {
    const decoded = Buffer.from(payloadPart, "base64url").toString("utf8");
    const payload: unknown = JSON.parse(decoded);
    return isValidPayload(payload, nowSeconds) ? payload : null;
  } catch {
    return null;
  }
}

export function readCookieValue(cookieHeader: string | null, cookieName: string) {
  if (!cookieHeader) return null;

  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    const name = item.slice(0, separator).trim();
    if (name !== cookieName) continue;
    const value = item.slice(separator + 1).trim();
    return value || null;
  }

  return null;
}

export function authorizeBetaSessionCookie(
  cookieHeader: string | null,
  allowedRoles: readonly BetaSessionRole[],
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): BetaSessionAuthorization {
  if (!hasValidSecret(secret)) {
    return { ok: false, status: 503, error: "Beta session authorization is not configured." };
  }

  const token = readCookieValue(cookieHeader, BETA_SESSION_COOKIE);
  if (!token) return { ok: false, status: 401, error: "Authentication required." };

  const session = verifyBetaSessionToken(token, secret, nowSeconds);
  if (!session) return { ok: false, status: 401, error: "Invalid or expired session." };
  if (!allowedRoles.includes(session.role)) return { ok: false, status: 403, error: "Role is not authorized." };

  return {
    ok: true,
    value: {
      subjectId: session.subjectId,
      role: session.role,
      sessionVersion: session.sessionVersion,
    },
  };
}
