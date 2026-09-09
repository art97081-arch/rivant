import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { Session, SupportedStorage, User } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";

import { getAuthV1ClientFeatures } from "@/lib/auth/auth-v1-features";
import { createSignedPayloadToken, readAuthCookie, verifySignedPayloadToken } from "@/lib/auth/auth-v1-session-core";

const FLOW_COOKIE = "rivant_supabase_telegram_flow";
const FLOW_MAX_AGE_SECONDS = 10 * 60;

type FlowPayload = {
  expiresAt: number;
  provider: `custom:${string}`;
  redirectUri: string;
  storage: Record<string, string>;
};

function getConfig() {
  if (!getAuthV1ClientFeatures().telegram.available) {
    throw new Error("Supabase Telegram OIDC is not configured.");
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const provider = process.env.SUPABASE_TELEGRAM_OIDC_PROVIDER?.trim();
  const appOrigin = process.env.AUTH_V1_APP_ORIGIN?.trim();
  const stateSecret = process.env.AUTH_V1_OIDC_STATE_SECRET ?? "";
  if (!supabaseUrl || !anonKey || !provider || !/^custom:[a-z0-9][a-z0-9:-]{1,48}$/u.test(provider) || !appOrigin) {
    throw new Error("Supabase Telegram OIDC is not configured.");
  }

  const origin = new URL(appOrigin);
  const localHttp = origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname);
  if ((origin.protocol !== "https:" && !localHttp) || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("AUTH_V1_APP_ORIGIN must be a canonical HTTPS origin.");
  }

  return {
    supabaseUrl,
    anonKey,
    provider: provider as `custom:${string}`,
    stateSecret,
    redirectUri: new URL("/api/auth/v1/telegram/callback", origin).toString(),
  };
}

function memoryStorage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  const storage: SupportedStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
  return { storage, dump: () => Object.fromEntries(values) };
}

function createOAuthClient(storage: SupportedStorage) {
  const config = getConfig();
  return createClient(config.supabaseUrl, config.anonKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "pkce",
      persistSession: true,
      storage,
    },
  });
}

function isFlowPayload(value: unknown, expected: ReturnType<typeof getConfig>): value is FlowPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (Object.keys(payload).sort().join(",") !== "expiresAt,provider,redirectUri,storage") return false;
  if (
    payload.provider !== expected.provider ||
    payload.redirectUri !== expected.redirectUri ||
    !Number.isSafeInteger(payload.expiresAt) ||
    (payload.expiresAt as number) <= Math.floor(Date.now() / 1000) ||
    (payload.expiresAt as number) > Math.floor(Date.now() / 1000) + FLOW_MAX_AGE_SECONDS ||
    typeof payload.storage !== "object" ||
    payload.storage === null ||
    Array.isArray(payload.storage)
  ) {
    return false;
  }
  const entries = Object.entries(payload.storage as Record<string, unknown>);
  return (
    entries.length > 0 &&
    entries.length <= 4 &&
    entries.every(
      ([key, item]) =>
        key.length > 0 && key.length <= 256 && typeof item === "string" && item.length > 0 && item.length <= 2048,
    )
  );
}

function equalString(left: string, right: string) {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export async function createSupabaseTelegramAuthorization() {
  const config = getConfig();
  const store = memoryStorage();
  const supabase = createOAuthClient(store.storage);
  const result = await supabase.auth.signInWithOAuth({
    provider: config.provider,
    options: {
      redirectTo: config.redirectUri,
      scopes: "openid profile",
      skipBrowserRedirect: true,
    },
  });
  if (result.error || !result.data.url) throw new Error("Telegram authorization could not be started.");
  const authorizationUrl = new URL(result.data.url);
  if (authorizationUrl.origin !== new URL(config.supabaseUrl).origin) {
    throw new Error("Unexpected Supabase authorization origin.");
  }
  const storage = store.dump();
  if (!Object.keys(storage).length) throw new Error("Telegram PKCE verifier was not stored.");

  const payload: FlowPayload = {
    expiresAt: Math.floor(Date.now() / 1000) + FLOW_MAX_AGE_SECONDS,
    provider: config.provider,
    redirectUri: config.redirectUri,
    storage,
  };
  return {
    authorizationUrl,
    flowCookie: await createSignedPayloadToken("sbtg", payload, config.stateSecret),
  };
}

export function setSupabaseTelegramFlowCookie(response: NextResponse, token: string) {
  response.cookies.set(FLOW_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/v1/telegram/callback",
    maxAge: FLOW_MAX_AGE_SECONDS,
  });
}

export function clearSupabaseTelegramFlowCookie(response: NextResponse) {
  response.cookies.set(FLOW_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/v1/telegram/callback",
    maxAge: 0,
  });
}

export async function exchangeSupabaseTelegramCode(request: Request): Promise<{
  session: Session;
  user: User;
  subject: string;
  displayName: string | null;
}> {
  const code = new URL(request.url).searchParams.get("code") ?? "";
  if (!/^[A-Za-z0-9._~-]{10,2048}$/u.test(code)) throw new Error("Telegram callback code is invalid.");

  const config = getConfig();
  const token = readAuthCookie(request.headers.get("cookie"), FLOW_COOKIE);
  if (!token) throw new Error("Telegram PKCE state is missing.");
  const decoded = await verifySignedPayloadToken("sbtg", token, config.stateSecret);
  if (!isFlowPayload(decoded, config) || !equalString(decoded.redirectUri, config.redirectUri)) {
    throw new Error("Telegram PKCE state is invalid.");
  }

  const store = memoryStorage(decoded.storage);
  const supabase = createOAuthClient(store.storage);
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error || !exchanged.data.session || !exchanged.data.user) {
    throw new Error("Telegram code exchange failed.");
  }
  const verified = await supabase.auth.getUser(exchanged.data.session.access_token);
  if (verified.error || !verified.data.user || verified.data.user.id !== exchanged.data.user.id) {
    throw new Error("Telegram Supabase user could not be verified.");
  }

  const identity = verified.data.user.identities?.find((item) => item.provider === config.provider);
  const rawSubject = identity?.identity_data?.sub;
  if (typeof rawSubject !== "string" || !/^\d{1,32}$/u.test(rawSubject)) {
    throw new Error("Telegram OIDC subject is invalid.");
  }
  const rawName = identity?.identity_data?.name;
  const displayName = typeof rawName === "string" ? rawName.trim().slice(0, 120) || null : null;
  return { session: exchanged.data.session, user: verified.data.user, subject: rawSubject, displayName };
}
