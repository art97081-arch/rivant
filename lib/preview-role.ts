import type { AuthState, MockRole } from "@/lib/types";

const PREVIEW_ROLE_KEY = "rivant_preview_role_v1";

function canUseStorage() {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}

export function makePreviewAuthState(role: MockRole): AuthState {
  return {
    isAuthenticated: true,
    user: {
      id: role === "merchant" ? "trader_1" : role === "admin" ? "admin_preview" : "client_current",
      name: role === "merchant" ? "Merchant Preview" : role === "admin" ? "Admin Preview" : "Client Preview",
      email: `${role}@rivant.local`,
      role,
    },
  };
}

export function getPreviewRole(): MockRole | null {
  if (!canUseStorage()) return null;
  const role = window.localStorage.getItem(PREVIEW_ROLE_KEY);
  return role === "client" || role === "merchant" || role === "admin" ? role : null;
}

export function setPreviewRole(role: MockRole) {
  if (canUseStorage()) window.localStorage.setItem(PREVIEW_ROLE_KEY, role);
}

export function isClientPreview() {
  return getPreviewRole() === "client";
}

export function isMerchantPreview() {
  return getPreviewRole() === "merchant";
}

export function isAdminPreview() {
  return getPreviewRole() === "admin";
}
