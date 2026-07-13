import { NextRequest, NextResponse } from "next/server";

import { BETA_ACCESS_COOKIE, constantTimeEqual, createBetaAccessToken } from "@/lib/beta-access";

const PUBLIC_PATHS = new Set(["/beta-access", "/api/beta-access", "/api/health"]);

function isApiPath(pathname: string) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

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
