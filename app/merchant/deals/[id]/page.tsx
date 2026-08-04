"use client";

import { useParams } from "next/navigation";
import { MerchantCabinetDealRoom } from "@/components/merchant/merchant-cabinet";

export default function MerchantDealPage() {
  const params = useParams<{ id: string }>();
  return <MerchantCabinetDealRoom id={params.id} />;
}
