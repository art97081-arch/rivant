import { NextResponse } from "next/server";

import { resolveAuthV1Session } from "@/lib/auth/auth-v1-server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const resolution = await resolveAuthV1Session(request);
  if (!resolution.present || !resolution.ok) {
    return NextResponse.json(
      { authenticated: false },
      { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
    );
  }
  return NextResponse.json(
    {
      authenticated: true,
      user: {
        id: resolution.actor.subjectId,
        role: resolution.actor.role,
        status: resolution.actor.accountStatus,
        mfaVerified: resolution.actor.mfaVerified,
      },
    },
    { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
  );
}
