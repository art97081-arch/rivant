import { NextRequest, NextResponse } from "next/server";

import { BETA_ACCESS_COOKIE, constantTimeEqual, createBetaAccessToken } from "@/lib/beta-access";
import { AUTH_V1_SESSION_COOKIE, verifyAuthV1SessionToken } from "@/lib/auth/auth-v1-session-core";
import { GUEST_DEAL_SESSION_COOKIE, isGuestDealsRequested } from "@/lib/guest/guest-session-core";

const PUBLIC_PATHS = new Set(["/beta-access", "/api/beta-access", "/api/health", "/login", "/api/guest/status"]);
const PUBLIC_PREFIXES = [
  "/api/auth/v1",
  "/api/guest",
  "/merchant/login",
  "/merchant/register",
  "/merchant/setup-2fa",
  "/merchant/verify-2fa",
  "/merchant/pending-activation",
  "/client/setup-2fa",
  "/client/verify-2fa",
  "/staff/register",
  "/staff/setup-2fa",
  "/staff/verify-2fa",
  "/staff/pending-activation",
  "/control/login",
  "/control/setup-2fa",
  "/control/verify-2fa",
];

function isPublicPath(pathname: string) {
  return (
    PUBLIC_PATHS.has(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

function isApiPath(pathname: string) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const authV1Token = request.cookies.get(AUTH_V1_SESSION_COOKIE)?.value;
  if (authV1Token && (await verifyAuthV1SessionToken(authV1Token, process.env.AUTH_V1_SESSION_SECRET ?? ""))) {
    return NextResponse.next();
  }

  const guestRequested = isGuestDealsRequested(process.env);
  const guestToken = request.cookies.get(GUEST_DEAL_SESSION_COOKIE)?.value;
  if (guestRequested && pathname === "/") return NextResponse.next();
  if (guestRequested && pathname === "/api/pricing/preview") return NextResponse.next();
  if (guestRequested && guestToken && (pathname.startsWith("/deal/") || pathname.startsWith("/api/deals/"))) {
    return NextResponse.next();
  }

  const configuredCode = process.env.BETA_ACCESS_CODE;
  const cookieToken = request.cookies.get(BETA_ACCESS_COOKIE)?.value;
  const hasAccess =
    Boolean(configuredCode && cookieToken) &&
    constantTimeEqual(cookieToken ?? "", await createBetaAccessToken(configuredCode ?? "missing"));

  if (hasAccess) return NextResponse.next();

  if (isApiPath(pathname)) {
    return NextResponse.json({ error: "Closed beta access required." }, { status: 401 });
  }

  return NextResponse.redirect(new URL("/beta-access", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
