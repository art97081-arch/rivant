export const GUEST_DEAL_SESSION_COOKIE = "rivant_guest_deal_session";
export const GUEST_DEAL_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export function isGuestDealsRequested(env: Readonly<Record<string, string | undefined>>) {
  return env.GUEST_DEALS_ENABLED?.trim() === "true";
}
