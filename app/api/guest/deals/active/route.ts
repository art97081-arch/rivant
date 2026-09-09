import { clientApiJson } from "@/lib/api/client-route";
import { createDealsSupabaseClient, readDealFromDatabase } from "@/lib/api/deals";
import { getGuestDealFeature } from "@/lib/guest/guest-features";
import { resolveGuestDealSession } from "@/lib/guest/guest-session";

export const runtime = "nodejs";

const terminalStatuses = new Set(["completed", "cancelled", "expired"]);

export async function GET(request: Request) {
  const feature = getGuestDealFeature();
  if (!feature.requested) return clientApiJson({ error: "Not found." }, { status: 404 });
  if (!feature.available) return clientApiJson({ error: "Guest deals are temporarily unavailable." }, { status: 503 });

  const guest = await resolveGuestDealSession(request);
  if (!guest?.activeDealId) return clientApiJson({ activeDeal: null });
  const deal = await readDealFromDatabase(createDealsSupabaseClient(), guest.activeDealId, guest.profileId);
  if (!deal.ok || terminalStatuses.has(deal.value.status)) return clientApiJson({ activeDeal: null });
  return clientApiJson({
    activeDeal: { id: deal.value.id, path: `/deal/${deal.value.id}`, status: deal.value.status },
  });
}
