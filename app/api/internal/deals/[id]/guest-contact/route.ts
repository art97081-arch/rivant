import { clientApiJson, requireSameOrigin } from "@/lib/api/client-route";
import { isUuid } from "@/lib/api/client-api-contract";
import { requireRole } from "@/lib/auth/require-role";
import { readGuestTelegramContact } from "@/lib/guest/guest-session";

export const runtime = "nodejs";

type GuestContactRouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: GuestContactRouteContext) {
  const sameOrigin = requireSameOrigin(request);
  if (!sameOrigin.ok) return clientApiJson({ error: sameOrigin.error }, { status: sameOrigin.status });
  const actor = await requireRole(request, ["admin", "support"]);
  if (!actor.ok) return clientApiJson({ error: actor.error }, { status: actor.status });
  if (
    actor.value.authPath !== "auth_v1" ||
    actor.value.authMethod !== "supabase_password_mfa" ||
    !actor.value.mfaVerified ||
    actor.value.accountStatus !== "active"
  ) {
    return clientApiJson({ error: "An active Admin or Support AAL2 session is required." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) return clientApiJson({ error: "Deal id must be a UUID." }, { status: 400 });

  try {
    const contact = await readGuestTelegramContact(actor.value.subjectId, actor.value.sessionId, id);
    return clientApiJson({ channel: "telegram", ...contact });
  } catch {
    return clientApiJson({ error: "Guest contact is unavailable for this deal." }, { status: 404 });
  }
}
