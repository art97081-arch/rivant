import { NextResponse } from "next/server";

import {
  BETA_ACCESS_COOKIE,
  BETA_ACCESS_MAX_AGE_SECONDS,
  constantTimeEqual,
  createBetaAccessToken,
} from "@/lib/beta-access";

export const runtime = "nodejs";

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

  const [submittedToken, expectedToken] = await Promise.all([
    createBetaAccessToken(code),
    createBetaAccessToken(configuredCode),
  ]);

  if (!constantTimeEqual(submittedToken, expectedToken)) {
    return NextResponse.json({ error: "Неверный код доступа." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(BETA_ACCESS_COOKIE, expectedToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: BETA_ACCESS_MAX_AGE_SECONDS,
  });

  return response;
}
