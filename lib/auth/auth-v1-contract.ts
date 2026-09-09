import type { ApiResult } from "../api/client-api-contract.ts";
import type { BetaSessionRole } from "./beta-session-core.ts";

export type AuthV1Method =
  | "telegram_oidc"
  | "supabase_telegram_mfa"
  | "supabase_email_otp_mfa"
  | "supabase_phone_otp_mfa"
  | "supabase_password_mfa";
export type AuthV1AccountStatus = "pending_mfa" | "pending_activation" | "active" | "suspended";
export type ClosedRole = "merchant" | "support" | "admin";

export type AuthV1Actor = {
  subjectId: string;
  sessionId: string;
  role: BetaSessionRole;
  sessionVersion: 1;
  authPath: "auth_v1";
  authMethod: AuthV1Method;
  accountStatus: AuthV1AccountStatus;
  mfaVerified: boolean;
};

export type LegacyBetaActor = {
  subjectId: string;
  role: BetaSessionRole;
  sessionVersion: 1;
  authPath: "legacy_beta";
  authMethod: "signed_beta_code";
  accountStatus: "active";
  mfaVerified: false;
};

export type AuthenticatedActor = AuthV1Actor | LegacyBetaActor;

export type StaffRegistrationInput = {
  inviteToken: string;
  login: string;
  password: string;
  confirmPassword: string;
};

export type ClientEmailOtpStartInput = { email: string };
export type ClientEmailOtpVerifyInput = { email: string; code: string };
export type ClientPhoneOtpStartInput = { phone: string };
export type ClientPhoneOtpVerifyInput = { phone: string; code: string };

export type PasswordLoginInput = {
  login: string;
  password: string;
  zone: "merchant" | "staff";
};

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,189}$/u;
const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/u;
const LOGIN_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/u;
const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export function normalizeLoginIdentifier(value: string) {
  return value.trim().toLowerCase();
}

export function isValidLoginIdentifier(value: string) {
  const normalized = normalizeLoginIdentifier(value);
  return EMAIL_PATTERN.test(normalized) || LOGIN_PATTERN.test(normalized);
}

export function isEmailLogin(value: string) {
  return EMAIL_PATTERN.test(normalizeLoginIdentifier(value));
}

export function parseStaffRegistration(value: unknown): ApiResult<StaffRegistrationInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["inviteToken", "login", "password", "confirmPassword"])) {
    return { ok: false, status: 400, error: "Registration payload is invalid." };
  }

  const inviteToken = typeof value.inviteToken === "string" ? value.inviteToken.trim() : "";
  const login = typeof value.login === "string" ? normalizeLoginIdentifier(value.login) : "";
  const password = typeof value.password === "string" ? value.password : "";
  const confirmPassword = typeof value.confirmPassword === "string" ? value.confirmPassword : "";

  if (!INVITE_TOKEN_PATTERN.test(inviteToken)) {
    return { ok: false, status: 400, error: "Invite token is invalid." };
  }
  if (!isValidLoginIdentifier(login)) {
    return { ok: false, status: 400, error: "Use an email or a login with 3–64 latin characters." };
  }
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, status: 400, error: "Password must contain 12–128 characters." };
  }
  if (password !== confirmPassword) {
    return { ok: false, status: 400, error: "Passwords do not match." };
  }

  return { ok: true, value: { inviteToken, login, password, confirmPassword } };
}

export function parseInviteInspection(value: unknown): ApiResult<string> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["inviteToken"])) {
    return { ok: false, status: 400, error: "Invite payload is invalid." };
  }
  const inviteToken = typeof value.inviteToken === "string" ? value.inviteToken.trim() : "";
  if (!INVITE_TOKEN_PATTERN.test(inviteToken)) {
    return { ok: false, status: 400, error: "Invite token is invalid." };
  }
  return { ok: true, value: inviteToken };
}

export function parseClientEmailOtpStart(value: unknown): ApiResult<ClientEmailOtpStartInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["email"])) {
    return { ok: false, status: 400, error: "Email payload is invalid." };
  }
  const email = typeof value.email === "string" ? normalizeLoginIdentifier(value.email) : "";
  if (!isEmailLogin(email)) return { ok: false, status: 400, error: "Enter a valid email." };
  return { ok: true, value: { email } };
}

export function parseClientEmailOtpVerify(value: unknown): ApiResult<ClientEmailOtpVerifyInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["email", "code"])) {
    return { ok: false, status: 400, error: "Email OTP payload is invalid." };
  }
  const email = typeof value.email === "string" ? normalizeLoginIdentifier(value.email) : "";
  const code = typeof value.code === "string" ? value.code.trim() : "";
  if (!isEmailLogin(email) || !/^\d{6}$/u.test(code)) {
    return { ok: false, status: 400, error: "Email or one-time code is invalid." };
  }
  return { ok: true, value: { email, code } };
}

export function normalizePhoneNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return `+${trimmed.replace(/^\+/u, "").replace(/[^\d]/gu, "")}`;
}

