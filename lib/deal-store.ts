"use client";

import { mockAssignedExecutors, mockDeals, mockTraders, paymentMethods, rivantRate } from "@/lib/mock-data";
import type { Deal, DealStatus, Trader } from "@/lib/types";
import { getLastDealIdFromStorage, MOCK_STORE_EVENT } from "@/lib/mock-store";

export const DEAL_STORE_EVENT = MOCK_STORE_EVENT;

function normalizeDeals(input: Deal[]) {
  const fallbackExecutor = mockAssignedExecutors[0]!;
  return input.map((deal) => ({
    ...deal,
    assignedExecutor: deal.assignedExecutor ?? fallbackExecutor,
  }));
}

export function getDeals(): Deal[] {
  if (typeof window === "undefined") return normalizeDeals(mockDeals);
  const raw = window.localStorage.getItem("rivant_dark_deals_v1");
  if (!raw) return normalizeDeals(mockDeals);
  try {
    return normalizeDeals(JSON.parse(raw) as Deal[]);
  } catch {
    return normalizeDeals(mockDeals);
  }
}

export function getLastDealId() {
  return getLastDealIdFromStorage() ?? mockDeals[0]?.id ?? "deal_active_101";
}

export function createDeal(trader: Trader, usdtAmount: number): Deal {
  const createdAt = new Date().toISOString();
  const deal: Deal = {
    id: `deal_${Date.now()}`,
    clientId: "client_mock",
    clientName: "Клиент MVP",
    traderId: trader.id,
    assignedExecutor: mockAssignedExecutors[0]!,
    direction: "USDT_RUB",
    usdtAmount,
    rubAmount: Math.round(usdtAmount * rivantRate),
    rate: rivantRate,
    network: "TRC20",
    paymentMethod: paymentMethods[0]!,
    status: "executor_assigned",
    createdAt,
    updatedAt: createdAt,
    expiresAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
    events: [],
    riskFlags: [],
    adminNotes: [],
  };

  if (typeof window !== "undefined") {
    const deals = [deal, ...getDeals()];
    window.localStorage.setItem("rivant_dark_deals_v1", JSON.stringify(deals));
    window.localStorage.setItem("rivant_dark_traders_v1", JSON.stringify(mockTraders));
    window.localStorage.setItem("rivant_dark_last_deal_id", deal.id);
    window.dispatchEvent(new Event(MOCK_STORE_EVENT));
  }
  return deal;
}

export function updateDeal(id: string, patch: Partial<Deal>) {
  const deals = getDeals().map((deal) => (deal.id === id ? { ...deal, ...patch } : deal));
  if (typeof window !== "undefined") {
    window.localStorage.setItem("rivant_dark_deals_v1", JSON.stringify(deals));
    window.dispatchEvent(new Event(MOCK_STORE_EVENT));
  }
  return deals.find((deal) => deal.id === id);
}

export function setDealStatus(id: string, status: DealStatus) {
  return updateDeal(id, { status, updatedAt: new Date().toISOString() });
}
