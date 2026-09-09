import { clientApiJson, requireSameOrigin } from "@/lib/api/client-route";
import { getGuestDealFeature } from "@/lib/guest/guest-features";
import { createGuestDealSession, resolveGuestDealSession, setGuestDealSessionCookie } from "@/lib/guest/guest-session";

export const runtime = "nodejs";

function unavailableResponse() {
  const feature = getGuestDealFeature();
  if (!feature.requested) return clientApiJson({ error: "Not found." }, { status: 404 });
  return clientApiJson({ error: "Guest deals are temporarily unavailable." }, { status: 503 });
}

export async function POST(request: Request) {
  const feature = getGuestDealFeature();
  if (!feature.available) return unavailableResponse();

  const sameOrigin = requireSameOrigin(request);
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });

  const existing = await resolveGuestDealSession(request);
  if (existing) return clientApiJson({ ready: true });

  try {
    const created = await createGuestDealSession();
    const response = clientApiJson({ ready: true }, { status: 201 });
    setGuestDealSessionCookie(response, created.token);
    return response;
  } catch (error) {
    console.error("Guest session initialization failed.", error);
    return clientApiJson({ error: "Guest session could not be initialized." }, { status: 503 });
  }
}
