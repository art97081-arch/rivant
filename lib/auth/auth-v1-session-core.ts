export const AUTH_V1_SESSION_COOKIE = "rivant_auth_v1_session";
export const AUTH_V1_CLIENT_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export const AUTH_V1_PRIVILEGED_SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;
export const AUTH_V1_SESSION_VERSION = 1;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const SESSION_KEYS = ["expiresAt", "issuedAt", "sessionId", "version"];

export type AuthV1SessionPayload = {
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
  version: typeof AUTH_V1_SESSION_VERSION;
};

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string) {
  if (!BASE64URL_PATTERN.test(value)) throw new Error("Invalid base64url value.");
  const padded = value
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function hasValidSecret(secret: string) {
  return new TextEncoder().encode(secret).byteLength >= 32;
}

async function importHmacKey(secret: string, usage: KeyUsage) {
  if (!hasValidSecret(secret)) throw new Error("Signing secret must contain at least 32 bytes.");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    usage,
  ]);
}

export async function createSignedPayloadToken(namespace: string, payload: unknown, secret: string) {
  if (!/^[a-z0-9_-]{2,32}$/u.test(namespace)) throw new Error("Invalid signed token namespace.");
  const payloadPart = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signedValue = `${namespace}.${payloadPart}`;
  const key = await importHmacKey(secret, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signedValue));
  return `${signedValue}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifySignedPayloadToken(namespace: string, token: string, secret: string) {
  if (!hasValidSecret(secret) || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== namespace || !parts[1] || !parts[2]) return null;

  try {
    const key = await importHmacKey(secret, "verify");
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(`${namespace}.${parts[1]}`),
    );
    if (!valid) return null;
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))) as unknown;
  } catch {
    return null;
  }
}

function isValidSessionPayload(value: unknown, nowSeconds: number): value is AuthV1SessionPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).sort().join(",") !== SESSION_KEYS.join(",")) return false;
  if (payload.version !== AUTH_V1_SESSION_VERSION) return false;
  if (typeof payload.sessionId !== "string" || !UUID_PATTERN.test(payload.sessionId)) return false;
  if (!Number.isSafeInteger(payload.issuedAt) || !Number.isSafeInteger(payload.expiresAt)) return false;

  const issuedAt = payload.issuedAt as number;
  const expiresAt = payload.expiresAt as number;
  if (issuedAt > nowSeconds + 30 || expiresAt <= nowSeconds || expiresAt <= issuedAt) return false;
  if (expiresAt - issuedAt > AUTH_V1_CLIENT_SESSION_MAX_AGE_SECONDS) return false;
  return true;
}

export function readAuthCookie(cookieHeader: string | null, cookieName: string) {
  if (!cookieHeader) return null;
  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() !== cookieName) continue;
    const value = item.slice(separator + 1).trim();
    return value || null;
  }
  return null;
}

export function createAuthV1SessionToken(payload: AuthV1SessionPayload, secret: string) {
  return createSignedPayloadToken("av1", payload, secret);
}

export async function verifyAuthV1SessionToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  const payload = await verifySignedPayloadToken("av1", token, secret);
  return isValidSessionPayload(payload, nowSeconds) ? payload : null;
}
