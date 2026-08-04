import "server-only";

import { NextResponse } from "next/server";

import type { ApiResult } from "@/lib/api/client-api-contract";
import { requireRole, type BetaActor } from "@/lib/auth/require-role";

export function requireClientActor(request: Request): ApiResult<BetaActor> {
  return requireRole(request, ["client"]);
}

export function requireSameOrigin(request: Request): ApiResult<true> {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return { ok: false, status: 403, error: "Cross-origin request rejected." };
  }
  return { ok: true, value: true };
}

export function clientApiJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}
