import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { ApiResult } from "@/lib/api/client-api-contract";
import type { AuthV1Actor } from "@/lib/auth/auth-v1-contract";
import type { DealLifecycleStatus, UsdtNetwork } from "@/lib/types";

type ClientDealListRow = {
  id: string;
  status: DealLifecycleStatus;
  rub_amount: number | string;
  usdt_amount: number | string;
  network: UsdtNetwork;
  created_at: string;
};

type ClientPaymentSummaryRow = {
  deal_id: string;
  method_type: "bank" | "sbp" | "card";
  bank_name: string | null;
  masked_recipient: string;
};

type ClientProfileRow = {
  display_name: string | null;
  status: string;
};

type ClientAuthStateRow = {
  primary_provider: "telegram" | "email" | "phone";
  status: "pending_mfa" | "pending_activation" | "active" | "suspended";
  mfa_verified_at: string | null;
};

type ClientIdentityRow = {
  provider: "telegram" | "email" | "phone";
  created_at: string;
  last_login_at: string;
};

type DatabaseError = { code?: string | null };

function readModelError(error: DatabaseError): ApiResult<never> {
  if (error.code === "42501") return { ok: false, status: 403, error: "Client read access was rejected." };
  if (error.code === "PGRST116" || error.code === "P0002") {
    return { ok: false, status: 404, error: "Client account was not found." };
  }
  return { ok: false, status: 503, error: "Client data is temporarily unavailable." };
}

export function publicClientDealId(id: string) {
  return `RVN-${id.replaceAll("-", "").slice(-10).toUpperCase()}`;
}

export async function listClientDeals(
  supabase: SupabaseClient,
  actorClientId: string,
  offset: number,
  limit: number,
): Promise<
  ApiResult<{
    deals: Array<{
      id: string;
      publicId: string;
      status: DealLifecycleStatus;
      rubAmount: number;
      usdtAmount: number;
      network: UsdtNetwork;
      createdAt: string;
      paymentMethod: {
        methodType: "bank" | "sbp" | "card";
        bankName: string | null;
        maskedRecipient: string;
      } | null;
    }>;
    nextOffset: number | null;
  }>
> {
  const dealResult = await supabase
    .from("deals")
    .select("id, status, rub_amount, usdt_amount, network, created_at")
    .eq("client_id", actorClientId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit)
    .returns<ClientDealListRow[]>();
  if (dealResult.error) return readModelError(dealResult.error);

  const rows = dealResult.data ?? [];
  const pageRows = rows.slice(0, limit);
  const dealIds = pageRows.map((deal) => deal.id);
  let paymentRows: ClientPaymentSummaryRow[] = [];
  if (dealIds.length > 0) {
    const paymentResult = await supabase
      .from("payment_details")
      .select("deal_id, method_type, bank_name, masked_recipient")
      .eq("client_id", actorClientId)
      .in("deal_id", dealIds)
      .returns<ClientPaymentSummaryRow[]>();
    if (paymentResult.error) return readModelError(paymentResult.error);
    paymentRows = paymentResult.data ?? [];
  }

  const paymentByDeal = new Map(paymentRows.map((payment) => [payment.deal_id, payment]));
  return {
    ok: true,
    value: {
      deals: pageRows.map((deal) => {
        const payment = paymentByDeal.get(deal.id);
        return {
          id: deal.id,
          publicId: publicClientDealId(deal.id),
          status: deal.status,
          rubAmount: Number(deal.rub_amount),
          usdtAmount: Number(deal.usdt_amount),
          network: deal.network,
          createdAt: deal.created_at,
          paymentMethod: payment
            ? {
                methodType: payment.method_type,
                bankName: payment.bank_name,
                maskedRecipient: payment.masked_recipient,
              }
            : null,
        };
      }),
      nextOffset: rows.length > limit ? offset + limit : null,
    },
  };
}

export async function readClientAccount(
  supabase: SupabaseClient,
  actor: AuthV1Actor,
): Promise<
  ApiResult<{
    displayName: string | null;
    accountStatus: ClientAuthStateRow["status"];
    profileStatus: string;
    primaryAuthMethod: ClientAuthStateRow["primary_provider"];
    authMethods: ClientIdentityRow[];
    mfaEnabled: boolean;
    securityState: "protected" | "action_required" | "suspended";
  }>
> {
  const [profileResult, stateResult, identitiesResult] = await Promise.all([
    supabase.from("profiles").select("display_name, status").eq("id", actor.subjectId).maybeSingle<ClientProfileRow>(),
    supabase
      .from("client_auth_states")
      .select("primary_provider, status, mfa_verified_at")
      .eq("profile_id", actor.subjectId)
      .maybeSingle<ClientAuthStateRow>(),
    supabase
      .from("client_external_identities")
      .select("provider, created_at, last_login_at")
      .eq("profile_id", actor.subjectId)
      .order("created_at", { ascending: true })
      .returns<ClientIdentityRow[]>(),
  ]);

  if (profileResult.error) return readModelError(profileResult.error);
  if (stateResult.error) return readModelError(stateResult.error);
  if (identitiesResult.error) return readModelError(identitiesResult.error);
  if (!profileResult.data || !stateResult.data) {
    return { ok: false, status: 404, error: "Client account was not found." };
  }

  const mfaEnabled = Boolean(stateResult.data.mfa_verified_at) && actor.mfaVerified;
  const securityState =
    stateResult.data.status === "suspended"
      ? "suspended"
      : stateResult.data.status === "active" && mfaEnabled
        ? "protected"
        : "action_required";

  return {
    ok: true,
    value: {
      displayName: profileResult.data.display_name?.trim() || null,
      accountStatus: stateResult.data.status,
      profileStatus: profileResult.data.status,
      primaryAuthMethod: stateResult.data.primary_provider,
      authMethods: identitiesResult.data ?? [],
      mfaEnabled,
      securityState,
    },
  };
}
