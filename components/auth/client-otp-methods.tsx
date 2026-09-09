"use client";

import { useState } from "react";
import { Mail, Smartphone } from "lucide-react";

import { ClientEmailOtp } from "@/components/auth/client-email-otp";
import { ClientPhoneOtp } from "@/components/auth/client-phone-otp";
import { cn } from "@/lib/utils";

type OtpMethod = "email" | "phone";

export function ClientOtpMethods({ emailEnabled, phoneEnabled }: { emailEnabled: boolean; phoneEnabled: boolean }) {
  const [method, setMethod] = useState<OtpMethod>(emailEnabled ? "email" : "phone");
  const showTabs = emailEnabled && phoneEnabled;

  return (
    <div>
      {showTabs ? (
        <div className="mb-5 grid grid-cols-2 rounded-2xl bg-slate-100 p-1" role="tablist" aria-label="Способ входа">
          <button
            type="button"
            role="tab"
            aria-selected={method === "email"}
            onClick={() => setMethod("email")}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-black transition",
              method === "email" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-900",
            )}
          >
            <Mail size={16} /> Email
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === "phone"}
            onClick={() => setMethod("phone")}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-black transition",
              method === "phone" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-900",
            )}
          >
            <Smartphone size={16} /> Телефон
          </button>
        </div>
      ) : null}
      {method === "email" && emailEnabled ? <ClientEmailOtp /> : null}
      {method === "phone" && phoneEnabled ? <ClientPhoneOtp /> : null}
    </div>
  );
}