export function parseClientPhoneOtpStart(value: unknown): ApiResult<ClientPhoneOtpStartInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["phone"])) {
    return { ok: false, status: 400, error: "Phone payload is invalid." };
  }
  const phone = typeof value.phone === "string" ? normalizePhoneNumber(value.phone) : "";
  if (!PHONE_PATTERN.test(phone)) return { ok: false, status: 400, error: "Enter a valid international phone number." };
  return { ok: true, value: { phone } };
}

export function parseClientPhoneOtpVerify(value: unknown): ApiResult<ClientPhoneOtpVerifyInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["phone", "code"])) {
    return { ok: false, status: 400, error: "Phone OTP payload is invalid." };
  }
  const phone = typeof value.phone === "string" ? normalizePhoneNumber(value.phone) : "";
  const code = typeof value.code === "string" ? value.code.trim() : "";
  if (!PHONE_PATTERN.test(phone) || !/^\d{6}$/u.test(code)) {
    return { ok: false, status: 400, error: "Phone number or one-time code is invalid." };
  }
  return { ok: true, value: { phone, code } };
}

export function parsePasswordLogin(value: unknown): ApiResult<PasswordLoginInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["login", "password", "zone"])) {
    return { ok: false, status: 400, error: "Login payload is invalid." };
  }

  const login = typeof value.login === "string" ? normalizeLoginIdentifier(value.login) : "";
  const password = typeof value.password === "string" ? value.password : "";
  const zone = value.zone;
  if (!isValidLoginIdentifier(login) || !password || password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, status: 400, error: "Login or password is invalid." };
  }
  if (zone !== "merchant" && zone !== "staff") {
    return { ok: false, status: 400, error: "Login zone is invalid." };
  }

  return { ok: true, value: { login, password, zone } };
}

export function parseTotpCode(value: unknown): ApiResult<string> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["code"]) || typeof value.code !== "string") {
    return { ok: false, status: 400, error: "TOTP payload is invalid." };
  }
  const code = value.code.trim();
  if (!/^\d{6}$/u.test(code)) return { ok: false, status: 400, error: "Enter the six-digit code." };
  return { ok: true, value: code };
}

export function parseStaffInviteCreation(value: unknown): ApiResult<{ role: ClosedRole; lifetimeHours: number }> {
  if (!isRecord(value) || !hasOnlyKeys(value, ["role", "lifetimeHours"])) {
    return { ok: false, status: 400, error: "Invite payload is invalid." };
  }
  const role = value.role;
  const lifetimeHours = value.lifetimeHours ?? 72;
  if (role !== "merchant" && role !== "support" && role !== "admin") {
    return { ok: false, status: 400, error: "Invite role is invalid." };
  }
  if (!Number.isInteger(lifetimeHours) || (lifetimeHours as number) < 1 || (lifetimeHours as number) > 24 * 30) {
    return { ok: false, status: 400, error: "Invite lifetime must be between 1 and 720 hours." };
  }
  return { ok: true, value: { role, lifetimeHours: lifetimeHours as number } };
}

export function parseUuidPayload(value: unknown, key: string): ApiResult<string> {
  if (!isRecord(value) || !hasOnlyKeys(value, [key]) || typeof value[key] !== "string") {
    return { ok: false, status: 400, error: "Request payload is invalid." };
  }
  const id = value[key] as string;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id)) {
    return { ok: false, status: 400, error: "Identifier is invalid." };
  }
  return { ok: true, value: id };
}

export function authorizeAuthV1Actor(
  actor: AuthV1Actor,
  allowedRoles: readonly BetaSessionRole[],
): ApiResult<AuthV1Actor> {
  if (!allowedRoles.includes(actor.role)) {
    return { ok: false, status: 403, error: "Role is not authorized." };
  }
  if (actor.accountStatus !== "active") {
    return { ok: false, status: 403, error: "Account is not active." };
  }

  if (actor.role === "client") {
    if (
      (actor.authMethod !== "supabase_telegram_mfa" &&
        actor.authMethod !== "supabase_email_otp_mfa" &&
        actor.authMethod !== "supabase_phone_otp_mfa") ||
      !actor.mfaVerified
    ) {
      return { ok: false, status: 403, error: "Client authentication path is invalid." };
    }
    return { ok: true, value: actor };
  }

  if (actor.authMethod !== "supabase_password_mfa" || !actor.mfaVerified) {
    return { ok: false, status: 403, error: "Mandatory MFA is required." };
  }
  return { ok: true, value: actor };
}

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  const configuredOrigin = process.env.AUTH_V1_APP_ORIGIN?.trim();
  if (!configuredOrigin) return false;
  try {
    const expectedOrigin = new URL(configuredOrigin).origin;
    if (origin !== null) return origin === expectedOrigin;

    if (request.headers.get("sec-fetch-site") !== "same-origin") return false;
    const referer = request.headers.get("referer");
    return referer !== null && new URL(referer).origin === expectedOrigin;
  } catch {
    return false;
  }
}
