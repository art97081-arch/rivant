"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clipboard,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  XCircle,
} from "lucide-react";

import { ControlPage, ControlSurface } from "@/components/control/control-ui";
import { Button } from "@/components/ui/button";
import type { ClosedRole } from "@/lib/auth/auth-v1-contract";

type StaffAccount = {
  profileId: string;
  login: string;
  role: ClosedRole;
  status: "pending_mfa" | "pending_activation" | "active" | "suspended";
  mfaRequired: boolean;
  mfaVerified: boolean;
  registeredAt: string;
  inviteIssuer: string | null;
  isBootstrapRoot: boolean;
};

type StaffInvite = {
  id: string;
  role: ClosedRole;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdBy: string;
};

type AccessData = { accounts: StaffAccount[]; invites: StaffInvite[] };
type CreatedInvite = { id: string; token: string; role: ClosedRole; expiresAt: string };

const roleCopy: Record<ClosedRole, { title: string; registration: string }> = {
  merchant: { title: "Merchant", registration: "исполнителя" },
  support: { title: "Support", registration: "поддержки" },
  admin: { title: "Admin", registration: "администратора" },
};

async function requestJson<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Запрос отклонён.");
  return payload;
}

export function TeamAccessAdmin() {
  const [data, setData] = useState<AccessData>({ accounts: [], invites: [] });
  const [createdInvite, setCreatedInvite] = useState<CreatedInvite | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [renderedAt] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setData(await requestJson<AccessData>("/api/auth/v1/admin/access"));
      setError("");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Не удалось загрузить доступы.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void load(), [load]);

  const createInvite = async (role: ClosedRole) => {
    setPending(`create:${role}`);
    setCreatedInvite(null);
    setError("");
    try {
      const result = await requestJson<{ invite: CreatedInvite }>("/api/auth/v1/admin/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role, lifetimeHours: 72 }),
      });
      setCreatedInvite(result.invite);
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Не удалось создать приглашение.");
    } finally {
      setPending("");
    }
  };

  const accountAction = async (action: "activate" | "suspend" | "reactivate", subjectId: string) => {
    setPending(`${action}:${subjectId}`);
    setError("");
    try {
      await requestJson(`/api/auth/v1/admin/access/account/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subjectId }),
      });
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Действие отклонено.");
    } finally {
      setPending("");
    }
  };

  const revokeInvite = async (inviteId: string) => {
    setPending(`revoke:${inviteId}`);
    setError("");
    try {
      await requestJson("/api/auth/v1/admin/access/invite/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteId }),
      });
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Не удалось отозвать приглашение.");
    } finally {
      setPending("");
    }
  };

  return (
    <ControlPage
      eyebrow="Auth v1 · AAL2 only"
      title="Команда / Доступы"
      description="Единый закрытый onboarding Merchant, Support и Admin. Роль задаётся приглашением на сервере; активация и управление требуют active Admin AAL2."
      action={
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          <RefreshCw size={14} /> Обновить
        </Button>
      }
    >
      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      {createdInvite ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-black uppercase tracking-[0.14em] text-amber-700">Показан один раз</div>
              <h2 className="mt-1 text-lg font-black text-amber-950">
                Invite для {roleCopy[createdInvite.role].title}
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void navigator.clipboard.writeText(createdInvite.token)}
            >
              <Clipboard size={14} /> Копировать
            </Button>
          </div>
          <code className="mt-4 block break-all rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm font-black text-slate-900">
            {createdInvite.token}
          </code>
          <p className="mt-3 text-xs font-semibold text-amber-800">
            Ссылка: /staff/register?invite=… · истекает {new Date(createdInvite.expiresAt).toLocaleString("ru-RU")}.
            После закрытия raw token восстановить нельзя.
          </p>
        </div>
      ) : null}

      {(["merchant", "support", "admin"] as const).map((role) => {
        const accounts = data.accounts.filter((account) => account.role === role);
        const invites = data.invites.filter((invite) => invite.role === role);
        return (
          <ControlSurface
            key={role}
            title={roleCopy[role].title}
            description={`${accounts.length} аккаунтов · ${invites.length} приглашений`}
            action={
              <Button size="sm" onClick={() => void createInvite(role)} disabled={pending === `create:${role}`}>
                <UserPlus size={14} /> Пригласить {roleCopy[role].registration}
              </Button>
            }
          >
            {loading ? <div className="p-5 text-sm font-bold text-slate-400">Загрузка…</div> : null}
            {!loading && accounts.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[940px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Логин</th>
                      <th className="px-4 py-3">Источник</th>
                      <th className="px-4 py-3">MFA</th>
                      <th className="px-4 py-3">Статус</th>
                      <th className="px-4 py-3 text-right">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accounts.map((account) => (
                      <tr key={account.profileId}>
                        <td className="px-4 py-3 font-black text-slate-900">{account.login}</td>
                        <td className="px-4 py-3 font-semibold text-slate-500">
                          {account.isBootstrapRoot
                            ? "bootstrap/root"
                            : account.inviteIssuer
                              ? `invite · ${account.inviteIssuer.slice(0, 8)}`
                              : "controlled migration"}
                        </td>
                        <td className="px-4 py-3">
                          {account.mfaRequired && account.mfaVerified ? (
                            <span className="inline-flex items-center gap-1 font-black text-emerald-700">
                              <ShieldCheck size={14} /> AAL2 готов
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-black text-amber-700">
                              <KeyRound size={14} /> Ожидается TOTP
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-black text-slate-700">{account.status}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-2">
                            {account.status === "pending_activation" ? (
                              <Button
                                size="sm"
                                variant="success"
                                disabled={!account.mfaVerified || pending.endsWith(account.profileId)}
                                onClick={() => void accountAction("activate", account.profileId)}
                              >
                                <CheckCircle2 size={14} /> Активировать
                              </Button>
                            ) : null}
                            {account.status === "active" ? (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={pending.endsWith(account.profileId)}
                                onClick={() => void accountAction("suspend", account.profileId)}
                              >
                                <PauseCircle size={14} /> Приостановить
                              </Button>
                            ) : null}
                            {account.status === "suspended" ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={pending.endsWith(account.profileId)}
                                onClick={() => void accountAction("reactivate", account.profileId)}
                              >
                                <PlayCircle size={14} /> Возобновить
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {!loading && !accounts.length ? (
              <div className="p-5 text-sm font-bold text-slate-400">Аккаунтов пока нет.</div>
            ) : null}
            <div className="border-t border-slate-100 p-4">
              <div className="mb-3 text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">
                Приглашения · raw token скрыт
              </div>
              <div className="grid gap-2">
                {invites.map((invite) => {
                  const active = !invite.usedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > renderedAt;
                  return (
                    <div
                      key={invite.id}
                      className="grid gap-2 rounded-xl border border-slate-100 px-3 py-3 md:grid-cols-[1fr_1fr_auto] md:items-center"
                    >
                      <span className="font-mono text-[10px] font-bold text-slate-600">{invite.id}</span>
                      <span className="text-xs font-black text-slate-600">
                        {invite.revokedAt
                          ? "Отозвано"
                          : invite.usedAt
                            ? "Использовано"
                            : active
                              ? `Активно до ${new Date(invite.expiresAt).toLocaleString("ru-RU")}`
                              : "Истекло"}
                      </span>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={!active || pending === `revoke:${invite.id}`}
                        onClick={() => void revokeInvite(invite.id)}
                      >
                        <XCircle size={14} /> Отозвать
                      </Button>
                    </div>
                  );
                })}
                {!invites.length ? <div className="text-xs font-semibold text-slate-400">Приглашений нет.</div> : null}
              </div>
            </div>
          </ControlSurface>
        );
      })}
    </ControlPage>
  );
}
