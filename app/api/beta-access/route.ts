import { NextResponse } from "next/server";

import {
  BETA_ACCESS_COOKIE,
  BETA_ACCESS_MAX_AGE_SECONDS,
  constantTimeEqual,
  createBetaAccessToken,
} from "@/lib/beta-access";
import {
  BETA_SESSION_COOKIE,
  BETA_SESSION_MAX_AGE_SECONDS,
  createRoleSession,
  resolveRoleFromBetaCode,
} from "@/lib/auth/beta-session";
import type { BetaSessionRole } from "@/lib/auth/beta-session";

export const runtime = "nodejs";

const nextPathByRole: Record<BetaSessionRole, string> = {
  client: "/",
  merchant: "/merchant",
  admin: "/admin",
  support: "/support-center",
};

function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Запрос отклонён." }, { status: 403 });
  }

  const configuredCode = process.env.BETA_ACCESS_CODE;
  if (!configuredCode) {
    return NextResponse.json({ error: "Доступ к beta временно недоступен." }, { status: 503 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный запрос." }, { status: 400 });
  }

  const code =
    typeof payload === "object" && payload !== null && "code" in payload && typeof payload.code === "string"
      ? payload.code
      : "";

  if (!code || code.length > 256) {
    return NextResponse.json({ error: "Введите код доступа." }, { status: 400 });
  }

  let role: BetaSessionRole | null;
  try {
    role = await resolveRoleFromBetaCode(code);
  } catch {
    return NextResponse.json({ error: "Конфигурация beta-доступа некорректна." }, { status: 503 });
  }

  const [submittedToken, expectedToken] = await Promise.all([
    createBetaAccessToken(code),
    createBetaAccessToken(configuredCode),
  ]);

  if (!constantTimeEqual(submittedToken, expectedToken) && !role) {
    return NextResponse.json({ error: "Неверный код доступа." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true, next: role ? nextPathByRole[role] : "/" });
  response.cookies.set(BETA_ACCESS_COOKIE, expectedToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: BETA_ACCESS_MAX_AGE_SECONDS,
  });

  if (role) {
    let sessionToken: string;
    try {
      sessionToken = createRoleSession(role);
    } catch {
      return NextResponse.json({ error: "Авторизация beta временно недоступна." }, { status: 503 });
    }

    response.cookies.set(BETA_SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: BETA_SESSION_MAX_AGE_SECONDS,
    });
  }

  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Cookie");

  return response;
}
