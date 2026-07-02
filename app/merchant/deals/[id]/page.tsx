"use client";

import { useParams } from "next/navigation";
import { MerchantDealRoom } from "@/components/merchant/merchant-portal";

export default function MerchantDealPage() {
  const params = useParams<{ id: string }>();
  return <MerchantDealRoom id={params.id} />;
}
