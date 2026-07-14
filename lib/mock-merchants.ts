import {
  mockAssignedExecutors,
  mockMerchantAds,
  mockMerchantPaymentMethods,
  mockMerchantReviews,
  mockTraders,
} from "@/lib/mock-data";

export { mockAssignedExecutors, mockMerchantAds, mockMerchantPaymentMethods, mockMerchantReviews, mockTraders };

export const prototypeMerchantId = "trader_1";

export const mockClientPayoutDetails = {
  maskedName: "Клиент R-58",
  bank: "Сбербанк",
  receiver: "А*** П.",
  account: "•••• 4832",
  sbpPhone: "+7 ••• •••-42-18",
  comment: "Без комментария к платежу",
};
