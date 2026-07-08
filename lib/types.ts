export type DealStatus =
  | "rate_locked"
  | "waiting_for_usdt"
  | "usdt_received"
  | "dispatching_executor"
  | "executor_assigned"
  | "executor_accepted"
  | "rub_payout_in_progress"
  | "rub_sent"
  | "waiting_client_confirmation"
  | "completed"
  | "dispute_opened"
  | "support_review"
  | "cancelled"
  | "expired";

export type PaymentMethod = {
  id: string;
  name: string;
  type: "bank" | "sbp" | "card";
};

export type UsdtNetwork = "TRC20" | "ERC20" | "BEP20";

export type MockRole = "client" | "merchant" | "admin";

export type AuthState = {
  isAuthenticated: boolean;
  user?: {
    id: string;
    name: string;
    email?: string;
    role?: MockRole;
  };
};

export type RiskFlag = "sla_overdue" | "large_amount" | "trader_delay" | "client_dispute" | "support_review";

export type DealEvent = {
  id: string;
  dealId: string;
  type:
    | "deal_created"
    | "rate_locked"
    | "dispatch_started"
    | "executor_assigned"
    | "executor_accepted"
    | "usdt_received"
    | "rub_payout_started"
    | "rub_sent"
    | "client_confirmation_requested"
    | "status_changed"
    | "status_transition_blocked"
    | "dispute_opened"
    | "admin_note_added"
    | "admin_status_changed"
    | "client_marked_usdt_sent"
    | "client_confirmed_rub_received"
    | "merchant_accepted"
    | "merchant_marked_rub_sent"
    | "merchant_uploaded_proof"
    | "support_review_started"
    | "deal_completed"
    | "deal_cancelled";
  title: string;
  description: string;
  createdAt: string;
  actor: "client" | "trader" | "admin" | "system";
};

export type AdminNote = {
  id: string;
  dealId: string;
  text: string;
  createdAt: string;
  author: string;
};

export type Trader = {
  id: string;
  name: string;
  avatar?: string;
  description?: string;
  conditions?: string[];
  disputesLast30Days?: number;
  reviews?: TraderReview[];
  rate: number;
  minLimitRub: number;
  maxLimitRub: number;
  reserveRub: number;
  rating: number;
  completedDeals: number;
  successRate: number;
  avgSpeedMinutes: number;
  isOnline: boolean;
  isVerified: boolean;
  isRecommended?: boolean;
  isFavorite?: boolean;
  hasPreviousDeals?: boolean;
  paymentMethods: PaymentMethod[];
};

export type AssignedExecutor = {
  code: string;
  tier: "проверенный" | "standard" | "pro";
  avgSpeedMinutes: number;
  completedDeals: number;
  successRate: number;
  disputeRate: number;
  isOnline: boolean;
};

export type TraderReview = {
  id: string;
  clientName: string;
  rating: number;
  text: string;
  date: string;
};

export type Deal = {
  id: string;
  clientId: string;
  clientName: string;
  traderId: string;
  assignedExecutor: AssignedExecutor;
  direction: "USDT_RUB";
  usdtAmount: number;
  rubAmount: number;
  rate: number;
  network: UsdtNetwork;
  paymentMethod: PaymentMethod;
  status: DealStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  events: DealEvent[];
  riskFlags: RiskFlag[];
  adminNotes: AdminNote[];
};

export type DealChatMessageRole = "client" | "trader" | "system";

export type DealChatMessage = {
  id: string;
  dealId: string;
  role: DealChatMessageRole;
  authorName: string;
  text: string;
  createdAt: string;
};

export type Client = {
  id: string;
  name: string;
};

export type MerchantAd = {
  id: string;
  merchantId: string;
  direction: "USDT_RUB";
  rate: number;
  rateType: "fixed" | "floating";
  minLimitRub: number;
  maxLimitRub: number;
  reserveRub: number;
  paymentMethods: PaymentMethod[];
  status: "active" | "paused";
  marketplacePosition: number;
  requestsCount: number;
  conversionRate: number;
};

export type MerchantPaymentMethod = {
  id: string;
  merchantId: string;
  paymentMethod: PaymentMethod;
  status: "active" | "paused" | "inactive";
  isPrimary: boolean;
  minLimitRub: number;
  maxLimitRub: number;
  dailyLimitRub: number;
  reserveRub: number;
  averagePayoutMinutes: number;
  activeRequests: number;
  limitRub?: number;
  dealsCount: number;
  successRate: number;
};

export type MerchantReview = {
  id: string;
  merchantId: string;
  clientName: string;
  rating: number;
  text: string;
  createdAt: string;
};

export type ServiceStatus = {
  payouts: "active" | "limited" | "paused";
  averagePayoutMinutes: number;
  executorsOnline: number;
  dealsToday: number;
  successRate: number;
};

export type AnonymousDealFeedItem = {
  id: string;
  status: "completed" | "payout" | "executor_assigned";
  minutes?: number;
  rubAmount: number;
};

export type MarketSignal = {
  id: string;
  source: string;
  title: string;
  summary: string;
  tag: "crypto" | "bank" | "market" | "risk";
  updatedAgo: string;
};

export type AmlPromo = {
  title: string;
  text: string;
  walletCta: string;
  transactionCta: string;
};

export type AmlPreviewResult = {
  riskScore: number;
  riskLevel: "Low risk" | "Medium risk" | "High risk";
  sanctions: "not found" | "found";
  mixer: "not found" | "found";
  scamFraud: "not found" | "found";
  recommendation: string;
};
