import { resolveCreateRequestId } from "@/lib/api/client-api-contract";
import { clientApiJson, requireSameOrigin } from "@/lib/api/client-route";
import { createDealsSupabaseClient, createGuestDealInDatabase } from "@/lib/api/deals";
import { parseCreateGuestDealPayload } from "@/lib/guest/guest-contract";
import { getGuestDealFeature } from "@/lib/guest/guest-features";
import {
  hashGuestDealSessionToken,
  protectGuestTelegramContact,
  readGuestDealSessionToken,
  resolveGuestDealSession,
} from "@/lib/guest/guest-session";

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

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return clientApiJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = parseCreateGuestDealPayload(payload);
  if (!parsed.ok) return clientApiJson({ error: parsed.error }, { status: parsed.status });
  const requestId = resolveCreateRequestId(request.headers.get("idempotency-key"), undefined);
  if (!requestId.ok) return clientApiJson({ error: requestId.error }, { status: requestId.status });

  const guest = await resolveGuestDealSession(request);
  const sessionToken = readGuestDealSessionToken(request);

  if (!guest || !sessionToken) {
    return clientApiJson({ error: "Guest session is not initialized. Refresh and retry." }, { status: 409 });
  }

  try {
    const result = await createGuestDealInDatabase(
      createDealsSupabaseClient(),
      parsed.value.deal,
      hashGuestDealSessionToken(sessionToken),
      requestId.value,
      protectGuestTelegramContact(parsed.value.telegramHandle),
    );
    if (!result.ok) {
      return clientApiJson({ error: result.error }, { status: result.status });
    }

    const { deal, created: dealCreated } = result.value;
    const response = clientApiJson(
      { deal, accessMode: "guest", recoveryPath: `/deal/${deal.id}` },
      { status: dealCreated ? 201 : 200 },
    );
    return response;
  } catch (error) {
    console.error("Guest deal creation failed.", error);
    return clientApiJson({ error: "Failed to create guest deal." }, { status: 500 });
  }
}
